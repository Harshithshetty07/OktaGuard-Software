// src/services/scanner.js
//
// Alert strategy:
//   • ONE alert per DOCUMENT for table sensitive data
//     (all tables + all sensitive columns inside that doc are bundled together)
//   • Page alerts are ONLY created for docs that have NO table alerts
//     (prevents duplicate alerts — Coda page exports include table content)
//   • Public / unused / external-sharing alerts remain one per doc as before

const logger = require("../utils/logger");
const { scanText, getHighestSeverity } = require("./detector");
const alertStore = require("./alertStore");

const UNUSED_DAYS = parseInt(process.env.UNUSED_DAYS_THRESHOLD || "90");

// ─── Column-name sensitivity map ──────────────────────────────────────────────
const SENSITIVE_COLUMN_KEYWORDS = [
    { keywords: ["password", "passwd", "pwd", "pass", "secret", "passphrase"], label: "Password / Secret", severity: "critical" },
    { keywords: ["credit card", "creditcard", "card number", "cardnumber", "cc number"], label: "Credit Card Number", severity: "critical" },
    { keywords: ["ssn", "social security", "national id", "tax id"], label: "Social Security Number", severity: "critical" },
    { keywords: ["api key", "api_key", "apikey", "api token", "access token", "auth token"], label: "API Key / Token", severity: "critical" },
    { keywords: ["bank account", "account number", "iban", "routing number"], label: "Bank Account / IBAN", severity: "critical" },
    { keywords: ["private key", "rsa key", "ssh key"], label: "Private Key", severity: "critical" },
    { keywords: ["aws key", "aws secret", "access key id"], label: "AWS Access Key", severity: "critical" },
    { keywords: ["email", "e-mail", "mail"], label: "Email Address", severity: "medium" },
    { keywords: ["phone", "mobile", "cell", "telephone"], label: "Phone Number", severity: "medium" },
    { keywords: ["date of birth", "dob", "birthday", "birth date"], label: "Date of Birth", severity: "medium" },
    { keywords: ["ip address", "ip_address", "ipaddress"], label: "IP Address", severity: "low" },
];

function getColumnNameSensitivity(columnName) {
    const lower = columnName.toLowerCase().trim();
    for (const entry of SENSITIVE_COLUMN_KEYWORDS) {
        if (entry.keywords.some((kw) => lower.includes(kw))) {
            return { label: entry.label, severity: entry.severity };
        }
    }
    return null;
}

