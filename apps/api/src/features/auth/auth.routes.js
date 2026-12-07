import { Router } from 'express';
import { RATE_LIMITS, loginSchema, updateMeSchema } from '@fleet/contracts';
import { SESSION_COOKIE, sessionCookieOptions, signSession } from '../../shared/auth.js';
import { actorOf, asyncRoute } from '../../shared/http.js';
import { rateLimit } from '../../shared/rateLimit.js';
import { validate } from '../../shared/validate.js';

export function authRoutes({ service, jwtSecret, isProduction, requireAuth }) {
  const router = Router();
  router.post(
    '/auth/login',
    rateLimit('login', RATE_LIMITS.loginPerMinute, 'Too many sign-in attempts. Wait a minute and try again.'),
    asyncRoute(async (req, res) => {
      const { email, password } = validate(loginSchema, req.body);
      const user = await service.signIn(email, password);
      res.cookie(SESSION_COOKIE, signSession(user.id, user.role, jwtSecret), sessionCookieOptions(isProduction));
      res.json(user);
    }),
  );
  router.post('/auth/logout', (_req, res) => {
    res.clearCookie(SESSION_COOKIE, { ...sessionCookieOptions(isProduction), maxAge: undefined });
    res.status(204).end();
  });
  router.get(
    '/auth/me',
    requireAuth,
    asyncRoute(async (req, res) => {
      res.json(await service.getUser(actorOf(req).id));
    }),
  );
  router.patch(
    '/auth/me',
    requireAuth,
    asyncRoute(async (req, res) => {
      res.json(await service.updateProfile(actorOf(req).id, validate(updateMeSchema, req.body)));
    }),
  );
  return router;
}
