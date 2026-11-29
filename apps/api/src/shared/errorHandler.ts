import type { NextFunction, Request, Response } from 'express';
import { DomainError, TooManyRequestsError } from './errors';
import { logger } from './logger';

interface BodyParserError extends Error {
  type?: string;
  status?: number;
}

interface DatabaseError extends Error {
  code?: string;
}

const UNIQUE_VIOLATION = '23505';

function mapBodyParserError(error: BodyParserError): DomainError | null {
  if (error.type === 'entity.too.large') return new DomainError(413, 'TOO_LARGE', 'This request is too large.');
  if (error.type === 'entity.parse.failed') {
    return new DomainError(400, 'BAD_REQUEST', 'We could not read the data sent with this request. Check it and try again.');
  }
  return null;
}

/** Two people saving the same thing at once can still hit a unique index after our own checks passed. */
function mapDatabaseError(error: DatabaseError): DomainError | null {
  if (error.code === UNIQUE_VIOLATION) {
    return new DomainError(409, 'CONFLICT', 'Someone else just saved the same thing. Reload the page and try again.');
  }
  return null;
}

function toDomainError(error: unknown): DomainError | null {
  if (error instanceof DomainError) return error;
  if (!(error instanceof Error)) return null;
  return mapBodyParserError(error) ?? mapDatabaseError(error);
}

/** One error shape everywhere: { error: { code, message, details? } }. No stack traces or SQL leak out. */
export function errorHandler(error: unknown, req: Request, res: Response, _next: NextFunction): void {
  const domainError = toDomainError(error);
  if (domainError) {
    if (domainError instanceof TooManyRequestsError) res.setHeader('Retry-After', String(domainError.retryAfterSeconds));
    res.status(domainError.status).json({
      error: { code: domainError.code, message: domainError.message, details: domainError.details },
    });
    return;
  }
  logger.error({ err: error, requestId: res.getHeader('X-Request-Id'), path: req.path }, 'unexpected error');
  res.status(500).json({ error: { code: 'INTERNAL', message: 'Something went wrong on our side. Please try again.' } });
}

export function notFoundHandler(_req: Request, res: Response): void {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'This page or action does not exist.' } });
}
