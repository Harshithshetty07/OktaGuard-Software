const logger = require("../utils/logger");
const { scanText, getHighestSeverity } = require("./detector");
const alertStore = require("./alertStore");

const UNUSED_DAYS = parseInt(process.env.UNUSED_DAYS_THRESHOLD || "90");

/**
 * Run all detection rules against all accessible Coda docs
 */
async function runFullScan(codaClient) {
    logger.info("=== Starting full security scan ===");
    alertStore.setScanStatus("running");
    alertStore.clearOpenAlerts();

    try {
        const docs = await codaClient.listDocs();
        logger.info(`Found ${docs.length} documents to scan`);

        for (const doc of docs) {
            logger.debug(`Scanning doc: ${doc.name} (${doc.id})`);
            await Promise.all([
                checkUnusedDoc(doc),
                checkPublicDoc(doc, codaClient),
                checkSensitiveTables(doc, codaClient),
                checkSensitivePages(doc, codaClient),
            ]);
        }

        alertStore.setScanStatus("completed");
        logger.info(`=== Scan complete. Open alerts: ${alertStore.getStats().open} ===`);
    } catch (err) {
        alertStore.setScanStatus("error", err.message);
        logger.error(`Scan failed: ${err.message}`, err);
        throw err;
    }
}

// ─── Rule 1: Unused Documents ─────────────────────────────────────────────────
async function checkUnusedDoc(doc) {
    try {
        const lastActivity = doc.updatedAt || doc.createdAt;
        if (!lastActivity) return;

        const daysSince = Math.floor((Date.now() - new Date(lastActivity)) / (1000 * 60 * 60 * 24));

        if (daysSince >= UNUSED_DAYS) {
            alertStore.upsertAlert({
                type: "unused_doc",
                severity: daysSince > 180 ? "medium" : "low",
                docId: doc.id,
                docName: doc.name,
                resourceId: doc.id,
                resourceName: doc.name,
                title: `Unused document: "${doc.name}"`,
                description: `This document has not been modified in ${daysSince} days (threshold: ${UNUSED_DAYS} days).`,
                meta: { daysSince, lastActivity, threshold: UNUSED_DAYS },
            });
            logger.debug(`Alert: unused doc "${doc.name}" (${daysSince} days)`);
        }
    } catch (err) {
        logger.error(`checkUnusedDoc failed for ${doc.id}: ${err.message}`);
    }
}

// ─── Rule 2: Publicly Shared / Published Documents ────────────────────────────
async function checkPublicDoc(doc, codaClient) {
    try {
        // Check if doc is published
        if (doc.isPublished || doc.publishedAt) {
            alertStore.upsertAlert({
                type: "public_doc",
                severity: "critical",
                docId: doc.id,
                docName: doc.name,
                resourceId: doc.id,
                resourceName: doc.name,
                title: `Published document: "${doc.name}"`,
                description: `This document is publicly published and accessible without authentication.`,
                meta: { publishedAt: doc.publishedAt, isPublished: true },
            });
        }

        // Check ACL permissions for external domain sharing
        const permissions = await codaClient.listPermissions(doc.id);
        const externalPerms = permissions.filter((p) => {
            const email = p.principal?.email || "";
            return email && !email.endsWith("@coda.io") && p.principal?.type === "email";
        });

        if (externalPerms.length > 0) {
            alertStore.upsertAlert({
                type: "public_doc",
                severity: "high",
                docId: doc.id,
                docName: doc.name,
                resourceId: `${doc.id}_external`,
                resourceName: doc.name,
                title: `External sharing: "${doc.name}"`,
                description: `Shared with ${externalPerms.length} external user(s): ${externalPerms
                    .slice(0, 3)
                    .map((p) => p.principal?.email)
                    .join(", ")}`,
                meta: {
                    externalUsers: externalPerms.map((p) => ({
                        email: p.principal?.email,
                        access: p.access,
                        permissionId: p.id,
                    })),
                },
            });
        }
    } catch (err) {
        logger.warn(`checkPublicDoc failed for ${doc.id}: ${err.message}`);
    }
}

