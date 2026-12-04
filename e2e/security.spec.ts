import { expect, registryReady, test, users } from './support/fixtures';

test.describe('browser security policy', () => {
  test('the built app ships a strict Content Security Policy and referrer policy', async ({ openAs }) => {
    const { page } = await openAs(null);
    const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
    expect(csp).toBeTruthy();
    const directives = Object.fromEntries(csp!.split(';').map((part) => part.trim().split(/\s+/u)).map(([name, ...values]) => [name, values]));
    expect(directives['default-src']).toEqual(["'self'"]);
    expect(directives['object-src']).toEqual(["'none'"]);
    expect(directives['base-uri']).toEqual(["'self'"]);
    expect(directives['script-src']).not.toContain("'unsafe-inline'");
    expect(directives['script-src']).not.toContain("'unsafe-eval'");
    expect(directives['script-src'].some((value: string) => value.startsWith("'sha256-"))).toBe(true);
    await expect(page.locator('meta[name="referrer"]')).toHaveAttribute('content', 'strict-origin-when-cross-origin');
    // The policy must precede the inline theme script for it to apply.
    const order = await page.evaluate(() => [...document.head.children].map((element) => element.tagName === 'META' ? element.getAttribute('http-equiv') ?? element.getAttribute('name') : element.tagName));
    expect(order.indexOf('Content-Security-Policy')).toBeLessThan(order.indexOf('SCRIPT'));
    // The hashed inline theme script still ran.
    await expect(page.locator('html')).toHaveAttribute('data-theme', /^(light|dark)$/u);
  });

  test('the main journeys cause no policy violations and contact only expected services', async ({ openAs, backend }) => {
    backend.seed(users.owner, { projectId: 'NR-700', name: 'Policy check', description: '', locations: [{ label: 'Victoria', address: '525 Superior St, Victoria, BC', latitude: 48.42, longitude: -123.37 }] });
    const session = await openAs(users.admin);
    const { page } = session;
    await registryReady(page);
    await page.getByRole('button', { name: 'All projects' }).click();
    await page.getByRole('button', { name: 'Change history' }).click();
    await page.getByRole('button', { name: 'Map' }).click();
    await expect(page.locator('.leaflet-tile-loaded').first()).toBeVisible();
    await page.getByRole('button', { name: 'Administration' }).click();
    await expect(page.getByRole('heading', { name: 'Administrators' })).toBeVisible();
    await page.getByRole('button', { name: 'Create a project' }).click();
    await page.getByRole('textbox', { name: /Address 1/u }).fill('525 Superior St Victoria');
    await page.getByRole('button', { name: 'Find address 1' }).click();
    await expect(page.getByText(/Verified address/u)).toBeVisible();

    expect(await session.cspViolations()).toEqual([]);
    expect(session.blocked).toEqual([]);
  });
});
