import {
  APPLIED_STATUSES,
  VIEW_STATUSES,
  type ApplicationDto,
  type ApplicationStatus,
  type IngestStatus,
  type IngestTrigger,
  type PatchApplicationRequest,
  type ViewsSummaryDto,
} from '@shortlist/contracts';
import type pg from 'pg';
import { AppError, withTransaction } from '../../core/index.js';

const ARCHIVE_STATUS_SET = new Set<ApplicationStatus>(VIEW_STATUSES.archive);
const APPLIED_STATUS_SET = new Set<ApplicationStatus>(APPLIED_STATUSES);

type ApplicationDbRow = {
  job_id: string;
  status: ApplicationStatus;
  chosen_resume_id: string | null;
  chosen_resume_label: string | null;
  follow_up_date: string | null;
  notes: string;
  applied_at: Date | string | null;
  closed_at: Date | string | null;
  updated_at: Date | string;
};

type SummaryCountsRow = {
  overdue_follow_ups: number;
  active_interviews: number;
  unreviewed_matches: number;
};

type LastRunRow = {
  id: string;
  trigger: IngestTrigger;
  status: IngestStatus;
  started_at: Date | string;
  finished_at: Date | string | null;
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

function mapApplicationRow(row: ApplicationDbRow): ApplicationDto {
  return {
    jobId: row.job_id,
    status: row.status,
    chosenResumeId: row.chosen_resume_id,
    chosenResumeLabel: row.chosen_resume_label,
    followUpDate: row.follow_up_date,
    notes: row.notes,
    appliedAt: toNullableIso(row.applied_at),
    closedAt: toNullableIso(row.closed_at),
    updatedAt: toIso(row.updated_at),
  };
}

export function formatDateInTimeZone(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const year = parts.find((part) => part.type === 'year')?.value;
  const month = parts.find((part) => part.type === 'month')?.value;
  const day = parts.find((part) => part.type === 'day')?.value;
  if (!year || !month || !day) {
    throw new Error(`Failed to format date in timezone: ${timeZone}`);
  }
  return `${year}-${month}-${day}`;
}

export async function patchApplicationRow(
  pool: pg.Pool,
  jobId: string,
  input: PatchApplicationRequest,
): Promise<ApplicationDto> {
  return withTransaction(pool, async (client) => {
    const existingResult = await client.query<ApplicationDbRow>(
      `
      SELECT
        job_id,
        status,
        chosen_resume_id,
        chosen_resume_label,
        TO_CHAR(follow_up_date, 'YYYY-MM-DD') AS follow_up_date,
        notes,
        applied_at,
        closed_at,
        updated_at
      FROM applications
      WHERE job_id = $1
      FOR UPDATE
      `,
      [jobId],
    );
    const current = existingResult.rows[0];
    if (!current) {
      throw new AppError(404, 'NOT_FOUND', 'Application not found');
    }

    const nextStatus = input.status ?? current.status;
    const wasArchive = ARCHIVE_STATUS_SET.has(current.status);
    const isArchive = ARCHIVE_STATUS_SET.has(nextStatus);

    let nextChosenResumeId = current.chosen_resume_id;
    let nextChosenResumeLabel = current.chosen_resume_label;
    if (input.chosenResumeId === null) {
      nextChosenResumeId = null;
      nextChosenResumeLabel = null;
    } else if (input.chosenResumeId !== undefined) {
      const resumeResult = await client.query<{ id: string; label: string }>(
        `SELECT id, label FROM resumes WHERE id = $1`,
        [input.chosenResumeId],
      );
      const resume = resumeResult.rows[0];
      if (!resume) {
        throw new AppError(404, 'NOT_FOUND', 'Selected resume not found');
      }
      nextChosenResumeId = resume.id;
      nextChosenResumeLabel = resume.label;
    }

    const nextFollowUpDate = isArchive
      ? null
      : input.followUpDate !== undefined
        ? input.followUpDate
        : current.follow_up_date;

    const nextNotes = input.notes !== undefined ? input.notes : current.notes;
    const shouldSetAppliedAt = APPLIED_STATUS_SET.has(nextStatus);
    const closedAtMode =
      !wasArchive && isArchive ? 'set' : wasArchive && isArchive ? 'keep' : 'clear';

    const updatedResult = await client.query<ApplicationDbRow>(
      `
      UPDATE applications
      SET
        status = $2,
        chosen_resume_id = $3,
        chosen_resume_label = $4,
        follow_up_date = $5::date,
        notes = $6,
        applied_at = CASE WHEN $7 THEN COALESCE(applied_at, now()) ELSE applied_at END,
        closed_at = CASE
          WHEN $8 = 'set' THEN now()
          WHEN $8 = 'keep' THEN closed_at
          ELSE NULL
        END,
        updated_at = now()
      WHERE job_id = $1
      RETURNING
        job_id,
        status,
        chosen_resume_id,
        chosen_resume_label,
        TO_CHAR(follow_up_date, 'YYYY-MM-DD') AS follow_up_date,
        notes,
        applied_at,
        closed_at,
        updated_at
      `,
      [
        jobId,
        nextStatus,
        nextChosenResumeId,
        nextChosenResumeLabel,
        nextFollowUpDate,
        nextNotes,
        shouldSetAppliedAt,
        closedAtMode,
      ],
    );
    const updated = updatedResult.rows[0];
    if (!updated) {
      throw new AppError(404, 'NOT_FOUND', 'Application not found');
    }

    if (nextStatus !== current.status) {
      await client.query(
        `
        INSERT INTO application_events (job_id, event_type, from_status, to_status, metadata, created_at)
        VALUES ($1, 'status_changed', $2, $3, '{}'::jsonb, clock_timestamp())
        `,
        [jobId, current.status, nextStatus],
      );
    }

    if (nextFollowUpDate !== current.follow_up_date) {
      if (nextFollowUpDate !== null) {
        await client.query(
          `
          INSERT INTO application_events (job_id, event_type, from_status, to_status, metadata, created_at)
          VALUES ($1, 'follow_up_set', $2, $3, $4::jsonb, clock_timestamp())
          `,
          [jobId, current.status, nextStatus, JSON.stringify({ followUpDate: nextFollowUpDate })],
        );
      } else {
        await client.query(
          `
          INSERT INTO application_events (job_id, event_type, from_status, to_status, metadata, created_at)
          VALUES ($1, 'follow_up_cleared', $2, $3, $4::jsonb, clock_timestamp())
          `,
          [
            jobId,
            current.status,
            nextStatus,
            JSON.stringify({ previousFollowUpDate: current.follow_up_date }),
          ],
        );
      }
    }

    return mapApplicationRow(updated);
  });
}

export async function getViewsSummaryRow(
  pool: pg.Pool,
  ownerTz: string,
  now: Date = new Date(),
): Promise<ViewsSummaryDto> {
  const today = formatDateInTimeZone(now, ownerTz);
  const [countsResult, lastRunResult] = await Promise.all([
    pool.query<SummaryCountsRow>(
      `
      SELECT
        COUNT(*) FILTER (WHERE follow_up_date IS NOT NULL AND follow_up_date < $1::date)::int AS overdue_follow_ups,
        COUNT(*) FILTER (WHERE status = 'interview')::int AS active_interviews,
        COUNT(*) FILTER (WHERE status = 'new')::int AS unreviewed_matches
      FROM applications
      `,
      [today],
    ),
    pool.query<LastRunRow>(
      `
      SELECT id, trigger, status, started_at, finished_at
      FROM ingest_runs
      ORDER BY started_at DESC, id DESC
      LIMIT 1
      `,
    ),
  ]);

  const counts = countsResult.rows[0];
  const lastRun = lastRunResult.rows[0];

  return {
    overdueFollowUps: counts?.overdue_follow_ups ?? 0,
    activeInterviews: counts?.active_interviews ?? 0,
    unreviewedMatches: counts?.unreviewed_matches ?? 0,
    lastRun: lastRun
      ? {
          id: lastRun.id,
          trigger: lastRun.trigger,
          status: lastRun.status,
          startedAt: toIso(lastRun.started_at),
          finishedAt: toNullableIso(lastRun.finished_at),
        }
      : null,
  };
}
