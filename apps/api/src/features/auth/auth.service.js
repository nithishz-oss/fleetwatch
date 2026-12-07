import bcrypt from 'bcryptjs';
import { UnauthorizedError } from '../../shared/errors.js';
import { createUsersRepo, toUserDto } from '../users/users.repo.js';

// Compared against when the email is unknown, so response time doesn't reveal which emails exist.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 12);

export function createAuthService(deps) {
  const repo = createUsersRepo(deps.db);
  return {
    async signIn(email, password) {
      const user = await repo.findByEmail(email);
      const passwordMatches = await bcrypt.compare(password, user?.password_hash ?? DUMMY_HASH);
      if (!user || !passwordMatches || !user.is_active) throw new UnauthorizedError('Invalid email or password');
      await repo.recordLogin(user.id);
      return toUserDto(user);
    },
    async getUser(userId) {
      const user = await repo.findById(userId);
      if (!user) throw new UnauthorizedError();
      return toUserDto(user);
    },
    async updateProfile(userId, changes) {
      return toUserDto(await repo.updateProfile(userId, changes));
    },
  };
}
