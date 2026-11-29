import { Router, json, type NextFunction, type Request, type Response } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { RATE_LIMITS, ingestBatchSchema } from '@fleet/contracts';
import { UnauthorizedError } from '../../shared/errors';
import { asyncRoute } from '../../shared/http';
import { rateLimit } from '../../shared/rateLimit';
import { validate } from '../../shared/validate';
import type { createIngestService } from './ingest.service';

/** Compares the X-Ingest-Key header in constant time. */
function requireIngestKey(expectedKey: string) {
  const expected = Buffer.from(expectedKey);
  return (req: Request, _res: Response, next: NextFunction) => {
    const given = Buffer.from(req.header('x-ingest-key') ?? '');
    const isValid = given.length === expected.length && timingSafeEqual(given, expected);
    next(isValid ? undefined : new UnauthorizedError('Missing or wrong ingest key.'));
  };
}

export function ingestRoutes(service: ReturnType<typeof createIngestService>, ingestApiKey: string): Router {
  const router = Router();
  router.use('/ingest', requireIngestKey(ingestApiKey), rateLimit('ingest', RATE_LIMITS.ingestPerMinute, 'Too many ingest requests. Wait a minute and try again.'));
  router.post('/ingest/metrics', json({ limit: '1mb' }), asyncRoute(async (req, res) => {
    const { reports } = validate(ingestBatchSchema, req.body);
    res.status(202).json(await service.ingestReports(reports));
  }));
  router.get('/ingest/links', asyncRoute(async (_req, res) => {
    res.json(await service.listLinks());
  }));
  router.get('/ingest/scenarios', asyncRoute(async (_req, res) => {
    res.json(await service.listScenarios());
  }));
  return router;
}
