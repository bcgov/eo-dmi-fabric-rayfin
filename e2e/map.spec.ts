import { expect, registryReady, test, users } from './support/fixtures';

test.describe('map navigation', () => {
  test('the map shows a pin per location and opens the project from the list', async ({ openAs, backend }) => {
    backend.seed(users.owner, { projectId: 'NR-600', name: 'Nechako reservoir study', description: '', locations: [
      { label: 'Vanderhoof gauge', latitude: 54.01, longitude: -124.0 },
      { label: 'Kenney Dam', latitude: 53.6, longitude: -124.95 },
    ] });
    backend.seed(users.owner, { projectId: 'NR-601', name: 'Fraser estuary', description: '', locations: [{ label: 'Steveston', latitude: 49.12, longitude: -123.18 }] });
    const { page } = await openAs(users.owner);
    await registryReady(page);
    await page.getByRole('button', { name: 'Map' }).click();
    await expect(page).toHaveURL(/view=map/u);
    const map = page.getByRole('region', { name: 'Project location map' });
    await expect(map.getByText('3 mapped points.', { exact: false })).toBeVisible();
    await expect(page.locator('.leaflet-marker-icon')).toHaveCount(3);
    await expect(page.locator('.leaflet-marker-icon[title="NR-600: Kenney Dam"]')).toBeVisible();

    await page.getByRole('button', { name: 'Show Steveston on the map' }).click();
    const popup = page.locator('.leaflet-popup');
    await expect(popup).toContainText('Fraser estuary');
    await popup.getByRole('button', { name: 'Open project' }).click();
    await expect(page).not.toHaveURL(/view=map/u);
    await expect(page.getByRole('article', { name: 'Selected project' }).getByRole('heading', { name: 'Fraser estuary' })).toBeVisible();

    // Browser back returns to the map view.
    await page.goBack();
    await expect(page.getByRole('region', { name: 'Project location map' })).toBeVisible();
  });
});
