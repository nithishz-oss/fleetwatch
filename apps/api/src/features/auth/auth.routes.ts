import { Router, type RequestHandler } from 'express';
import { RATE_LIMITS, loginSchema, updateMeSchema } from '@fleet/contracts';
import { SESSION_COOKIE, sessionCookieOptions, signSession } from '../../shared/auth';
import { actorOf, asyncRoute } from '../../shared/http';
import { rateLimit } from '../../shared/rateLimit';
import { validate } from '../../shared/validate';
import type { createAuthService } from './auth.service';

interface AuthRouteDeps {
  service: ReturnType<typeof createAuthService>;
  jwtSecret: string;
  isProduction: boolean;
  requireAuth: RequestHandler;
}

export function authRoutes({ service, jwtSecret, isProduction, requireAuth }: AuthRouteDeps): Router {
  const router = Router();
  router.post('/auth/login', rateLimit('login', RATE_LIMITS.loginPerMinute, 'Too many sign-in attempts. Wait a minute and try again.'), asyncRoute(async (req, res) => {
    const { email, password } = validate(loginSchema, req.body);
    const user = await service.signIn(email, password);
    res.cookie(SESSION_COOKIE, signSession(user.id, user.role, jwtSecret), sessionCookieOptions(isProduction));
    res.json(user);
  }));
  router.post('/auth/logout', (_req, res) => {
    res.clearCookie(SESSION_COOKIE, { ...sessionCookieOptions(isProduction), maxAge: undefined });
    res.status(204).end();
  });
  router.get('/auth/me', requireAuth, asyncRoute(async (req, res) => {
    res.json(await service.getUser(actorOf(req).id));
  }));
  router.patch('/auth/me', requireAuth, asyncRoute(async (req, res) => {
    res.json(await service.updateProfile(actorOf(req).id, validate(updateMeSchema, req.body)));
  }));
  return router;
}
