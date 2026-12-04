import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';

import { expect, registryReady, test, users } from './support/fixtures';

/** WCAG 2.0, 2.1 and 2.2 level A and AA rules. */
const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function expectNoViolations(page: Page, label: string) {
  const results = await new AxeBuilder({ page })
    .withTags(WCAG)
    // Leaflet's tile images are decorative map imagery inside a labelled map region.
    .exclude('.leaflet-tile-container')
    .analyze();
  const summary = results.violations.map((violation) => `${violation.id} (${violation.impact}): ${violation.nodes.map((node) => node.target.join(' ')).slice(0, 3).join(', ')}`);
  expect(summary, `${label} has accessibility violations`).toEqual([]);
}

test.describe('accessibility @responsive', () => {
  test.beforeEach(({ backend }) => {
    backend.seed(users.owner, { projectId: 'NR-800', name: 'Accessible project', description: 'Checked with axe.', locations: [
      { label: 'Victoria', address: '525 Superior St, Victoria, BC', latitude: 48.42, longitude: -123.37 },
      { label: 'Nanaimo', latitude: 49.17, longitude: -123.94 },
    ] }, [users.manager.id]);
  });

  test('sign-in screen', async ({ openAs }) => {
    const { page } = await openAs(null);
    await expect(page.getByRole('button', { name: 'Sign in with Microsoft' })).toBeVisible();
    await expectNoViolations(page, 'Sign-in screen');
  });

  test('registry list, project tabs and history', async ({ openAs }) => {
    const { page } = await openAs(users.owner);
    await registryReady(page);
    await expectNoViolations(page, 'Registry list');
    await page.getByRole('button', { name: 'People & access' }).click();
    await expectNoViolations(page, 'People & access');
    await page.getByRole('button', { name: 'Change history' }).click();
    await expect(page.getByText('Project created')).toBeVisible();
    await expectNoViolations(page, 'Change history');
  });

  test('project form with validation messages', async ({ openAs }) => {
    const { page } = await openAs(users.owner);
    await registryReady(page);
    await page.getByRole('button', { name: 'Create a project' }).click();
    await page.getByRole('button', { name: 'Create project' }).click();
    await expectNoViolations(page, 'Project form');
  });

  test('map view', async ({ openAs }) => {
    const { page } = await openAs(users.owner, '/?view=map');
    await registryReady(page);
    await expect(page.locator('.leaflet-marker-icon')).toHaveCount(2);
    await expectNoViolations(page, 'Map view');
  });

  test('administration page', async ({ openAs }) => {
    const { page } = await openAs(users.admin, '/?view=admin');
    await registryReady(page);
    await expect(page.getByRole('heading', { name: 'Administrators' })).toBeVisible();
    await expectNoViolations(page, 'Administration page');
  });
});

test.describe('keyboard operation', () => {
  test('the skip link moves focus to the main content', async ({ openAs }) => {
    const { page } = await openAs(users.owner);
    await registryReady(page);
    // The skip link must be reachable within the first few Tab presses, before the page content.
    const skip = page.getByRole('link', { name: 'Skip to main content' });
    for (let presses = 0; presses < 3 && !(await skip.evaluate((element) => element === document.activeElement)); presses++) {
      await page.keyboard.press('Tab');
    }
    await expect(skip).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#main')).toBeFocused();
  });

  test('a project can be created with the keyboard alone, with a visible focus indicator', async ({ openAs, backend }) => {
    const { page } = await openAs(users.owner);
    await registryReady(page);
    const create = page.getByRole('button', { name: 'Create a project' });
    await create.focus();
    const indicator = await create.evaluate((element) => {
      const style = getComputedStyle(element);
      return style.outlineStyle !== 'none' && style.outlineWidth !== '0px' || style.boxShadow !== 'none';
    });
    expect(indicator, 'focused button shows an outline or focus ring').toBe(true);
    await page.keyboard.press('Enter');
    await page.getByRole('textbox', { name: /Project ID/u }).focus();
    await page.keyboard.type('NR-KEY-1');
    await page.keyboard.press('Tab');
    await expect(page.getByRole('textbox', { name: /Project name/u })).toBeFocused();
    await page.keyboard.type('Keyboard project');
    await page.getByRole('textbox', { name: /Project description/u }).focus();
    await page.keyboard.type('Created without a mouse.');
    await page.getByRole('textbox', { name: /Location 1/u }).focus();
    await page.keyboard.type('Keyboard site');
    await page.getByRole('textbox', { name: /Latitude 1/u }).focus();
    await page.keyboard.type('49.2');
    await page.keyboard.press('Tab');
    await expect(page.getByRole('textbox', { name: /Longitude 1/u })).toBeFocused();
    await page.keyboard.type('-123.1');
    await page.getByRole('button', { name: 'Create project' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('status').filter({ hasText: 'Project created and saved.' })).toBeVisible();
    expect([...backend.projects.values()].map((project) => project.projectId)).toEqual(['NR-KEY-1']);
  });

  test('Escape closes the account menu and returns focus to it', async ({ openAs }) => {
    const { page } = await openAs(users.owner);
    await registryReady(page);
    const summary = page.getByLabel(/^Signed in as /u);
    await summary.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByText('Your Microsoft account ID')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByText('Your Microsoft account ID')).toBeHidden();
    await expect(summary).toBeFocused();
  });
});
