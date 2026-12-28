import {
  VIEW_STATUSES,
  type ApplicationDto,
  type ApplicationEventDto,
  type ApplicationStatus,
  type EventType,
  type JobDetailDto,
  type JobListItemDto,
  type JobListResponseDto,
  type JobScoreDto,
  type JobSource,
  type JobsQuery,
  type RubricLabel,
  type ScoringStatus,
} from '@shortlist/contracts';
import type pg from 'pg';
import { withTransaction } from '../../core/index.js';

export type ScoringContext = {
  resumeSetHash: string;
  modelId: string;
  promptVersion: string;
};

export type UpsertJobInput = {
  source: JobSource;
  upstreamSource?: string | null | undefined;
  externalId?: string | null | undefined;
  canonicalUrl?: string | null | undefined;
  applyUrl?: string | null | undefined;
  title: string;
  company: string;
  location?: string | undefined;
  jdText: string;
  postedAt?: Date | string | null | undefined;
  ingestRunId?: string | null | undefined;
};

export type JobForScoring = {
  id: string;
  source: JobSource;
  title: string;
  company: string;
  location: string;
  jdText: string;
  scoringStatus: ScoringStatus;
  scoringError: string | null;
  postedAt: string | null;
  discoveredAt: string;
};

export type RecordJobScoreInput = {
  jobId: string;
  resumeSetHash: string;
  modelId: string;
  promptVersion: string;
  score: number;
  rubricLabel: RubricLabel;
  recommendedResumeId: string | null;
  recommendedResumeLabel: string | null;
  reasoning: string;
  minYearsExp: number | null;
  riskNotes: readonly string[];
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
};

type JobListDbRow = {
  id: string;
  source: JobSource;
  upstream_source: string | null;
  external_id: string | null;
  canonical_url: string | null;
  apply_url: string | null;
  title: string;
  company: string;
  location: string;
  posted_at: Date | string | null;
  discovered_at: Date | string;
  last_seen_at: Date | string;
  scoring_status: ScoringStatus;
  scoring_error: string | null;
  ingest_run_id: string | null;
  app_job_id: string;
  app_status: ApplicationStatus;
  app_chosen_resume_id: string | null;
  app_chosen_resume_label: string | null;
  app_follow_up_date: string | null;
  app_notes: string;
  app_applied_at: Date | string | null;
  app_closed_at: Date | string | null;
  app_updated_at: Date | string;
  score_id: string | null;
  score_job_id: string | null;
  score_resume_set_hash: string | null;
  score_model_id: string | null;
  score_prompt_version: string | null;
  score_value: number | null;
  score_rubric_label: RubricLabel | null;
  score_recommended_resume_id: string | null;
  score_recommended_resume_label: string | null;
  score_reasoning: string | null;
  score_min_years_exp: number | null;
  score_risk_notes: string[] | null;
  score_input_tokens: number | null;
  score_output_tokens: number | null;
  score_latency_ms: number | null;
  score_created_at: Date | string | null;
};

type JobDetailDbRow = Omit<
  JobListDbRow,
  | 'score_id'
  | 'score_job_id'
  | 'score_resume_set_hash'
  | 'score_model_id'
  | 'score_prompt_version'
  | 'score_value'
  | 'score_rubric_label'
  | 'score_recommended_resume_id'
  | 'score_recommended_resume_label'
  | 'score_reasoning'
  | 'score_min_years_exp'
  | 'score_risk_notes'
  | 'score_input_tokens'
  | 'score_output_tokens'
  | 'score_latency_ms'
  | 'score_created_at'
> & {
  jd_text: string;
};

type JobScoreDbRow = {
  id: string;
  job_id: string;
  resume_set_hash: string;
  model_id: string;
  prompt_version: string;
  score: number;
  rubric_label: RubricLabel;
  recommended_resume_id: string | null;
  recommended_resume_label: string | null;
  reasoning: string;
  min_years_exp: number | null;
  risk_notes: string[];
  input_tokens: number;
  output_tokens: number;
  latency_ms: number;
  created_at: Date | string;
};

type ApplicationEventDbRow = {
  id: string;
  job_id: string;
  event_type: EventType;
  from_status: ApplicationStatus | null;
  to_status: ApplicationStatus | null;
  metadata: Record<string, unknown>;
  created_at: Date | string;
};

