const logger = require("../utils/logger");
const alertStore = require("./alertStore");
const { encryptValue, isEncrypted } = require("./encryptionService");

/**
 * Execute a remediation action for a given alert
 */
async function remediate(alertId, action, codaClient, performedBy = "user") {
    const alert = alertStore.getAlert(alertId);
    if (!alert) throw new Error(`Alert ${alertId} not found`);
    if (alert.status !== "open") throw new Error(`Alert ${alertId} is already ${alert.status}`);

    logger.info(`Remediating alert ${alertId} with action "${action}" by ${performedBy}`);

    try {
        let result;
        switch (action) {
            case "delete_doc":
                result = await remediateDeleteDoc(alert, codaClient);
                break;
            case "unpublish_doc":
                result = await remediateUnpublishDoc(alert, codaClient);
                break;
            case "remove_external":
                result = await remediateRemoveExternal(alert, codaClient);
                break;
            case "delete_table":
                result = await remediateDeleteTable(alert, codaClient);
                break;
            case "delete_rows":
                result = await remediateDeleteRows(alert, codaClient);
                break;
            case "encrypt_column":
                result = await remediateEncryptColumn(alert, codaClient);
                break;
            case "dismiss":
                result = { message: "Alert dismissed without action" };
                break;
            default:
                throw new Error(`Unknown action: ${action}`);
        }

        alertStore.updateAlert(alertId, { status: "resolved", resolvedAction: action });

        alertStore.addAuditLog({
            alertId,
            action,
            performedBy,
            result: result?.message || "Success",
            docId: alert.docId,
            docName: alert.docName,
            alertType: alert.type,
        });

        logger.info(`Remediation complete: ${action} for alert ${alertId}`);
        return { success: true, message: result?.message || "Remediation complete", result };
    } catch (err) {
        logger.error(`Remediation failed for ${alertId}: ${err.message}`);
        alertStore.addAuditLog({
            alertId,
            action,
            performedBy,
            result: `FAILED: ${err.message}`,
            docId: alert.docId,
            docName: alert.docName,
            alertType: alert.type,
            error: true,
        });
        throw err;
    }
}

async function remediateDeleteDoc(alert, codaClient) {
    await codaClient.deleteDoc(alert.docId);
    return { message: `Document "${alert.docName}" deleted successfully` };
}

async function remediateUnpublishDoc(alert, codaClient) {
    await codaClient.unpublishDoc(alert.docId);
    return { message: `Document "${alert.docName}" unpublished successfully` };
}

async function remediateRemoveExternal(alert, codaClient) {
    const externalUsers = alert.meta?.externalUsers || [];
    if (externalUsers.length === 0) return { message: "No external users to remove" };

    const removed = [];
    const failed = [];
    for (const user of externalUsers) {
        try {
            await codaClient.deletePermission(alert.docId, user.permissionId);
            removed.push(user.email);
        } catch (err) {
            failed.push(user.email);
            logger.warn(`Could not remove ${user.email}: ${err.message}`);
        }
    }
    return {
        message: `Removed ${removed.length} external user(s)${failed.length ? `. Failed: ${failed.join(", ")}` : ""}`,
    };
}

async function remediateDeleteTable(alert, codaClient) {
    const tableId = alert.meta?.tableId || alert.resourceId;
    await codaClient.deleteTable(alert.docId, tableId);
    return { message: `Table "${alert.resourceName}" deleted successfully` };
}

async function remediateDeleteRows(alert, codaClient) {
    const tableId = alert.meta?.tableId || alert.resourceId;
    const affectedRows = alert.meta?.affectedRows || [];
    if (affectedRows.length === 0) return { message: "No rows to delete" };

    const deleted = [];
    const failed = [];
    for (const row of affectedRows) {
        try {
            await codaClient.deleteRow(alert.docId, tableId, row.rowId);
            deleted.push(row.rowId);
        } catch (err) {
            failed.push(row.rowId);
            logger.warn(`Could not delete row ${row.rowId}: ${err.message}`);
        }
    }
    return {
        message: `Deleted ${deleted.length} row(s)${failed.length ? `. Failed: ${failed.length}` : ""}`,
    };
}

// Columns in Coda are typed. Email columns reject arbitrary strings.
// Determine a safe masked value Coda will accept for each column type.
function getMaskedValue(columnName) {
    const col = columnName.toLowerCase();
    if (col.includes("email")) {
        // Coda email columns validate format — use a clearly fake but valid-format placeholder
        return "redacted@redacted.com";
    }
    // For all other column types (text, number, etc.) ### is safe
    return "###";
}

async function remediateEncryptColumn(alert, codaClient) {
    const tableId = alert.meta?.tableId || alert.resourceId;
    const columnId = alert.meta?.columnId;
    const columnName = alert.meta?.columnName || "";
    const affectedRows = alert.meta?.affectedRows || [];

    if (!tableId) throw new Error("Table ID not found in alert metadata");
    if (!columnId) throw new Error(`Cannot encrypt: columnId missing from alert metadata for column "${columnName}"`);
    if (affectedRows.length === 0) return { message: "No rows to encrypt" };

    const masked = [];
    const failed = [];

    // What value to write into Coda for this column type
    const codaDisplayValue = getMaskedValue(columnName);

    logger.info(
        `Masking column "${columnName}" (id: ${columnId}) in table ${tableId} ` +
        `with "${codaDisplayValue}" for ${affectedRows.length} row(s)`
    );

    for (const row of affectedRows) {
        try {
            const originalValue = String(row.value ?? "");

            // Skip rows already masked or encrypted
            if (originalValue === "###" || originalValue === "redacted@redacted.com" || isEncrypted(originalValue)) {
                logger.debug(`Row ${row.rowId} already masked — skipping`);
                masked.push(row.rowId);
                continue;
            }

            // FIX: Encrypt the original value and store it ONLY in the audit log.
            // Do NOT write the AES ciphertext to Coda — Coda typed columns (email, etc.)
            // will reject it and the cell will silently stay unchanged.
            const encryptedForAudit = encryptValue(originalValue);

            alertStore.addAuditLog({
                alertId: alert.id,
                action: "encrypt_column_value",
                docId: alert.docId,
                tableId,
                columnId,
                columnName,
                rowId: row.rowId,
                encryptedValue: encryptedForAudit, // recoverable if needed
                note: "Original value encrypted and stored here. Coda cell replaced with masked placeholder.",
            });

            // Write the masked placeholder to Coda
            await codaClient.updateCell(
                alert.docId,
                tableId,
                row.rowId,
                columnId,
                codaDisplayValue
            );

            masked.push(row.rowId);
            logger.info(`✓ Masked row ${row.rowId} in column "${columnName}" → "${codaDisplayValue}"`);
        } catch (err) {
            failed.push(row.rowId);
            logger.error(`✗ Failed to mask row ${row.rowId} in column "${columnName}": ${err.message}`);
        }
    }

    const message =
        `Masked ${masked.length} cell(s) in column "${columnName}" ` +
        `(encrypted originals saved to audit log)` +
        `${failed.length ? `. Failed: ${failed.length}` : ""}`;

    logger.info(message);
    return { message };
}

module.exports = { remediate };