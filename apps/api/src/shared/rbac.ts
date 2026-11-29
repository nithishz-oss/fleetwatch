import { roleCan, type Permission } from '@fleet/contracts';
import { ForbiddenError } from './errors';
import type { Actor } from './http';

/** Throws 403 unless the user's role allows the action. Called by services (not only hidden buttons). */
export function assertCan(actor: Actor, permission: Permission): void {
  if (!roleCan(actor.role, permission)) throw new ForbiddenError();
}
