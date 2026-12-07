import { iso } from '../../shared/time.js';

export function toUserDto(row) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    isActive: row.is_active,
    timezone: row.timezone,
    lastLoginAt: iso(row.last_login_at),
    createdAt: row.created_at.toISOString(),
  };
}

export function createUsersRepo(db) {
  return {
    async findByEmail(email) {
      const { rows } = await db.query('SELECT * FROM users WHERE email = $1', [email]);
      return rows[0] ?? null;
    },
    async findById(id, client = db) {
      const { rows } = await client.query('SELECT * FROM users WHERE id = $1', [id]);
      return rows[0] ?? null;
    },
    async listPage(limit, offset) {
      const { rows } = await db.query(
        'SELECT *, count(*) OVER () AS total FROM users ORDER BY is_active DESC, name LIMIT $1 OFFSET $2',
        [limit, offset],
      );
      return { rows, total: rows[0]?.total ?? (offset > 0 ? await this.countAll() : 0) };
    },
    async countAll() {
      const { rows } = await db.query('SELECT count(*) AS count FROM users');
      return rows[0].count;
    },
    async countActiveAdmins(client = db) {
      const { rows } = await client.query("SELECT count(*) AS count FROM users WHERE role = 'ADMIN' AND is_active");
      return rows[0].count;
    },
    async insert(user) {
      const { rows } = await db.query(
        'INSERT INTO users (name, email, role, password_hash) VALUES ($1, $2, $3, $4) RETURNING *',
        [user.name, user.email, user.role, user.passwordHash],
      );
      return rows[0];
    },
    async update(id, changes, client = db) {
      const { rows } = await client.query(
        `UPDATE users SET role = coalesce($2, role), is_active = coalesce($3, is_active) WHERE id = $1 RETURNING *`,
        [id, changes.role ?? null, changes.isActive ?? null],
      );
      return rows[0];
    },
    async updateProfile(id, changes) {
      const { rows } = await db.query(
        `UPDATE users SET name = coalesce($2, name), timezone = CASE WHEN $3::boolean THEN $4 ELSE timezone END
         WHERE id = $1 RETURNING *`,
        [id, changes.name ?? null, changes.timezone !== undefined, changes.timezone ?? null],
      );
      return rows[0];
    },
    async updatePassword(id, passwordHash, client = db) {
      await client.query('UPDATE users SET password_hash = $2 WHERE id = $1', [id, passwordHash]);
    },
    async recordLogin(id) {
      await db.query('UPDATE users SET last_login_at = now() WHERE id = $1', [id]);
    },
  };
}
