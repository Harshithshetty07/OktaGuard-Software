const crypto = require("crypto");
const logger = require("../utils/logger");

const MASTER_KEY = process.env.ENCRYPTION_KEY;
if (!MASTER_KEY) {
    logger.warn("ENCRYPTION_KEY env var not set — using insecure fallback. Set it in production!");
}
const KEY_SOURCE = MASTER_KEY || "default-insecure-key-change-in-production";

// Prefix to reliably detect encrypted values — avoids false positives in isEncrypted()
const ENC_PREFIX = "ENC:";

function getEncryptionKey() {
    return crypto.createHash("sha256").update(KEY_SOURCE).digest(); // 32 bytes for AES-256
}

/**
 * Encrypt a value using AES-256-GCM.
 * Output format: ENC:<iv_b64>:<authTag_b64>:<ciphertext_b64>
 */
function encryptValue(value) {
    try {
        if (value === null || value === undefined || String(value).length === 0) {
            return `${ENC_PREFIX}[EMPTY]`;
        }

        const iv = crypto.randomBytes(16);
        const cipher = crypto.createCipheriv("aes-256-gcm", getEncryptionKey(), iv);

        // Use base64 consistently for all parts
        let encrypted = cipher.update(String(value), "utf8", "base64");
        encrypted += cipher.final("base64");
        const authTag = cipher.getAuthTag();

        const result = `${ENC_PREFIX}${iv.toString("base64")}:${authTag.toString("base64")}:${encrypted}`;
        logger.debug(`Encrypted value (first 30 chars): "${String(value).substring(0, 30)}..."`);
        return result;
    } catch (err) {
        logger.error(`Encryption error: ${err.message}`);
        throw new Error("Encryption failed: " + err.message);
    }
}

/**
 * Decrypt a value produced by encryptValue().
 */
function decryptValue(encryptedValue) {
    try {
        if (encryptedValue === `${ENC_PREFIX}[EMPTY]`) return "";

        if (!encryptedValue.startsWith(ENC_PREFIX)) {
            throw new Error("Value does not appear to be encrypted");
        }

        const withoutPrefix = encryptedValue.slice(ENC_PREFIX.length);
        const [ivB64, authTagB64, ciphertextB64] = withoutPrefix.split(":");

        if (!ivB64 || !authTagB64 || !ciphertextB64) {
            throw new Error("Invalid encrypted format — expected ENC:<iv>:<authTag>:<ciphertext>");
        }

        const iv = Buffer.from(ivB64, "base64");
        const authTag = Buffer.from(authTagB64, "base64");

        const decipher = crypto.createDecipheriv("aes-256-gcm", getEncryptionKey(), iv);
        decipher.setAuthTag(authTag);

        let decrypted = decipher.update(ciphertextB64, "base64", "utf8");
        decrypted += decipher.final("utf8");

        logger.debug("Decrypted value successfully");
        return decrypted;
    } catch (err) {
        logger.error(`Decryption error: ${err.message}`);
        throw new Error("Decryption failed: " + err.message);
    }
}

/**
 * Reliably check if a value was encrypted by encryptValue().
 * The ENC: prefix eliminates false positives from arbitrary strings.
 */
function isEncrypted(value) {
    if (typeof value !== "string") return false;
    if (value === `${ENC_PREFIX}[EMPTY]`) return true;
    return value.startsWith(ENC_PREFIX);
}

module.exports = { encryptValue, decryptValue, isEncrypted };