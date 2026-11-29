import type { Db } from '@fleet/db';
import { logger } from './logger';

/**
 * Runs `task` every `everyMs`, guarded by a Postgres advisory lock so only one worker runs it at a time.
 * Errors are logged and never crash the process; a run never overlaps the previous one.
 */
export function runJob(db: Db, name: string, lockId: number, everyMs: number, task: () => Promise<void>): () => void {
  let isRunning = false;
  async function runOnce() {
    if (isRunning) return;
    isRunning = true;
    const client = await db.connect().catch((error) => {
      logger.warn({ job: name, err: error }, 'job skipped: database unavailable');
      return null;
    });
    try {
      if (!client) return;
      const { rows } = await client.query('SELECT pg_try_advisory_lock($1) AS locked', [lockId]);
      if (!rows[0].locked) return;
      try {
        await task();
      } finally {
        await client.query('SELECT pg_advisory_unlock($1)', [lockId]);
      }
    } catch (error) {
      logger.error({ job: name, err: error }, 'job failed');
    } finally {
      client?.release();
      isRunning = false;
    }
  }
  void runOnce();
  const timer = setInterval(() => void runOnce(), everyMs);
  return () => clearInterval(timer);
}
