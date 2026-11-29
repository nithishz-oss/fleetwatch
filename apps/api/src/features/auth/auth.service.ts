import bcrypt from 'bcryptjs';
import type { UserDto } from '@fleet/contracts';
import type { Db } from '@fleet/db';
import { UnauthorizedError } from '../../shared/errors';
import { createUsersRepo, toUserDto } from '../users/users.repo';

// Compared against when the email is unknown, so response time doesn't reveal which emails exist.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 12);

export function createAuthService(deps: { db: Db }) {
  const repo = createUsersRepo(deps.db);
  return {
    async signIn(email: string, password: string): Promise<UserDto> {
      const user = await repo.findByEmail(email);
      const passwordMatches = await bcrypt.compare(password, user?.password_hash ?? DUMMY_HASH);
      if (!user || !passwordMatches || !user.is_active) throw new UnauthorizedError('Invalid email or password');
      await repo.recordLogin(user.id);
      return toUserDto(user);
    },
    async getUser(userId: string): Promise<UserDto> {
      const user = await repo.findById(userId);
      if (!user) throw new UnauthorizedError();
      return toUserDto(user);
    },
    async updateProfile(userId: string, changes: { name?: string; timezone?: string }): Promise<UserDto> {
      return toUserDto(await repo.updateProfile(userId, changes));
    },
  };
}
