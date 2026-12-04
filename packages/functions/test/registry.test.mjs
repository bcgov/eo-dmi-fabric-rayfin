import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { create, context, history, list, logged, mutate, safe } from '../dist/registry.js';
import { InputError, pageOffset, projectInput, uuid, version } from '../dist/validation.js';
import { schema } from '../../data/dist/index.js';
import { getEntityMetadata } from '@microsoft/rayfin-core';
import { administratorIdentity, IdentityError } from '../dist/administrators.js';
import { seedSamples } from '../dist/sample-projects.js';

const id = '11111111-1111-4111-8111-111111111111';
const location = { label: 'North creek', latitude: 49.2, longitude: -123.1 };
const input = { projectId: 'NR-001', name: 'Habitat restoration', description: 'Wetland permit', locations: [location] };
const row = {
  id, ...input, owner_id: 'owner', locationsJson: JSON.stringify(input.locations),
  managersJson: '["manager"]', version: 1, createdAt: '2026-12-03T00:00:00.000Z',
  updatedAt: '2026-12-03T00:00:00.000Z', updatedBy: 'owner',
};
function fake(responses = []) {
  const calls = [];
  return {
    calls, user: { id: 'owner' }, getClaims: () => ({ sub: 'owner', email: 'owner@example.test', role: 'Authenticated' }),
    sql: {
      async query(sql, params) {
        calls.push({ sql, params });
        const next = responses.shift();
        if (next instanceof Error) throw next;
        return { columns: [{ name: 'document', type: 'string' }], rows: (next ?? []).map((value) => [JSON.stringify(value)]) };
      },
    },
  };
}
test('validates, trims and bounds all project input on the server', () => {
  assert.equal(projectInput({ ...input, name: ' Restoration ' }).name, 'Restoration');
  for (const patch of [
    { name: '' }, { name: 'x'.repeat(201) }, { projectId: 'x'.repeat(101) },
    { description: 'x'.repeat(4001) }, { locations: [] }, { locations: [''] },
    { locations: [{ ...location, label: 'x'.repeat(501) }] }, { locations: Array(11).fill(location) },
    { locations: Array(10).fill({ ...location, label: 'x'.repeat(500) }) }, { name: 'bad\u0000' },
  ]) assert.throws(() => projectInput({ ...input, ...patch }), InputError);
  assert.throws(() => projectInput(null), InputError);
});
test('requires finite point coordinates inside the British Columbia bounding box, inclusive', () => {
  for (const patch of [{ latitude: NaN }, { latitude: Infinity }, { latitude: 48.19 }, { latitude: 60.01 }, { longitude: -139.11 }, { longitude: -113.99 }, { latitude: 0, longitude: 0 }, { longitude: 123.1 }, { latitude: '49' }, { longitude: null }]) {
    assert.throws(() => projectInput({ ...input, locations: [{ ...location, ...patch }] }), InputError);
  }
  for (const [latitude, longitude] of [[48.2, -139.1], [60, -114], [54.5, -128.6]]) {
    assert.deepEqual(projectInput({ ...input, locations: [{ ...location, latitude, longitude }] }).locations[0], { ...location, latitude, longitude });
  }
});
test('only the three approved host-verified emails receive configured administration', () => {
  const ctx = fake();
  for (const email of ['Jeff.Card@gov.bc.ca', 'omprakash.2.mishra@gov.bc.ca', 'andrew.schwenker@gov.bc.ca']) {
    ctx.getClaims = () => ({ sub: 'owner', email, role: 'Authenticated' });
    assert.deepEqual(administratorIdentity(ctx), { actor: 'owner', configuredAdmin: true });
  }
  for (const email of ['other@gov.bc.ca', 'jeff.card@gov.bc.ca.example.test', '']) {
    ctx.getClaims = () => ({ sub: 'owner', email, role: 'Administrator' });
    assert.equal(administratorIdentity(ctx).configuredAdmin, false);
  }
  ctx.getClaims = () => ({ sub: 'different', email: 'jeff.card@gov.bc.ca' });
  assert.throws(() => administratorIdentity(ctx), IdentityError);
});
test('a token without an email is an ordinary user, and a subject mismatch gets a clear sign-in message', async () => {
  const ctx = fake([[{ isAdmin: false }]]);
  ctx.getClaims = () => ({ sub: 'owner', role: 'Authenticated' });
  assert.deepEqual(administratorIdentity(ctx), { actor: 'owner', configuredAdmin: false });
  assert.deepEqual(await context(ctx), { userId: 'owner', displayName: 'owner', email: '', isAdmin: false });
  const mismatch = fake();
  mismatch.getClaims = () => ({ sub: 'someone-else', email: 'owner@example.test' });
  const result = await safe(() => context(mismatch));
  assert.equal(result.code, 'forbidden');
  assert.match(result.message, /sign in again/u);
  assert.equal(mismatch.calls.length, 0);
});
test('sample seeding denies nonadmins and is repeat-safe without overwriting existing records', async () => {
  const denied = fake([[{ isAdmin: false }]]);
  assert.equal((await safe(() => seedSamples(denied))).code, 'forbidden');
  assert.equal(denied.calls.length, 1);
  const duplicate = Object.assign(new Error('Duplicate'), { sqlErrorNumber: 2627 });
  const ctx = fake([[{ isAdmin: true }], [row], duplicate, [row], [row], [row]]);
  assert.deepEqual(await seedSamples(ctx), { created: 4, existing: 1 });
  for (const call of ctx.calls.slice(1)) {
    assert.ok(call.params.projectId.startsWith('SAMPLE-BC-'));
    assert.ok(call.params.name.includes('[SAMPLE]'));
    assert.ok(call.params.description.includes('Fictional'));
    assert.ok(JSON.parse(call.params.locations).every((point) => typeof point.latitude === 'number' && typeof point.longitude === 'number'));
    assert.match(call.sql, /RegistryRevisions/);
    assert.ok(!call.sql.includes('UPDATE'));
  }
});
test('rejects invalid IDs, versions, and page bounds', () => {
  assert.equal(uuid(id), id);
  for (const value of ['not-a-uuid', null]) assert.throws(() => uuid(value), InputError);
  for (const value of [-1, 0, 0.5, '1', NaN, 2147483647]) assert.throws(() => version(value), InputError);
  for (const value of [-1, 0.1, 1000001, '0']) assert.throws(() => pageOffset(value), InputError);
});
test('identity derives from runtime caller and database entitlement, not supplied roles', async () => {
  const ctx = fake([[{ isAdmin: false }]]);
  assert.deepEqual(await context(ctx), { userId: 'owner', displayName: 'owner@example.test', email: 'owner@example.test', isAdmin: false });
  assert.equal(ctx.calls[0].params.actor, 'owner');
  assert.match(ctx.calls[0].sql, /RegistryAdministrators/);
});
test('create uses bound values and an atomic project plus history transaction', async () => {
  const ctx = fake([[row]]);
  const malicious = { ...input, description: "'; DROP TABLE registry_projects;--" };
  await create(ctx, malicious);
  const { sql, params } = ctx.calls[0];
  assert.ok(!sql.includes(malicious.description));
  assert.equal(params.description, malicious.description);
  assert.equal(params.actor, 'owner');
  assert.match(sql, /SET XACT_ABORT ON/);
  assert.match(sql, /BEGIN TRANSACTION/);
  assert.match(sql, /INSERT INTO \[dbo\]\.\[RegistryProjects\]/);
  assert.match(sql, /INSERT INTO \[dbo\]\.\[RegistryRevisions\]/);
  assert.match(sql, /COMMIT TRANSACTION/);
  assert.match(sql, /ROLLBACK TRANSACTION/);
});
test('stale version fails before proposing a write', async () => {
  const ctx = fake([[row]]);
  const result = await safe(() => mutate(ctx, id, 2, 'updated', input));
  assert.equal(result.code, 'conflict');
  assert.equal(ctx.calls.length, 1);
});
test('update rechecks ownership/delegation and version inside the locked transaction', async () => {
  const ctx = fake([[row], [{ ...row, version: 2 }]]);
  assert.equal((await mutate(ctx, id, 1, 'updated', input)).version, 2);
  const { sql, params } = ctx.calls[1];
  assert.match(sql, /UPDLOCK,HOLDLOCK/);
  assert.match(sql, /OPENJSON\(p\.\[managersJson\]\)/);
  assert.match(sql, /\[version\]=@expectedVersion/);
  assert.equal(params.expectedVersion, 1);
  assert.equal(params.action, 'updated');
});
test('only owner can change delegation; permission changes are versioned and audited', async () => {
  const ctx = fake([[row], [{ ...row, version: 2, managersJson: '["manager","delegate"]' }]]);
  await mutate(ctx, id, 1, 'manager_granted', undefined, 'delegate');
  const { sql, params } = ctx.calls[1];
  const guard = sql.slice(sql.indexOf('IF NOT EXISTS'), sql.indexOf("THROW 50001"));
  assert.match(guard, /owner_id/);
  assert.ok(!guard.includes('OPENJSON'));
  assert.ok(!guard.includes('RegistryAdministrators'));
  assert.equal(params.action, 'manager_granted');
  assert.equal(params.managers, '["manager","delegate"]');
  assert.match(sql, /RegistryRevisions/);
});
test('revocation removes exact subject and records an audit event', async () => {
  const ctx = fake([[row], [{ ...row, version: 2, managersJson: '[]' }]]);
  await mutate(ctx, id, 1, 'manager_revoked', undefined, 'manager');
  assert.equal(ctx.calls[1].params.managers, '[]');
  assert.equal(ctx.calls[1].params.action, 'manager_revoked');
});
test('unavailable and denied records share a non-enumerating response', async () => {
  const ctx = fake([[]]);
  const result = await safe(() => mutate(ctx, id, 1, 'updated', input));
  assert.equal(result.code, 'forbidden');
  assert.equal(ctx.calls.length, 1);
});
test('list enforces admin-only all scope, scoped mine, and explicit pagination', async () => {
  const ctx = fake([Array(101).fill(row)]);
  const result = await list(ctx, 'mine', 0);
  assert.equal(result.items.length, 100);
  assert.equal(result.nextOffset, 100);
  assert.match(ctx.calls[0].sql, /IF @scope = 'all' AND NOT/);
  assert.match(ctx.calls[0].sql, /OPENJSON/);
  assert.match(ctx.calls[0].sql, /FETCH NEXT 101/);
  assert.match(ctx.calls[0].sql, /OFFSET CAST\(@offset AS int\)/);
  await assert.rejects(() => list(ctx, 'arbitrary', 0), InputError);
});
test('history checks CURRENT authorization rather than historical membership', async () => {
  const ctx = fake([[]]);
  assert.deepEqual(await history(ctx, id, 0), { items: [], nextOffset: null });
  assert.match(ctx.calls[0].sql, /IF NOT EXISTS \(SELECT 1 FROM \[dbo\]\.\[RegistryProjects\]/);
  assert.match(ctx.calls[0].sql, /AND EXISTS \(SELECT 1 FROM \[dbo\]\.\[RegistryProjects\]/);
  assert.match(ctx.calls[0].sql, /OFFSET CAST\(@offset AS int\)/);
});
test('SQL diagnostics and personal content never reach callers', async () => {
  const result = await safe(async () => { throw new Error('password=secret; private record'); });
  assert.deepEqual(result, { ok: false, code: 'unavailable', message: 'Registry service unavailable. Please try again later.' });
  assert.equal((await safe(async () => { throw { sqlErrorNumber: 2627 }; })).code, 'duplicate');
  assert.equal((await safe(async () => { throw { sqlErrorNumber: 50002 }; })).code, 'conflict');
  const serviceFailure = await safe(async () => { throw { code: 'SqlExecutionFailed', message: 'private SQL text' }; });
  assert.equal(serviceFailure.message, 'Registry service error SqlExecutionFailed. Contact the app administrator.');
  assert.ok(!(await safe(async () => { throw { code: 'private\nSQL text' }; })).message.includes('private'));
});
test('all data entities are authenticated read-only with explicit scoped policies', () => {
  assert.equal(schema.length, 8);
  // The people directory is readable only row-by-row by its own subject, never as a list of everyone.
  const directory = getEntityMetadata(schema.find((entity) => entity.name === 'RegistryUser'));
  assert.equal(directory.fields.subject.isUnique, true);
  assert.match(readFileSync(new URL('../../data/src/RegistryUser.ts', import.meta.url), 'utf8'), /policy: \(claims, row\) => claims\.sub\.eq\(row\.subject\)/);
  for (const entity of schema) {
    const metadata = getEntityMetadata(entity);
    assert.equal(metadata.roles.length, 1);
    assert.equal(metadata.roles[0].role, 'authenticated');
    assert.deepEqual(metadata.roles[0].actions, ['read']);
    assert.ok(metadata.roles[0].policy);
    for (const field of Object.values(metadata.fields)) {
      if (field.format === 'text') assert.ok(field.max > 0 && field.max <= 4000);
    }
  }
});
test('only read operations retry explicitly transient failures', async () => {
  const failure = Object.assign(new Error('Transient'), { retryable: true });
  const reads = fake([failure, [{ isAdmin: false }]]);
  await context(reads);
  assert.equal(reads.calls.length, 2);
  const writes = fake([failure]);
  assert.equal((await safe(() => create(writes, input))).code, 'unavailable');
  assert.equal(writes.calls.length, 1);
});

test('delegation rejects the owner and no-op changes without writing, and caps at 20', async () => {
  await assert.rejects(() => mutate(fake([[row]]), id, 1, 'manager_granted', undefined, 'owner'), InputError);
  const existing = fake([[row]]);
  await assert.rejects(() => mutate(existing, id, 1, 'manager_granted', undefined, 'manager'), /already manages/u);
  assert.equal(existing.calls.length, 1);
  const absent = fake([[row]]);
  await assert.rejects(() => mutate(absent, id, 1, 'manager_revoked', undefined, 'stranger'), /not a manager/u);
  assert.equal(absent.calls.length, 1);
  const full = { ...row, managersJson: JSON.stringify(Array.from({ length: 20 }, (_, i) => `m${i}`)) };
  await assert.rejects(() => mutate(fake([[full]]), id, 1, 'manager_granted', undefined, 'extra'), InputError);
});
test('updates store validated point locations as JSON for the map', async () => {
  const ctx = fake([[row], [{ ...row, version: 2 }]]);
  const points = [{ label: 'A', latitude: 54.5, longitude: -128.6 }, { label: 'B', latitude: 49, longitude: -123 }];
  await mutate(ctx, id, 1, 'updated', { ...input, locations: points });
  assert.deepEqual(JSON.parse(ctx.calls[1].params.locations), points);
});

test('generated OpenAPI spec covers every deployed function with the enforced limits and is up to date', async () => {
  const { readFile } = await import('node:fs/promises');
  const { generate } = await import('../../../scripts/generate-openapi.mjs');
  const { BC_BOUNDS, LIMITS } = await import('../dist/validation.js');
  const { spec, doc } = await generate();
  const parsed = JSON.parse(spec);
  const app = await readFile(new URL('../src/function_app.ts', import.meta.url), 'utf8');
  const deployed = [...app.matchAll(/udf\.func\(\s*['"](\w+)['"]/g)].map((match) => match[1]).sort();
  const documented = Object.keys(parsed.paths).flatMap((p) => p.match(/^\/functions\/(\w+)\/invoke$/)?.[1] ?? []).sort();
  assert.ok(deployed.length > 0);
  assert.deepEqual(documented, deployed);
  const body = (name) => parsed.paths[`/functions/${name}/invoke`].post.requestBody.content['application/json'].schema;
  const point = body('registryCreate').properties.input.properties.locations;
  assert.deepEqual([point.minItems, point.maxItems], [LIMITS.minLocations, LIMITS.maxLocations]);
  assert.deepEqual([point.items.properties.latitude.minimum, point.items.properties.latitude.maximum], [BC_BOUNDS.minLatitude, BC_BOUNDS.maxLatitude]);
  assert.deepEqual([point.items.properties.longitude.minimum, point.items.properties.longitude.maximum], [BC_BOUNDS.minLongitude, BC_BOUNDS.maxLongitude]);
  assert.deepEqual(body('registryList').properties.scope.enum, ['mine', 'all']);
  assert.deepEqual(body('registryContext'), { type: 'object', additionalProperties: false });
  const normalize = (text) => text.replace(/\r\n/g, '\n');
  assert.equal(normalize(await readFile(new URL('../../frontend/public/openapi.json', import.meta.url), 'utf8')), spec,
    'openapi.json is stale; run "npm run openapi"');
  assert.equal(normalize(await readFile(new URL('../../../docs/API.md', import.meta.url), 'utf8')), normalize(doc),
    'docs/API.md is stale; run "npm run openapi"');
});
import { verifyAddress, verifyAddresses, GeocoderUnavailableError } from '../dist/geocoder.js';

function geocoderFetch(properties, calls = []) {
  return async (url) => {
    calls.push(String(url));
    return { ok: true, json: async () => ({ features: properties ? [{ properties }] : [] }) };
  };
}
test('server verifies addresses with the BC Address Geocoder and stores the canonical form', async () => {
  const calls = [];
  const clean = geocoderFetch({ fullAddress: '525 Superior St, Victoria, BC', score: 100, matchPrecision: 'CIVIC_NUMBER' }, calls);
  assert.equal(await verifyAddress('525 superior street victoria', clean), '525 Superior St, Victoria, BC');
  assert.match(calls[0], /^https:\/\/geocoder\.api\.gov\.bc\.ca\/addresses\.json\?addressString=525\+superior\+street\+victoria&maxResults=1&outputSRS=4326/u);
  for (const properties of [
    { fullAddress: 'BC', score: 1, matchPrecision: 'PROVINCE' },
    { fullAddress: 'Main St, Victoria, BC', score: 95, matchPrecision: 'STREET' },
    { fullAddress: '1 Main St, Victoria, BC', score: 89, matchPrecision: 'CIVIC_NUMBER' },
    null,
  ]) await assert.rejects(verifyAddress('nowhere', geocoderFetch(properties)), InputError);
  await assert.rejects(verifyAddress('x', async () => { throw new Error('offline'); }), GeocoderUnavailableError);
  await assert.rejects(verifyAddress('x', async () => ({ ok: false, status: 503 })), GeocoderUnavailableError);
});
test('only new or changed addresses are re-verified, and address is optional and bounded', async () => {
  const calls = [];
  const fetchImpl = geocoderFetch({ fullAddress: '2 New Rd, Nelson, BC', score: 98, matchPrecision: 'SITE' }, calls);
  const result = await verifyAddresses({ ...input, locations: [
    { ...location, address: 'Stored, BC' }, location, { ...location, address: '2 new road nelson' },
  ] }, ['Stored, BC'], fetchImpl);
  assert.deepEqual(result.locations.map((item) => item.address), ['Stored, BC', undefined, '2 New Rd, Nelson, BC']);
  assert.equal(calls.length, 1);
  assert.equal('address' in projectInput({ ...input, locations: [{ ...location, address: '  ' }] }).locations[0], false);
  assert.equal(projectInput({ ...input, locations: [{ ...location, address: ' 1 Main St ' }] }).locations[0].address, '1 Main St');
  assert.throws(() => projectInput({ ...input, locations: [{ ...location, address: 'x'.repeat(301) }] }), InputError);
  assert.throws(() => projectInput({ ...input, locations: [{ ...location, address: 5 }] }), InputError);
  assert.equal((await safe(async () => { throw new GeocoderUnavailableError('down'); })).code, 'unavailable');
});

test('logged writes one bounded structured line without caller data or raw errors', async (t) => {
  const info = t.mock.method(console, 'info', () => {});
  const error = t.mock.method(console, 'error', () => {});
  assert.deepEqual(await logged('create', async () => 7), { ok: true, value: 7 });
  const okLine = JSON.parse(info.mock.calls[0].arguments[0]);
  assert.equal(okLine.event, 'registry.function');
  assert.equal(okLine.operation, 'create');
  assert.equal(okLine.outcome, 'ok');
  assert.equal(typeof okLine.durationMs, 'number');
  const failed = await logged('update', async () => { throw new Error('password=secret; owner@example.com'); });
  assert.equal(failed.code, 'unavailable');
  assert.equal(error.mock.callCount(), 1);
  const line = error.mock.calls[0].arguments[0];
  assert.doesNotMatch(line, /secret|example\.com/u);
  assert.equal(JSON.parse(line).outcome, 'unavailable');
  await logged('update', async () => { throw new InputError('Name is required.'); });
  assert.equal(JSON.parse(info.mock.calls[1].arguments[0]).outcome, 'validation');
});
test('validates analytics events and inserts a batch as the server-side caller', async () => {
  const { analyticsEvent, recordAnalytics } = await import('../dist/analytics.js');
  const event = { eventType: 'click', occurredAt: '2026-12-03T00:00:00Z', path: '/?view=map', pageX: 10.6, durationMs: -5, userEmail: 'spoof@y.test', userName: 'Spoof', owner_id: 'spoof' };
  assert.deepEqual(analyticsEvent(event), { eventType: 'click', occurredAt: '2026-12-03T00:00:00.000Z', path: '/?view=map', pageX: 11, durationMs: 0 });
  for (const bad of [{ ...event, eventType: 'scroll' }, { ...event, occurredAt: 'soon' }, { ...event, pageX: 'left' }, null]) {
    assert.throws(() => analyticsEvent(bad), InputError);
  }
  const ctx = fake([[]]);
  assert.deepEqual(await recordAnalytics(ctx, [event, { ...event, eventType: 'page_view' }]), { accepted: 2 });
  assert.equal(ctx.calls.length, 1);
  assert.match(ctx.calls[0].sql, /INSERT INTO \[dbo\]\.\[WebAnalyticsEvents\]/u);
  assert.equal(ctx.calls[0].params.email, 'owner@example.test');
  assert.equal(ctx.calls[0].params.name, 'Owner');
  assert.match(ctx.calls[0].sql, /@actor, NULLIF\(@email, ''\), NULLIF\(@name, ''\)/u);
  assert.equal(ctx.calls[0].params.actor, 'owner');
  assert.equal(JSON.parse(ctx.calls[0].params.events).length, 2);
  assert.ok(!ctx.calls[0].params.events.includes('spoof'));
  const named = fake([[]]);
  named.getClaims = () => ({ sub: 'owner', email: 'jeff.card@gov.bc.ca', role: 'Authenticated' });
  await recordAnalytics(named, [event]);
  assert.equal(named.calls[0].params.name, 'Jeff Card');
  named.getClaims = () => ({ sub: 'owner', email: 'jeff.card@gov.bc.ca', role: 'Authenticated', name: 'Card, Jeff CITZ:EX' });
  await recordAnalytics(named, [event]);
  assert.equal(named.calls[1].params.name, 'Card, Jeff CITZ:EX');
  await assert.rejects(recordAnalytics(fake(), []), InputError);
  await assert.rejects(recordAnalytics(fake(), Array(51).fill(event)), InputError);
});

test('server geocoder lookups are reserved and committed before the geocoder is called, so failed saves still count', async (t) => {
  const { RATE_LIMITS } = await import('../dist/rate-limits.js');
  const order = [];
  t.mock.method(globalThis, 'fetch', async () => {
    order.push('geocoder');
    return { ok: true, json: async () => ({ features: [{ properties: { fullAddress: 'BC', score: 10, matchPrecision: 'PROVINCE' } }] }) };
  });
  const ctx = fake([[]]);
  const query = ctx.sql.query;
  ctx.sql.query = async (sql, params) => { order.push('sql'); return query(sql, params); };
  const addressed = { ...input, locations: [{ ...location, address: '1 Nowhere Rd' }, { ...location, address: '2 Nowhere Rd' }, location] };
  const result = await safe(() => create(ctx, addressed));
  assert.equal(result.code, 'validation');
  assert.deepEqual(order, ['sql', 'geocoder', 'geocoder']);
  const { sql, params } = ctx.calls[0];
  assert.equal(params.lookups, 2);
  assert.match(sql, /COMMIT TRANSACTION/u);
  assert.match(sql, /\[dbo\]\.\[RegistryRateEvents\]/u);
  assert.match(sql, new RegExp(`\\+ @lookups > ${RATE_LIMITS.geocoderLookups}`, 'u'));
  assert.match(sql, /\[kind\] = N'geocoder'/u);
  // Coordinate-only saves and unchanged stored addresses make no reservation.
  const plain = fake([[row]]);
  await create(plain, input);
  assert.equal(plain.calls.length, 1);
  const rateLimited = fake([Object.assign(new Error('SQL 50003'), { sqlErrorNumber: 50003 })]);
  order.length = 0;
  assert.equal((await safe(() => create(rateLimited, addressed))).code, 'rate_limited');
  assert.deepEqual(order, []);
});

test('opening the app records the caller in the people directory, idempotently and only with an email', async () => {
  const ctx = fake([[{ isAdmin: false }]]);
  ctx.getClaims = () => ({ sub: 'owner', email: ' Owner@Example.TEST ' });
  await context(ctx);
  const { sql, params } = ctx.calls[0];
  assert.match(sql, /MERGE \[dbo\]\.\[RegistryUsers\] WITH \(HOLDLOCK\)/);
  assert.match(sql, /IF @directoryEmail <> N''/);
  assert.equal(params.directoryEmail, 'owner@example.test');
  assert.equal(params.actor, 'owner');
  const anonymous = fake([[{ isAdmin: false }]]);
  anonymous.getClaims = () => ({ sub: 'owner' });
  await context(anonymous);
  assert.equal(anonymous.calls[0].params.directoryEmail, '');
});
test('projects and revisions carry emails for owner, managers and actor where known', async () => {
  const people = [{ userId: 'owner', email: 'owner@example.test' }, { userId: 'manager', email: 'manager@example.test' }];
  const ctx = fake([[{ ...row, people }]]);
  const page = await list(ctx, 'mine', 0);
  assert.deepEqual(page.items[0].people, people);
  assert.match(ctx.calls[0].sql, /\[RegistryUsers\] u/);
  assert.deepEqual((await list(fake([[row]]), 'mine', 0)).items[0].people, []);
  const revision = { ...row, id: '22222222-2222-4222-8222-222222222222', project_id: id, actorId: 'manager', action: 'updated', occurredAt: row.updatedAt, people };
  const [entry] = (await history(fake([[revision]]), id, 0)).items;
  assert.equal(entry.actorEmail, 'manager@example.test');
  assert.deepEqual(entry.snapshot.people, people);
  const unknown = (await history(fake([[{ ...revision, people: [] }]]), id, 0)).items[0];
  assert.equal(unknown.actorEmail, '');
});
test('a manager can be added by email, resolved only behind the owner check', async () => {
  const ctx = fake([[row], [{ subject: 'delegate' }], [{ ...row, version: 2, managersJson: '["manager","delegate"]' }]]);
  await mutate(ctx, id, 1, 'manager_granted', undefined, ' Delegate@Example.TEST ');
  const lookup = ctx.calls[1];
  assert.equal(lookup.params.lookupEmail, 'delegate@example.test');
  assert.match(lookup.sql, /owner_id/);
  assert.ok(lookup.sql.indexOf("THROW 50001") < lookup.sql.indexOf('RegistryUsers'));
  assert.equal(ctx.calls[2].params.managers, '["manager","delegate"]');
});
test('an unknown or ambiguous email is refused without writing anything', async () => {
  const unknown = fake([[row], []]);
  await assert.rejects(mutate(unknown, id, 1, 'manager_granted', undefined, 'nobody@example.test'), (error) => error instanceof InputError && /has opened this app/.test(error.message));
  assert.equal(unknown.calls.length, 2);
  const ambiguous = fake([[row], [{ subject: 'a' }, { subject: 'b' }]]);
  await assert.rejects(mutate(ambiguous, id, 1, 'manager_granted', undefined, 'shared@example.test'), (error) => error instanceof InputError && /More than one account/.test(error.message));
  assert.equal(ambiguous.calls.length, 2);
});
