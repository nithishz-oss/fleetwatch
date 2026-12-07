import { roleCan } from '@fleet/contracts';
import { ForbiddenError } from './errors.js';

/** Throws 403 unless the user's role allows the action. Called by services (not only hidden buttons). */
export function assertCan(actor, permission) {
  if (!roleCan(actor.role, permission)) throw new ForbiddenError();
}
