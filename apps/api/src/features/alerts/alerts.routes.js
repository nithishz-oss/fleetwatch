import { Router } from 'express';
import { RATE_LIMITS, addNoteSchema, alertsQuerySchema, idParamsSchema, uuidSchema } from '@fleet/contracts';
import { z } from 'zod';
import { actorOf, asyncRoute } from '../../shared/http.js';
import { rateLimit } from '../../shared/rateLimit.js';
import { validate } from '../../shared/validate.js';

const countsQuerySchema = z
  .object({ state: z.enum(['open', 'closed']).default('open'), vesselId: uuidSchema.optional() })
  .strict();

export function alertsRoutes(service) {
  const router = Router();
  router.get(
    '/alerts',
    asyncRoute(async (req, res) => {
      res.json(await service.listAlerts(validate(alertsQuerySchema, req.query)));
    }),
  );
  router.get(
    '/alerts/counts',
    asyncRoute(async (req, res) => {
      const query = validate(countsQuerySchema, req.query);
      res.json(await service.countAlerts(query.state, query.vesselId));
    }),
  );
  router.get(
    '/alerts/:id',
    asyncRoute(async (req, res) => {
      const { id } = validate(idParamsSchema, req.params);
      res.json(await service.getAlert(actorOf(req), id));
    }),
  );
  router.post(
    '/alerts/:id/acknowledge',
    asyncRoute(async (req, res) => {
      const { id } = validate(idParamsSchema, req.params);
      res.json(await service.acknowledgeAlert(actorOf(req), id));
    }),
  );
  router.post(
    '/alerts/:id/dismiss',
    asyncRoute(async (req, res) => {
      const { id } = validate(idParamsSchema, req.params);
      res.json(await service.dismissAlert(actorOf(req), id));
    }),
  );
  router.post(
    '/alerts/:id/notes',
    rateLimit('notes', RATE_LIMITS.notesPerMinute, "You're adding notes too quickly. Wait a moment and try again."),
    asyncRoute(async (req, res) => {
      const { id } = validate(idParamsSchema, req.params);
      const { body } = validate(addNoteSchema, req.body);
      res.status(201).json(await service.addNoteToAlert(actorOf(req), id, body));
    }),
  );
  return router;
}
