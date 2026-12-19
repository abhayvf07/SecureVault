const mongoose = require('mongoose');
const dotenv = require('dotenv');
const fs = require('fs');
const path = require('path');
const logger = require('./utils/logger');
const { validateEnv } = require('./config/env');
const { STALE_LOCK_MS, recoverInterruptedDeletions } = require('./services/quotaService');

dotenv.config();

let config;
try {
  config = validateEnv(process.env);
} catch (err) {
  logger.error(`Invalid environment configuration: ${err.message}`);
  process.exit(1);
}

const app = require('./app');
const File = require('./models/File');

const MAX_PORT_OFFSET = 20;
let activeServer = null;
let isShuttingDown = false;

const listenOnPort = (port) =>
  new Promise((resolve, reject) => {
    const server = app
      .listen(port)
      .once('listening', () => resolve({ server, port }))
      .once('error', (error) => reject(error));
  });

const gracefulShutdown = async (signal) => {
  if (isShuttingDown) return;
  isShuttingDown = true;
  logger.info(`Received ${signal}. Starting graceful shutdown...`);

  const forceExitTimer = setTimeout(() => {
    logger.error('Graceful shutdown timed out. Forcing exit.');
    process.exit(1);
  }, 10000);
  forceExitTimer.unref();

  try {
    if (activeServer) {
      await new Promise((resolve) => activeServer.close(resolve));
      logger.info('HTTP server closed');
    }
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.close(false);
      logger.info('MongoDB connection closed');
    }
    clearTimeout(forceExitTimer);
    process.exit(0);
  } catch (err) {
    logger.error(`Error during shutdown: ${err.message}`);
    clearTimeout(forceExitTimer);
    process.exit(1);
  }
};

const startServer = async () => {
  try {
    const uploadsDir = require('./services/uploadService').getUploadsDir();
    await fs.promises.mkdir(uploadsDir, { recursive: true });

    await mongoose.connect(config.mongoUri);
    logger.success(`MongoDB connected: ${mongoose.connection.host}`);

    // Clean up stale download locks (for files not mid-deletion) and recover any stale interrupted deletions
    const staleCutoff = new Date(Date.now() - STALE_LOCK_MS);
    const resetResult = await File.updateMany(
      {
        isDeleting: { $ne: true },
        $or: [
          { activeDownloads: { $gt: 0 } },
          { isDownloading: true },
        ],
        updatedAt: { $lt: staleCutoff },
      },
      { $set: { activeDownloads: 0, isDownloading: false } }
    );
    if (resetResult.modifiedCount > 0) {
      logger.info(`Reset ${resetResult.modifiedCount} stale download lock(s) on startup`);
    }

    const recoveredDeletions = await recoverInterruptedDeletions({ staleOnly: true });
    if (recoveredDeletions > 0) {
      logger.info(`Recovered ${recoveredDeletions} interrupted file deletion(s) on startup`);
    }

    // In production, bind strictly to the provider-assigned PORT; in development, allow incremental fallback
    const maxPort = config.isProduction ? config.port : config.port + MAX_PORT_OFFSET;
    let port = config.port;

    while (port <= maxPort) {
      try {
        const { server, port: boundPort } = await listenOnPort(port);
        activeServer = server;

        logger.success(`Server running in ${config.nodeEnv} mode on port ${boundPort}`);
        logger.info(`API:    http://localhost:${boundPort}/api`);
        logger.info(`Health: http://localhost:${boundPort}/api/health`);

        server.on('error', (error) => {
          if (error.code === 'EADDRINUSE') {
            logger.error(`Port ${boundPort} is already in use.`);
          } else {
            logger.error(`Server error: ${error.message}`);
          }
          process.exit(1);
        });

        break;
      } catch (error) {
        if (error.code === 'EADDRINUSE' && !config.isProduction) {
          logger.warn(`Port ${port} is in use, trying ${port + 1}...`);
          port += 1;
          continue;
        }
        throw error;
      }
    }

    if (port > maxPort) {
      logger.error(`Could not bind to an available port up to ${maxPort}. Exiting.`);
      process.exit(1);
    }
  } catch (error) {
    logger.error(`Failed to start server: ${error.message}`);
    process.exit(1);
  }
};

process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));

process.on('unhandledRejection', (err) => {
  logger.error(`Unhandled Rejection: ${err?.message || String(err)}`);
  process.exit(1);
});

process.on('uncaughtException', (err) => {
  logger.error(`Uncaught Exception: ${err?.message || String(err)}`);
  process.exit(1);
});

startServer();
