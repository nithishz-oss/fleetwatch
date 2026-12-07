import { Router } from 'express';
import {
  createVesselSchema,
  idParamsSchema,
  updateVesselSchema,
  vesselSuggestQuerySchema,
  vesselsQuerySchema,
} from '@fleet/contracts';
import { actorOf, asyncRoute, sendCreated } from '../../shared/http.js';
import { validate } from '../../shared/validate.js';

export function vesselsRoutes(service) {
  const router = Router();
  router.get(
    '/vessels',
    asyncRoute(async (req, res) => {
      res.json(await service.listVessels(validate(vesselsQuerySchema, req.query)));
    }),
  );
  router.get(
    '/vessels/suggest',
    asyncRoute(async (req, res) => {
      res.json(await service.suggestVessels(validate(vesselSuggestQuerySchema, req.query).q));
    }),
  );
  router.get(
    '/vessels/:id',
    asyncRoute(async (req, res) => {
      res.json(await service.getVessel(validate(idParamsSchema, req.params).id));
    }),
  );
  router.post(
    '/vessels',
    asyncRoute(async (req, res) => {
      const vessel = await service.createVessel(actorOf(req), validate(createVesselSchema, req.body));
      sendCreated(res, `/api/v1/vessels/${vessel.id}`, vessel);
    }),
  );
  router.patch(
    '/vessels/:id',
    asyncRoute(async (req, res) => {
      const { id } = validate(idParamsSchema, req.params);
      res.json(await service.updateVessel(actorOf(req), id, validate(updateVesselSchema, req.body)));
    }),
  );
  router.post(
    '/vessels/:id/retire',
    asyncRoute(async (req, res) => {
      res.json(await service.retireVessel(actorOf(req), validate(idParamsSchema, req.params).id));
    }),
  );
  return router;
}
