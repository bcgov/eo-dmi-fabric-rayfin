import { expect, registryReady, test, users } from './support/fixtures';

test.describe('sign-in gating', () => {
  test('a signed-out visitor sees only the sign-in screen, never registry content', async ({ openAs, backend }) => {
    const { page } = await openAs(null);
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign in with Microsoft' })).toBeEnabled();
    await expect(page.getByRole('heading', { name: 'Project registry' })).toHaveCount(0);
    await expect(page.getByRole('main')).toHaveCount(0);
    expect(backend.calls).toEqual([]);
  });

  test('a returning user with a stored session goes straight to their registry', async ({ openAs }) => {
    const { page } = await openAs(users.owner);
    await registryReady(page);
    await page.getByLabel(/^Signed in as olivia\.owner@gov\.bc\.ca, Project user$/u).click();
    await expect(page.getByText(users.owner.id)).toBeVisible();
    await expect(page.getByText('Project user')).toBeVisible();
  });

  test('an expired stored session without a refresh token is not trusted', async ({ openAs }) => {
    const { page, context } = await openAs(null);
    await context.addInitScript(() => localStorage.setItem('authSession', JSON.stringify({
      user: { id: 'expired-user', email: 'expired@gov.bc.ca' },
      accessToken: 'e30.eyJzdWIiOiJleHBpcmVkLXVzZXIiLCJleHAiOjF9.x',
      refreshToken: null,
      expiresAt: '2020-01-01T00:00:00.000Z',
    })));
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Project registry' })).toHaveCount(0);
  });

  test('a backend rejection shows an actionable error instead of loading forever', async ({ openAs, backend }) => {
    backend.overrides.set('registryList', { ok: false, code: 'unavailable', message: 'Registry service unavailable. Please try again later.' });
    const { page } = await openAs(users.owner);
    await expect(page.getByRole('alert').filter({ hasText: 'The registry could not be loaded' })).toBeVisible();
    await page.getByRole('button', { name: 'Try again' }).click();
    await registryReady(page);
    await expect(page.getByRole('heading', { name: 'Your next project starts here' })).toBeVisible();
  });
});
