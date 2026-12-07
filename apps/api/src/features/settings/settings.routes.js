import { Router } from 'express';
import { updateSettingsSchema } from '@fleet/contracts';
import { actorOf, asyncRoute } from '../../shared/http.js';
import { validate } from '../../shared/validate.js';

export function settingsRoutes(service) {
  const router = Router();
  router.get(
    '/settings',
    asyncRoute(async (_req, res) => {
      res.json(await service.getSettings());
    }),
  );
  router.patch(
    '/settings',
    asyncRoute(async (req, res) => {
      res.json(await service.updateSettings(actorOf(req), validate(updateSettingsSchema, req.body)));
    }),
  );
  router.get(
    '/system/info',
    asyncRoute(async (_req, res) => {
      res.json(await service.getSystemInfo());
    }),
  );
  return router;
}
