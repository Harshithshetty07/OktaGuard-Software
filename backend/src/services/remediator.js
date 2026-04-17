// src/services/remediator.js
// Handles all remediation actions for each alert type.
// mask_column / encrypt_column: replaces sensitive cell values with ## based on value length.
// For email-typed columns, uses a masked-but-valid email so Coda accepts it.

const logger = require("../utils/logger");
const alertStore = require("./alertStore");

/**
 * Execute a remediation action for a given alert.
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
            // "encrypt_column" is the legacy action id from the frontend — treat as mask
            case "encrypt_column":
            case "mask_column":
                result = await remediateMaskColumn(alert, codaClient);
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

// ─── Mask sensitive column values ─────────────────────────────────────────────
// Replaces each sensitive cell with # characters based on value length.
// Email columns: keeps valid email format so Coda's typed column accepts the write.
// All other columns (text, number, etc.): replaces with # * length.
async function remediateMaskColumn(alert, codaClient) {
    const tableId = alert.meta?.tableId || alert.resourceId;
    const columnId = alert.meta?.columnId;
    const columnName = alert.meta?.columnName || "";
    const affectedRows = alert.meta?.affectedRows || [];

    if (!tableId) throw new Error("tableId missing from alert metadata");
    if (!columnId) throw new Error(`columnId missing for column "${columnName}"`);
    if (affectedRows.length === 0) return { message: "No rows to mask" };

    const isEmailColumn = columnName.toLowerCase().includes("email");

    logger.info(
        `Masking ${affectedRows.length} row(s) in column "${columnName}" ` +
        `(id: ${columnId}, table: ${tableId}, isEmail: ${isEmailColumn})`
    );

    const masked = [];
    const failed = [];

    for (const row of affectedRows) {
        try {
            const originalValue = String(row.value ?? "");

            // Skip already-masked values to avoid double-masking
            if (isAlreadyMasked(originalValue)) {
                logger.debug(`Row ${row.rowId} already masked — skipping`);
                masked.push(row.rowId);
                continue;
            }

            const maskedValue = buildMaskedValue(originalValue, isEmailColumn);

            logger.debug(
                `Masking row ${row.rowId}: "${originalValue.substring(0, 20)}" → "${maskedValue}"`
            );

            await codaClient.updateCell(
                alert.docId,
                tableId,
                row.rowId,
                columnId,
                maskedValue
            );

            masked.push(row.rowId);
            logger.info(`✓ Masked row ${row.rowId} in "${columnName}" → "${maskedValue}"`);
        } catch (err) {
            failed.push(row.rowId);
            logger.error(`✗ Failed masking row ${row.rowId} in "${columnName}": ${err.message}`);
        }
    }

    return {
        message:
            `Masked ${masked.length} cell(s) in column "${columnName}"` +
            `${failed.length ? `. Failed: ${failed.length}` : ""}`,
    };
}

/**
 * Build a masked replacement Coda will accept for the column type.
 *
 * Email column:  "rocky@gmail.com"  →  "r####@#####l.com"   (valid email shape)
 * Other column:  "5,456,465"        →  "#########"           (# per character)
 */
function buildMaskedValue(original, isEmailColumn) {
    if (!original || original.length === 0) return "##";

    if (isEmailColumn) {
        return buildMaskedEmail(original);
    }

    // Replace every character with # so length is preserved visually
    return "#".repeat(Math.max(2, original.length));
}

/**
 * Mask an email keeping valid format for Coda's email typed column.
 *
 * "rocky@gmail.com"  →  "r####@#####l.com"
 * "raj@gmail.com"    →  "r##@#####l.com"
 *
 * If value isn't shaped like an email, fall back to generic masked email.
 */
function buildMaskedEmail(original) {
    const atIndex = original.indexOf("@");
    if (atIndex < 1) {
        // Not a real email — build a valid-format placeholder of same total length
        const totalLen = Math.max(4, original.length);
        const localLen = Math.floor(totalLen / 2);
        return "#".repeat(localLen) + "@masked.invalid";
    }

    const localPart = original.slice(0, atIndex);   // before @
    const domainPart = original.slice(atIndex + 1); // after @

    // Local: keep first char, mask rest with #
    const maskedLocal =
        localPart.length <= 1
            ? "#"
            : localPart[0] + "#".repeat(localPart.length - 1);

    // Domain: keep last char before TLD + the TLD, mask rest
    const dotIndex = domainPart.lastIndexOf(".");
    let maskedDomain;
    if (dotIndex > 0) {
        const domainName = domainPart.slice(0, dotIndex); // e.g. "gmail"
        const tld = domainPart.slice(dotIndex);           // e.g. ".com"
        maskedDomain =
            domainName.length <= 1
                ? "#" + tld
                : "#".repeat(domainName.length - 1) + domainName.slice(-1) + tld;
    } else {
        // No dot in domain — mask everything and add .invalid so it's still valid
        maskedDomain = "#".repeat(Math.max(2, domainPart.length)) + ".invalid";
    }

    return `${maskedLocal}@${maskedDomain}`;
}

/**
 * Returns true if the value has already been masked by a previous remediation run.
 */
function isAlreadyMasked(value) {
    if (typeof value !== "string") return false;
    // Pure hash string (non-email columns)
    if (/^#+$/.test(value)) return true;
    // Masked email (local part is all hashes)
    if (/^#+@/.test(value)) return true;
    return false;
}

module.exports = { remediate };