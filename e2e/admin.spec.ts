import { expect, registryReady, test, users } from './support/fixtures';

test.describe('administrators', () => {
  test('an administrator sees every project read-only, with its history', async ({ openAs, backend }) => {
    backend.seed(users.owner, { projectId: 'NR-500', name: 'Peace River survey', description: '', locations: [{ label: 'Fort St. John', latitude: 56.25, longitude: -120.85 }] });
    const { page } = await openAs(users.admin);
    await registryReady(page);
    await expect(page.getByRole('heading', { name: 'Your next project starts here' })).toBeVisible();
    await page.getByRole('button', { name: 'All projects' }).click();
    const row = page.getByRole('button', { name: /NR-500/u });
    await expect(row).toContainText('Admin view');
    await expect(page.getByText('1 project across the registry')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Edit project' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Change history' }).click();
    await expect(page.getByRole('region', { name: 'Project change history' }).getByText('Project created')).toBeVisible();
    await page.getByRole('button', { name: 'People & access' }).click();
    await expect(page.getByRole('button', { name: 'Add manager' })).toHaveCount(0);
  });

  test('a project user has no all-project or administration controls', async ({ openAs, backend }) => {
    const { page } = await openAs(users.owner, '/?view=admin');
    await registryReady(page);
    await expect(page.getByRole('button', { name: 'All projects' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Administration' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Administrators' })).toHaveCount(0);
    expect(backend.calls.map((call) => call.name)).not.toContain('registryAdmins');
  });

  test('an administrator grants and removes another administrator from the app', async ({ openAs, backend }) => {
    const admin = await openAs(users.admin);
    await registryReady(admin.page);
    await admin.page.getByRole('button', { name: 'Administration' }).click();
    await expect(admin.page).toHaveURL(/view=admin/u);
    await expect(admin.page.getByRole('list', { name: 'Administrators set in code' })).toContainText(users.admin.email);
    await expect(admin.page.getByText('No administrators have been added in the app.')).toBeVisible();

    // Oscar has opened the app, so he can be added by email.
    await registryReady((await openAs(users.other)).page);
    await admin.page.getByRole('textbox', { name: /Administrator email or user ID/u }).fill(users.other.email);
    await admin.page.getByRole('textbox', { name: /Note/u }).fill('Oscar Other');
    await admin.page.getByRole('button', { name: 'Add administrator' }).click();
    await expect(admin.page.getByRole('status').filter({ hasText: 'Administrator added.' })).toBeVisible();
    await expect(admin.page.getByRole('list', { name: 'Administrators added in the app' })).toContainText('Oscar Other');
    await expect(admin.page.getByRole('list', { name: 'Administrators added in the app' })).toContainText(users.other.email);
    await expect(admin.page.getByRole('list', { name: 'Administrators added in the app' })).toContainText(`by ${users.admin.email}`);
    expect(backend.administratorChanges).toEqual([{ subject: users.other.id, action: 'granted', actorId: users.admin.id }]);

    // The new administrator gets the administrator controls on their next visit.
    const other = await openAs(users.other);
    await registryReady(other.page);
    await expect(other.page.getByRole('button', { name: 'All projects' })).toBeVisible();
    await expect(other.page.getByLabel(/^Signed in as .*, Administrator$/u)).toBeVisible();

    // A duplicate grant is refused with the server's message.
    await admin.page.getByRole('textbox', { name: /Administrator email or user ID/u }).fill(users.other.id);
    await admin.page.getByRole('button', { name: 'Add administrator' }).click();
    await expect(admin.page.getByRole('alert')).toContainText('already an administrator');

    await admin.page.getByRole('button', { name: 'Remove administrator Oscar Other' }).click();
    await admin.page.getByRole('button', { name: 'Remove administrator', exact: true }).click();
    await expect(admin.page.getByRole('status').filter({ hasText: 'Administrator removed.' })).toBeVisible();
    await expect(admin.page.getByText('No administrators have been added in the app.')).toBeVisible();

    await other.page.reload();
    await registryReady(other.page);
    await expect(other.page.getByRole('button', { name: 'All projects' })).toHaveCount(0);
  });

  test('an administrator applies analytics retention and deletes one person\'s analytics', async ({ openAs, backend }) => {
    backend.analytics.push(
      { ownerId: users.owner.id, receivedAt: '2025-01-01T00:00:00.000Z', eventType: 'click' },
      { ownerId: users.owner.id, receivedAt: '2026-11-30T00:00:00.000Z', eventType: 'page_view' },
      { ownerId: users.other.id, receivedAt: '2026-11-30T00:00:00.000Z', eventType: 'page_view' },
    );
    const { page } = await openAs(users.admin, '/?view=admin');
    await registryReady(page);
    await expect(page.getByRole('heading', { name: 'Web analytics data' })).toBeVisible();
    await expect(page.getByText('Records are kept for 180 days')).toBeVisible();

    // Opening Administration applies the retention period automatically.
    await expect(page.getByRole('status').filter({ hasText: /^Retention period applied when this page opened: deleted 1 record older than 180 days\.$/u })).toBeVisible();
    expect(backend.analytics.filter((row) => row.ownerId !== users.admin.id)).toHaveLength(2);

    await page.getByRole('button', { name: 'Delete expired analytics' }).click();
    await expect(page.getByRole('status').filter({ hasText: /^Deleted 0 records of web analytics received before/u })).toBeVisible();
    expect(backend.analytics.filter((row) => row.ownerId !== users.admin.id)).toHaveLength(2);

    await page.getByRole('textbox', { name: /Email or user ID for analytics deletion/u }).fill(users.owner.id);
    await page.getByRole('button', { name: 'Delete analytics for this user' }).click();
    await page.getByRole('group', { name: 'Confirm analytics deletion' }).getByRole('button', { name: 'Delete records' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Deleted 1 record of web analytics for that user.' })).toBeVisible();
    expect(backend.analytics.some((row) => row.ownerId === users.owner.id)).toBe(false);
    expect(backend.analytics.some((row) => row.ownerId === users.other.id)).toBe(true);
  });

  test('loading sample projects is labelled as fictional', async ({ openAs }) => {
    const { page } = await openAs(users.admin);
    await registryReady(page);
    await page.getByRole('button', { name: 'Add sample projects' }).click();
    await expect(page.getByRole('status').filter({ hasText: '2 sample projects added' })).toBeVisible();
    await expect(page.getByText(/SAMPLE projects contain fictional demonstration information/u)).toBeVisible();
  });
});
