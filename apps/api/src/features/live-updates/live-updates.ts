import { Router, type Response } from 'express';
import pg from 'pg';
import { RATE_LIMITS } from '@fleet/contracts';
import { TooManyRequestsError } from '../../shared/errors';
import { actorOf, asyncRoute } from '../../shared/http';
import { logger } from '../../shared/logger';

const CHANNELS = ['vessel_status_changed', 'alert_changed'] as const;
const HEARTBEAT_MS = 15_000;
const RECONNECT_MS = 5_000;

/**
 * One Postgres LISTEN connection per API process, fanned out to every open SSE stream.
 * (Several API instances each listen on their own; Redis pub/sub is future work.)
 */
export function createLiveUpdates(databaseUrl: string) {
  const streams = new Map<Response, string>();

  function broadcast(event: string, data: string) {
    for (const res of streams.keys()) res.write(`event: ${event}\ndata: ${data}\n\n`);
  }

  async function listen(): Promise<void> {
    const client = new pg.Client({ connectionString: databaseUrl });
    client.on('notification', (message) => broadcast(message.channel, message.payload ?? '{}'));
    client.on('error', (error) => {
      logger.warn({ err: error }, 'live updates: database connection lost, reconnecting');
      client.end().catch(() => undefined);
      setTimeout(() => listen().catch(() => undefined), RECONNECT_MS);
    });
    await client.connect();
    for (const channel of CHANNELS) await client.query(`LISTEN ${channel}`);
    broadcast('reconnected', '{}');
  }

  const heartbeat = setInterval(() => {
    for (const res of streams.keys()) res.write(': heartbeat\n\n');
  }, HEARTBEAT_MS);
  heartbeat.unref();

  function openStreamsFor(userId: string): number {
    return [...streams.values()].filter((id) => id === userId).length;
  }

  const router = Router();
  router.get('/events', asyncRoute(async (req, res) => {
    const userId = actorOf(req).id;
    if (openStreamsFor(userId) >= RATE_LIMITS.liveConnectionsPerUser) throw new TooManyRequestsError(
      10,
      `Live updates are already open in ${RATE_LIMITS.liveConnectionsPerUser} tabs. Close one and try again.`,
    );
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write('retry: 5000\n\nevent: hello\ndata: {}\n\n');
    streams.set(res, userId);
    req.on('close', () => streams.delete(res));
  }));

  return {
    router,
    start: () => listen().catch((error) => {
      logger.error({ err: error }, 'live updates: could not listen');
      setTimeout(() => listen().catch(() => undefined), RECONNECT_MS);
    }),
  };
}
