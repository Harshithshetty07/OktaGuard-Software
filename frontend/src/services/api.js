const BASE_URL = import.meta.env.VITE_API_URL || "http://localhost:4000/api";

async function request(path, options = {}) {
    const url = `${BASE_URL}${path}`;
    const res = await fetch(url, {
        headers: { "Content-Type": "application/json", ...options.headers },
        ...options,
    });

    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
        const msg = data?.error || data?.message || `HTTP ${res.status}`;
        throw new Error(msg);
    }
    return data;
}

// ─── Alerts ─────────────────────────────────────────────
export const alertsApi = {
    // GET /alerts
    getAll: (params = {}) => {
        const qs = new URLSearchParams(params).toString();
        return request(`/alerts${qs ? `?${qs}` : ""}`);
    },

    // PATCH /alerts/:id/dismiss
    dismiss: (alertId) =>
        request(`/alerts/${alertId}/dismiss`, { method: "PATCH" }),

    // GET /stats
    getSummary: () => request("/stats"),
};

// ─── Documents ──────────────────────────────────────────
export const documentsApi = {
    // GET /docs
    getAll: () => request("/docs"),

    // GET /docs/:id
    getById: (docId) => request(`/docs/${docId}`),
};

// ─── Scan ───────────────────────────────────────────────
export const scanApi = {
    // POST /scan
    trigger: () => request("/scan", { method: "POST" }),

    // GET /stats
    getStatus: () => request("/stats"),
};

// ─── Remediation ────────────────────────────────────────
export const remediationApi = {
    // POST /alerts/:id/remediate
    execute: (alertId, action, payload = {}) =>
        request(`/alerts/${alertId}/remediate`, {
            method: "POST",
            body: JSON.stringify({ action, ...payload }),
        }),
};

// ─── Health ─────────────────────────────────────────────
export const healthApi = {
    check: () => request("/health"),
};