type JobForScoringDbRow = {
  id: string;
  source: JobSource;
  title: string;
  company: string;
  location: string;
  jd_text: string;
  scoring_status: ScoringStatus;
  scoring_error: string | null;
  posted_at: Date | string | null;
  discovered_at: Date | string;
};

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}

function toNullableIso(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  return toIso(value);
}

function normalizeNullableText(value: string | null | undefined): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

function isPgUniqueViolation(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && 'code' in error && error.code === '23505');
}

function mapScoreRow(row: JobScoreDbRow): JobScoreDto {
  return {
    id: row.id,
    jobId: row.job_id,
    resumeSetHash: row.resume_set_hash,
    modelId: row.model_id,
    promptVersion: row.prompt_version,
    score: row.score,
    rubricLabel: row.rubric_label,
    recommendedResumeId: row.recommended_resume_id,
    recommendedResumeLabel: row.recommended_resume_label,
    reasoning: row.reasoning,
    minYearsExp: row.min_years_exp,
    riskNotes: row.risk_notes,
    inputTokens: row.input_tokens,
    outputTokens: row.output_tokens,
    latencyMs: row.latency_ms,
    createdAt: toIso(row.created_at),
  };
}

function mapEventRow(row: ApplicationEventDbRow): ApplicationEventDto {
  return {
    id: row.id,
    jobId: row.job_id,
    eventType: row.event_type,
    fromStatus: row.from_status,
    toStatus: row.to_status,
    metadata: row.metadata,
    createdAt: toIso(row.created_at),
  };
}

function mapApplicationFromRow(row: JobDetailDbRow | JobListDbRow): ApplicationDto {
  return {
    jobId: row.app_job_id,
    status: row.app_status,
    chosenResumeId: row.app_chosen_resume_id,
    chosenResumeLabel: row.app_chosen_resume_label,
    followUpDate: row.app_follow_up_date,
    notes: row.app_notes,
    appliedAt: toNullableIso(row.app_applied_at),
    closedAt: toNullableIso(row.app_closed_at),
    updatedAt: toIso(row.app_updated_at),
  };
}

function mapLatestScoreFromListRow(row: JobListDbRow): JobScoreDto | null {
  if (
    row.score_id === null ||
    row.score_job_id === null ||
    row.score_resume_set_hash === null ||
    row.score_model_id === null ||
    row.score_prompt_version === null ||
    row.score_value === null ||
    row.score_rubric_label === null ||
    row.score_reasoning === null ||
    row.score_created_at === null
  ) {
    return null;
  }

  return {
    id: row.score_id,
    jobId: row.score_job_id,
    resumeSetHash: row.score_resume_set_hash,
    modelId: row.score_model_id,
    promptVersion: row.score_prompt_version,
    score: row.score_value,
    rubricLabel: row.score_rubric_label,
    recommendedResumeId: row.score_recommended_resume_id,
    recommendedResumeLabel: row.score_recommended_resume_label,
    reasoning: row.score_reasoning,
    minYearsExp: row.score_min_years_exp,
    riskNotes: row.score_risk_notes ?? [],
    inputTokens: row.score_input_tokens ?? 0,
    outputTokens: row.score_output_tokens ?? 0,
    latencyMs: row.score_latency_ms ?? 0,
    createdAt: toIso(row.score_created_at),
  };
}

function computeIsStale(latestScore: JobScoreDto | null, context: ScoringContext | null): boolean {
  if (!latestScore || !context) {
    return false;
  }
  return (
    latestScore.resumeSetHash !== context.resumeSetHash ||
    latestScore.modelId !== context.modelId ||
    latestScore.promptVersion !== context.promptVersion
  );
}

function mapJobForScoring(row: JobForScoringDbRow): JobForScoring {
  return {
    id: row.id,
    source: row.source,
    title: row.title,
    company: row.company,
    location: row.location,
    jdText: row.jd_text,
    scoringStatus: row.scoring_status,
    scoringError: row.scoring_error,
    postedAt: toNullableIso(row.posted_at),
    discoveredAt: toIso(row.discovered_at),
  };
}

