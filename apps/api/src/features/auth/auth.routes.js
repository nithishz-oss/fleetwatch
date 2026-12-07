import { Router } from 'express';
import { RATE_LIMITS, changePasswordSchema, loginSchema, updateMeSchema } from '@fleet/contracts';
import { SESSION_COOKIE, readSession, sessionCookieOptions, signSession } from '../../shared/auth.js';
import { UnauthorizedError } from '../../shared/errors.js';
import { actorOf, asyncRoute } from '../../shared/http.js';
import { rateLimit } from '../../shared/rateLimit.js';
import { validate } from '../../shared/validate.js';
import { createLoginThrottle } from './loginThrottle.js';

export function authRoutes({ service, jwtSecret, isProduction, requireAuth }) {
  const router = Router();
  const throttle = createLoginThrottle({
    maxFailures: RATE_LIMITS.loginFailuresPerAccount,
    windowMs: RATE_LIMITS.loginFailureWindowMinutes * 60_000,
  });
  router.post(
    '/auth/login',
    rateLimit(
      'login',
      RATE_LIMITS.loginAttemptsPerMinutePerAddress,
      'Too many sign-in attempts from this network. Wait a minute and try again.',
    ),
    asyncRoute(async (req, res) => {
      const { email, password } = validate(loginSchema, req.body);
      throttle.assertAllowed(email);
      let signedIn;
      try {
        signedIn = await service.signIn(email, password);
      } catch (error) {
        if (error instanceof UnauthorizedError) throttle.recordFailure(email);
        throw error;
      }
      throttle.clear(email);
      const { user, sessionId } = signedIn;
      res.cookie(
        SESSION_COOKIE,
        signSession(sessionId, user.id, user.role, jwtSecret),
        sessionCookieOptions(isProduction),
      );
      res.json(user);
    }),
  );
  // Ends this browser's session on the server too, so a copied cookie stops working. Always clears the cookie.
  router.post(
    '/auth/logout',
    asyncRoute(async (req, res) => {
      const session = readSession(req, jwtSecret);
      if (session) await service.signOut(session.sessionId);
      res.clearCookie(SESSION_COOKIE, { ...sessionCookieOptions(isProduction), maxAge: undefined });
      res.status(204).end();
    }),
  );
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
  router.post(
    '/auth/me/password',
    requireAuth,
    rateLimit(
      'password',
      RATE_LIMITS.passwordAttemptsPerMinute,
      'Too many password attempts. Wait a minute and try again.',
    ),
    asyncRoute(async (req, res) => {
      await service.changePassword(actorOf(req).id, req.sessionId, validate(changePasswordSchema, req.body));
      res.status(204).end();
    }),
  );
  return router;
}
