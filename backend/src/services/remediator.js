// src/services/remediator.js

const logger = require("../utils/logger");
const alertStore = require("./alertStore");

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
            case "mask_column":
                result = await remediateMaskAllColumns(alert, codaClient);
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
        message: `Removed ${removed.length} external user(s)${failed.length ? `. Failed: ${failed.join(", ")}` : ""
            }`,
    };
}

async function remediateDeleteTable(alert, codaClient) {
    const tableId = alert.meta?.tableId || alert.resourceId;
    await codaClient.deleteTable(alert.docId, tableId);
    return { message: `Table "${alert.resourceName}" deleted successfully` };
}

async function remediateDeleteRows(alert, codaClient) {
    const tableId = alert.meta?.tableId || alert.resourceId;
    const sensitiveColumns = buildColumnList(alert);
    const allRowIds = [
        ...new Set(
            sensitiveColumns.flatMap((col) => col.affectedRows.map((r) => r.rowId))
        ),
    ];
    if (allRowIds.length === 0) return { message: "No rows to delete" };
    const deleted = [];
    const failed = [];
    for (const rowId of allRowIds) {
        try {
            await codaClient.deleteRow(alert.docId, tableId, rowId);
            deleted.push(rowId);
        } catch (err) {
            failed.push(rowId);
            logger.warn(`Could not delete row ${rowId}: ${err.message}`);
        }
    }
    return {
        message: `Deleted ${deleted.length} row(s)${failed.length ? `. Failed: ${failed.length}` : ""
            }`,
    };
}

