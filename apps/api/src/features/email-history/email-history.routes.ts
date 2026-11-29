import { Router } from 'express';
import { emailHistoryQuerySchema } from '@fleet/contracts';
import { z } from 'zod';
import { actorOf, asyncRoute } from '../../shared/http';
import { validate } from '../../shared/validate';
import type { createEmailHistoryService } from './email-history.service';

const BROKEN_LINK = 'This link looks broken. Go back and try again.';
// Email ids are positive whole numbers; capped at 15 digits so they always fit the database column.
const emailIdSchema = z
  .object({ id: z.string().regex(/^[1-9]\d{0,14}$/, BROKEN_LINK).transform(Number) })
  .strict();

export function emailHistoryRoutes(service: ReturnType<typeof createEmailHistoryService>): Router {
  const router = Router();
  router.get('/email-history', asyncRoute(async (req, res) => {
    res.json(await service.listEmails(actorOf(req), validate(emailHistoryQuerySchema, req.query)));
  }));
  router.get('/email-history/stats', asyncRoute(async (req, res) => {
    res.json(await service.getStats(actorOf(req)));
  }));
  router.post('/email-history/:id/retry', asyncRoute(async (req, res) => {
    await service.retryEmail(actorOf(req), validate(emailIdSchema, req.params).id);
    res.status(204).end();
  }));
  return router;
}
