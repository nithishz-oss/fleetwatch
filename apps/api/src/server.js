import { createPool } from '@fleet/db';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { logger } from './shared/logger.js';

function loadConfigOrExit() {
  try {
    return loadConfig();
  } catch (error) {
    logger.fatal(error.message);
    process.exit(1);
  }
}

const config = loadConfigOrExit();
const db = createPool(config.databaseUrl, 10);
const { app, startBackground } = createApp(db, config);

const server = app.listen(config.port, () => {
  logger.info({ port: config.port, realtimeEnabled: config.realtimeEnabled }, 'FleetWatch API listening');
  startBackground();
});

function shutDown(signal) {
  logger.info({ signal }, 'shutting down');
  server.close(() => db.end().finally(() => process.exit(0)));
  setTimeout(() => process.exit(0), 5_000).unref();
}
process.on('SIGTERM', () => shutDown('SIGTERM'));
process.on('SIGINT', () => shutDown('SIGINT'));
