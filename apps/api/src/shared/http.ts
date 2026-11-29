import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { Role } from '@fleet/contracts';

/** The signed-in user attached to each authenticated request. */
export interface Actor {
  id: string;
  name: string;
  email: string;
  role: Role;
}

export interface AuthedRequest extends Request {
  actor?: Actor;
}

/** Lets route handlers be async: rejected promises go to the error handler. */
export function asyncRoute(handler: (req: AuthedRequest, res: Response) => Promise<unknown>): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    handler(req as AuthedRequest, res).catch(next);
  };
}

/** Returns the signed-in user; requireAuth runs first so it is always present. */
export function actorOf(req: AuthedRequest): Actor {
  if (!req.actor) throw new Error('requireAuth middleware missing');
  return req.actor;
}

/** 201 Created with a Location header (REST convention). */
export function sendCreated(res: Response, location: string, body: unknown): void {
  res.status(201).location(location).json(body);
}