async function findExistingJobId(
  client: pg.PoolClient,
  source: JobSource,
  externalId: string | null,
  canonicalUrl: string | null,
): Promise<string | null> {
  if (externalId !== null) {
    const byExternal = await client.query<{ id: string }>(
      `SELECT id FROM jobs WHERE source = $1 AND external_id = $2 FOR UPDATE`,
      [source, externalId],
    );
    if (byExternal.rows[0]) {
      return byExternal.rows[0].id;
    }
  }

  if (canonicalUrl !== null) {
    const byUrl = await client.query<{ id: string }>(
      `SELECT id FROM jobs WHERE canonical_url = $1 FOR UPDATE`,
      [canonicalUrl],
    );
    if (byUrl.rows[0]) {
      return byUrl.rows[0].id;
    }
  }

  return null;
}

async function refreshMatchedJob(
  client: pg.PoolClient,
  jobId: string,
  applyUrl: string | null,
  postedAt: string | null,
): Promise<void> {
  await client.query(
    `
    UPDATE jobs
    SET
      last_seen_at = now(),
      apply_url = COALESCE($2, apply_url),
      posted_at = COALESCE($3::timestamptz, posted_at)
    WHERE id = $1
    `,
    [jobId, applyUrl, postedAt],
  );
}

export async function upsertJobRow(
  pool: pg.Pool,
  input: UpsertJobInput,
): Promise<{ jobId: string; created: boolean }> {
  const upstreamSource = normalizeNullableText(input.upstreamSource);
  const externalId = normalizeNullableText(input.externalId);
  const canonicalUrl = normalizeNullableText(input.canonicalUrl);
  const applyUrl = normalizeNullableText(input.applyUrl);
  const location = input.location?.trim() ?? '';
  const postedAt = toNullableIso(input.postedAt);
  const ingestRunId = normalizeNullableText(input.ingestRunId);

  return withTransaction(pool, async (client) => {
    const existingId = await findExistingJobId(client, input.source, externalId, canonicalUrl);
    if (existingId) {
      await refreshMatchedJob(client, existingId, applyUrl, postedAt);
      return { jobId: existingId, created: false };
    }

    await client.query('SAVEPOINT upsert_job_insert');
    try {
      const inserted = await client.query<{ id: string }>(
        `
        INSERT INTO jobs (
          source,
          upstream_source,
          external_id,
          canonical_url,
          apply_url,
          title,
          company,
          location,
          jd_text,
          posted_at,
          ingest_run_id
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::timestamptz, $11::uuid)
        RETURNING id
        `,
        [
          input.source,
          upstreamSource,
          externalId,
          canonicalUrl,
          applyUrl,
          input.title.trim(),
          input.company.trim(),
          location,
          input.jdText,
          postedAt,
          ingestRunId,
        ],
      );
      const jobId = inserted.rows[0]?.id;
      if (!jobId) {
        throw new Error('Failed to insert job row');
      }

      await client.query(`INSERT INTO applications (job_id, status) VALUES ($1, 'new')`, [jobId]);
      await client.query(
        `
        INSERT INTO application_events (job_id, event_type, to_status, metadata)
        VALUES ($1, 'created', 'new', $2::jsonb)
        `,
        [jobId, JSON.stringify({ source: input.source })],
      );

      await client.query('RELEASE SAVEPOINT upsert_job_insert');
      return { jobId, created: true };
    } catch (error) {
      if (!isPgUniqueViolation(error)) {
        throw error;
      }
      await client.query('ROLLBACK TO SAVEPOINT upsert_job_insert');
      await client.query('RELEASE SAVEPOINT upsert_job_insert');

      const racedId = await findExistingJobId(client, input.source, externalId, canonicalUrl);
      if (!racedId) {
        throw error;
      }
      await refreshMatchedJob(client, racedId, applyUrl, postedAt);
      return { jobId: racedId, created: false };
    }
  });
}

