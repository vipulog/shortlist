import { expect, test } from '@playwright/test';

const role = 'Backend Engineer';

test.beforeEach(async ({ context, baseURL }) => {
  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const staticFile =
      url.origin === baseURL &&
      request.method() === 'GET' &&
      (url.pathname === '/' || url.pathname.startsWith('/assets/')) &&
      ['document', 'script', 'stylesheet'].includes(request.resourceType());
    if (!staticFile) {
      await route.abort();
      throw new Error(`Demo tried to load ${url.origin}${url.pathname}`);
    }
    await route.continue();
  });
});

test('review a recommendation and track the chosen resume through archive and restore', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByRole('complementary', { name: 'Demo workspace' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Unreviewed matches 18' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Paste JD' })).toHaveCount(0);
  const listing = page.getByRole('button', { name: role, exact: true });
  await listing.click();
  const drawer = page.getByRole('dialog');
  await expect(drawer.getByText('Resume: Backend Engineer')).toBeVisible();
  await expect(drawer.getByText('Rotating night shifts are required.')).toBeVisible();
  await expect(drawer.getByRole('link')).toHaveCount(0);
  await expect(drawer.getByRole('button', { name: 'Re-score' })).toHaveCount(0);
  await drawer.getByRole('button', { name: 'Save', exact: true }).click();
  const status = drawer.getByLabel('Status', { exact: true });
  await expect(status).toHaveValue('saved');
  const close = drawer.getByRole('button', { name: 'Close job details' });
  await close.click();
  await expect(page.getByRole('link', { name: 'Unreviewed matches 17' })).toBeVisible();
  await page.getByRole('link', { name: 'Saved', exact: true }).click();
  await listing.click();
  await drawer.getByLabel('Chosen resume').selectOption({ label: 'Full Stack Developer' });
  await drawer.getByRole('button', { name: 'Mark applied' }).click();
  await expect(status).toHaveValue('applied');
  await drawer.getByLabel('Follow-up date').fill('2035-02-16');
  await drawer.getByLabel('Notes', { exact: true }).fill('Ask about night shifts.');
  await drawer.getByRole('button', { name: 'Save notes' }).click();
  await expect(drawer.getByRole('button', { name: 'Save notes' })).toBeDisabled();
  await close.click();
  await page.getByRole('link', { name: 'Pipeline', exact: true }).click();
  await listing.click();
  await expect(drawer.getByLabel('Follow-up date')).toHaveValue('2035-02-16');
  await expect(drawer.getByLabel('Notes', { exact: true })).toHaveValue('Ask about night shifts.');
  await expect(drawer.getByRole('option', { name: 'Full Stack Developer' })).toHaveJSProperty(
    'selected',
    true,
  );
  await expect(drawer.getByText('Status: Saved → Applied')).toBeVisible();
  await status.selectOption('withdrawn');
  await expect(drawer.getByLabel('Follow-up date')).toBeDisabled();
  await close.click();
  await page.getByRole('link', { name: 'Archive', exact: true }).click();
  await listing.click();
  await expect(drawer.getByLabel('Follow-up date')).toHaveValue('');
  await status.selectOption('new');
  await expect(status).toHaveValue('new');
  await close.click();
  await page.getByRole('link', { name: 'Matches', exact: true }).click();
  await expect(listing).toBeVisible();
});

test('each tab starts fresh and reset or reload discards changes', async ({ page, context }) => {
  await page.goto('/#/login');
  const dismiss = page.getByRole('button', { name: `Dismiss ${role}`, exact: true });
  await dismiss.click();
  await expect(dismiss).toHaveCount(0);
  const second = await context.newPage();
  await second.goto('/#/matches');
  await expect(second.getByRole('button', { name: role, exact: true })).toBeVisible();
  await expect(dismiss).toHaveCount(0);
  await page.getByRole('button', { name: 'Reset demo' }).click();
  await expect(dismiss).toBeVisible();
  await dismiss.click();
  await expect(dismiss).toHaveCount(0);
  await page.reload();
  await expect(dismiss).toBeVisible();
  expect(await context.cookies()).toEqual([]);
});

test('run history and resume previews are read-only on a small screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/runs');
  await expect(page.getByRole('table')).toBeVisible();
  await expect(page.getByRole('button', { name: /run search|retry failed scoring/i })).toHaveCount(
    0,
  );
  await page.getByRole('link', { name: 'View settings' }).click();
  await page
    .getByRole('listitem')
    .filter({ hasText: role })
    .getByRole('button', { name: 'Preview' })
    .click();
  const preview = page.getByRole('region', { name: 'Resume text preview' });
  await expect(preview).toContainText('[email removed]');
  await page.getByRole('button', { name: 'Extracted' }).click();
  await expect(preview).toContainText('alex@example.com');
  await expect(
    page.getByRole('button', { name: /sign out|edit|delete|upload|save preferences/i }),
  ).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Download' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Search Preferences' })).toBeVisible();
});

test('filter matches and clear the queue without suggesting live discovery', async ({ page }) => {
  await page.goto('/');
  const list = page.getByRole('list', { name: 'Matches list' });
  await expect(list).toBeVisible();
  const initialCount = await list.getByRole('listitem').count();
  await page.getByRole('combobox', { name: 'Source filter' }).selectOption('manual');
  await expect(list.getByRole('listitem')).toHaveCount(1);
  await expect(list.getByRole('button', { name: 'API Engineer', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  const dismiss = list.getByRole('button', { name: /^Dismiss / });
  for (let count = initialCount; count > 0; count--) {
    await expect(dismiss).toHaveCount(count);
    await dismiss.first().click();
  }
  await expect(page.getByText('Reset the demo to review the sample matches again.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Paste JD' })).toHaveCount(0);
});

test('visitors can identify overdue interviews from the mobile summary', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('link', { name: 'Overdue follow-ups 2' }).click();
  const row = page.getByRole('listitem').filter({ hasText: 'Web Platform Engineer' });
  await expect(row.getByText('Interview', { exact: true })).toBeVisible();
  await expect(row.getByText(/Overdue \d{4}-\d{2}-\d{2}/)).toBeVisible();
});
