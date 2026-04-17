// src/services/codaClient.js
// Axios-based Coda REST API client with token auth and error handling.

const axios = require("axios");
const logger = require("../utils/logger");

const BASE_URL = "https://coda.io/apis/v1";

class CodaClient {
    constructor(apiToken) {
        if (!apiToken) throw new Error("CODA_API_TOKEN is required");
        this.client = axios.create({
            baseURL: BASE_URL,
            headers: {
                Authorization: `Bearer ${apiToken}`,
                "Content-Type": "application/json",
            },
            timeout: 30000,
        });

        this.client.interceptors.response.use(
            (res) => {
                logger.debug(`Coda API [${res.config.method.toUpperCase()}] ${res.config.url} → ${res.status}`);
                return res;
            },
            (err) => {
                const status = err.response?.status;
                const url = err.config?.url;
                const body = JSON.stringify(err.response?.data || {});
                logger.error(`Coda API error [${status}] ${url}: ${err.message} — ${body}`);
                return Promise.reject(err);
            }
        );
    }

    // Paginate through all items in a Coda list endpoint
    async _paginate(endpoint, params = {}) {
        const items = [];
        let pageToken = undefined;
        do {
            const res = await this.client.get(endpoint, {
                params: pageToken ? { ...params, pageToken } : params,
            });
            items.push(...(res.data.items || []));
            pageToken = res.data.nextPageToken;
        } while (pageToken);
        return items;
    }

    async getWhoAmI() {
        const res = await this.client.get("/whoami");
        return res.data;
    }

    async listDocs() {
        return this._paginate("/docs");
    }

    async getDoc(docId) {
        const res = await this.client.get(`/docs/${docId}`);
        return res.data;
    }

    async listPages(docId) {
        return this._paginate(`/docs/${docId}/pages`);
    }

    // Export page as markdown and poll for completion
    async exportPage(docId, pageId) {
        try {
            const res = await this.client.post(`/docs/${docId}/pages/${pageId}/export`, {
                outputFormat: "markdown",
            });
            const requestId = res.data.id;
            for (let i = 0; i < 15; i++) {
                await new Promise((r) => setTimeout(r, 2000));
                const statusRes = await this.client.get(
                    `/docs/${docId}/pages/${pageId}/export/${requestId}`
                );
                if (statusRes.data.status === "complete") {
                    return statusRes.data.downloadLink
                        ? (await axios.get(statusRes.data.downloadLink)).data
                        : statusRes.data.content || "";
                }
                if (statusRes.data.status === "failed") throw new Error("Export failed");
            }
            return "";
        } catch (err) {
            logger.warn(`Could not export page ${pageId}: ${err.message}`);
            return "";
        }
    }

    async listTables(docId) {
        return this._paginate(`/docs/${docId}/tables`);
    }

    async listRows(docId, tableId) {
        return this._paginate(`/docs/${docId}/tables/${tableId}/rows`, {
            valueFormat: "simpleWithArrays",
            limit: 500,
        });
    }

    async listColumns(docId, tableId) {
        return this._paginate(`/docs/${docId}/tables/${tableId}/columns`);
    }

    async deleteRow(docId, tableId, rowId) {
        const res = await this.client.delete(`/docs/${docId}/tables/${tableId}/rows/${rowId}`);
        return res.data;
    }

    async deleteTable(docId, tableId) {
        const res = await this.client.delete(`/docs/${docId}/tables/${tableId}`);
        return res.data;
    }

    async unpublishDoc(docId) {
        const res = await this.client.delete(`/docs/${docId}/publish`);
        return res.data;
    }

    async getSharingInfo(docId) {
        try {
            const res = await this.client.get(`/docs/${docId}/acl/settings`);
            return res.data;
        } catch {
            return null;
        }
    }

    async listPermissions(docId) {
        return this._paginate(`/docs/${docId}/acl/permissions`);
    }

    async deletePermission(docId, permissionId) {
        const res = await this.client.delete(`/docs/${docId}/acl/permissions/${permissionId}`);
        return res.data;
    }

    async deleteDoc(docId) {
        const res = await this.client.delete(`/docs/${docId}`);
        return res.data;
    }

    /**
     * Update a single cell in a Coda table row.
     *
     * Coda's PUT /rows/:rowId endpoint accepts:
     *   { row: { cells: [{ column: "<columnId>", value: <newValue> }] } }
     *
     * The `column` field must be the column ID (e.g. "c-abc123"), NOT the column name.
     * The `value` must match the column's data type:
     *   - Text columns   → plain string
     *   - Email columns  → valid email string
     *   - Number columns → number or numeric string (Coda coerces)
     *
     * @param {string} docId
     * @param {string} tableId
     * @param {string} rowId
     * @param {string} columnId  - Coda column ID (c-xxxx)
     * @param {*}      value     - New value to write
     */
    async updateCell(docId, tableId, rowId, columnId, value) {
        logger.debug(
            `updateCell: doc=${docId} table=${tableId} row=${rowId} col=${columnId} value="${value}"`
        );
        const res = await this.client.put(
            `/docs/${docId}/tables/${tableId}/rows/${rowId}`,
            {
                row: {
                    cells: [
                        {
                            column: columnId,
                            value: value,
                        },
                    ],
                },
            }
        );
        return res.data;
    }

    /**
     * Update multiple cells in one row.
     * @param {string} docId
     * @param {string} tableId
     * @param {string} rowId
     * @param {Array}  cells  - [{ column: columnId, value: newValue }, ...]
     */
    async updateRow(docId, tableId, rowId, cells) {
        const res = await this.client.put(
            `/docs/${docId}/tables/${tableId}/rows/${rowId}`,
            { row: { cells } }
        );
        return res.data;
    }
}

module.exports = CodaClient;