import type { ZodError, ZodIssue } from 'zod';

export interface FieldProblem {
  field: string;
  message: string;
}

/** Unknown fields are reported on the field itself, so "hacker" points at "hacker", not the whole body. */
function fieldOf(issue: ZodIssue): string {
  const path = issue.code === 'unrecognized_keys' ? [...issue.path, issue.keys[0]] : issue.path;
  return path.join('.') || 'body';
}

/** Typed domain errors. Services throw these; one mapper turns them into HTTP responses. */
export class DomainError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: FieldProblem[],
  ) {
    super(message);
  }
}

export class ValidationError extends DomainError {
  constructor(message: string, details: FieldProblem[] = []) {
    super(422, 'VALIDATION_FAILED', message, details);
  }

  static fromZod(error: ZodError): ValidationError {
    // Messages are already plain English: see plainErrorMap in @fleet/contracts.
    const details = error.issues.map((issue) => ({ field: fieldOf(issue), message: issue.message }));
    return new ValidationError(details[0]?.message ?? 'Some values are not valid.', details);
  }
}

export class BadRequestError extends DomainError {
  constructor(message: string) {
    super(400, 'BAD_REQUEST', message);
  }
}

export class UnauthorizedError extends DomainError {
  constructor(message = 'Please sign in to continue.') {
    super(401, 'UNAUTHORIZED', message);
  }
}

export class ForbiddenError extends DomainError {
  constructor(message = "You don't have permission to do that.") {
    super(403, 'FORBIDDEN', message);
  }
}

export class NotFoundError extends DomainError {
  constructor(what: string) {
    super(404, 'NOT_FOUND', `We couldn't find this ${what}. It may have been removed.`);
  }
}

export class ConflictError extends DomainError {
  constructor(message: string, field?: string) {
    super(409, 'CONFLICT', message, field ? [{ field, message }] : undefined);
  }
}

export class LimitReachedError extends DomainError {
  constructor(message: string) {
    super(409, 'LIMIT_REACHED', message);
  }
}

export const TOO_MANY_REQUESTS_MESSAGE = 'Too many requests — please wait a moment and try again.';

export class TooManyRequestsError extends DomainError {
  constructor(
    readonly retryAfterSeconds: number,
    message: string = TOO_MANY_REQUESTS_MESSAGE,
  ) {
    super(429, 'TOO_MANY_REQUESTS', message);
  }
}
