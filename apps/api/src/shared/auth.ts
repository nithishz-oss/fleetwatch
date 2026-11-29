import jwt from 'jsonwebtoken';
import type { NextFunction, Request, Response } from 'express';
import type { Role } from '@fleet/contracts';
import type { Queryable } from '@fleet/db';
import { UnauthorizedError } from './errors';
import type { AuthedRequest } from './http';

export const SESSION_COOKIE = 'fw_session';
export const SESSION_HOURS = 8;

interface SessionToken {
  sub: string;
  role: Role;
}

export function signSession(userId: string, role: Role, secret: string): string {
  return jwt.sign({ sub: userId, role } satisfies SessionToken, secret, { expiresIn: `${SESSION_HOURS}h` });
}

export function sessionCookieOptions(isProduction: boolean) {
  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'strict' as const,
    maxAge: SESSION_HOURS * 3_600_000,
    path: '/',
  };
}

function readUserId(req: Request, secret: string): string | null {
  const token = req.cookies?.[SESSION_COOKIE];
  if (typeof token !== 'string') return null;
  try {
    const payload = jwt.verify(token, secret) as SessionToken;
    return payload.sub;
  } catch {
    return null;
  }
}

/**
 * Verifies the session cookie and loads the user on every request,
 * so a removed user or changed role takes effect immediately.
 */
export function requireAuth(db: Queryable, secret: string) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const userId = readUserId(req, secret);
      if (!userId) throw new UnauthorizedError();
      const { rows } = await db.query('SELECT id, name, email, role FROM users WHERE id = $1 AND is_active', [userId]);
      if (rows.length === 0) throw new UnauthorizedError('Your session has ended. Please sign in again.');
      (req as AuthedRequest).actor = rows[0];
      next();
    } catch (error) {
      next(error);
    }
  };
}
