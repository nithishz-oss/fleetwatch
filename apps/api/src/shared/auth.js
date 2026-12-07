import jwt from 'jsonwebtoken';
import { UnauthorizedError } from './errors.js';

export const SESSION_COOKIE = 'fw_session';
export const SESSION_HOURS = 8;

export function signSession(userId, role, secret) {
  return jwt.sign({ sub: userId, role }, secret, { expiresIn: `${SESSION_HOURS}h` });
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

function readUserId(req, secret) {
  const token = req.cookies?.[SESSION_COOKIE];
  if (typeof token !== 'string') return null;
  try {
    const payload = jwt.verify(token, secret);
    return payload.sub;
  } catch {
    return null;
  }
}

/**
 * Verifies the session cookie and loads the user on every request,
 * so a removed user or changed role takes effect immediately.
 */
export function requireAuth(db, secret) {
  return async (req, _res, next) => {
    try {
      const userId = readUserId(req, secret);
      if (!userId) throw new UnauthorizedError();
      const { rows } = await db.query('SELECT id, name, email, role FROM users WHERE id = $1 AND is_active', [userId]);
      if (rows.length === 0) throw new UnauthorizedError('Your session has ended. Please sign in again.');
      req.actor = rows[0];
      next();
    } catch (error) {
      next(error);
    }
  };
}
