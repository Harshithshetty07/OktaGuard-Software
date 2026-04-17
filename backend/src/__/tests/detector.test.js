// src/__tests__/detector.test.js
const { scanText, getHighestSeverity } = require("../services/detector");

describe("scanText", () => {
    test("detects password patterns", () => {
        const findings = scanText("password=supersecret123");
        expect(findings.some((f) => f.patternId === "password")).toBe(true);
    });

    test("detects email addresses", () => {
        const findings = scanText("Contact: john.doe@example.com for more info");
        expect(findings.some((f) => f.patternId === "email")).toBe(true);
    });

    test("detects AWS access keys", () => {
        const findings = scanText("AWS key: AKIAIOSFODNN7EXAMPLE");
        expect(findings.some((f) => f.patternId === "aws_key")).toBe(true);
    });

    test("detects database connection strings", () => {
        const findings = scanText("mongodb://admin:password@localhost:27017/mydb");
        expect(findings.some((f) => f.patternId === "connection_string")).toBe(true);
    });

    test("detects private keys", () => {
        const findings = scanText("-----BEGIN RSA PRIVATE KEY-----");
        expect(findings.some((f) => f.patternId === "private_key")).toBe(true);
    });

    test("returns empty array for clean text", () => {
        const findings = scanText("This is a completely safe document about cats.");
        expect(findings).toHaveLength(0);
    });

    test("handles empty input", () => {
        expect(scanText("")).toHaveLength(0);
        expect(scanText(null)).toHaveLength(0);
        expect(scanText(undefined)).toHaveLength(0);
    });

    test("redacts sensitive match samples", () => {
        const findings = scanText("password=verysecretpassword");
        const pw = findings.find((f) => f.patternId === "password");
        expect(pw).toBeDefined();
        expect(pw.samples[0]).toContain("****");
    });
});

describe("getHighestSeverity", () => {
    test("returns critical when any finding is critical", () => {
        const findings = [{ severity: "low" }, { severity: "critical" }];
        expect(getHighestSeverity(findings)).toBe("critical");
    });

    test("returns medium correctly", () => {
        const findings = [{ severity: "low" }, { severity: "medium" }];
        expect(getHighestSeverity(findings)).toBe("medium");
    });

    test("returns info for empty findings", () => {
        expect(getHighestSeverity([])).toBe("info");
    });
});