import jwt from 'jsonwebtoken';
import { UnauthorizedError } from './errors.js';

export const SESSION_COOKIE = 'fw_session';
export const SESSION_HOURS = 8;
const ALGORITHM = 'HS256';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The token names the user and their server-side session row (jti). */
export function signSession(sessionId, userId, role, secret) {
  return jwt.sign({ sub: userId, role }, secret, {
    algorithm: ALGORITHM,
    expiresIn: `${SESSION_HOURS}h`,
    jwtid: sessionId,
  });
}

export function sessionCookieOptions(isProduction) {
  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'strict',
    maxAge: SESSION_HOURS * 3_600_000,
    path: '/',
  };
}

/** { userId, sessionId } from a valid session cookie, or null. Only HS256 tokens with an expiry are accepted. */
export function readSession(req, secret) {
  const token = req.cookies?.[SESSION_COOKIE];
  if (typeof token !== 'string') return null;
  try {
    const payload = jwt.verify(token, secret, { algorithms: [ALGORITHM] });
    const isValid =
      typeof payload.exp === 'number' &&
      typeof payload.sub === 'string' &&
      UUID.test(payload.sub) &&
      typeof payload.jti === 'string' &&
      UUID.test(payload.jti);
    return isValid ? { userId: payload.sub, sessionId: payload.jti } : null;
  } catch {
    return null;
  }
}

/**
 * Verifies the session cookie and loads the user and their session on every request,
 * so signing out, a removed user or a changed role takes effect immediately.
 */
export function requireAuth(db, secret) {
  return async (req, _res, next) => {
    try {
      const session = readSession(req, secret);
      if (!session) throw new UnauthorizedError();
      const { rows } = await db.query(
        `SELECT u.id, u.name, u.email, u.role FROM users u
         JOIN user_sessions s ON s.user_id = u.id AND s.id = $2 AND s.expires_at > now()
         WHERE u.id = $1 AND u.is_active`,
        [session.userId, session.sessionId],
      );
      if (rows.length === 0) throw new UnauthorizedError('Your session has ended. Please sign in again.');
      req.actor = rows[0];
      req.sessionId = session.sessionId;
      next();
    } catch (error) {
      next(error);
    }
  };
}
