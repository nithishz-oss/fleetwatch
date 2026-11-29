import pino from 'pino';
import { createApiClient } from './apiClient';
import { createSimulator } from './simulator';

const logger = pino({ base: { service: 'simulator' } });
const apiUrl = process.env.SIM_API_URL ?? 'http://localhost:3000/api/v1';
const ingestKey = process.env.INGEST_API_KEY ?? 'dev-ingest-key';
const simulator = createSimulator(createApiClient(apiUrl, ingestKey));

/** Repeats a task forever; failures are logged and retried on the next round (never crashes). */
function every(ms: number, name: string, task: () => Promise<void>) {
  let isBusy = false;
  const run = async () => {
    if (isBusy) return;
    isBusy = true;
    try {
      await task();
    } catch (error) {
      logger.warn({ task: name, err: (error as Error).message }, 'simulator task failed, retrying later');
    } finally {
      isBusy = false;
    }
  };
  void run();
  setInterval(() => void run(), ms);
}

logger.info({ apiUrl }, 'FleetWatch simulator starting');
every(15_000, 'refresh-links', () => simulator.refreshLinks());
every(5_000, 'refresh-control', () => simulator.refreshControl());
every(1_000, 'tick', () => simulator.tick());
process.on('SIGTERM', () => process.exit(0));
process.on('SIGINT', () => process.exit(0));
