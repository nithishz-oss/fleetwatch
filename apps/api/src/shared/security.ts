import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { ForbiddenError } from './errors';

/** Adds an X-Request-Id to every request and response (reuses a valid incoming one). */
export function requestId(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.header('x-request-id');
  const id = incoming && /^[\w-]{8,64}$/.test(incoming) ? incoming : randomUUID();
  res.setHeader('X-Request-Id', id);
  (req as Request & { id: string }).id = id;
  next();
}

/** CSRF guard on top of SameSite=Strict: writes must come from our own origin when an Origin header is sent. */
export function checkOriginOnWrites(allowedOrigins: string[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const isWrite = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
    const origin = req.header('origin');
    if (isWrite && origin && !allowedOrigins.includes(origin.toLowerCase())) {
      next(new ForbiddenError('This request came from another website and was blocked.'));
      return;
    }
    next();
  };
}
