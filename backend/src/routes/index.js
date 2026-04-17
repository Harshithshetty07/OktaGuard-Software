const express = require("express");
const router = express.Router();
const logger = require("../utils/logger");
const alertStore = require("../services/alertStore");
const { runFullScan } = require("../services/scanner");
const { remediate } = require("../services/remediator");

// ─── Health / Auth Check ───────────────────────────────────────────────────────
router.get("/health", async (req, res) => {
    try {
        const user = await req.codaClient.getWhoAmI();
        res.json({ status: "ok", user: { name: user.name, email: user.loginId } });
    } catch (err) {
        res.status(500).json({ status: "error", message: err.message });
    }
});

// ─── Dashboard Stats ───────────────────────────────────────────────────────────
router.get("/stats", (req, res) => {
    res.json(alertStore.getStats());
});

// ─── List Alerts ───────────────────────────────────────────────────────────────
router.get("/alerts", (req, res) => {
    const { status, type, severity, docId } = req.query;
    const alerts = alertStore.getAlerts({ status, type, severity, docId });
    res.json({ alerts, total: alerts.length });
});

// ─── Single Alert ──────────────────────────────────────────────────────────────
router.get("/alerts/:id", (req, res) => {
    const alert = alertStore.getAlert(req.params.id);
    if (!alert) return res.status(404).json({ error: "Alert not found" });
    res.json(alert);
});

// ─── Dismiss Alert ─────────────────────────────────────────────────────────────
router.patch("/alerts/:id/dismiss", (req, res) => {
    const updated = alertStore.updateAlert(req.params.id, { status: "dismissed" });
    if (!updated) return res.status(404).json({ error: "Alert not found" });
    alertStore.addAuditLog({
        alertId: req.params.id,
        action: "dismiss",
        performedBy: "user",
        result: "Alert dismissed",
        docId: updated.docId,
        docName: updated.docName,
        alertType: updated.type,
    });
    res.json({ success: true, alert: updated });
});

// ─── Remediate Alert ───────────────────────────────────────────────────────────
router.post("/alerts/:id/remediate", async (req, res) => {
    const { action } = req.body;
    if (!action) return res.status(400).json({ error: "action is required in request body" });

    try {
        const result = await remediate(req.params.id, action, req.codaClient, "user");
        res.json(result);
    } catch (err) {
        logger.error(`Remediation error: ${err.message}`);
        res.status(400).json({ error: err.message });
    }
});

// ─── Trigger Manual Scan ───────────────────────────────────────────────────────
router.post("/scan", async (req, res) => {
    const stats = alertStore.getStats();
    if (stats.scanStatus === "running") {
        return res.status(409).json({ error: "A scan is already in progress" });
    }

    // Start scan asynchronously
    res.json({ message: "Scan started", scanStatus: "running" });
    try {
        await runFullScan(req.codaClient);
    } catch (err) {
        logger.error(`Manual scan error: ${err.message}`);
    }
});

// ─── Audit Log ─────────────────────────────────────────────────────────────────
router.get("/audit", (req, res) => {
    res.json({ log: alertStore.getAuditLog() });
});

// ─── List Docs (for doc filter dropdown) ───────────────────────────────────────
router.get("/docs", async (req, res) => {
    try {
        const docs = await req.codaClient.listDocs();
        res.json({ docs: docs.map((d) => ({ id: d.id, name: d.name })) });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

module.exports = router;