// ─── Mask ALL sensitive columns ───────────────────────────────────────────────
//
// For number columns Coda rejects plain strings like "***".
// Fix: call convertColumnToText() first to change the column type to Text,
// then write the "*" mask string normally.
//
async function remediateMaskAllColumns(alert, codaClient) {
    const tableId = alert.meta?.tableId || alert.resourceId;
    if (!tableId) throw new Error("tableId missing from alert metadata");

    const sensitiveColumns = buildColumnList(alert);
    if (sensitiveColumns.length === 0) {
        return { message: "No sensitive columns found in alert metadata" };
    }

    logger.info(
        `Masking ${sensitiveColumns.length} column(s) in table "${tableId}" ` +
        `of doc "${alert.docId}": ${sensitiveColumns.map((c) => c.columnName).join(", ")}`
    );

    // Fetch real Coda column metadata → format.type per column
    const columnFormatById = {};
    try {
        const allColMeta = await codaClient.listColumns(alert.docId, tableId);
        for (const col of allColMeta) {
            const fmt =
                (typeof col.format === "object" ? col.format?.type : col.format) || "text";
            columnFormatById[col.id] = fmt.toLowerCase();
            logger.debug(`Column meta: "${col.name}" (${col.id}) format="${fmt}"`);
        }
    } catch (err) {
        logger.warn(
            `Could not fetch column metadata: ${err.message} — using name-based type detection`
        );
    }

    let totalMasked = 0;
    let totalFailed = 0;
    const columnResults = [];

    for (const col of sensitiveColumns) {
        const { columnId, columnName, affectedRows = [] } = col;

        if (!columnId) {
            logger.warn(`Skipping column "${columnName}" — columnId missing`);
            continue;
        }
        if (affectedRows.length === 0) {
            logger.debug(`Column "${columnName}" has no affected rows — skipping`);
            continue;
        }

        const codaFormat = columnFormatById[columnId] || "";
        const colType = detectColumnType(columnName, codaFormat);

        logger.info(
            `  Column "${columnName}" (${columnId}) — ` +
            `${affectedRows.length} row(s), codaFormat="${codaFormat}", resolvedType="${colType}"`
        );

        // ── KEY FIX ──────────────────────────────────────────────────────────────
        // Number columns in Coda reject string values like "***".
        // We must convert the column to Text type first so Coda accepts the string.
        if (colType === "number") {
            try {
                logger.info(`  Converting column "${columnName}" from number → text before masking`);
                await codaClient.convertColumnToText(alert.docId, tableId, columnId);
                // Small delay to let Coda process the schema change before writing cells
                await new Promise((r) => setTimeout(r, 1500));
                logger.info(`  ✓ Column "${columnName}" converted to text`);
            } catch (err) {
                logger.warn(
                    `  Could not convert column "${columnName}" to text: ${err.message} — will try writing string anyway`
                );
            }
        }
        // ─────────────────────────────────────────────────────────────────────────

        const masked = [];
        const failed = [];

        for (const row of affectedRows) {
            try {
                const originalValue = String(row.value ?? "");

                if (isAlreadyMasked(originalValue)) {
                    logger.debug(`    Row ${row.rowId} already masked — skipping`);
                    masked.push(row.rowId);
                    continue;
                }

                // Build "***" mask based on digit count for numbers, char count for text
                const maskedValue = buildMaskedValue(originalValue, colType);

                logger.debug(
                    `    Row ${row.rowId}: "${originalValue.slice(0, 30)}" → "${maskedValue}"`
                );

                await codaClient.updateCell(
                    alert.docId,
                    tableId,
                    row.rowId,
                    columnId,
                    maskedValue
                );

                masked.push(row.rowId);
                logger.info(
                    `    ✓ Masked row ${row.rowId} col "${columnName}" → "${maskedValue}"`
                );
            } catch (err) {
                failed.push(row.rowId);
                logger.error(
                    `    ✗ Failed row ${row.rowId} col "${columnName}": ${err.message}`
                );
            }
        }

        totalMasked += masked.length;
        totalFailed += failed.length;
        columnResults.push(
            `"${columnName}" (${colType}): ${masked.length} masked${failed.length ? `, ${failed.length} failed` : ""
            }`
        );
    }

    const message =
        `Masked ${totalMasked} cell(s) across ${sensitiveColumns.length} column(s). ` +
        `${totalFailed > 0 ? `Failed: ${totalFailed}. ` : ""}` +
        `Details: ${columnResults.join(" | ")}`;

    logger.info(message);
    return { message };
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Detect column type from real Coda format string + column name heuristics.
 * Returns: "email" | "number" | "text"
 */
function detectColumnType(columnName, codaFormat) {
    const fmt = (codaFormat || "").toLowerCase();
    const name = (columnName || "").toLowerCase();

    if (fmt === "email") return "email";
    if (["number", "numeric", "currency", "percent", "slider"].includes(fmt)) return "number";

    if (name.includes("email") || name.includes("mail")) return "email";
    if (
        name.includes("password") || name.includes("passwd") || name.includes("pwd") ||
        name.includes("phone") || name.includes("mobile") || name.includes("ssn") ||
        name.includes("zip") || name.includes("pin") || name.includes("card") ||
        name.includes("account") || name.includes("amount") || name.includes("salary") ||
        name.includes("credit") || name.includes("debit") || name.includes("number")
    ) return "number";

    return "text";
}

/**
 * Build masked value — always returns a string of * or # characters.
 *
 * email  → "r####@#####l.com"   (valid email shape — working, unchanged)
 * number → "*" × digit count    e.g. "5,656,235" (7 digits) → "*******"
 * text   → "*" × char length    e.g. "hello" → "*****"
 *
 * After convertColumnToText() the column accepts plain strings,
 * so we can safely write "***" for number columns too.
 */
function buildMaskedValue(original, colType) {
    if (colType === "email") return buildMaskedEmail(original);

    if (!original || original.length === 0) return "**";

    if (colType === "number") {
        // Count only digit characters so "5,656,235" → 7 digits → "*******"
        const digitCount = (original.match(/\d/g) || []).length;
        const starCount = digitCount > 0 ? digitCount : original.length;
        return "*".repeat(starCount);
    }

    // text
    return "*".repeat(original.length);
}

/**
 * Mask email keeping valid format — DO NOT CHANGE, working correctly.
 *
 * "manu@gmail.com"   → "m###@#####l.com"
 * "rocky@hotmail.com"→ "r####@######l.com"
 */
function buildMaskedEmail(original) {
    const atIndex = original.indexOf("@");
    if (atIndex < 1) {
        const len = Math.max(4, original.length);
        return "#".repeat(Math.floor(len / 2)) + "@masked.invalid";
    }

    const localPart = original.slice(0, atIndex);
    const domainPart = original.slice(atIndex + 1);

    const maskedLocal =
        localPart.length <= 1
            ? "#"
            : localPart[0] + "#".repeat(localPart.length - 1);

    const dotIndex = domainPart.lastIndexOf(".");
    let maskedDomain;
    if (dotIndex > 0) {
        const domainName = domainPart.slice(0, dotIndex);
        const tld = domainPart.slice(dotIndex);
        maskedDomain =
            domainName.length <= 1
                ? "#" + tld
                : "#".repeat(domainName.length - 1) + domainName.slice(-1) + tld;
    } else {
        maskedDomain = "#".repeat(Math.max(2, domainPart.length)) + ".invalid";
    }

    return `${maskedLocal}@${maskedDomain}`;
}

/**
 * Returns true if value was already masked by a previous remediation run.
 */
function isAlreadyMasked(value) {
    if (typeof value !== "string") return false;
    if (/^\*+$/.test(value)) return true;                           // all stars
    if (/^#+$/.test(value)) return true;                            // all hashes
    if (/^[^@]+@[^@]+$/.test(value) && /#+/.test(value.split("@")[0])) return true; // masked email
    return false;
}

/**
 * Build unified column list from alert meta (supports new + legacy formats).
 */
function buildColumnList(alert) {
    const meta = alert.meta || {};
    if (Array.isArray(meta.sensitiveColumns) && meta.sensitiveColumns.length > 0) {
        return meta.sensitiveColumns;
    }
    if (meta.columnId) {
        return [{
            columnId: meta.columnId,
            columnName: meta.columnName || "unknown",
            affectedRows: meta.affectedRows || [],
        }];
    }
    return [];
}

module.exports = { remediate };