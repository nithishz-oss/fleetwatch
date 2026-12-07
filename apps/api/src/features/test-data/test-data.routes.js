import { Router } from 'express';
import { idParamsSchema, simulatorSpeedSchema, startScenarioSchema } from '@fleet/contracts';
import { actorOf, asyncRoute } from '../../shared/http.js';
import { validate } from '../../shared/validate.js';

export function testDataRoutes(service) {
  const router = Router();
  router.get(
    '/test-data',
    asyncRoute(async (req, res) => {
      res.json(await service.getState(actorOf(req)));
    }),
  );
  router.post(
    '/test-data/start',
    asyncRoute(async (req, res) => {
      res.json(await service.setRunning(actorOf(req), true));
    }),
  );
  router.post(
    '/test-data/stop',
    asyncRoute(async (req, res) => {
      res.json(await service.setRunning(actorOf(req), false));
    }),
  );
  router.patch(
    '/test-data/speed',
    asyncRoute(async (req, res) => {
      res.json(await service.setSpeed(actorOf(req), validate(simulatorSpeedSchema, req.body).speed));
    }),
  );
  router.get(
    '/test-data/problems',
    asyncRoute(async (req, res) => {
      res.json(await service.listProblems(actorOf(req)));
    }),
  );
  router.post(
    '/test-data/problems',
    asyncRoute(async (req, res) => {
      res.status(201).json(await service.startProblem(actorOf(req), validate(startScenarioSchema, req.body)));
    }),
  );
  router.delete(
    '/test-data/problems/:id',
    asyncRoute(async (req, res) => {
      await service.stopProblem(actorOf(req), validate(idParamsSchema, req.params).id);
      res.status(204).end();
    }),
  );
  return router;
}
