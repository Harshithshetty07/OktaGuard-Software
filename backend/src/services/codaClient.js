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

        // Response interceptor for logging
        this.client.interceptors.response.use(
            (res) => {
                logger.debug(`Coda API [${res.config.method.toUpperCase()}] ${res.config.url} → ${res.status}`);
                return res;
            },
            (err) => {
                const status = err.response?.status;
                const url = err.config?.url;
                logger.error(`Coda API error [${status}] ${url}: ${err.message}`);
                return Promise.reject(err);
            }
        );
    }

    // Paginate through all items from a Coda list endpoint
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

    // Get authenticated user info
    async getWhoAmI() {
        const res = await this.client.get("/whoami");
        return res.data;
    }

    // List all docs
    async listDocs() {
        return this._paginate("/docs");
    }

    // Get a single doc
    async getDoc(docId) {
        const res = await this.client.get(`/docs/${docId}`);
        return res.data;
    }

    // List all pages in a doc
    async listPages(docId) {
        return this._paginate(`/docs/${docId}/pages`);
    }

    // Export page content as markdown
    async exportPage(docId, pageId) {
        try {
            const res = await this.client.post(`/docs/${docId}/pages/${pageId}/export`, {
                outputFormat: "markdown",
            });
            const requestId = res.data.id;
            // Poll for export completion
            for (let i = 0; i < 15; i++) {
                await new Promise((r) => setTimeout(r, 2000));
                const statusRes = await this.client.get(`/docs/${docId}/pages/${pageId}/export/${requestId}`);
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

    // List all tables in a doc
    async listTables(docId) {
        return this._paginate(`/docs/${docId}/tables`);
    }

    // Get rows from a table (up to 500 rows for scanning)
    async listRows(docId, tableId) {
        return this._paginate(`/docs/${docId}/tables/${tableId}/rows`, {
            valueFormat: "simpleWithArrays",
            limit: 500,
        });
    }

    // Get table columns
    async listColumns(docId, tableId) {
        return this._paginate(`/docs/${docId}/tables/${tableId}/columns`);
    }

    // Delete a row from a table
    async deleteRow(docId, tableId, rowId) {
        const res = await this.client.delete(`/docs/${docId}/tables/${tableId}/rows/${rowId}`);
        return res.data;
    }

    // Delete an entire table
    async deleteTable(docId, tableId) {
        const res = await this.client.delete(`/docs/${docId}/tables/${tableId}`);
        return res.data;
    }

    // Update sharing metadata for a doc (unpublish)
    async unpublishDoc(docId) {
        const res = await this.client.delete(`/docs/${docId}/publish`);
        return res.data;
    }

    // Get doc sharing info
    async getSharingInfo(docId) {
        try {
            const res = await this.client.get(`/docs/${docId}/acl/settings`);
            return res.data;
        } catch {
            return null;
        }
    }

    // Update a specific cell in a table
    async updateCell(docId, tableId, rowId, columnId, value) {
        const res = await this.client.put(
            `/docs/${docId}/tables/${tableId}/rows/${rowId}`,
            {
                cells: [
                    {
                        column: columnId,
                        value: value,
                    },
                ],
            }
        );
        return res.data;
    }

    // Update multiple cells in a row
    async updateRow(docId, tableId, rowId, cellsData) {
        const res = await this.client.put(
            `/docs/${docId}/tables/${tableId}/rows/${rowId}`,
            {
                cells: cellsData,
            }
        );
        return res.data;
    }
    // List ACL permissions
    async listPermissions(docId) {
        return this._paginate(`/docs/${docId}/acl/permissions`);
    }

    // Delete a permission (remove external user)
    async deletePermission(docId, permissionId) {
        const res = await this.client.delete(`/docs/${docId}/acl/permissions/${permissionId}`);
        return res.data;
    }

    // Delete a doc
    async deleteDoc(docId) {
        const res = await this.client.delete(`/docs/${docId}`);
        return res.data;
    }
}

module.exports = CodaClient;