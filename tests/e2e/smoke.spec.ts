import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { STUB_CONTROL_URL, resetE2eState } from './reset-state.js';

const E2E_DIR = path.dirname(fileURLToPath(import.meta.url));
const SAMPLE_PDF_PATH = path.resolve(E2E_DIR, '../../apps/api/tests/fixtures/sample-valid.pdf');

const STUB_JOB_GO = {
  public_slug: 'stubbed-go-engineer-example-0001',
  source: 'betterteam',
  source_type: 'ats' as const,
  external_id: 'example:go-1',
  url: '',
  apply_url: 'http://127.0.0.1:4199/apply/stubbed-go-engineer-example-0001',
  title: 'Stubbed Go Engineer',
  company: 'Example Cloud',
  location: 'Bengaluru, IN',
  countries: ['in'],
  description:
    'Build resilient Go and PostgreSQL backend services, ingestion pipelines, and REST APIs.',
  posted_at: '2026-12-28T09:00:00Z',
  closed_at: null,
  enrichment: {
    seniority: 'mid',
    experience_years_min: 3,
    posting_language: 'en',
  },
};

const STUB_JOB_FAILING = {
  public_slug: 'distributed-systems-engineer-fail-0002',
  source: 'greenhouse',
  source_type: 'company' as const,
  external_id: 'acme:dist-2',
  url: 'https://boards.greenhouse.io/acme/jobs/dist-2',
  apply_url: 'https://boards.greenhouse.io/acme/jobs/dist-2#apply',
  title: 'Distributed Systems Engineer',
  company: 'Acme Distributed',
  location: 'Remote, IN',
  countries: ['in'],
  description: 'Architect fault-tolerant Go and PostgreSQL ingestion pipelines at scale.',
  posted_at: '2026-12-28T10:00:00Z',
  closed_at: null,
  enrichment: {
    seniority: 'senior',
    experience_years_min: 5,
    posting_language: 'en',
  },
};

const STUB_JOB_HEALTHY = {
  public_slug: 'platform-backend-engineer-ok-0003',
  source: 'lever',
  source_type: 'ats' as const,
  external_id: 'northwind:plat-3',
  url: 'https://jobs.lever.co/northwind/plat-3',
  apply_url: 'https://jobs.lever.co/northwind/plat-3/apply',
  title: 'Platform Backend Engineer',
  company: 'Northwind Systems',
  location: 'Bengaluru, IN',
  countries: ['in'],
  description: 'Own Node.js TypeScript APIs and PostgreSQL database migrations.',
  posted_at: '2026-12-28T11:00:00Z',
  closed_at: null,
  enrichment: {
    seniority: 'mid',
    experience_years_min: 3,
    posting_language: 'en',
  },
};

