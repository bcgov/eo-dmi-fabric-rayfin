import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluate } from './check-security-headers.mjs';

test('a hardened response passes every check', () => {
  const report = evaluate({
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'self'; frame-ancestors 'self' https://app.fabric.microsoft.com",
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=()',
  });
  assert.equal(report.ok, true);
  assert.ok(report.results.every((result) => result.ok));
});

test('the build meta tags satisfy CSP and referrer, but not header-only controls', () => {
  const html = '<head><meta http-equiv="Content-Security-Policy" content="default-src \'self\'"><meta name="referrer" content="strict-origin-when-cross-origin"></head>';
  const report = evaluate({ 'strict-transport-security': 'max-age=15552000', 'x-content-type-options': 'nosniff' }, html);
  const byId = Object.fromEntries(report.results.map((result) => [result.id, result.ok]));
  assert.deepEqual(byId, { hsts: true, nosniff: true, csp: true, framing: false, referrer: true, permissions: false });
  assert.equal(report.ok, true, 'optional controls only warn');
});

test('missing required controls fail', () => {
  const report = evaluate({ 'strict-transport-security': 'max-age=60' });
  assert.equal(report.ok, false);
  assert.deepEqual(report.results.filter((result) => result.required && !result.ok).map((result) => result.id), ['hsts', 'nosniff', 'csp']);
});