// ─── Main scan entry point ────────────────────────────────────────────────────
async function runFullScan(codaClient) {
    logger.info("=== Starting full security scan ===");
    alertStore.setScanStatus("running");
    alertStore.clearOpenAlerts();

    try {
        const docs = await codaClient.listDocs();
        logger.info(`Found ${docs.length} documents to scan`);

        // Track which docs already have a table alert so we don't double-alert via pages
        const docsWithTableAlerts = new Set();

        for (const doc of docs) {
            logger.debug(`Scanning doc: ${doc.name} (${doc.id})`);

            // Run independent checks in parallel
            await Promise.all([
                checkUnusedDoc(doc),
                checkPublicDoc(doc, codaClient),
            ]);

            // Table scan first — creates ONE alert per doc if any table has sensitive data
            const hadTableAlert = await checkSensitiveTables(doc, codaClient);
            if (hadTableAlert) docsWithTableAlerts.add(doc.id);

            // Page scan only if this doc has NO table alert (avoids duplicates)
            if (!docsWithTableAlerts.has(doc.id)) {
                await checkSensitivePages(doc, codaClient);
            }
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
        const daysSince = Math.floor((Date.now() - new Date(lastActivity)) / 86400000);
        if (daysSince >= UNUSED_DAYS) {
            alertStore.upsertAlert({
                type: "unused_doc",
                severity: daysSince > 180 ? "medium" : "low",
                docId: doc.id,
                docName: doc.name,
                documentName: doc.name,
                resourceId: doc.id,
                resourceName: doc.name,
                title: `Unused document: "${doc.name}"`,
                description: `Not modified in ${daysSince} days (threshold: ${UNUSED_DAYS} days).`,
                meta: { docId: doc.id, daysSince, lastActivity, threshold: UNUSED_DAYS },
            });
        }
    } catch (err) {
        logger.error(`checkUnusedDoc failed for ${doc.id}: ${err.message}`);
    }
}

// ─── Rule 2: Public / Externally Shared Documents ─────────────────────────────
async function checkPublicDoc(doc, codaClient) {
    try {
        if (doc.isPublished || doc.publishedAt) {
            alertStore.upsertAlert({
                type: "public_doc",
                severity: "critical",
                docId: doc.id,
                docName: doc.name,
                documentName: doc.name,
                resourceId: doc.id,
                resourceName: doc.name,
                title: `Published document: "${doc.name}"`,
                description: `Publicly published and accessible without authentication.`,
                meta: { docId: doc.id, publishedAt: doc.publishedAt, isPublished: true },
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
                documentName: doc.name,
                resourceId: `${doc.id}_external`,
                resourceName: doc.name,
                title: `External sharing: "${doc.name}"`,
                description: `Shared with ${externalPerms.length} external user(s): ${externalPerms.slice(0, 3).map((p) => p.principal?.email).join(", ")}`,
                meta: {
                    docId: doc.id,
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
// Scans ALL tables in a document and creates a SINGLE alert for the whole doc.
// This avoids multiple alerts per doc when the doc has several tables.
//
// Returns true if an alert was created, false otherwise.
//
async function checkSensitiveTables(doc, codaClient) {
    try {
        const tables = await codaClient.listTables(doc.id);

        // Aggregate sensitive columns across ALL tables in this doc
        // Structure: tableId → { tableName, sensitiveColumns: { colId → colData } }
        const sensitiveByTable = {};

        for (const table of tables) {
            const [columns, rows] = await Promise.all([
                codaClient.listColumns(doc.id, table.id),
                codaClient.listRows(doc.id, table.id),
            ]);

            // Pre-compute column-level sensitivity
            const columnMeta = {};
            for (const col of columns) {
                columnMeta[col.id] = {
                    name: col.name,
                    type: col.format?.type || "text",
                    nameSensitivity: getColumnNameSensitivity(col.name),
                };
            }

            // Accumulate per-column findings for this table
            const sensitiveColumns = {};

            for (const row of rows) {
                for (const col of columns) {
                    const cellValue = row.values?.[col.id];
                    if (cellValue === null || cellValue === undefined || cellValue === "") continue;

                    const cellText = Array.isArray(cellValue) ? cellValue.join(" ") : String(cellValue);
                    if (cellText.trim() === "") continue;

                    const { nameSensitivity, type } = columnMeta[col.id];
                    const valueFindings = scanText(cellText);

                    if (!nameSensitivity && valueFindings.length === 0) continue;

                    if (!sensitiveColumns[col.id]) {
                        sensitiveColumns[col.id] = {
                            columnId: col.id,
                            columnName: col.name,
                            columnType: type,
                            affectedRows: [],
                            allFindings: [],
                        };
                    }

                    sensitiveColumns[col.id].affectedRows.push({
                        rowId: row.id,
                        rowName: row.name || row.id,
                        value: cellText,
                    });

                    if (nameSensitivity) {
                        sensitiveColumns[col.id].allFindings.push({
                            patternId: "column_name",
                            label: nameSensitivity.label,
                            severity: nameSensitivity.severity,
                            count: 1,
                        });
                    }
                    sensitiveColumns[col.id].allFindings.push(...valueFindings);
                }
            }

            const colList = Object.values(sensitiveColumns);
            if (colList.length > 0) {
                sensitiveByTable[table.id] = {
                    tableId: table.id,
                    tableName: table.name,
                    sensitiveColumns: colList,
                };
            }
        }

        // No sensitive data found in any table in this doc
        const tableList = Object.values(sensitiveByTable);
        if (tableList.length === 0) return false;

        // ── Build ONE unified alert for the whole document ──────────────────
        // Flatten all columns from all tables
        const allSensitiveCols = tableList.flatMap((t) => t.sensitiveColumns);
        const allFindings = allSensitiveCols.flatMap((c) => c.allFindings);
        const patternLabels = [...new Set(allFindings.map((f) => f.label))];
        const totalAffectedRows = new Set(
            allSensitiveCols.flatMap((c) => c.affectedRows.map((r) => r.rowId))
        ).size;
        const columnNames = [...new Set(allSensitiveCols.map((c) => c.columnName))].join('", "');
        const tableNames = tableList.map((t) => t.tableName).join(", ");

        alertStore.upsertAlert({
            type: "sensitive_table",
            severity: getHighestSeverity(allFindings),
            docId: doc.id,
            docName: doc.name,
            documentName: doc.name,
            // resourceId keyed on doc (not table) so there's only ONE alert per doc
            resourceId: `${doc.id}_tables`,
            resourceName: tableNames,
            title: `Sensitive data in "${doc.name}"`,
            description: `Found ${totalAffectedRows} row(s) with ${patternLabels.join(", ")} in column(s) "${columnNames}".`,
            meta: {
                docId: doc.id,
                // Pass ALL tables with their columns — remediator will loop through all
                tables: tableList.map((t) => ({
                    tableId: t.tableId,
                    tableName: t.tableName,
                    sensitiveColumns: t.sensitiveColumns.map((c) => ({
                        columnId: c.columnId,
                        columnName: c.columnName,
                        columnType: c.columnType,
                        affectedRows: c.affectedRows,
                        patterns: [...new Set(c.allFindings.map((f) => f.label))],
                    })),
                })),
                // Flat list of all sensitive columns (used by remediator's buildColumnList)
                sensitiveColumns: allSensitiveCols.map((c) => ({
                    columnId: c.columnId,
                    columnName: c.columnName,
                    columnType: c.columnType,
                    affectedRows: c.affectedRows,
                    patterns: [...new Set(c.allFindings.map((f) => f.label))],
                })),
                patternsSummary: patternLabels,
                totalAffectedRows,
                tableNames,
            },
        });

        logger.info(
            `Alert: sensitive tables in "${doc.name}" — ` +
            `${allSensitiveCols.length} col(s) across ${tableList.length} table(s), ` +
            `${totalAffectedRows} row(s), patterns: ${patternLabels.join(", ")}`
        );

        return true; // signal that this doc has table alerts
    } catch (err) {
        logger.warn(`checkSensitiveTables failed for ${doc.id}: ${err.message}`);
        return false;
    }
}

// ─── Rule 4: Sensitive Content in Pages ───────────────────────────────────────
// Only runs for docs that have NO table alerts (avoids duplicating table data).
async function checkSensitivePages(doc, codaClient) {
    try {
        const pages = await codaClient.listPages(doc.id);
        for (const page of pages) {
            const content = await codaClient.exportPage(doc.id, page.id);
            if (!content) continue;

            const findings = scanText(content);
            if (findings.length > 0) {
                const patternLabels = [...new Set(findings.map((f) => f.label))];
                alertStore.upsertAlert({
                    type: "sensitive_page",
                    severity: getHighestSeverity(findings),
                    docId: doc.id,
                    docName: doc.name,
                    documentName: doc.name,
                    resourceId: page.id,
                    resourceName: page.name,
                    title: `Sensitive content on page "${page.name}"`,
                    description: `Found ${patternLabels.join(", ")} pattern(s) on this page.`,
                    meta: {
                        docId: doc.id,
                        pageId: page.id,
                        pageName: page.name,
                        findings,
                        patternsSummary: patternLabels,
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