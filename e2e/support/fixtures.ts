import { randomUUID } from 'node:crypto';
import { test as base, expect, type BrowserContext, type Page } from '@playwright/test';

import { MockBackend, type E2eUser } from './mock-backend';

/**
 * Hermetic browser-test harness.
 *
 * - The app is the real production build (`npm run e2e:serve`), unchanged.
 * - `rayfin.config.json` points the app at a fake Fabric backend host that the
 *   Content Security Policy already allows; every call to it is answered by
 *   {@link MockBackend}.
 * - Signing in restores a stored Rayfin session, the same path a returning user
 *   takes in a standalone browser. Interactive Microsoft sign-in can't run in CI.
 * - The BC Address Geocoder and map tiles are answered locally. Any other
 *   external request is blocked and recorded, so a test fails if the app starts
 *   calling an unexpected service.
 */
export const API_ORIGIN = 'https://e2e-backend.pbidedicated.windows.net';
export const API_BASE = `${API_ORIGIN}/v1/workspaces/e2e/appbackends/e2e/BaaSService/`;
export const RUNTIME_CONFIG = {
  apiUrl: API_BASE,
  publishableKey: 'pk-e2e',
  workspaceId: '00000000-0000-4000-8000-000000000001',
  itemId: '00000000-0000-4000-8000-000000000002',
  portalUrl: 'https://app.fabric.microsoft.com',
  tenantId: '00000000-0000-4000-8000-000000000003',
};

export const users = {
  owner: { id: 'aaaaaaaa-0000-4000-8000-000000000001', email: 'olivia.owner@gov.bc.ca', name: 'Olivia Owner' },
  manager: { id: 'bbbbbbbb-0000-4000-8000-000000000002', email: 'manny.manager@gov.bc.ca', name: 'Manny Manager' },
  admin: { id: 'cccccccc-0000-4000-8000-000000000003', email: 'admin@gov.bc.ca', name: 'Ada Admin' },
  other: { id: 'dddddddd-0000-4000-8000-000000000004', email: 'oscar.other@gov.bc.ca', name: 'Oscar Other' },
} satisfies Record<string, E2eUser>;

/** Geocoder answers by lower-cased address text. */
export const addresses: Record<string, { fullAddress: string; longitude: number; latitude: number; score: number; precision: string }> = {
  '525 superior st victoria': { fullAddress: '525 Superior St, Victoria, BC', longitude: -123.3707, latitude: 48.4196, score: 100, precision: 'CIVIC_NUMBER' },
};

const base64url = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
/** Unsigned token shaped like a Rayfin access token. The fake backend trusts it; nothing else sees it. */
export function tokenFor(user: E2eUser): string {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return `${base64url({ alg: 'none', typ: 'JWT' })}.${base64url({ sub: user.id, email: user.email, name: user.name, aud: 'e2e', exp })}.e2e`;
}
function userFromToken(header: string | undefined, known: E2eUser[]): E2eUser | undefined {
  const token = header?.replace(/^Bearer\s+/iu, '');
  const payload = token?.split('.')[1];
  if (!payload) return undefined;
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString()) as { sub?: string };
    return known.find((user) => user.id === claims.sub);
  } catch {
    return undefined;
  }
}

const TILE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
};

export interface Session { page: Page; context: BrowserContext; blocked: string[]; cspViolations: () => Promise<string[]> }

async function wire(context: BrowserContext, backend: MockBackend, user: E2eUser | null, blocked: string[]) {
  const known = Object.values(users);
  // Registered first, so it has the lowest priority: anything not handled below.
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') return route.fallback();
    blocked.push(`${url.origin}${url.pathname}`);
    return route.abort('blockedbyclient');
  });
  await context.route('**/rayfin.config.json', (route) => route.fulfill({ json: RUNTIME_CONFIG }));
  await context.route('https://maps.gov.bc.ca/**', (route) => route.fulfill({ body: TILE, contentType: 'image/png' }));
  await context.route('https://geocoder.api.gov.bc.ca/**', (route) => {
    const text = new URL(route.request().url()).searchParams.get('addressString')?.trim().toLowerCase() ?? '';
    const match = addresses[text];
    return route.fulfill({
      headers: CORS,
      json: { features: match ? [{ geometry: { coordinates: [match.longitude, match.latitude] }, properties: { fullAddress: match.fullAddress, score: match.score, matchPrecision: match.precision } }] : [] },
    });
  });
  await context.route(`${API_ORIGIN}/**`, async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const name = /\/functions\/(\w+)\/invoke$/u.exec(new URL(request.url()).pathname)?.[1];
    if (!name) return route.fulfill({ status: 404, headers: CORS, json: { error: 'not_found' } });
    const caller = userFromToken(request.headers().authorization, known);
    if (!caller) return route.fulfill({ status: 401, headers: CORS, json: { error: 'unauthorized' } });
    const output = backend.invoke(caller, name, (request.postDataJSON() ?? {}) as Record<string, unknown>);
    return route.fulfill({ headers: CORS, json: { functionName: name, invocationId: randomUUID(), status: 'Succeeded', output, errors: [] } });
  });
  await context.addInitScript(({ session }) => {
    (window as unknown as { __csp: string[] }).__csp = [];
    document.addEventListener('securitypolicyviolation', (event) => {
      (window as unknown as { __csp: string[] }).__csp.push(`${event.violatedDirective} ${event.blockedURI}`);
    });
    // Rayfin's browser session store (`@microsoft/rayfin-auth`, key `authSession`).
    if (session) localStorage.setItem('authSession', JSON.stringify(session));
  }, {
    session: user ? { user: { id: user.id, email: user.email }, accessToken: tokenFor(user), refreshToken: null, expiresAt: new Date(Date.now() + 3600_000).toISOString() } : null,
  });
}

type Fixtures = {
  backend: MockBackend;
  /** Opens the app in a fresh browser context signed in as `user` (or signed out with `null`). */
  openAs: (user: E2eUser | null, path?: string) => Promise<Session>;
};

export const test = base.extend<Fixtures>({
  backend: async ({}, use) => {
    await use(new MockBackend([users.admin.email]));
  },
  openAs: async ({ browser, backend }, use) => {
    const contexts: BrowserContext[] = [];
    await use(async (user, path = '/') => {
      const context = await browser.newContext();
      contexts.push(context);
      const blocked: string[] = [];
      await wire(context, backend, user, blocked);
      const page = await context.newPage();
      await page.goto(path);
      return {
        page, context, blocked,
        cspViolations: () => page.evaluate(() => (window as unknown as { __csp: string[] }).__csp),
      };
    });
    for (const context of contexts) await context.close();
  },
});

export { expect };

/** Waits until the signed-in registry has loaded its first page. */
export async function registryReady(page: Page) {
  await expect(page.getByRole('heading', { level: 1, name: 'Project registry' })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Loading your registry' })).toHaveCount(0);
}
