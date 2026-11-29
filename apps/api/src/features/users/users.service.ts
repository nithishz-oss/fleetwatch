import bcrypt from 'bcryptjs';
import { LIMITS, type Paged, type UserDto, createUserSchema, updateUserSchema } from '@fleet/contracts';
import { type Db, withTransaction } from '@fleet/db';
import type { z } from 'zod';
import { ConflictError, LimitReachedError, NotFoundError } from '../../shared/errors';
import type { Actor } from '../../shared/http';
import { offsetFor, toPaged, type PageRequest } from '../../shared/pagination';
import { assertCan } from '../../shared/rbac';
import { createUsersRepo, toUserDto } from './users.repo';

export const BCRYPT_COST = 12;

export function createUsersService(deps: { db: Db; emailDomainAllowed: (email: string) => boolean }) {
  const repo = createUsersRepo(deps.db);

  async function assertNotRemovingLastAdmin(target: UserDto, changes: z.infer<typeof updateUserSchema>, client: Db | import('@fleet/db').DbClient) {
    const losesAdmin = (changes.role && changes.role !== 'ADMIN') || changes.isActive === false;
    if (target.role !== 'ADMIN' || !target.isActive || !losesAdmin) return;
    if ((await repo.countActiveAdmins(client)) <= 1) {
      throw new ConflictError("This is the only admin. Make someone else an admin first, then change this person.");
    }
  }

  return {
    async listUsers(actor: Actor, page: PageRequest): Promise<Paged<UserDto>> {
      assertCan(actor, 'administer');
      const { rows, total } = await repo.listPage(page.pageSize, offsetFor(page));
      return toPaged(rows.map(toUserDto), total, page);
    },

    async createUser(actor: Actor, input: z.infer<typeof createUserSchema>): Promise<UserDto> {
      assertCan(actor, 'administer');
      if ((await repo.countAll()) >= LIMITS.maxUsers) throw new LimitReachedError(`You can have up to ${LIMITS.maxUsers} users.`);
      if (!deps.emailDomainAllowed(input.email)) throw new ConflictError('Only company email addresses can be added.', 'email');
      if (await repo.findByEmail(input.email)) throw new ConflictError('Someone already uses this email address.', 'email');
      const passwordHash = await bcrypt.hash(input.password, BCRYPT_COST);
      return toUserDto(await repo.insert({ ...input, passwordHash }));
    },

    async updateUser(actor: Actor, userId: string, changes: z.infer<typeof updateUserSchema>): Promise<UserDto> {
      assertCan(actor, 'administer');
      return withTransaction(deps.db, async (client) => {
        await client.query('LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE');
        const existing = await repo.findById(userId, client);
        if (!existing) throw new NotFoundError('user');
        await assertNotRemovingLastAdmin(toUserDto(existing), changes, client);
        return toUserDto(await repo.update(userId, changes, client));
      });
    },
  };
}
