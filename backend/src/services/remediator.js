/**
 * src/services/remediator.js
 *
 * Called by the route:
 *   const { remediate } = require("../services/remediator");
 *   await remediate(alertId, action, codaClient, "user");
 */

const logger = require("../utils/logger");
const alertStore = require("./alertStore");

// ─── Main exported function ───────────────────────────────────────────────────
/**
 * Execute a remediation action on an alert.
 *
 * @param {string}     alertId     - Alert ID from alertStore
 * @param {string}     action      - "encrypt_column" | "delete_rows" | "delete_table" |
 *                                   "delete_doc" | "unpublish_doc" | "remove_external"
 * @param {CodaClient} codaClient  - Authenticated Coda API client
 * @param {string}     performedBy - Who triggered the action (e.g. "user")
 * @returns {Promise<{ success: boolean, alert: object }>}
 */
async function remediate(alertId, action, codaClient, performedBy = "user") {
    const alert = alertStore.getAlert(alertId);
    if (!alert) throw new Error(`Alert ${alertId} not found`);

    logger.info(`Remediating alert=${alertId} action=${action} by=${performedBy}`);

    switch (action) {
        case "encrypt_column":
            await handleEncrypt(codaClient, alert);
            break;
        case "delete_rows":
            await handleDeleteRows(codaClient, alert);
            break;
        case "delete_table":
            await handleDeleteTable(codaClient, alert);
            break;
        case "delete_doc":
            await handleDeleteDoc(codaClient, alert);
            break;
        case "unpublish_doc":
            await handleUnpublishDoc(codaClient, alert);
            break;
        case "remove_external":
            await handleRemoveExternal(codaClient, alert);
            break;
        default:
            throw new Error(`Unknown action: ${action}`);
    }

    // Mark alert as resolved
    const updated = alertStore.updateAlert(alertId, {
        status: "resolved",
        resolvedAt: new Date().toISOString(),
    });

    // Write to audit log
    alertStore.addAuditLog({
        alertId,
        action,
        performedBy,
        result: "success",
        docId: alert.docId,
        docName: alert.documentName || alert.documentId,
        alertType: alert.type,
    });

    return { success: true, alert: updated };
}

// ─── ENCRYPT COLUMN ───────────────────────────────────────────────────────────
/**
 * Replaces every sensitive cell with "###".
 *
 * Works for ALL column types: email, password, credit card, phone,
 * SSN, IP address, AWS key, API key, bank account, DOB, etc.
 *
 * The Name column is NEVER in affectedRows — the scanner only flags
 * columns that matched a sensitive pattern, so Name is naturally excluded.
 *
 * Supports both alert shapes:
 *   Single column:  alert.meta = { docId, tableId, columnId, columnName, affectedRows }
 *   Multi column:   alert.meta = { docId, tableId, columns: [{ columnId, columnName, affectedRows }] }
 */
/** Pick the correct mask value for a Coda column type.
 *  Coda email columns reject "###" (not a valid email) — use "###@###.###" instead.
 */
function maskValueForType(columnType) {
    switch ((columnType || "").toLowerCase()) {
        case "email": return "###@###.###";
        default: return "###";
    }
}

function isAlreadyMasked(value) {
    const v = String(value ?? "").trim();
    return v === "###" || v === "###@###.###";
}

/**
 * Encrypt a single table's sensitive columns.
 * Re-fetches ALL current rows from Coda instead of relying on the scan
 * snapshot — guarantees every row is encrypted even if the snapshot was stale
 * or incomplete (missed rows, rows added after the scan, format issues, etc.).
 */