export async function listJobRows(
  pool: pg.Pool,
  query: JobsQuery,
  scoringContext: ScoringContext | null,
): Promise<JobListResponseDto> {
  const params: unknown[] = [];
  const addParam = (value: unknown): string => {
    params.push(value);
    return `$${params.length}`;
  };

  const viewStatuses = [...VIEW_STATUSES[query.view]];
  const conditions: string[] = [`a.status = ANY(${addParam(viewStatuses)}::text[])`];

  const searchTerm = query.q?.trim();
  if (searchTerm) {
    const pattern = addParam(`%${escapeLikePattern(searchTerm)}%`);
    conditions.push(
      `(j.title ILIKE ${pattern} ESCAPE '\\' OR j.company ILIKE ${pattern} ESCAPE '\\' OR j.location ILIKE ${pattern} ESCAPE '\\')`,
    );
  }

  if (query.minScore !== undefined) {
    conditions.push(`ls.score >= ${addParam(query.minScore)}`);
  }

  if (query.maxYearsExp !== undefined) {
    const maxYearsParam = addParam(query.maxYearsExp);
    if (query.includeUnknownYears) {
      conditions.push(`(ls.min_years_exp <= ${maxYearsParam} OR ls.min_years_exp IS NULL)`);
    } else {
      conditions.push(`ls.min_years_exp <= ${maxYearsParam}`);
    }
  }

  if (query.source !== undefined) {
    conditions.push(`j.source = ${addParam(query.source)}`);
  }

  const fromAndWhere = `
    FROM jobs j
    INNER JOIN applications a ON a.job_id = j.id
    LEFT JOIN LATERAL (
      SELECT
        s.id,
        s.job_id,
        s.resume_set_hash,
        s.model_id,
        s.prompt_version,
        s.score,
        s.rubric_label,
        s.recommended_resume_id,
        s.recommended_resume_label,
        s.reasoning,
        s.min_years_exp,
        s.risk_notes,
        s.input_tokens,
        s.output_tokens,
        s.latency_ms,
        s.created_at
      FROM job_scores s
      WHERE s.job_id = j.id
      ORDER BY s.created_at DESC, s.id DESC
      LIMIT 1
    ) ls ON true
    WHERE ${conditions.join(' AND ')}
  `;

  const countParams = [...params];
  const orderBy =
    query.sort === 'score'
      ? 'ls.score DESC NULLS LAST, COALESCE(j.posted_at, j.discovered_at) DESC, j.id DESC'
      : 'COALESCE(j.posted_at, j.discovered_at) DESC, j.id DESC';

  const limitParam = addParam(query.limit);
  const offsetParam = addParam(query.offset);

  const [countResult, listResult] = await Promise.all([
    pool.query<{ total: number }>(`SELECT COUNT(*)::int AS total ${fromAndWhere}`, countParams),
    pool.query<JobListDbRow>(
      `
      SELECT
        j.id,
        j.source,
        j.upstream_source,
        j.external_id,
        j.canonical_url,
        j.apply_url,
        j.title,
        j.company,
        j.location,
        j.posted_at,
        j.discovered_at,
        j.last_seen_at,
        j.scoring_status,
        j.scoring_error,
        j.ingest_run_id,
        a.job_id AS app_job_id,
        a.status AS app_status,
        a.chosen_resume_id AS app_chosen_resume_id,
        a.chosen_resume_label AS app_chosen_resume_label,
        TO_CHAR(a.follow_up_date, 'YYYY-MM-DD') AS app_follow_up_date,
        a.notes AS app_notes,
        a.applied_at AS app_applied_at,
        a.closed_at AS app_closed_at,
        a.updated_at AS app_updated_at,
        ls.id AS score_id,
        ls.job_id AS score_job_id,
        ls.resume_set_hash AS score_resume_set_hash,
        ls.model_id AS score_model_id,
        ls.prompt_version AS score_prompt_version,
        ls.score AS score_value,
        ls.rubric_label AS score_rubric_label,
        ls.recommended_resume_id AS score_recommended_resume_id,
        ls.recommended_resume_label AS score_recommended_resume_label,
        ls.reasoning AS score_reasoning,
        ls.min_years_exp AS score_min_years_exp,
        ls.risk_notes AS score_risk_notes,
        ls.input_tokens AS score_input_tokens,
        ls.output_tokens AS score_output_tokens,
        ls.latency_ms AS score_latency_ms,
        ls.created_at AS score_created_at
      ${fromAndWhere}
      ORDER BY ${orderBy}
      LIMIT ${limitParam} OFFSET ${offsetParam}
      `,
      params,
    ),
  ]);

  const items: JobListItemDto[] = listResult.rows.map((row) => {
    const latestScore = mapLatestScoreFromListRow(row);
    return {
      id: row.id,
      source: row.source,
      upstreamSource: row.upstream_source,
      externalId: row.external_id,
      canonicalUrl: row.canonical_url,
      applyUrl: row.apply_url,
      title: row.title,
      company: row.company,
      location: row.location,
      postedAt: toNullableIso(row.posted_at),
      discoveredAt: toIso(row.discovered_at),
      lastSeenAt: toIso(row.last_seen_at),
      scoringStatus: row.scoring_status,
      scoringError: row.scoring_error,
      ingestRunId: row.ingest_run_id,
      isStale: computeIsStale(latestScore, scoringContext),
      latestScore,
      application: mapApplicationFromRow(row),
    };
  });

  return {
    items,
    total: countResult.rows[0]?.total ?? 0,
    limit: query.limit,
    offset: query.offset,
  };
}

