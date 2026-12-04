import { expect, registryReady, test, users } from './support/fixtures';

test.describe('projects', () => {
  test('create a project with a verified address, then find it again after a reload', async ({ openAs, backend }) => {
    const { page } = await openAs(users.owner);
    await registryReady(page);
    await page.getByRole('button', { name: 'Create a project' }).click();
    await page.getByRole('textbox', { name: /Project ID/u }).fill('NR-E2E-001');
    await page.getByRole('textbox', { name: /Project name/u }).fill('Goldstream culvert replacement');
    await page.getByRole('textbox', { name: /Project description/u }).fill('Replace a failing culvert to restore fish passage.');
    await page.getByRole('textbox', { name: /Address 1/u }).fill('525 Superior St Victoria');
    await page.getByRole('button', { name: 'Find address 1' }).click();
    await expect(page.getByText(/Verified address \(score 100\)/u)).toBeVisible();
    await expect(page.getByRole('textbox', { name: /Latitude 1/u })).toHaveValue('48.4196');
    await page.getByRole('button', { name: 'Create project' }).click();

    await expect(page.getByRole('status').filter({ hasText: 'Project created and saved.' })).toBeVisible();
    const selected = page.getByRole('article', { name: 'Selected project' });
    await expect(selected.getByRole('heading', { name: 'Goldstream culvert replacement' })).toBeVisible();
    await expect(selected.getByText('525 Superior St, Victoria, BC')).toBeVisible();
    expect(backend.calls.filter((call) => call.name === 'registryCreate')).toHaveLength(1);

    await page.reload();
    await registryReady(page);
    await expect(page.getByRole('button', { name: /NR-E2E-001/u })).toBeVisible();
  });

  test('edit a project, record a new revision and show both revisions in its history', async ({ openAs, backend }) => {
    backend.seed(users.owner, { projectId: 'NR-100', name: 'Elk River bank stabilization', description: 'Original scope.', locations: [{ label: 'Elk River access', latitude: 49.5, longitude: -115.06 }] });
    const { page } = await openAs(users.owner);
    await registryReady(page);
    await page.getByRole('button', { name: 'Edit project' }).click();
    await page.getByRole('textbox', { name: /Project name/u }).fill('Elk River bank stabilization, phase 2');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Project updated. A new revision has been recorded.' })).toBeVisible();
    await expect(page.getByText('v2', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Change history' }).click();
    const history = page.getByRole('region', { name: 'Project change history' });
    await expect(history.getByRole('listitem').filter({ hasText: 'Project updated' })).toContainText('v2');
    await expect(history.getByRole('listitem').filter({ hasText: 'Project created' })).toContainText('v1');
    await history.getByText('View saved revision').last().click();
    await expect(history.getByText('NR-100 / Elk River bank stabilization', { exact: true })).toBeVisible();
  });

  test('a stale edit is rejected with a conflict and keeps the typed changes', async ({ openAs, backend }) => {
    const project = backend.seed(users.owner, { projectId: 'NR-200', name: 'Kootenay trail', description: 'Trail upgrade.', locations: [{ label: 'Trailhead', latitude: 49.3, longitude: -117.6 }] });
    const { page } = await openAs(users.owner);
    await registryReady(page);
    await page.getByRole('button', { name: 'Edit project' }).click();
    backend.projects.get(project.id)!.version = 7;
    await page.getByRole('textbox', { name: /Project name/u }).fill('Kootenay trail upgrade');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByRole('alert')).toContainText('This project changed. Reload before saving.');
    await expect(page.getByRole('textbox', { name: /Project name/u })).toHaveValue('Kootenay trail upgrade');
  });

  test('a rate-limited save tells the user to wait and saves nothing', async ({ openAs, backend }) => {
    backend.overrides.set('registryCreate', { ok: false, code: 'rate_limited', message: 'Too many requests in a short time. Wait 60 seconds, then try again.' });
    const { page } = await openAs(users.owner);
    await registryReady(page);
    await page.getByRole('button', { name: 'Create a project' }).click();
    await page.getByRole('textbox', { name: /Project ID/u }).fill('NR-RATE');
    await page.getByRole('textbox', { name: /Project name/u }).fill('Rate limit check');
    await page.getByRole('textbox', { name: /Project description/u }).fill('Checks the rate-limit message.');
    await page.getByRole('textbox', { name: /Location 1/u }).fill('Site');
    await page.getByRole('textbox', { name: /Latitude 1/u }).fill('49.2');
    await page.getByRole('textbox', { name: /Longitude 1/u }).fill('-123.1');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByRole('alert')).toContainText('Wait 60 seconds');
    expect(backend.projects.size).toBe(0);
  });

  test('search narrows the list by reference, name or location', async ({ openAs, backend }) => {
    backend.seed(users.owner, { projectId: 'NR-301', name: 'Skeena monitoring', description: '', locations: [{ label: 'Terrace gauge', latitude: 54.5, longitude: -128.6 }] });
    backend.seed(users.owner, { projectId: 'NR-302', name: 'Okanagan wetland', description: '', locations: [{ label: 'Penticton marsh', latitude: 49.5, longitude: -119.6 }] });
    const { page } = await openAs(users.owner);
    await registryReady(page);
    await expect(page.getByText('2 projects you own or manage')).toBeVisible();
    await page.getByRole('textbox', { name: 'Search projects' }).fill('terrace');
    await expect(page.getByText('1 project you own or manage')).toBeVisible();
    await expect(page.getByRole('button', { name: /NR-301/u })).toBeVisible();
    await page.getByRole('textbox', { name: 'Search projects' }).fill('nothing like this');
    await expect(page.getByRole('heading', { name: 'No matching projects' })).toBeVisible();
  });
});
