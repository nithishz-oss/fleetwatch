import { Router } from 'express';
import { asyncRoute } from '../../shared/http';
import type { createDashboardService } from './dashboard.service';

export function dashboardRoutes(service: ReturnType<typeof createDashboardService>): Router {
  const router = Router();
  router.get('/dashboard/summary', asyncRoute(async (_req, res) => {
    res.json(await service.getSummary());
  }));
  return router;
}