async function encryptTable(codaClient, docId, tableId, tableName, sensitiveColumns) {
    if (!sensitiveColumns || sensitiveColumns.length === 0) return;

    // Re-fetch all current rows from Coda right now
    let liveRows;
    try {
        liveRows = await codaClient.listRows(docId, tableId);
    } catch (err) {
        logger.error(`Failed to fetch rows for table ${tableName}: ${err.message}`);
        return;
    }

    for (const { columnId, columnName, columnType } of sensitiveColumns) {
        const maskValue = maskValueForType(columnType);
        logger.debug(`Encrypting column "${columnName}" in table "${tableName}" with "${maskValue}"`);

        let successCount = 0;
        let skippedCount = 0;

        for (const row of liveRows) {
            // Read the current live value from Coda
            const cellValue = row.values?.[columnId];
            if (cellValue === null || cellValue === undefined || cellValue === "") {
                skippedCount++;
                continue;
            }

            const cellText = Array.isArray(cellValue) ? cellValue.join(" ") : String(cellValue);
            if (cellText.trim() === "") { skippedCount++; continue; }

            // Skip if already masked with any known mask pattern
            if (isAlreadyMasked(cellText)) { skippedCount++; continue; }

            try {
                await codaClient.updateCell(docId, tableId, row.id, columnId, maskValue);
                successCount++;
            } catch (err) {
                logger.warn(`Failed to encrypt row ${row.id} in "${columnName}": ${err.message}`);
            }
        }

        logger.info(
            `Encrypted ${successCount}/${liveRows.length - skippedCount} rows` +
            ` in "${columnName}" (table: "${tableName}") with "${maskValue}"`
        );
    }
}

async function handleEncrypt(codaClient, alert) {
    const meta = alert.meta || {};
    const docId = meta.docId || alert.docId;

    if (!docId) throw new Error("Alert metadata is missing docId.");

    // ── Multi-table format: meta.tables = [{ tableId, tableName, sensitiveColumns }] ──
    if (Array.isArray(meta.tables) && meta.tables.length) {
        for (const table of meta.tables) {
            const { tableId, tableName, sensitiveColumns = [] } = table;
            if (!tableId) { logger.warn("Skipping table entry with no tableId"); continue; }
            await encryptTable(codaClient, docId, tableId, tableName, sensitiveColumns);
        }
        return;
    }

    // ── Single-table format fallback: meta.tableId + meta.sensitiveColumns ──
    const tableId = meta.tableId;
    if (!tableId) throw new Error("Alert metadata is missing docId or tableId.");

    const columns = buildColumnList(meta);
    if (!columns.length) throw new Error("No sensitive column information found in alert metadata.");

    await encryptTable(codaClient, docId, tableId, meta.tableName || tableId, columns);
}

// ─── DELETE SENSITIVE ROWS ────────────────────────────────────────────────────
async function handleDeleteRows(codaClient, alert) {
    const meta = alert.meta || {};
    const docId = meta.docId || alert.docId;

    // Multi-table format: meta.tables = [{ tableId, sensitiveColumns }]
    if (Array.isArray(meta.tables) && meta.tables.length) {
        let total = 0;
        for (const table of meta.tables) {
            const rowIds = deduplicateRowIds({ sensitiveColumns: table.sensitiveColumns });
            for (const rowId of rowIds) {
                try {
                    await codaClient.deleteRow(docId, table.tableId, rowId);
                    total++;
                } catch (err) {
                    logger.warn(`Failed to delete row ${rowId} from table ${table.tableId}: ${err.message}`);
                }
            }
        }
        logger.info(`Deleted ${total} row(s) across ${meta.tables.length} table(s)`);
        return;
    }

    // Single-table fallback
    const tableId = meta.tableId;
    const rowIds = deduplicateRowIds(meta);
    let count = 0;
    for (const rowId of rowIds) {
        try {
            await codaClient.deleteRow(docId, tableId, rowId);
            count++;
        } catch (err) {
            logger.warn(`Failed to delete row ${rowId}: ${err.message}`);
        }
    }
    logger.info(`Deleted ${count} row(s) from table ${tableId}`);
}

