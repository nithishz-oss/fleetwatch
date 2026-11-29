import { Router } from 'express';
import { createUserSchema, idParamsSchema, updateUserSchema, usersQuerySchema } from '@fleet/contracts';
import { actorOf, asyncRoute, sendCreated } from '../../shared/http';
import { validate } from '../../shared/validate';
import type { createUsersService } from './users.service';

export function usersRoutes(service: ReturnType<typeof createUsersService>): Router {
  const router = Router();
  router.get('/users', asyncRoute(async (req, res) => {
    res.json(await service.listUsers(actorOf(req), validate(usersQuerySchema, req.query)));
  }));
  router.post('/users', asyncRoute(async (req, res) => {
    const user = await service.createUser(actorOf(req), validate(createUserSchema, req.body));
    sendCreated(res, `/api/v1/users/${user.id}`, user);
  }));
  router.patch('/users/:id', asyncRoute(async (req, res) => {
    const { id } = validate(idParamsSchema, req.params);
    res.json(await service.updateUser(actorOf(req), id, validate(updateUserSchema, req.body)));
  }));
  return router;
}
