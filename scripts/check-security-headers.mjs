#!/usr/bin/env node
// Inspects the security headers a deployed app actually returns, because Fabric
// static hosting decides most of them and the repository cannot set them.
// Usage: node scripts/check-security-headers.mjs <url> [--json] [--strict]
//   --strict  exit 1 when a required control is missing (use in a release check)
// The app's own Content Security Policy is delivered as a <meta> tag by the
// build (see packages/frontend/src/lib/content-security-policy.ts); this check
// accepts either the header or the meta tag for CSP.
import { fileURLToPath } from 'node:url';
import path from 'node:path';

/** Each check: id, whether it is required, and how to evaluate it. */
export const CHECKS = [
  {
    id: 'hsts', required: true, header: 'strict-transport-security',
    test: (value) => /max-age=(\d+)/iu.test(value ?? '') && Number(/max-age=(\d+)/iu.exec(value)[1]) >= 15552000,
    advice: 'Send Strict-Transport-Security with max-age of at least 180 days (15552000).',
  },
  {
    id: 'nosniff', required: true, header: 'x-content-type-options',
    test: (value) => (value ?? '').trim().toLowerCase() === 'nosniff',
    advice: 'Send X-Content-Type-Options: nosniff.',
  },
  {
    id: 'csp', required: true, header: 'content-security-policy',
    test: (value, html) => Boolean(value) || /<meta[^>]+http-equiv=["']Content-Security-Policy["']/iu.test(html ?? ''),
    advice: 'Serve a Content Security Policy as a header, or build the app with the security-meta plugin.',
  },
  {
    id: 'framing', required: false, header: 'content-security-policy',
    test: (value, _html, headers) => /frame-ancestors/iu.test(value ?? '') || Boolean(headers['x-frame-options']),
    advice: "Limit framing with CSP frame-ancestors (allow 'self' and https://app.fabric.microsoft.com for embedding). A <meta> policy cannot do this.",
  },
  {
    id: 'referrer', required: false, header: 'referrer-policy',
    test: (value, html) => Boolean(value) || /<meta[^>]+name=["']referrer["']/iu.test(html ?? ''),
    advice: 'Send Referrer-Policy: strict-origin-when-cross-origin.',
  },
  {
    id: 'permissions', required: false, header: 'permissions-policy',
    test: (value) => Boolean(value),
    advice: 'Send a Permissions-Policy that turns off unused features, for example camera=(), microphone=(), geolocation=().',
  },
];

/** Evaluates response headers (lower-case keys) and the HTML body against CHECKS. */
export function evaluate(headers, html = '') {
  const lower = Object.fromEntries(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]));
  const results = CHECKS.map((check) => ({
    id: check.id, required: check.required, header: check.header,
    value: lower[check.header] ?? null,
    ok: Boolean(check.test(lower[check.header], html, lower)),
    advice: check.advice,
  }));
  return { ok: results.every((result) => result.ok || !result.required), results };
}

async function main() {
  const args = process.argv.slice(2);
  const url = args.find((arg) => !arg.startsWith('--'));
  if (!url) {
    console.error('Usage: node scripts/check-security-headers.mjs <url> [--json] [--strict]');
    process.exit(2);
  }
  const response = await fetch(url, { redirect: 'manual' });
  const headers = Object.fromEntries(response.headers.entries());
  const html = (response.headers.get('content-type') ?? '').includes('text/html') ? await response.text() : '';
  const report = { url, status: response.status, ...evaluate(headers, html) };
  if (response.status >= 300 && response.status < 400) {
    report.note = `The response is a ${response.status} redirect (protected hosting sends signed-out requests to sign-in). Headers were read from the redirect; repeat with a signed-in session to check the app page itself.`;
  }
  if (args.includes('--json')) console.log(JSON.stringify(report, null, 2));
  else {
    console.log(`${url} -> HTTP ${response.status}`);
    for (const result of report.results) {
      console.log(`${result.ok ? 'PASS' : result.required ? 'FAIL' : 'WARN'}  ${result.id.padEnd(12)} ${result.ok ? (result.value ?? 'meta tag') : result.advice}`);
    }
    if (report.note) console.log(report.note);
  }
  if (args.includes('--strict') && !report.ok) process.exit(1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(error.message); process.exit(1); });
}
