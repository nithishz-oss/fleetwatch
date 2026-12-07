import { Router } from 'express';
import {
  createUserSchema,
  idParamsSchema,
  resetPasswordSchema,
  updateUserSchema,
  usersQuerySchema,
} from '@fleet/contracts';
import { actorOf, asyncRoute, sendCreated } from '../../shared/http.js';
import { validate } from '../../shared/validate.js';

export function usersRoutes(service) {
  const router = Router();
  router.get(
    '/users',
    asyncRoute(async (req, res) => {
      res.json(await service.listUsers(actorOf(req), validate(usersQuerySchema, req.query)));
    }),
  );
  router.post(
    '/users',
    asyncRoute(async (req, res) => {
      const user = await service.createUser(actorOf(req), validate(createUserSchema, req.body));
      sendCreated(res, `/api/v1/users/${user.id}`, user);
    }),
  );
  router.patch(
    '/users/:id',
    asyncRoute(async (req, res) => {
      const { id } = validate(idParamsSchema, req.params);
      res.json(await service.updateUser(actorOf(req), id, validate(updateUserSchema, req.body)));
    }),
  );
  router.post(
    '/users/:id/password',
    asyncRoute(async (req, res) => {
      const { id } = validate(idParamsSchema, req.params);
      await service.resetPassword(actorOf(req), id, validate(resetPasswordSchema, req.body), req.sessionId);
      res.status(204).end();
    }),
  );
  return router;
}
