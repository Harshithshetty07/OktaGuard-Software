
const { v4: uuidv4 } = require("crypto").webcrypto
    ? require("crypto")
    : { v4: () => Math.random().toString(36).slice(2) + Date.now().toString(36) };

// Polyfill uuid if crypto.randomUUID not available
function generateId() {
    try {
        return require("crypto").randomUUID();
    } catch {
        return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    }
}

class AlertStore {
    constructor() {
        this.alerts = new Map(); // alertId -> alert object
        this.auditLog = []; // All actions taken
        this.lastScanTime = null;
        this.scanStatus = "idle"; // idle | running | completed | error
        this.scanError = null;
    }

    // Add or update an alert
    upsertAlert(alert) {
        const existing = [...this.alerts.values()].find(
            (a) => a.docId === alert.docId && a.type === alert.type && a.resourceId === alert.resourceId && a.status === "open"
        );
        if (existing) {
            // Update existing open alert
            this.alerts.set(existing.id, { ...existing, ...alert, id: existing.id, updatedAt: new Date().toISOString() });
            return existing.id;
        }
        const id = generateId();
        this.alerts.set(id, {
            id,
            status: "open",
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            ...alert,
        });
        return id;
    }

    // Get all alerts optionally filtered
    getAlerts({ status, type, severity, docId } = {}) {
        let alerts = [...this.alerts.values()];
        if (status) alerts = alerts.filter((a) => a.status === status);
        if (type) alerts = alerts.filter((a) => a.type === type);
        if (severity) alerts = alerts.filter((a) => a.severity === severity);
        if (docId) alerts = alerts.filter((a) => a.docId === docId);
        return alerts.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    }

    // Get single alert
    getAlert(id) {
        return this.alerts.get(id) || null;
    }

    // Update alert status (e.g., resolved, dismissed)
    updateAlert(id, updates) {
        const alert = this.alerts.get(id);
        if (!alert) return null;
        const updated = { ...alert, ...updates, updatedAt: new Date().toISOString() };
        this.alerts.set(id, updated);
        return updated;
    }

    // Record an audit event
    addAuditLog(entry) {
        this.auditLog.unshift({
            id: generateId(),
            timestamp: new Date().toISOString(),
            ...entry,
        });
        // Keep last 500 entries
        if (this.auditLog.length > 500) this.auditLog.pop();
    }

    getAuditLog() {
        return this.auditLog;
    }

    // Summary stats
    getStats() {
        const all = [...this.alerts.values()];
        return {
            total: all.length,
            open: all.filter((a) => a.status === "open").length,
            resolved: all.filter((a) => a.status === "resolved").length,
            dismissed: all.filter((a) => a.status === "dismissed").length,
            critical: all.filter((a) => a.severity === "critical" && a.status === "open").length,
            medium: all.filter((a) => a.severity === "medium" && a.status === "open").length,
            low: all.filter((a) => a.severity === "low" && a.status === "open").length,
            byType: {
                unused_doc: all.filter((a) => a.type === "unused_doc" && a.status === "open").length,
                public_doc: all.filter((a) => a.type === "public_doc" && a.status === "open").length,
                sensitive_table: all.filter((a) => a.type === "sensitive_table" && a.status === "open").length,
                sensitive_page: all.filter((a) => a.type === "sensitive_page" && a.status === "open").length,
            },
            lastScanTime: this.lastScanTime,
            scanStatus: this.scanStatus,
        };
    }

    setScanStatus(status, error = null) {
        this.scanStatus = status;
        this.scanError = error;
        if (status === "completed") this.lastScanTime = new Date().toISOString();
    }

    // Clear all open alerts (before a fresh scan)
    clearOpenAlerts() {
        for (const [id, alert] of this.alerts.entries()) {
            if (alert.status === "open") this.alerts.delete(id);
        }
    }
}

// Singleton store instance
module.exports = new AlertStore();