export async function getJobDetailRow(
  pool: pg.Pool,
  jobId: string,
  scoringContext: ScoringContext | null,
): Promise<JobDetailDto | null> {
  const jobResult = await pool.query<JobDetailDbRow>(
    `
    SELECT
      j.id,
      j.source,
      j.upstream_source,
      j.external_id,
      j.canonical_url,
      j.apply_url,
      j.title,
      j.company,
      j.location,
      j.jd_text,
      j.posted_at,
      j.discovered_at,
      j.last_seen_at,
      j.scoring_status,
      j.scoring_error,
      j.ingest_run_id,
      a.job_id AS app_job_id,
      a.status AS app_status,
      a.chosen_resume_id AS app_chosen_resume_id,
      a.chosen_resume_label AS app_chosen_resume_label,
      TO_CHAR(a.follow_up_date, 'YYYY-MM-DD') AS app_follow_up_date,
      a.notes AS app_notes,
      a.applied_at AS app_applied_at,
      a.closed_at AS app_closed_at,
      a.updated_at AS app_updated_at
    FROM jobs j
    INNER JOIN applications a ON a.job_id = j.id
    WHERE j.id = $1
    `,
    [jobId],
  );

  const row = jobResult.rows[0];
  if (!row) {
    return null;
  }

  const [scoresResult, eventsResult] = await Promise.all([
    pool.query<JobScoreDbRow>(
      `
      SELECT
        id,
        job_id,
        resume_set_hash,
        model_id,
        prompt_version,
        score,
        rubric_label,
        recommended_resume_id,
        recommended_resume_label,
        reasoning,
        min_years_exp,
        risk_notes,
        input_tokens,
        output_tokens,
        latency_ms,
        created_at
      FROM job_scores
      WHERE job_id = $1
      ORDER BY created_at DESC, id DESC
      `,
      [jobId],
    ),
    pool.query<ApplicationEventDbRow>(
      `
      SELECT
        id,
        job_id,
        event_type,
        from_status,
        to_status,
        metadata,
        created_at
      FROM application_events
      WHERE job_id = $1
      ORDER BY created_at DESC, id DESC
      `,
      [jobId],
    ),
  ]);

  const scores = scoresResult.rows.map(mapScoreRow);
  const latestScore = scores[0] ?? null;

  return {
    id: row.id,
    source: row.source,
    upstreamSource: row.upstream_source,
    externalId: row.external_id,
    canonicalUrl: row.canonical_url,
    applyUrl: row.apply_url,
    title: row.title,
    company: row.company,
    location: row.location,
    jdText: row.jd_text,
    postedAt: toNullableIso(row.posted_at),
    discoveredAt: toIso(row.discovered_at),
    lastSeenAt: toIso(row.last_seen_at),
    scoringStatus: row.scoring_status,
    scoringError: row.scoring_error,
    ingestRunId: row.ingest_run_id,
    isStale: computeIsStale(latestScore, scoringContext),
    latestScore,
    application: mapApplicationFromRow(row),
    scores,
    events: eventsResult.rows.map(mapEventRow),
  };
}

