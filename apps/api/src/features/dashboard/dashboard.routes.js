import { Router } from 'express';
import { asyncRoute } from '../../shared/http.js';

export function dashboardRoutes(service) {
  const router = Router();
  router.get(
    '/dashboard/summary',
    asyncRoute(async (_req, res) => {
      res.json(await service.getSummary());
    }),
  );
  return router;
}
