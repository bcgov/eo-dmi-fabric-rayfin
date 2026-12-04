import { expect, registryReady, test, users } from './support/fixtures';

test.describe('manager delegation', () => {
  test('an owner delegates a project, the manager edits it, and the owner removes access', async ({ openAs, backend }) => {
    const project = backend.seed(users.owner, { projectId: 'NR-400', name: 'Cariboo range plan', description: '', locations: [{ label: 'Williams Lake', latitude: 52.13, longitude: -122.14 }] });

    // The manager can't see the project yet.
    const manager = await openAs(users.manager);
    await registryReady(manager.page);
    await expect(manager.page.getByRole('heading', { name: 'Your next project starts here' })).toBeVisible();

    // An email no one has used to open the app is refused with a clear next step.
    const owner = await openAs(users.owner);
    await registryReady(owner.page);
    await owner.page.getByRole('button', { name: 'People & access' }).click();
    await expect(owner.page.locator('main').getByText(users.owner.email, { exact: true })).toBeVisible();
    await owner.page.getByRole('textbox', { name: /Add a project manager/u }).fill('nobody@gov.bc.ca');
    await owner.page.getByRole('button', { name: 'Add manager' }).click();
    await expect(owner.page.getByRole('alert')).toContainText('has opened this app yet');

    // The manager has opened the app, so the owner adds them by email; the list shows the email, not the account ID.
    await owner.page.getByRole('textbox', { name: /Add a project manager/u }).fill(users.manager.email.toUpperCase());
    await owner.page.getByRole('button', { name: 'Add manager' }).click();
    await expect(owner.page.getByRole('status').filter({ hasText: 'Manager added.' })).toBeVisible();
    await expect(owner.page.getByText(users.manager.email, { exact: true })).toBeVisible();
    await expect(owner.page.getByText(users.manager.id)).toHaveCount(0);
    expect(backend.projects.get(project.id)!.managers).toEqual([users.manager.id]);

    // The manager now sees and edits it, but can't change access.
    await manager.page.reload();
    await registryReady(manager.page);
    await expect(manager.page.getByRole('button', { name: /NR-400/u })).toContainText('Manager');
    await manager.page.getByRole('button', { name: 'People & access' }).click();
    await expect(manager.page.getByRole('button', { name: 'Add manager' })).toHaveCount(0);
    await manager.page.getByRole('button', { name: 'Overview' }).click();
    await manager.page.getByRole('button', { name: 'Edit project' }).click();
    await manager.page.getByRole('textbox', { name: /Project description/u }).fill('Updated by the delegated manager.');
    await manager.page.getByRole('button', { name: 'Save changes' }).click();
    await expect(manager.page.getByRole('status').filter({ hasText: 'Project updated.' })).toBeVisible();
    expect(backend.revisions.filter((revision) => revision.projectId === project.id).map((revision) => revision.action))
      .toEqual(['created', 'manager_granted', 'updated']);

    // The owner reloads to pick up the manager's revision, then revokes access with confirmation.
    await owner.page.reload();
    await registryReady(owner.page);
    await owner.page.getByRole('button', { name: 'People & access' }).click();
    await owner.page.getByRole('button', { name: 'Change history' }).click();
    await expect(owner.page.getByRole('region', { name: 'Project change history' }).getByText(`By ${users.manager.email}`).first()).toBeVisible();
    await owner.page.getByRole('button', { name: 'People & access' }).click();
    await owner.page.getByRole('button', { name: `Remove manager ${users.manager.email}` }).click();
    await owner.page.getByRole('button', { name: 'Remove manager', exact: true }).click();
    await expect(owner.page.getByRole('status').filter({ hasText: 'Manager removed.' })).toBeVisible();
    await expect(owner.page.getByText('No additional managers.')).toBeVisible();

    await manager.page.reload();
    await registryReady(manager.page);
    await expect(manager.page.getByRole('heading', { name: 'Your next project starts here' })).toBeVisible();
  });
});
