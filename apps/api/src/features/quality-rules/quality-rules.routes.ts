import { Router } from 'express';
import { createQualityRuleSchema, idParamsSchema, pageQuerySchema, updateQualityRuleSchema } from '@fleet/contracts';
import { actorOf, asyncRoute, sendCreated } from '../../shared/http';
import { validate } from '../../shared/validate';
import type { createQualityRulesService } from './quality-rules.service';

export function qualityRulesRoutes(service: ReturnType<typeof createQualityRulesService>): Router {
  const router = Router();
  router.get('/quality-rules', asyncRoute(async (req, res) => {
    res.json(await service.listQualityRules(validate(pageQuerySchema.strict(), req.query)));
  }));
  router.post('/quality-rules', asyncRoute(async (req, res) => {
    const rule = await service.createQualityRule(actorOf(req), validate(createQualityRuleSchema, req.body));
    sendCreated(res, `/api/v1/quality-rules/${rule.id}`, rule);
  }));
  router.patch('/quality-rules/:id', asyncRoute(async (req, res) => {
    const { id } = validate(idParamsSchema, req.params);
    res.json(await service.updateQualityRule(actorOf(req), id, validate(updateQualityRuleSchema, req.body)));
  }));
  router.delete('/quality-rules/:id', asyncRoute(async (req, res) => {
    const { id } = validate(idParamsSchema, req.params);
    await service.deleteQualityRule(actorOf(req), id);
    res.status(204).end();
  }));
  return router;
}
