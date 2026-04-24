
require("dotenv").config();
const express = require("express");
const cors = require("cors");
const logger = require("./utils/logger");
const CodaClient = require("./services/codaClient");
const { startScheduler } = require("./services/scheduler");
const routes = require("./routes/index");

const app = express();
const PORT = process.env.PORT || 4000;

// ─── Middleware ────────────────────────────────────────────────────────────────
app.use(cors({ origin: "*" }));
app.use(express.json());

// Request logging
app.use((req, _res, next) => {
    logger.debug(`→ ${req.method} ${req.path}`);
    next();
});

// ─── Initialize Coda Client ────────────────────────────────────────────────────
let codaClient;
try {
    codaClient = new CodaClient(process.env.CODA_API_TOKEN);
} catch (err) {
    logger.error(`Failed to initialize Coda client: ${err.message}`);
    logger.error("Please set CODA_API_TOKEN in your .env file");
    process.exit(1);
}

// Attach codaClient to every request
app.use((req, _res, next) => {
    req.codaClient = codaClient;
    next();
});

// ─── Routes ───────────────────────────────────────────────────────────────────
app.use("/api", routes);

// 404 handler
app.use((_req, res) => res.status(404).json({ error: "Route not found" }));

// Global error handler
app.use((err, _req, res, _next) => {
    logger.error(`Unhandled error: ${err.message}`, err);
    res.status(500).json({ error: "Internal server error" });
});

// ─── Start Server ─────────────────────────────────────────────────────────────
app.listen(PORT, '0.0.0.0', () => {
    logger.info(`SecureCoda backend running on http://localhost:${PORT}`);
    logger.info(`Environment: ${process.env.NODE_ENV || "development"}`);
    startScheduler(codaClient);
});

module.exports = app;