export async function getJobForScoringRow(
  pool: pg.Pool,
  jobId: string,
): Promise<JobForScoring | null> {
  const result = await pool.query<JobForScoringDbRow>(
    `
    SELECT
      id,
      source,
      title,
      company,
      location,
      jd_text,
      scoring_status,
      scoring_error,
      posted_at,
      discovered_at
    FROM jobs
    WHERE id = $1
    `,
    [jobId],
  );
  const row = result.rows[0];
  return row ? mapJobForScoring(row) : null;
}

export async function listJobsForScoringRows(
  pool: pg.Pool,
  statuses: readonly ScoringStatus[],
  limit: number,
): Promise<JobForScoring[]> {
  if (statuses.length === 0 || limit <= 0) {
    return [];
  }
  const result = await pool.query<JobForScoringDbRow>(
    `
    SELECT
      id,
      source,
      title,
      company,
      location,
      jd_text,
      scoring_status,
      scoring_error,
      posted_at,
      discovered_at
    FROM jobs
    WHERE scoring_status = ANY($1::text[])
    ORDER BY COALESCE(posted_at, discovered_at) DESC, id DESC
    LIMIT $2
    `,
    [[...statuses], limit],
  );
  return result.rows.map(mapJobForScoring);
}

export async function countJobsByScoringStatusRows(
  pool: pg.Pool,
  statuses: readonly ScoringStatus[],
): Promise<number> {
  if (statuses.length === 0) {
    return 0;
  }
  const result = await pool.query<{ total: number }>(
    `SELECT COUNT(*)::int AS total FROM jobs WHERE scoring_status = ANY($1::text[])`,
    [[...statuses]],
  );
  return result.rows[0]?.total ?? 0;
}

export async function recordJobScoreRow(
  pool: pg.Pool,
  input: RecordJobScoreInput,
): Promise<JobScoreDto> {
  return withTransaction(pool, async (client) => {
    const scoreResult = await client.query<JobScoreDbRow>(
      `
      INSERT INTO job_scores (
        job_id,
        resume_set_hash,
        model_id,
        prompt_version,
        score,
        rubric_label,
        recommended_resume_id,
        recommended_resume_label,
        reasoning,
        min_years_exp,
        risk_notes,
        input_tokens,
        output_tokens,
        latency_ms
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::text[], $12, $13, $14)
      RETURNING
        id,
        job_id,
        resume_set_hash,
        model_id,
        prompt_version,
        score,
        rubric_label,
        recommended_resume_id,
        recommended_resume_label,
        reasoning,
        min_years_exp,
        risk_notes,
        input_tokens,
        output_tokens,
        latency_ms,
        created_at
      `,
      [
        input.jobId,
        input.resumeSetHash,
        input.modelId,
        input.promptVersion,
        input.score,
        input.rubricLabel,
        input.recommendedResumeId,
        input.recommendedResumeLabel,
        input.reasoning,
        input.minYearsExp,
        [...input.riskNotes],
        input.inputTokens,
        input.outputTokens,
        input.latencyMs,
      ],
    );
    const inserted = scoreResult.rows[0];
    if (!inserted) {
      throw new Error('Failed to insert job score');
    }

    await client.query(
      `UPDATE jobs SET scoring_status = 'scored', scoring_error = NULL WHERE id = $1`,
      [input.jobId],
    );

    return mapScoreRow(inserted);
  });
}

export async function markJobScoringFailedRow(
  pool: pg.Pool,
  jobId: string,
  errorMessage: string,
): Promise<void> {
  // Never downgrade an already-scored job when a manual re-score fails.
  await pool.query(
    `
    UPDATE jobs
    SET scoring_status = 'failed', scoring_error = $2
    WHERE id = $1 AND scoring_status <> 'scored'
    `,
    [jobId, errorMessage.slice(0, 2000)],
  );
}

export async function setJobsScoringErrorRows(
  pool: pg.Pool,
  jobIds: readonly string[],
  scoringError: string | null,
): Promise<void> {
  if (jobIds.length === 0) {
    return;
  }
  await pool.query(`UPDATE jobs SET scoring_error = $2 WHERE id = ANY($1::uuid[])`, [
    [...jobIds],
    scoringError === null ? null : scoringError.slice(0, 2000),
  ]);
}
