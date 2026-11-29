import { Router } from 'express';
import { idParamsSchema, timeRangeQuerySchema } from '@fleet/contracts';
import { asyncRoute } from '../../shared/http';
import { validate } from '../../shared/validate';
import type { createHistoryService } from './history.service';

export function historyRoutes(service: ReturnType<typeof createHistoryService>): Router {
  const router = Router();
  router.get('/vessels/:id/metrics', asyncRoute(async (req, res) => {
    const { id } = validate(idParamsSchema, req.params);
    const { from, to, linkId } = validate(timeRangeQuerySchema, req.query);
    res.json(await service.getMetrics(id, from, to, linkId));
  }));
  router.get('/vessels/:id/history', asyncRoute(async (req, res) => {
    const { id } = validate(idParamsSchema, req.params);
    const { from, to } = validate(timeRangeQuerySchema.omit({ linkId: true }), req.query);
    res.json(await service.getHistory(id, from, to));
  }));
  return router;
}
