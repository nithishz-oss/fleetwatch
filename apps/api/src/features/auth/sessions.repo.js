import { SESSION_HOURS } from '../../shared/auth.js';

/** Server-side session rows: a session cookie only works while its row exists and has not expired. */
export function createSessionsRepo(db) {
  return {
    async create(userId, client = db) {
      const { rows } = await client.query(
        'INSERT INTO user_sessions (user_id, expires_at) VALUES ($1, now() + make_interval(hours => $2)) RETURNING id',
        [userId, SESSION_HOURS],
      );
      return rows[0].id;
    },
    async end(sessionId, client = db) {
      await client.query('DELETE FROM user_sessions WHERE id = $1', [sessionId]);
    },
    /** Ends every session of a user, except (optionally) the one making the request. */
    async endAllForUser(userId, client = db, keepSessionId = null) {
      await client.query('DELETE FROM user_sessions WHERE user_id = $1 AND ($2::uuid IS NULL OR id <> $2::uuid)', [
        userId,
        keepSessionId,
      ]);
    },
  };
}