// ─── DELETE TABLE ─────────────────────────────────────────────────────────────
async function handleDeleteTable(codaClient, alert) {
    const meta = alert.meta || {};
    const docId = meta.docId || alert.docId;

    // Multi-table format
    if (Array.isArray(meta.tables) && meta.tables.length) {
        for (const table of meta.tables) {
            try {
                await codaClient.deleteTable(docId, table.tableId);
                logger.info(`Deleted table ${table.tableId} (${table.tableName}) from doc ${docId}`);
            } catch (err) {
                logger.warn(`Failed to delete table ${table.tableId}: ${err.message}`);
            }
        }
        return;
    }

    // Single-table fallback
    await codaClient.deleteTable(docId, meta.tableId);
    logger.info(`Deleted table ${meta.tableId} from doc ${docId}`);
}

// ─── DELETE DOC ───────────────────────────────────────────────────────────────
async function handleDeleteDoc(codaClient, alert) {
    const docId = alert.meta?.docId || alert.docId;
    await codaClient.deleteDoc(docId);
    logger.info(`Deleted doc ${docId}`);
}

// ─── UNPUBLISH DOC ────────────────────────────────────────────────────────────
async function handleUnpublishDoc(codaClient, alert) {
    const docId = alert.meta?.docId || alert.docId;
    await codaClient.unpublishDoc(docId);
    logger.info(`Unpublished doc ${docId}`);
}

// ─── REMOVE EXTERNAL USERS ────────────────────────────────────────────────────
async function handleRemoveExternal(codaClient, alert) {
    const docId = alert.meta?.docId || alert.docId;
    const permissions = await codaClient.listPermissions(docId);

    // Set ORG_DOMAIN=company.in in .env to only remove truly external users.
    // If not set, all named-email permissions are removed.
    const orgDomain = process.env.ORG_DOMAIN || null;
    const external = permissions.filter((p) => {
        const email = p.principal?.email || "";
        if (!orgDomain) return p.principal?.type === "email";
        return email && !email.endsWith(`@${orgDomain}`);
    });

    let count = 0;
    for (const perm of external) {
        try {
            await codaClient.deletePermission(docId, perm.id);
            count++;
        } catch (err) {
            logger.warn(`Failed to remove permission ${perm.id}: ${err.message}`);
        }
    }
    logger.info(`Removed ${count} external permission(s) from doc ${docId}`);
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Normalise alert.meta into [{ columnId, columnName, affectedRows }]
 * regardless of which key the scanner used to store columns.
 *
 * The scanner (scanner.js) stores:  meta.sensitiveColumns  ← actual key
 * Old shape used:                   meta.columns
 * Single-column shape:              meta.columnId + meta.affectedRows
 */
function buildColumnList(meta) {
    if (!meta) return [];

    // Scanner stores columns under meta.sensitiveColumns
    if (Array.isArray(meta.sensitiveColumns) && meta.sensitiveColumns.length) {
        return meta.sensitiveColumns.filter((c) => c.columnId && Array.isArray(c.affectedRows));
    }

    // Fallback: meta.columns (older shape)
    if (Array.isArray(meta.columns) && meta.columns.length) {
        return meta.columns.filter((c) => c.columnId && Array.isArray(c.affectedRows));
    }

    // Single-column shape
    if (meta.columnId && Array.isArray(meta.affectedRows)) {
        return [{
            columnId: meta.columnId,
            columnName: meta.columnName || meta.columnId,
            affectedRows: meta.affectedRows,
        }];
    }

    return [];
}

/**
 * Deduplicate rowIds across all columns in an alert.
 * Handles all meta shapes the scanner produces.
 */
function deduplicateRowIds(meta) {
    const ids = new Set();
    // Scanner shape: meta.sensitiveColumns
    if (Array.isArray(meta?.sensitiveColumns)) {
        for (const col of meta.sensitiveColumns) {
            for (const row of col.affectedRows || []) ids.add(row.rowId);
        }
    }
    // Fallback: meta.columns
    if (Array.isArray(meta?.columns)) {
        for (const col of meta.columns) {
            for (const row of col.affectedRows || []) ids.add(row.rowId);
        }
    }
    // Single-column shape
    for (const row of meta?.affectedRows || []) ids.add(row.rowId);
    return [...ids];
}

module.exports = { remediate };