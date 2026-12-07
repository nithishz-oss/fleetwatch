import bcrypt from 'bcryptjs';
import { LIMITS } from '@fleet/contracts';
import { withTransaction } from '@fleet/db';
import { ConflictError, LimitReachedError, NotFoundError } from '../../shared/errors.js';
import { offsetFor, toPaged } from '../../shared/pagination.js';
import { assertCan } from '../../shared/rbac.js';
import { createSessionsRepo } from '../auth/sessions.repo.js';
import { createUsersRepo, toUserDto } from './users.repo.js';

export const BCRYPT_COST = 12;

export function createUsersService(deps) {
  const repo = createUsersRepo(deps.db);
  const sessions = createSessionsRepo(deps.db);

  async function assertNotRemovingLastAdmin(target, changes, client) {
    const losesAdmin = (changes.role && changes.role !== 'ADMIN') || changes.isActive === false;
    if (target.role !== 'ADMIN' || !target.isActive || !losesAdmin) return;
    if ((await repo.countActiveAdmins(client)) <= 1) {
      throw new ConflictError('This is the only admin. Make someone else an admin first, then change this person.');
    }
  }

  return {
    async listUsers(actor, page) {
      assertCan(actor, 'administer');
      const { rows, total } = await repo.listPage(page.pageSize, offsetFor(page));
      return toPaged(rows.map(toUserDto), total, page);
    },

    async createUser(actor, input) {
      assertCan(actor, 'administer');
      if ((await repo.countAll()) >= LIMITS.maxUsers)
        throw new LimitReachedError(`You can have up to ${LIMITS.maxUsers} users.`);
      if (!deps.emailDomainAllowed(input.email))
        throw new ConflictError('Only company email addresses can be added.', 'email');
      if (await repo.findByEmail(input.email))
        throw new ConflictError('Someone already uses this email address.', 'email');
      const passwordHash = await bcrypt.hash(input.password, BCRYPT_COST);
      return toUserDto(await repo.insert({ ...input, passwordHash }));
    },

    async updateUser(actor, userId, changes) {
      assertCan(actor, 'administer');
      return withTransaction(deps.db, async (client) => {
        await client.query('LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE');
        const existing = await repo.findById(userId, client);
        if (!existing) throw new NotFoundError('user');
        await assertNotRemovingLastAdmin(toUserDto(existing), changes, client);
        const updated = await repo.update(userId, changes, client);
        // Removing access ends their sessions, so giving access back later doesn't revive an old cookie.
        if (changes.isActive === false) await sessions.endAllForUser(userId, client);
        return toUserDto(updated);
      });
    },

    /** Admin sets a new temporary password. Every session of that person ends (except the admin's own request). */
    async resetPassword(actor, userId, { password }, actorSessionId) {
      assertCan(actor, 'administer');
      const existing = await repo.findById(userId);
      if (!existing) throw new NotFoundError('user');
      const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
      await withTransaction(deps.db, async (client) => {
        await repo.updatePassword(userId, passwordHash, client);
        await sessions.endAllForUser(userId, client, userId === actor.id ? actorSessionId : null);
      });
    },
  };
}
