import http from 'node:http';
import mongoose from 'mongoose';
import { createApp } from './app.js';
import { config } from './config.js';
import { logger } from './logger.js';
import { closeRealtime, initRealtime } from './realtime.js';
import { startAuctionScheduler } from './auctionLifecycle.js';

process.on('unhandledRejection', (e) => logger.error({ err: e }, 'unhandledRejection'));
process.on('uncaughtException', (e) => { logger.fatal({ err: e }, 'uncaughtException'); process.exit(1); });

mongoose.set('strictQuery', true);
await mongoose.connect(config.MONGO_URI, { serverSelectionTimeoutMS: 15_000 });
if (config.SYNC_INDEXES) {
  // Build any missing indexes before taking traffic (a no-op once they exist).
  await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes().catch((e) => logger.warn({ err: e, model: m.modelName }, 'index sync failed'))));
}

const server = http.createServer(createApp());
initRealtime(server);
const scheduler = startAuctionScheduler();
server.listen(config.PORT, () => logger.info(`CricketOS listening on :${config.PORT} (${config.NODE_ENV})`));

let stopping = false;
async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  logger.info({ signal }, 'shutting down');
  clearInterval(scheduler);
  const force = setTimeout(() => process.exit(1), 10_000);
  force.unref();
  await closeRealtime();
  await new Promise<void>((r) => server.close(() => r()));
  await mongoose.disconnect();
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
