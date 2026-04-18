// src/services/scanner.js
// Orchestrates all Coda security scanning rules.
//
// FIX (checkSensitiveTables):
//   OLD: One alert per sensitive COLUMN  → Fix button only masked that one column
//   NEW: One alert per TABLE with ALL sensitive columns bundled in meta.sensitiveColumns[]
//        → Fix button masks every sensitive column in the table in one action

const logger = require("../utils/logger");
const { scanText, getHighestSeverity } = require("./detector");
const alertStore = require("./alertStore");

const UNUSED_DAYS = parseInt(process.env.UNUSED_DAYS_THRESHOLD || "90");

/**
 * Run all detection rules against every accessible Coda doc.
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

        const daysSince = Math.floor(
            (Date.now() - new Date(lastActivity)) / (1000 * 60 * 60 * 24)
        );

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
//
// Strategy: scan every row × column pair, group findings by TABLE (not by column).
// Each table gets ONE alert whose meta.sensitiveColumns[] lists every sensitive
// column with its affected rows. The remediator then masks ALL columns at once.
//
async function checkSensitiveTables(doc, codaClient) {
    try {
        const tables = await codaClient.listTables(doc.id);

        for (const table of tables) {
            // Fetch columns and rows in parallel
            const [columns, rows] = await Promise.all([
                codaClient.listColumns(doc.id, table.id),
                codaClient.listRows(doc.id, table.id),
            ]);

            // Map: columnId → { columnId, columnName, affectedRows[], allFindings[] }
            const sensitiveColumns = {};

            for (const row of rows) {
                for (const column of columns) {
                    const cellValue = row.values?.[column.id];
                    if (cellValue === null || cellValue === undefined || cellValue === "") continue;

                    const cellText = Array.isArray(cellValue)
                        ? cellValue.join(" ")
                        : String(cellValue);

                    const findings = scanText(cellText);
                    if (findings.length === 0) continue;

                    // Init bucket for this column if first hit
                    if (!sensitiveColumns[column.id]) {
                        sensitiveColumns[column.id] = {
                            columnId: column.id,
                            columnName: column.name,
                            affectedRows: [],
                            allFindings: [],
                        };
                    }

                    sensitiveColumns[column.id].affectedRows.push({
                        rowId: row.id,
                        rowName: row.name || row.id,
                        value: cellText, // original value stored for masking preview
                    });
                    sensitiveColumns[column.id].allFindings.push(...findings);
                }
            }

            const sensitiveColumnList = Object.values(sensitiveColumns);
            if (sensitiveColumnList.length === 0) continue;

            // Deduplicate pattern labels across ALL columns for description
            const allFindings = sensitiveColumnList.flatMap((c) => c.allFindings);
            const patternLabels = [...new Set(allFindings.map((f) => f.label))];
            const totalAffectedRows = new Set(
                sensitiveColumnList.flatMap((c) => c.affectedRows.map((r) => r.rowId))
            ).size;
            const columnNames = sensitiveColumnList.map((c) => c.columnName).join('", "');

            // ONE alert per table — meta.sensitiveColumns has everything the remediator needs
            alertStore.upsertAlert({
                type: "sensitive_table",
                severity: getHighestSeverity(allFindings),
                docId: doc.id,
                docName: doc.name,
                resourceId: table.id,
                resourceName: table.name,
                title: `Sensitive data in table "${table.name}"`,
                description: `Found ${totalAffectedRows} row(s) with ${patternLabels.join(", ")} in column(s) "${columnNames}" in document "${doc.name}".`,
                meta: {
                    tableId: table.id,
                    tableName: table.name,
                    // Array of ALL sensitive columns — remediator loops through ALL of them
                    sensitiveColumns: sensitiveColumnList.map((c) => ({
                        columnId: c.columnId,
                        columnName: c.columnName,
                        affectedRows: c.affectedRows,
                        patterns: [...new Set(c.allFindings.map((f) => f.label))],
                    })),
                    // Flat list for UI display
                    patternsSummary: patternLabels,
                    totalAffectedRows,
                },
            });

            logger.info(
                `Alert: sensitive table "${table.name}" in "${doc.name}" — ` +
                `${sensitiveColumnList.length} column(s), ${totalAffectedRows} row(s), patterns: ${patternLabels.join(", ")}`
            );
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