test.describe.serial('Shortlist offline smoke flows', () => {
  test.beforeAll(async () => {
    await resetE2eState();
  });

  test('Flow 1: setup, resume redaction preview, prefs, paste JD, apply, and dismissed suppression', async ({
    page,
  }) => {
    await page.goto('/setup');
    await expect(page.getByRole('heading', { name: 'Create owner account' })).toBeVisible();

    await page.getByLabel('Email').fill('owner@example.com');
    await page.getByLabel('Password').fill('correct-horse-battery');
    await page.getByRole('button', { name: 'Create account' }).click();

    await expect(page).toHaveURL(/\/matches$/);
    await expect(page.getByRole('heading', { name: 'Matches', exact: true })).toBeVisible();

    const setupBanner = page.getByRole('region', { name: 'Setup required' });
    await expect(setupBanner).toBeVisible();
    await setupBanner.getByRole('link', { name: 'Open Settings' }).click();

    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();

    await expect(page.getByText(/7 pages max/)).toBeVisible();
    await page.getByLabel('Resume label').fill('Backend Resume');
    await page.getByLabel('PDF file').setInputFiles(SAMPLE_PDF_PATH);
    await page.getByRole('button', { name: 'Upload PDF' }).click();

    await expect(
      page.getByText('Contact-info-redacted preview (sent to scoring with closing tags escaped)'),
    ).toBeVisible();
    const redactedPreview = page
      .getByRole('region', { name: 'Resumes' })
      .getByRole('region', { name: 'Resume text preview' });
    await expect(redactedPreview).toContainText('[email removed]');
    await expect(redactedPreview).toContainText('[phone removed]');
    await expect(redactedPreview).toContainText('[url removed]');
    await expect(redactedPreview).toContainText(
      'Built distributed backend APIs using Node.js, TypeScript, and PostgreSQL 17.',
    );
    await expect(redactedPreview).not.toContainText('candidate@example.com');
    await expect(redactedPreview).not.toContainText('+91 98765 43210');
    await expect(redactedPreview).not.toContainText('github.com/sample-user');
    await expect(redactedPreview).not.toContainText('linkedin.com/in/sample-user');

    await page.getByLabel('Target search phrases').fill('software engineer');
    await page.getByLabel('Excluded title words').fill('intern');
    await page.getByRole('button', { name: 'Save preferences' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();

    await page.getByRole('link', { name: 'Matches' }).click();
    await expect(page).toHaveURL(/\/matches$/);

    await page.getByRole('button', { name: 'Paste JD' }).first().click();
    const pasteDialog = page.getByRole('dialog', { name: 'Paste JD' });
    await expect(pasteDialog).toBeVisible();

    await pasteDialog.getByLabel('Title').fill('Manual API Engineer');
    await pasteDialog.getByLabel('Company').fill('Manual Co');
    await pasteDialog.getByLabel(/Location/).fill('Bengaluru');
    await pasteDialog.getByLabel(/Posting URL/).fill('https://example.com/jobs/manual-1');
    await pasteDialog
      .getByLabel('Job description')
      .fill('Build TypeScript Express APIs and PostgreSQL services for internal tooling.');
    await pasteDialog.getByRole('button', { name: 'Save posting' }).click();

    const drawer = page.getByRole('dialog', { name: 'Manual API Engineer details' });
    await expect(drawer).toBeVisible();
    await expect(drawer.getByText('84', { exact: true })).toBeVisible();
    await expect(drawer.getByText('Strong', { exact: true })).toBeVisible();
    await expect(drawer.getByText('Resume: Backend Resume')).toBeVisible();

    await drawer.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(drawer.getByLabel('Status')).toHaveValue('saved');

    await drawer.getByRole('button', { name: 'Apply', exact: true }).click();
    await expect(drawer.getByLabel('Status')).toHaveValue('applied');

    await drawer.getByLabel('Follow-up date').fill('2027-01-15');
    await expect(drawer.getByLabel('Follow-up date')).toHaveValue('2027-01-15');

    await drawer.getByRole('button', { name: 'Close job details' }).click();

    await page.getByRole('link', { name: 'Pipeline' }).click();
    await expect(page).toHaveURL(/\/pipeline$/);
    await expect(
      page.getByRole('button', { name: 'Manual API Engineer', exact: true }),
    ).toBeVisible();
    await expect(page.getByText('2027-01-15')).toBeVisible();

    await page.getByRole('link', { name: 'Runs' }).click();
    await expect(page).toHaveURL(/\/runs$/);

    await page.getByRole('button', { name: 'Run Search' }).first().click();
    const completedSearchRows = page.getByRole('row', { name: /Search & score.*Completed/i });
    await expect(completedSearchRows).toHaveCount(1, { timeout: 15_000 });
    const firstRunCells = completedSearchRows.first().getByRole('cell');
    await expect(firstRunCells.nth(2)).toHaveText('1');
    await expect(firstRunCells.nth(4)).toHaveText('0');
    await expect(firstRunCells.nth(5)).toHaveText('1');
    await expect(firstRunCells.nth(6)).toHaveText('1');
    await expect(firstRunCells.nth(7)).toHaveText('0');

    await page.getByRole('link', { name: 'Matches' }).click();
    await expect(
      page.getByRole('button', { name: 'Stubbed Go Engineer', exact: true }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Dismiss Stubbed Go Engineer', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Stubbed Go Engineer', exact: true }),
    ).toHaveCount(0);

    await page.getByRole('link', { name: 'Archive' }).click();
    await expect(
      page.getByRole('button', { name: 'Stubbed Go Engineer', exact: true }),
    ).toBeVisible();

    await page.getByRole('link', { name: 'Runs' }).click();
    await page.getByRole('button', { name: 'Run Search' }).click();
    await expect(completedSearchRows).toHaveCount(2, { timeout: 15_000 });
    const secondRunCells = completedSearchRows.first().getByRole('cell');
    await expect(secondRunCells.nth(2)).toHaveText('1');
    await expect(secondRunCells.nth(4)).toHaveText('1');
    await expect(secondRunCells.nth(5)).toHaveText('0');
    await expect(secondRunCells.nth(6)).toHaveText('0');

    await page.getByRole('link', { name: 'Matches' }).click();
    await expect(
      page.getByRole('button', { name: 'Stubbed Go Engineer', exact: true }),
    ).toHaveCount(0);

    await page.getByRole('link', { name: 'Archive' }).click();
    await expect(
      page.getByRole('button', { name: 'Stubbed Go Engineer', exact: true }),
    ).toBeVisible();
  });

  test('Flow 2: dedup, partial LLM failure, and retry-failed scoring recovery', async ({
    page,
    request,
  }) => {
    const setupRes = await request.post(STUB_CONTROL_URL, {
      data: {
        freehireJobs: [STUB_JOB_GO, STUB_JOB_FAILING, STUB_JOB_HEALTHY],
        failLlmTitleIncludes: ['Distributed Systems Engineer'],
      },
    });
    expect(setupRes.ok()).toBe(true);

    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    await page.getByLabel('Email').fill('owner@example.com');
    await page.getByLabel('Password').fill('correct-horse-battery');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/matches$/);

    await page.getByRole('link', { name: 'Runs' }).click();
    await expect(page).toHaveURL(/\/runs$/);
    await expect(page.getByRole('heading', { name: 'Runs' })).toBeVisible();

    await page.getByRole('button', { name: 'Run Search' }).click();
    const partialRows = page.getByRole('row', { name: /Search & score.*Partial/i });
    await expect(partialRows).toHaveCount(1, { timeout: 15_000 });

    const partialCells = partialRows.first().getByRole('cell');
    await expect(partialCells.nth(1)).toHaveText('Partial');
    await expect(partialCells.nth(2)).toHaveText('3');
    await expect(partialCells.nth(4)).toHaveText('1');
    await expect(partialCells.nth(5)).toHaveText('2');
    await expect(partialCells.nth(6)).toHaveText('1');
    await expect(partialCells.nth(7)).toHaveText('1');
    await expect(page.getByText('Errors (1)')).toBeVisible();

    const recoverRes = await request.post(STUB_CONTROL_URL, {
      data: {
        failLlmTitleIncludes: [],
      },
    });
    expect(recoverRes.ok()).toBe(true);

    await page.getByRole('button', { name: 'Retry failed scoring' }).click();
    const retryRows = page.getByRole('row', { name: /Retry failed.*Completed/i });
    await expect(retryRows).toHaveCount(1, { timeout: 15_000 });

    const retryCells = retryRows.first().getByRole('cell');
    await expect(retryCells.nth(1)).toHaveText('Completed');
    await expect(retryCells.nth(6)).toHaveText('1');
    await expect(retryCells.nth(7)).toHaveText('0');

    await page.getByRole('link', { name: 'Matches' }).click();
    const matchesList = page.getByRole('list', { name: 'Matches list' });
    await expect(
      matchesList.getByRole('button', { name: 'Distributed Systems Engineer', exact: true }),
    ).toBeVisible();
    await expect(
      matchesList.getByRole('button', { name: 'Platform Backend Engineer', exact: true }),
    ).toBeVisible();
    await expect(
      matchesList.getByRole('button', { name: 'Stubbed Go Engineer', exact: true }),
    ).toHaveCount(0);

    const failingRow = matchesList
      .getByRole('listitem')
      .filter({ hasText: 'Distributed Systems Engineer' });
    await expect(failingRow.getByText('84', { exact: true })).toBeVisible();
    await expect(failingRow.getByText('Failed', { exact: true })).toHaveCount(0);
  });
});