// ─── Rule 3: Sensitive Data in Tables ─────────────────────────────────────────
async function checkSensitiveTables(doc, codaClient) {
    try {
        const tables = await codaClient.listTables(doc.id);

        for (const table of tables) {
            const columns = await codaClient.listColumns(doc.id, table.id);
            const rows = await codaClient.listRows(doc.id, table.id);

            // Group findings by column
            const sensitiveByColumn = {};

            for (const row of rows) {
                // Check each column individually
                for (const column of columns) {
                    const cellValue = row.values?.[column.id];
                    if (!cellValue) continue;

                    // Convert cell value to string
                    const cellText = Array.isArray(cellValue)
                        ? cellValue.join(" ")
                        : String(cellValue ?? "");

                    // Scan for sensitive patterns
                    const findings = scanText(cellText);

                    if (findings.length > 0) {
                        if (!sensitiveByColumn[column.id]) {
                            sensitiveByColumn[column.id] = {
                                columnId: column.id,
                                columnName: column.name,
                                affectedRows: [],
                                findings: [],
                            };
                        }

                        // Store original unencrypted value
                        sensitiveByColumn[column.id].affectedRows.push({
                            rowId: row.id,
                            rowName: row.name,
                            value: cellText, // ← ORIGINAL VALUE
                        });

                        sensitiveByColumn[column.id].findings.push(...findings);
                    }
                }
            }

            // Create one alert per sensitive column
            for (const columnId of Object.keys(sensitiveByColumn)) {
                const column = sensitiveByColumn[columnId];
                const uniqueFindings = [...new Set(column.findings.map((f) => f.label))];
                const allFindings = column.findings;

                alertStore.upsertAlert({
                    type: "sensitive_table",
                    severity: getHighestSeverity(allFindings),
                    docId: doc.id,
                    docName: doc.name,
                    resourceId: table.id,
                    resourceName: table.name,
                    title: `Sensitive data in "${table.name}" column "${column.columnName}"`,
                    description: `Found ${column.affectedRows.length} row(s) with ${uniqueFindings.join(", ")} in column "${column.columnName}" in document "${doc.name}".`,
                    meta: {
                        tableId: table.id,
                        tableName: table.name,
                        columnId: column.columnId,
                        columnName: column.columnName,
                        affectedRows: column.affectedRows, // ← STORES ORIGINAL VALUES
                        patternsSummary: uniqueFindings,
                    },
                });

                logger.info(
                    `Alert: sensitive data in table "${table.name}" column "${column.columnName}" ` +
                    `in "${doc.name}" (${column.affectedRows.length} rows with ${uniqueFindings.join(", ")})`
                );
            }
        }
    } catch (err) {
        logger.warn(`checkSensitiveTables failed for ${doc.id}: ${err.message}`);
    }
}

// ─── Rule 4: Sensitive Content in Pages ───────────────────────────────────────
async function checkSensitivePages(doc, codaClient) {
    try {
        const pages = await codaClient.listPages(doc.id);
        for (const page of pages) {
            // Export page content for analysis
            const content = await codaClient.exportPage(doc.id, page.id);
            if (!content) continue;

            const findings = scanText(content);
            if (findings.length > 0) {
                alertStore.upsertAlert({
                    type: "sensitive_page",
                    severity: getHighestSeverity(findings),
                    docId: doc.id,
                    docName: doc.name,
                    resourceId: page.id,
                    resourceName: page.name,
                    title: `Sensitive content on page "${page.name}"`,
                    description: `Found ${findings.length} sensitive pattern(s) on page "${page.name}" in document "${doc.name}".`,
                    meta: {
                        pageId: page.id,
                        pageName: page.name,
                        findings,
                    },
                });
                logger.info(`Alert: sensitive page "${page.name}" in "${doc.name}"`);
            }
        }
    } catch (err) {
        logger.warn(`checkSensitivePages failed for ${doc.id}: ${err.message}`);
    }
}

module.exports = { runFullScan };