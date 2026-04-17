
const cron = require("node-cron");
const logger = require("../utils/logger");
const { runFullScan } = require("./scanner");

let scheduledTask = null;

/**
 * Start the scan scheduler
 * @param {CodaClient} codaClient
 */
function startScheduler(codaClient) {
    const intervalMinutes = parseInt(process.env.SCAN_INTERVAL_MINUTES || "60");

    // Convert minutes to cron expression
    // For intervals < 60 min, use */N format; otherwise hourly
    let cronExpression;
    if (intervalMinutes < 60) {
        cronExpression = `*/${intervalMinutes} * * * *`;
    } else {
        const hours = Math.floor(intervalMinutes / 60);
        cronExpression = `0 */${hours} * * *`;
    }

    logger.info(`Scheduler: scanning every ${intervalMinutes} minute(s) [cron: ${cronExpression}]`);

    scheduledTask = cron.schedule(cronExpression, async () => {
        logger.info("Scheduler: triggering scheduled scan");
        try {
            await runFullScan(codaClient);
        } catch (err) {
            logger.error(`Scheduled scan failed: ${err.message}`);
        }
    });

    // Run an initial scan on startup
    setTimeout(async () => {
        logger.info("Scheduler: running initial scan on startup");
        try {
            await runFullScan(codaClient);
        } catch (err) {
            logger.error(`Initial scan failed: ${err.message}`);
        }
    }, 2000);
}

function stopScheduler() {
    if (scheduledTask) {
        scheduledTask.destroy();
        scheduledTask = null;
        logger.info("Scheduler stopped");
    }
}

module.exports = { startScheduler, stopScheduler };