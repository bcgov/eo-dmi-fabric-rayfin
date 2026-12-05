import { describe, expect, it } from 'vitest';

import { buildContentSecurityPolicy, CSP_SOURCES } from './content-security-policy';

function directives(policy: string): Record<string, string[]> {
  return Object.fromEntries(policy.split('; ').map((part) => {
    const [name, ...values] = part.split(' ');
    return [name, values];
  }));
}

describe('content security policy', () => {
  it('blocks plugins, foreign base URLs and form posts, and allows only hashed inline scripts', () => {
    const policy = directives(buildContentSecurityPolicy({ scriptHashes: ['sha256-abc123+/='] }));
    expect(policy['default-src']).toEqual(["'self'"]);
    expect(policy['script-src']).toEqual(["'self'", "'sha256-abc123+/='"]);
    expect(policy['script-src']).not.toContain("'unsafe-inline'");
    expect(policy['script-src']).not.toContain("'unsafe-eval'");
    expect(policy['object-src']).toEqual(["'none'"]);
    expect(policy['base-uri']).toEqual(["'self'"]);
    expect(policy['form-action']).toEqual(["'self'"]);
  });

  it('allows exactly the services the app uses', () => {
    const policy = directives(buildContentSecurityPolicy());
    for (const origin of [...CSP_SOURCES.rayfin, ...CSP_SOURCES.telemetry, ...CSP_SOURCES.geocoder]) expect(policy['connect-src']).toContain(origin);
    expect(policy['img-src']).toContain('https://maps.gov.bc.ca');
    expect(policy['img-src']).not.toContain('https://tile.openstreetmap.org');
    expect(policy['connect-src']).not.toContain('https:');
    expect(policy['connect-src']).not.toContain('*');
  });

  it('adds valid extra connect origins and rejects anything that would weaken the policy', () => {
    expect(directives(buildContentSecurityPolicy({ extraConnect: ['http://localhost:5168'] }))['connect-src']).toContain('http://localhost:5168');
    for (const bad of ['*', 'https:', 'http://example.com', "'unsafe-inline'", 'https://a.test; script-src *']) {
      expect(() => buildContentSecurityPolicy({ extraConnect: [bad] })).toThrow('Invalid Content Security Policy origin');
    }
    expect(() => buildContentSecurityPolicy({ scriptHashes: ["sha256-x'; script-src *"] })).toThrow('Invalid script hash');
  });
});
