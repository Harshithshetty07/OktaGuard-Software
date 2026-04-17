

const PATTERNS = [
    {
        id: "password",
        label: "Password / Secret",
        severity: "critical",
        regex: /\b(password|passwd|pwd|secret|passphrase)\s*[:=>\s]+\S+/gi,
    },
    {
        id: "api_key",
        label: "API Key / Token",
        severity: "critical",
        regex: /\b(api[_-]?key|api[_-]?token|access[_-]?token|auth[_-]?token|bearer)\s*[:=>\s]+[A-Za-z0-9\-_.]{16,}/gi,
    },
    {
        id: "credit_card",
        label: "Credit Card Number",
        severity: "critical",
        regex: /\b(?:4[0-9]{12}(?:[0-9]{3})?|5[1-5][0-9]{14}|3[47][0-9]{13}|6(?:011|5[0-9]{2})[0-9]{12})\b/g,
    },
    {
        id: "ssn",
        label: "Social Security Number",
        severity: "critical",
        regex: /\b\d{3}[-\s]?\d{2}[-\s]?\d{4}\b/g,
    },
    {
        id: "email",
        label: "Email Address",
        severity: "medium",
        regex: /\b[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Z|a-z]{2,}\b/g,
    },
    {
        id: "phone",
        label: "Phone Number",
        severity: "medium",
        regex: /\b(\+?\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b/g,
    },
    {
        id: "ip_address",
        label: "IP Address",
        severity: "low",
        regex: /\b(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\b/g,
    },
    {
        id: "aws_key",
        label: "AWS Access Key",
        severity: "critical",
        regex: /\bAKIA[0-9A-Z]{16}\b/g,
    },
    {
        id: "private_key",
        label: "Private Key / Certificate",
        severity: "critical",
        regex: /-----BEGIN\s+(RSA\s+)?PRIVATE KEY-----/g,
    },
    {
        id: "bank_account",
        label: "Bank Account / IBAN",
        severity: "critical",
        regex: /\b[A-Z]{2}\d{2}[A-Z0-9]{4}\d{7}(?:[A-Z0-9]?){0,16}\b/g,
    },
    {
        id: "dob",
        label: "Date of Birth",
        severity: "medium",
        regex: /\b(?:dob|date\s+of\s+birth|born\s+on)\s*[:=\s]+\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}\b/gi,
    },
    {
        id: "connection_string",
        label: "Database Connection String",
        severity: "critical",
        regex: /\b(?:mongodb|mysql|postgres|postgresql|redis|mssql):\/\/[^\s"']+/gi,
    },
];

/**
 * Scan a text string for sensitive patterns.
 * @param {string} text - Content to scan
 * @returns {Array} - List of findings: { patternId, label, severity, matches }
 */
function scanText(text) {
    if (!text || typeof text !== "string") return [];
    const findings = [];
    for (const pattern of PATTERNS) {
        const regex = new RegExp(pattern.regex.source, pattern.regex.flags);
        const matches = text.match(regex);
        if (matches && matches.length > 0) {
            findings.push({
                patternId: pattern.id,
                label: pattern.label,
                severity: pattern.severity,
                count: matches.length,
                // Redact actual match values for security
                samples: matches.slice(0, 3).map((m) => m.substring(0, 6) + "****"),
            });
        }
    }
    return findings;
}

/**
 * Determine highest severity from a list of findings
 */
function getHighestSeverity(findings) {
    if (findings.some((f) => f.severity === "critical")) return "critical";
    if (findings.some((f) => f.severity === "medium")) return "medium";
    if (findings.some((f) => f.severity === "low")) return "low";
    return "info";
}

module.exports = { scanText, getHighestSeverity, PATTERNS };