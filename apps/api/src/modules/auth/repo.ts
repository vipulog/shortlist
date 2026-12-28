import type pg from 'pg';

export type DbClient = Pick<pg.Pool, 'query'> | Pick<pg.PoolClient, 'query'>;

export type OwnerRow = {
  id: number;
  email: string;
  password_hash: string;
};

export async function isSetupComplete(db: DbClient): Promise<boolean> {
  const result = await db.query<{ exists: boolean }>(
    'SELECT EXISTS (SELECT 1 FROM users WHERE id = 1) AS exists',
  );
  return Boolean(result.rows[0]?.exists);
}

export async function insertOwnerAndDefaultPreferences(
  client: pg.PoolClient,
  email: string,
  passwordHash: string,
): Promise<{ id: number; email: string }> {
  const inserted = await client.query<{ id: number; email: string }>(
    `INSERT INTO users (id, email, password_hash)
     VALUES (1, $1, $2)
     RETURNING id, email`,
    [email, passwordHash],
  );
  const row = inserted.rows[0];
  if (!row) {
    throw new Error('Failed to create owner user');
  }

  await client.query(
    `INSERT INTO preferences (id)
     VALUES (1)
     ON CONFLICT (id) DO NOTHING`,
  );

  return row;
}

export async function findOwnerByEmail(db: DbClient, email: string): Promise<OwnerRow | null> {
  const result = await db.query<OwnerRow>(
    `SELECT id, email, password_hash
     FROM users
     WHERE lower(email) = lower($1)`,
    [email],
  );
  return result.rows[0] ?? null;
}

export async function insertSession(
  db: DbClient,
  tokenHash: string,
  userId: number,
  expiresAt: Date,
): Promise<void> {
  await db.query(
    `INSERT INTO sessions (token_hash, user_id, expires_at)
     VALUES ($1, $2, $3)`,
    [tokenHash, userId, expiresAt],
  );
}

export async function findActiveSessionUser(
  db: DbClient,
  tokenHash: string,
): Promise<{ userId: number; email: string } | null> {
  const result = await db.query<{ user_id: number; email: string }>(
    `SELECT u.id AS user_id, u.email
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1
       AND s.expires_at > now()`,
    [tokenHash],
  );
  const row = result.rows[0];
  if (!row) {
    return null;
  }
  return { userId: row.user_id, email: row.email };
}

export async function deleteSessionByHash(db: DbClient, tokenHash: string): Promise<void> {
  await db.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]);
}

export async function deleteExpiredSessions(db: DbClient): Promise<void> {
  await db.query('DELETE FROM sessions WHERE expires_at <= now()');
}
