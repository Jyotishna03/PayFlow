require('dotenv').config();

const createApp = require('./src/app');
const connectDB = require('./src/config/db');
const { connectRedis } = require('./src/config/redis');
const { startReconciliationJob } = require('./src/utils/scheduler');
const logger = require('./src/utils/logger');

const PORT = process.env.PORT || 5050;

async function start() {
  try {
    await connectDB();
    await connectRedis();

    const app = createApp();

    const server = app.listen(PORT, () => {
      logger.info(`PayFlow API listening on port ${PORT}`);
    });

    const reconciliationTask = startReconciliationJob();

    const shutdown = (signal) => {
      logger.info(`${signal} received, shutting down gracefully`);
      if (reconciliationTask) reconciliationTask.stop();
      server.close(() => {
        logger.info('HTTP server closed');
        process.exit(0);
      });
    };

    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));
  } catch (err) {
    logger.error('Failed to start PayFlow API', { message: err.message, stack: err.stack });
    process.exit(1);
  }
}

start();