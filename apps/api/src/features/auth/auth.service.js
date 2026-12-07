import bcrypt from 'bcryptjs';
import { withTransaction } from '@fleet/db';
import { UnauthorizedError, ValidationError } from '../../shared/errors.js';
import { createUsersRepo, toUserDto } from '../users/users.repo.js';
import { BCRYPT_COST } from '../users/users.service.js';
import { createSessionsRepo } from './sessions.repo.js';

// Compared against when the email is unknown, so response time doesn't reveal which emails exist.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 12);

export function createAuthService(deps) {
  const repo = createUsersRepo(deps.db);
  const sessions = createSessionsRepo(deps.db);
  return {
    /** Checks the password and opens a new server-side session. */
    async signIn(email, password) {
      const user = await repo.findByEmail(email);
      const passwordMatches = await bcrypt.compare(password, user?.password_hash ?? DUMMY_HASH);
      if (!user || !passwordMatches || !user.is_active) throw new UnauthorizedError('Invalid email or password');
      await repo.recordLogin(user.id);
      const sessionId = await sessions.create(user.id);
      return { user: toUserDto(user), sessionId };
    },
    async signOut(sessionId) {
      await sessions.end(sessionId);
    },
    async getUser(userId) {
      const user = await repo.findById(userId);
      if (!user) throw new UnauthorizedError();
      return toUserDto(user);
    },
    async updateProfile(userId, changes) {
      return toUserDto(await repo.updateProfile(userId, changes));
    },
    /** Needs the current password. Keeps this session and signs the person out everywhere else. */
    async changePassword(userId, sessionId, { currentPassword, newPassword }) {
      const user = await repo.findById(userId);
      if (!user) throw new UnauthorizedError();
      if (!(await bcrypt.compare(currentPassword, user.password_hash))) {
        const message = "That isn't your current password.";
        throw new ValidationError(message, [{ field: 'currentPassword', message }]);
      }
      const passwordHash = await bcrypt.hash(newPassword, BCRYPT_COST);
      await withTransaction(deps.db, async (client) => {
        await repo.updatePassword(userId, passwordHash, client);
        await sessions.endAllForUser(userId, client, sessionId);
      });
    },
  };
}
