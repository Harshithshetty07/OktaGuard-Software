// src/__tests__/alertStore.test.js
// We re-require alertStore fresh for each test to avoid state leakage
let alertStore;

beforeEach(() => {
    jest.resetModules();
    alertStore = require("../services/alertStore");
});

describe("AlertStore", () => {
    test("upserts a new alert", () => {
        const id = alertStore.upsertAlert({
            type: "unused_doc",
            severity: "low",
            docId: "doc1",
            docName: "Test Doc",
            resourceId: "doc1",
            resourceName: "Test Doc",
            title: "Unused doc",
            description: "Not used in 90 days",
            meta: {},
        });
        expect(id).toBeDefined();
        const alert = alertStore.getAlert(id);
        expect(alert.type).toBe("unused_doc");
        expect(alert.status).toBe("open");
    });

    test("does not duplicate open alerts with same doc+type+resourceId", () => {
        const payload = {
            type: "public_doc",
            severity: "critical",
            docId: "doc2",
            docName: "Public Doc",
            resourceId: "doc2",
            resourceName: "Public Doc",
            title: "Public doc",
            description: "Published",
            meta: {},
        };
        alertStore.upsertAlert(payload);
        alertStore.upsertAlert(payload);
        const alerts = alertStore.getAlerts({ type: "public_doc" });
        expect(alerts.length).toBe(1);
    });

    test("updates alert status", () => {
        const id = alertStore.upsertAlert({
            type: "sensitive_page",
            severity: "critical",
            docId: "doc3",
            docName: "Doc3",
            resourceId: "page1",
            resourceName: "Page 1",
            title: "Sensitive page",
            description: "Has PII",
            meta: {},
        });
        const updated = alertStore.updateAlert(id, { status: "resolved" });
        expect(updated.status).toBe("resolved");
    });

    test("getStats returns correct counts", () => {
        alertStore.upsertAlert({
            type: "unused_doc", severity: "low", docId: "d1", docName: "D1",
            resourceId: "d1", resourceName: "D1", title: "T", description: "D", meta: {},
        });
        alertStore.upsertAlert({
            type: "public_doc", severity: "critical", docId: "d2", docName: "D2",
            resourceId: "d2", resourceName: "D2", title: "T", description: "D", meta: {},
        });
        const stats = alertStore.getStats();
        expect(stats.open).toBeGreaterThanOrEqual(2);
        expect(stats.critical).toBeGreaterThanOrEqual(1);
    });

    test("clears open alerts", () => {
        alertStore.upsertAlert({
            type: "unused_doc", severity: "low", docId: "d9", docName: "D9",
            resourceId: "d9", resourceName: "D9", title: "T", description: "D", meta: {},
        });
        alertStore.clearOpenAlerts();
        expect(alertStore.getAlerts({ status: "open" }).length).toBe(0);
    });

    test("audit log records entries", () => {
        alertStore.addAuditLog({ action: "delete_doc", performedBy: "user", result: "Success" });
        const log = alertStore.getAuditLog();
        expect(log.length).toBeGreaterThan(0);
        expect(log[0].action).toBe("delete_doc");
    });
});