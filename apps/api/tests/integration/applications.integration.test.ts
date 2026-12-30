import { applicationDtoSchema, viewsSummarySchema } from '@shortlist/contracts';
import express, { type Express } from 'express';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createCsrfGuard, createErrorHandler, createLogger } from '../../src/core/index.js';
import {
  createApplicationsRouter,
  createViewsRouter,
  getViewsSummary,
} from '../../src/modules/applications/index.js';
import { upsertDiscoveredJob } from '../../src/modules/jobs/index.js';
import { createTestPool, resetTestDatabase } from '../helpers/db.js';
import { createTestRequest } from '../helpers/request.js';

function createTestApp(pool: pg.Pool, ownerTz: string = 'Asia/Kolkata'): Express {
  const app = express();
  const logger = createLogger();
  app.use(express.json({ limit: '512kb' }));
  app.use(createCsrfGuard(['http://localhost:5173']));
  app.use('/api/applications', createApplicationsRouter({ pool }));
  app.use('/api/views', createViewsRouter({ pool, ownerTz }));
  app.use(createErrorHandler(logger));
  return app;
}

describe('applications module integration', () => {
  let pool: pg.Pool;

  beforeAll(() => {
    pool = createTestPool();
  });

  beforeEach(async () => {
    await resetTestDatabase(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  it('supports unrestricted jumps, preserves applied_at on reopen, and handles Archive closed_at & follow_up_date', async () => {
    const { jobId } = await upsertDiscoveredJob(pool, {
      source: 'freehire',
      externalId: 'app-lifecycle-1',
      title: 'Staff Engineer',
      company: 'Acme',
      jdText: 'Lifecycle test JD.',
    });

    const app = createTestApp(pool);
    const req = createTestRequest(app);

    // Jump directly from new -> interview and set a follow-up date.
    const interviewRes = await req.patch(`/api/applications/${jobId}`).send({
      status: 'interview',
      followUpDate: '2027-01-10',
    });
    expect(interviewRes.status).toBe(200);
    const interviewApp = applicationDtoSchema.parse(interviewRes.body);
    expect(interviewApp.status).toBe('interview');
    expect(interviewApp.followUpDate).toBe('2027-01-10');
    expect(interviewApp.appliedAt).not.toBeNull();
    expect(interviewApp.closedAt).toBeNull();
    const originalAppliedAt = interviewApp.appliedAt;

    // Notes-only scratchpad edit emits zero events.
    const notesRes = await req.patch(`/api/applications/${jobId}`).send({
      notes: 'Spoke with recruiter.',
    });
    expect(notesRes.status).toBe(200);
    expect(applicationDtoSchema.parse(notesRes.body).notes).toBe('Spoke with recruiter.');

    // Reopen back to saved preserves applied_at.
    const reopenedRes = await req.patch(`/api/applications/${jobId}`).send({
      status: 'saved',
    });
    expect(reopenedRes.status).toBe(200);
    const reopened = applicationDtoSchema.parse(reopenedRes.body);
    expect(reopened.status).toBe('saved');
    expect(reopened.appliedAt).toBe(originalAppliedAt);

    // Entering Archive sets closed_at and clears follow_up_date even when supplied in same PATCH.
    const archiveRes = await req.patch(`/api/applications/${jobId}`).send({
      status: 'rejected',
      followUpDate: '2027-01-15',
    });
    expect(archiveRes.status).toBe(200);
    const archived = applicationDtoSchema.parse(archiveRes.body);
    expect(archived.status).toBe('rejected');
    expect(archived.followUpDate).toBeNull();
    expect(archived.closedAt).not.toBeNull();
    const originalClosedAt = archived.closedAt;

    // Archive -> Archive preserves closed_at and stays follow_up_date = null.
    const archiveAgainRes = await req.patch(`/api/applications/${jobId}`).send({
      status: 'dismissed',
      followUpDate: '2027-02-01',
    });
    expect(archiveAgainRes.status).toBe(200);
    const archivedAgain = applicationDtoSchema.parse(archiveAgainRes.body);
    expect(archivedAgain.status).toBe('dismissed');
    expect(archivedAgain.closedAt).toBe(originalClosedAt);
    expect(archivedAgain.followUpDate).toBeNull();

    // Repeat discovery upsert leaves dismissed status suppressed.
    const reseen = await upsertDiscoveredJob(pool, {
      source: 'freehire',
      externalId: 'app-lifecycle-1',
      title: 'Staff Engineer',
      company: 'Acme',
      jdText: 'Updated JD must be ignored.',
    });
    expect(reseen).toEqual({ jobId, created: false });
    const afterReseen = await pool.query<{ status: string }>(
      `SELECT status FROM applications WHERE job_id = $1`,
      [jobId],
    );
    expect(afterReseen.rows[0]?.status).toBe('dismissed');

    // Leaving Archive clears closed_at.
    const restoredRes = await req.patch(`/api/applications/${jobId}`).send({
      status: 'applied',
    });
    expect(restoredRes.status).toBe(200);
    const restored = applicationDtoSchema.parse(restoredRes.body);
    expect(restored.closedAt).toBeNull();
    expect(restored.appliedAt).toBe(originalAppliedAt);

    // Check exact event sequence (no event for scratchpad-only edit).
    const eventsResult = await pool.query<{
      event_type: string;
      from_status: string | null;
      to_status: string | null;
    }>(
      `
      SELECT event_type, from_status, to_status
      FROM application_events
      WHERE job_id = $1
      ORDER BY created_at ASC, id ASC
      `,
      [jobId],
    );
    expect(eventsResult.rows).toEqual([
      { event_type: 'created', from_status: null, to_status: 'new' },
      { event_type: 'status_changed', from_status: 'new', to_status: 'interview' },
      { event_type: 'follow_up_set', from_status: 'new', to_status: 'interview' },
      { event_type: 'status_changed', from_status: 'interview', to_status: 'saved' },
      { event_type: 'status_changed', from_status: 'saved', to_status: 'rejected' },
      { event_type: 'follow_up_cleared', from_status: 'saved', to_status: 'rejected' },
      { event_type: 'status_changed', from_status: 'rejected', to_status: 'dismissed' },
      { event_type: 'status_changed', from_status: 'dismissed', to_status: 'applied' },
    ]);
  });

  it('validates chosenResumeId, snapshots label, preserves label after resume delete, and rejects missing resume', async () => {
    const { jobId } = await upsertDiscoveredJob(pool, {
      source: 'manual',
      title: 'Backend Engineer',
      company: 'Resume Corp',
      jdText: 'Resume choice test.',
    });

    const resumeInsert = await pool.query<{ id: string }>(
      `
      INSERT INTO resumes (label, original_filename, storage_key, sha256, byte_size, extracted_text, scrubbed_text)
      VALUES ('Systems Resume', 'systems.pdf', '00000000-0000-0000-0000-000000000001.pdf', repeat('a', 64), 1024, 'text', 'scrubbed')
      RETURNING id
      `,
    );
    const resumeId = resumeInsert.rows[0]?.id;
    expect(resumeId).toBeTruthy();

    const app = createTestApp(pool);
    const req = createTestRequest(app);

    const missingResumeRes = await req.patch(`/api/applications/${jobId}`).send({
      chosenResumeId: '99999999-9999-4999-8999-999999999999',
    });
    expect(missingResumeRes.status).toBe(404);
    expect(missingResumeRes.body.error.code).toBe('NOT_FOUND');

    const chosenRes = await req.patch(`/api/applications/${jobId}`).send({
      chosenResumeId: resumeId,
    });
    expect(chosenRes.status).toBe(200);
    const chosen = applicationDtoSchema.parse(chosenRes.body);
    expect(chosen.chosenResumeId).toBe(resumeId);
    expect(chosen.chosenResumeLabel).toBe('Systems Resume');

    // Resume-only edit emits no event.
    const eventsAfterChoose = await pool.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM application_events WHERE job_id = $1`,
      [jobId],
    );
    expect(eventsAfterChoose.rows[0]?.total).toBe(1);

    // Deleting the resume keeps chosen_resume_label intact via ON DELETE SET NULL.
    await pool.query(`DELETE FROM resumes WHERE id = $1`, [resumeId]);
    const rowAfterDelete = await pool.query<{
      chosen_resume_id: string | null;
      chosen_resume_label: string | null;
    }>(`SELECT chosen_resume_id, chosen_resume_label FROM applications WHERE job_id = $1`, [jobId]);
    expect(rowAfterDelete.rows[0]).toEqual({
      chosen_resume_id: null,
      chosen_resume_label: 'Systems Resume',
    });

    // Clearing chosenResumeId sets both columns to null.
    const clearedRes = await req.patch(`/api/applications/${jobId}`).send({
      chosenResumeId: null,
    });
    expect(clearedRes.status).toBe(200);
    const cleared = applicationDtoSchema.parse(clearedRes.body);
    expect(cleared.chosenResumeId).toBeNull();
    expect(cleared.chosenResumeLabel).toBeNull();
  });

  it('computes summary counts and overdue follow-ups using OWNER_TZ', async () => {
    const jobNew = await upsertDiscoveredJob(pool, {
      source: 'freehire',
      externalId: 'sum-new',
      title: 'New Role',
      company: 'Alpha',
      jdText: 'JD',
    });
    const jobInterview = await upsertDiscoveredJob(pool, {
      source: 'freehire',
      externalId: 'sum-int',
      title: 'Interview Role',
      company: 'Beta',
      jdText: 'JD',
    });
    expect(jobNew.created).toBe(true);

    // 2027-01-01T20:00:00Z is 2027-01-02 01:30 IST (Asia/Kolkata), so 2027-01-01 is overdue in IST but not in UTC.
    await pool.query(
      `UPDATE applications SET status = 'interview', follow_up_date = '2027-01-01' WHERE job_id = $1`,
      [jobInterview.jobId],
    );

    const runInsert = await pool.query<{ id: string }>(
      `
      INSERT INTO ingest_runs (trigger, status, counts_json, started_at, finished_at)
      VALUES ('manual', 'partial', '{"fetched":1,"droppedExcluded":0,"deduped":0,"inserted":1,"scored":1,"failedScoring":0,"deferredBacklog":0}'::jsonb, '2027-01-01T18:00:00Z', '2027-01-01T18:01:00Z')
      RETURNING id
      `,
    );

    const instant = new Date('2027-01-01T20:00:00.000Z');
    const istSummary = await getViewsSummary(pool, 'Asia/Kolkata', instant);
    expect(istSummary.overdueFollowUps).toBe(1);
    expect(istSummary.activeInterviews).toBe(1);
    expect(istSummary.unreviewedMatches).toBe(1);
    expect(istSummary.lastRun?.id).toBe(runInsert.rows[0]?.id);
    expect(istSummary.lastRun?.status).toBe('partial');

    const utcSummary = await getViewsSummary(pool, 'UTC', instant);
    expect(utcSummary.overdueFollowUps).toBe(0);

    const app = createTestApp(pool, 'Asia/Kolkata');
    const res = await createTestRequest(app).get('/api/views/summary');
    expect(res.status).toBe(200);
    expect(viewsSummarySchema.parse(res.body).activeInterviews).toBe(1);
  });

  it('returns 404 for missing job and 400 for invalid UUID or followUpDate', async () => {
    const app = createTestApp(pool);
    const req = createTestRequest(app);

    const missing = await req
      .patch('/api/applications/00000000-0000-0000-0000-000000000000')
      .send({ status: 'saved' });
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('NOT_FOUND');

    const badUuid = await req.patch('/api/applications/not-a-uuid').send({ status: 'saved' });
    expect(badUuid.status).toBe(400);
    expect(badUuid.body.error.code).toBe('VALIDATION_ERROR');

    const badDate = await req
      .patch('/api/applications/00000000-0000-0000-0000-000000000000')
      .send({ followUpDate: '05-01-2027' });
    expect(badDate.status).toBe(400);
    expect(badDate.body.error.code).toBe('VALIDATION_ERROR');

    const { jobId } = await upsertDiscoveredJob(pool, {
      source: 'freehire',
      externalId: 'calendar-date-job',
      title: 'Calendar Date Role',
      company: 'Acme',
      jdText: 'JD',
    });

    for (const invalidDate of ['2026-02-31', '2026-02-29']) {
      const res = await req.patch(`/api/applications/${jobId}`).send({ followUpDate: invalidDate });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }

    const leapDay = await req
      .patch(`/api/applications/${jobId}`)
      .send({ followUpDate: '2024-02-29' });
    expect(leapDay.status).toBe(200);
    expect(leapDay.body.followUpDate).toBe('2024-02-29');
  });
});
