import { createHash } from 'node:crypto';
import type { ResumeDto } from '@shortlist/contracts';
import type pg from 'pg';

export type DbClient = Pick<pg.Pool, 'query'> | Pick<pg.PoolClient, 'query'>;

export type ResumeRow = {
  id: string;
  label: string;
  original_filename: string;
  storage_key: string;
  sha256: string;
  byte_size: number;
  extracted_text: string;
  scrubbed_text: string;
  created_at: Date;
  updated_at: Date;
};

export type ActiveResume = {
  id: string;
  label: string;
  sha256: string;
  scrubbedText: string;
};

export function mapResumeRow(row: ResumeRow): ResumeDto {
  return {
    id: row.id,
    label: row.label,
    originalFilename: row.original_filename,
    sha256: row.sha256,
    byteSize: row.byte_size,
    extractedText: row.extracted_text,
    scrubbedText: row.scrubbed_text,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export async function getActiveResumes(pool: pg.Pool): Promise<ActiveResume[]> {
  const result = await pool.query<{
    id: string;
    label: string;
    sha256: string;
    scrubbed_text: string;
  }>(
    `SELECT id, label, sha256, scrubbed_text
     FROM resumes
     ORDER BY created_at ASC, id ASC`,
  );
  return result.rows.map((row) => ({
    id: row.id,
    label: row.label,
    sha256: row.sha256,
    scrubbedText: row.scrubbed_text,
  }));
}

export function computeResumeSetHash(
  resumes: ReadonlyArray<Pick<ActiveResume, 'id' | 'sha256'>>,
): string {
  const sorted = [...resumes].sort((a, b) => {
    if (a.id < b.id) return -1;
    if (a.id > b.id) return 1;
    if (a.sha256 < b.sha256) return -1;
    if (a.sha256 > b.sha256) return 1;
    return 0;
  });
  const payload = JSON.stringify(sorted.map((entry) => [entry.id, entry.sha256]));
  return createHash('sha256').update(payload, 'utf8').digest('hex');
}

export async function hasRunningIngestRun(db: DbClient): Promise<boolean> {
  const result = await db.query<{ exists: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM ingest_runs WHERE status = 'running') AS exists`,
  );
  return Boolean(result.rows[0]?.exists);
}

export async function listResumeRows(db: DbClient): Promise<ResumeRow[]> {
  const result = await db.query<ResumeRow>(
    `SELECT
       id,
       label,
       original_filename,
       storage_key,
       sha256,
       byte_size,
       extracted_text,
       scrubbed_text,
       created_at,
       updated_at
     FROM resumes
     ORDER BY created_at ASC, id ASC`,
  );
  return result.rows;
}

export async function findResumeRowById(
  db: DbClient,
  id: string,
  options: { forUpdate?: boolean } = {},
): Promise<ResumeRow | null> {
  const lock = options.forUpdate ? ' FOR UPDATE' : '';
  const result = await db.query<ResumeRow>(
    `SELECT
       id,
       label,
       original_filename,
       storage_key,
       sha256,
       byte_size,
       extracted_text,
       scrubbed_text,
       created_at,
       updated_at
     FROM resumes
     WHERE id = $1${lock}`,
    [id],
  );
  return result.rows[0] ?? null;
}

export async function findResumeBySha256(
  db: DbClient,
  sha256: string,
  excludeId?: string,
): Promise<{ id: string } | null> {
  const result = excludeId
    ? await db.query<{ id: string }>(
        'SELECT id FROM resumes WHERE sha256 = $1 AND id <> $2 LIMIT 1',
        [sha256, excludeId],
      )
    : await db.query<{ id: string }>('SELECT id FROM resumes WHERE sha256 = $1 LIMIT 1', [sha256]);
  return result.rows[0] ?? null;
}

export async function lockOwnerForResumeCreate(client: pg.PoolClient): Promise<void> {
  await client.query('SELECT 1 FROM users WHERE id = 1 FOR UPDATE');
}

export async function countResumes(db: DbClient): Promise<number> {
  const result = await db.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM resumes');
  return Number(result.rows[0]?.count ?? '0');
}

export async function insertResumeRow(
  client: pg.PoolClient,
  input: {
    label: string;
    originalFilename: string;
    storageKey: string;
    sha256: string;
    byteSize: number;
    extractedText: string;
    scrubbedText: string;
  },
): Promise<ResumeRow> {
  const result = await client.query<ResumeRow>(
    `INSERT INTO resumes (
       label,
       original_filename,
       storage_key,
       sha256,
       byte_size,
       extracted_text,
       scrubbed_text
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING
       id,
       label,
       original_filename,
       storage_key,
       sha256,
       byte_size,
       extracted_text,
       scrubbed_text,
       created_at,
       updated_at`,
    [
      input.label,
      input.originalFilename,
      input.storageKey,
      input.sha256,
      input.byteSize,
      input.extractedText,
      input.scrubbedText,
    ],
  );
  const row = result.rows[0];
  if (!row) {
    throw new Error('Failed to insert resume');
  }
  return row;
}

export async function updateResumeLabel(
  client: pg.PoolClient,
  id: string,
  label: string,
): Promise<ResumeRow | null> {
  const result = await client.query<ResumeRow>(
    `UPDATE resumes
     SET label = $2,
         updated_at = now()
     WHERE id = $1
     RETURNING
       id,
       label,
       original_filename,
       storage_key,
       sha256,
       byte_size,
       extracted_text,
       scrubbed_text,
       created_at,
       updated_at`,
    [id, label],
  );
  return result.rows[0] ?? null;
}

export async function replaceResumeRowAndClearRefs(
  client: pg.PoolClient,
  id: string,
  input: {
    label: string;
    originalFilename: string;
    storageKey: string;
    sha256: string;
    byteSize: number;
    extractedText: string;
    scrubbedText: string;
  },
): Promise<ResumeRow | null> {
  const result = await client.query<ResumeRow>(
    `UPDATE resumes
     SET label = $2,
         original_filename = $3,
         storage_key = $4,
         sha256 = $5,
         byte_size = $6,
         extracted_text = $7,
         scrubbed_text = $8,
         updated_at = now()
     WHERE id = $1
     RETURNING
       id,
       label,
       original_filename,
       storage_key,
       sha256,
       byte_size,
       extracted_text,
       scrubbed_text,
       created_at,
       updated_at`,
    [
      id,
      input.label,
      input.originalFilename,
      input.storageKey,
      input.sha256,
      input.byteSize,
      input.extractedText,
      input.scrubbedText,
    ],
  );
  const updated = result.rows[0] ?? null;
  if (!updated) {
    return null;
  }

  // Clear live foreign keys on file replacement while preserving *_resume_label snapshots.
  await client.query(
    'UPDATE job_scores SET recommended_resume_id = NULL WHERE recommended_resume_id = $1',
    [id],
  );
  await client.query(
    'UPDATE applications SET chosen_resume_id = NULL WHERE chosen_resume_id = $1',
    [id],
  );

  return updated;
}

export async function deleteResumeRow(
  client: pg.PoolClient,
  id: string,
): Promise<{ storage_key: string } | null> {
  const result = await client.query<{ storage_key: string }>(
    'DELETE FROM resumes WHERE id = $1 RETURNING storage_key',
    [id],
  );
  return result.rows[0] ?? null;
}
