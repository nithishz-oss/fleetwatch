import { Router } from 'express';
import { createAlertRuleSchema, idParamsSchema, pageQuerySchema, updateAlertRuleSchema } from '@fleet/contracts';
import { actorOf, asyncRoute, sendCreated } from '../../shared/http';
import { validate } from '../../shared/validate';
import type { createAlertRulesService } from './alert-rules.service';

export function alertRulesRoutes(service: ReturnType<typeof createAlertRulesService>): Router {
  const router = Router();
  router.get('/alert-rules', asyncRoute(async (req, res) => {
    res.json(await service.listAlertRules(validate(pageQuerySchema.strict(), req.query)));
  }));
  router.post('/alert-rules', asyncRoute(async (req, res) => {
    const rule = await service.createAlertRule(actorOf(req), validate(createAlertRuleSchema, req.body));
    sendCreated(res, `/api/v1/alert-rules/${rule.id}`, rule);
  }));
  router.patch('/alert-rules/:id', asyncRoute(async (req, res) => {
    const { id } = validate(idParamsSchema, req.params);
    res.json(await service.updateAlertRule(actorOf(req), id, validate(updateAlertRuleSchema, req.body)));
  }));
  router.delete('/alert-rules/:id', asyncRoute(async (req, res) => {
    await service.deleteAlertRule(actorOf(req), validate(idParamsSchema, req.params).id);
    res.status(204).end();
  }));
  router.post('/alert-rules/:id/test', asyncRoute(async (req, res) => {
    res.status(202).json(await service.sendTestEmail(actorOf(req), validate(idParamsSchema, req.params).id));
  }));
  return router;
}
