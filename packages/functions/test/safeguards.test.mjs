import assert from 'node:assert/strict';
import test from 'node:test';
import { create, logged, mutate, safe } from '../dist/registry.js';
import { InputError, LIMITS } from '../dist/validation.js';
import { RATE_LIMITS, windowStart } from '../dist/rate-limits.js';
import {
  ANALYTICS_DELETE_BATCH, ANALYTICS_RETENTION_DAYS, deleteUserAnalytics, purgeExpiredAnalytics, recordAnalytics, retentionCutoff,
} from '../dist/analytics.js';
import { grantAdministrator, listAdministrators, revokeAdministrator } from '../dist/admin.js';
import { CONFIGURED_ADMIN_EMAILS } from '../dist/administrators.js';
import { API_VERSION } from '../dist/api-version.js';
import * as shared from '../../shared/dist/index.js';

const id = '11111111-1111-4111-8111-111111111111';
const location = { label: 'North creek', latitude: 49.2, longitude: -123.1 };
const input = { projectId: 'NR-001', name: 'Habitat restoration', description: 'Wetland permit', locations: [location] };
const row = {
  id, ...input, owner_id: 'owner', locationsJson: JSON.stringify(input.locations),
  managersJson: '[]', version: 1, createdAt: '2026-12-03T00:00:00.000Z',
  updatedAt: '2026-12-03T00:00:00.000Z', updatedBy: 'owner',
};
const sqlError = (number) => Object.assign(new Error(`SQL ${number}`), { sqlErrorNumber: number });
function fake(responses = [], claims = { sub: 'owner', email: 'owner@example.test' }) {
  const calls = [];
  return {
    calls, user: { id: claims.sub }, getClaims: () => claims,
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
const before = (sql, first, second) => {
  const a = sql.indexOf(first);
  const b = sql.indexOf(second);
  assert.ok(a >= 0, `missing ${first}`);
  assert.ok(b >= 0, `missing ${second}`);
  assert.ok(a < b, `${first} must come before ${second}`);
};

test('shared mirrors stay equal to the values the functions enforce', () => {
  assert.deepEqual(shared.RATE_LIMITS, RATE_LIMITS);
  assert.equal(shared.ANALYTICS_RETENTION_DAYS, ANALYTICS_RETENTION_DAYS);
  assert.match(API_VERSION, /^\d+\.\d+\.\d+$/u);
});

test('rate-limit window starts one window before now, in stored ISO format', () => {
  assert.equal(windowStart(new Date('2026-12-04T10:00:30.000Z')), '2026-12-04T09:59:30.000Z');
});

test('project creates are rate limited per caller inside the write transaction, before any insert', async () => {
  const ctx = fake([[row]]);
  await create(ctx, input);
  const { sql, params } = ctx.calls[0];
  before(sql, 'BEGIN TRANSACTION', 'THROW 50003');
  before(sql, 'THROW 50003', 'INSERT INTO [dbo].[RegistryProjects]');
  assert.match(sql, /FROM \[dbo\]\.\[RegistryRevisions\] WHERE \[actorId\] COLLATE Latin1_General_100_BIN2 = @actor/u);
  // The per-caller lock is taken inside the transaction, before the count.
  before(sql, 'BEGIN TRANSACTION', 'sp_getapplock');
  before(sql, 'sp_getapplock', 'SELECT COUNT(*)');
  assert.match(sql, /@LockOwner = 'Transaction'/u);
  assert.match(sql, /CONCAT\(N'rate:\[dbo\]\.\[RegistryRevisions\]:', @actor\)/u);
  assert.match(sql, new RegExp(`\\+ 1 > ${RATE_LIMITS.registryWrites}`, 'u'));
  assert.equal(params.actor, 'owner');
  assert.ok(Math.abs(Date.parse(params.now) - Date.parse(params.windowStart) - RATE_LIMITS.windowSeconds * 1000) < 1000);
});

test('updates and delegation check permission and version before the rate limit', async () => {
  for (const [action, extra] of [['updated', input], ['manager_granted', undefined]]) {
    const ctx = fake([[row], [{ ...row, version: 2 }]]);
    await mutate(ctx, id, 1, action, extra, action === 'updated' ? undefined : 'delegate');
    const { sql, params } = ctx.calls[1];
    before(sql, 'THROW 50001', 'THROW 50003');
    before(sql, 'THROW 50002', 'THROW 50003');
    before(sql, 'THROW 50003', 'UPDATE [dbo].[RegistryProjects]');
    assert.equal(typeof params.windowStart, 'string');
  }
});

test('a rate-limited call returns a stable code, saves nothing and logs a warning without caller data', async (t) => {
  const result = await safe(async () => { throw sqlError(50003); });
  assert.deepEqual(result, { ok: false, code: 'rate_limited', message: `Too many requests in a short time. Wait ${RATE_LIMITS.windowSeconds} seconds, then try again.` });
  const warn = t.mock.method(console, 'warn', () => {});
  const error = t.mock.method(console, 'error', () => {});
  const logResult = await logged('create', async () => { throw sqlError(50003); });
  assert.equal(logResult.code, 'rate_limited');
  assert.equal(warn.mock.callCount(), 1);
  assert.equal(error.mock.callCount(), 0);
  assert.deepEqual(Object.keys(JSON.parse(warn.mock.calls[0].arguments[0])).sort(), ['durationMs', 'event', 'operation', 'outcome']);
});

test('analytics batches are rate limited by the number of incoming events in the same statement', async () => {
  const ctx = fake([[]]);
  const event = { eventType: 'click', occurredAt: '2026-12-03T00:00:00Z' };
  await recordAnalytics(ctx, [event, event, event]);
  assert.equal(ctx.calls.length, 1);
  const { sql, params } = ctx.calls[0];
  before(sql, 'BEGIN TRANSACTION', 'sp_getapplock');
  before(sql, 'sp_getapplock', 'SELECT ISNULL(SUM([weight]), 0)');
  before(sql, 'THROW 50003', 'INSERT INTO [dbo].[WebAnalyticsEvents]');
  before(sql, 'INSERT INTO [dbo].[WebAnalyticsEvents]', 'COMMIT TRANSACTION');
  assert.match(sql, /ROLLBACK TRANSACTION/u);
  assert.match(sql, new RegExp(`\\+ @incoming > ${RATE_LIMITS.analyticsEvents}`, 'u'));
  // Counted in the small rate table, which first drops the caller's expired rows; never by scanning WebAnalyticsEvents.
  assert.match(sql, /DELETE FROM \[dbo\]\.\[RegistryRateEvents\] WHERE \[actorId\] COLLATE Latin1_General_100_BIN2 = @actor/u);
  assert.match(sql, /\[kind\] = N'analytics'/u);
  before(sql, 'DELETE FROM [dbo].[RegistryRateEvents]', 'SELECT ISNULL(SUM([weight]), 0)');
  before(sql, 'THROW 50003', 'INSERT INTO [dbo].[RegistryRateEvents]');
  assert.ok(!/SELECT COUNT\(\*\) FROM \[dbo\]\.\[WebAnalyticsEvents\]/u.test(sql));
  assert.equal(params.incoming, 3);
  assert.equal(typeof params.now, 'string');
});

test('retention cutoff is the configured number of days before now', () => {
  assert.equal(ANALYTICS_RETENTION_DAYS, 180);
  assert.equal(retentionCutoff(new Date('2026-12-04T00:00:00.000Z')), '2026-06-07T00:00:00.000Z');
  assert.equal(retentionCutoff(new Date('2026-12-04T00:00:00.000Z'), 1), '2026-12-03T00:00:00.000Z');
});

test('purging expired analytics is administrator-only, bounded and repeatable', async () => {
  const ctx = fake([[{ deleted: 5000, more: true }]]);
  const now = new Date('2026-12-04T00:00:00.000Z');
  assert.deepEqual(await purgeExpiredAnalytics(ctx, now), {
    deleted: 5000, more: true, cutoff: '2026-06-07T00:00:00.000Z', retentionDays: ANALYTICS_RETENTION_DAYS,
  });
  const { sql, params } = ctx.calls[0];
  before(sql, 'THROW 50001', 'DELETE TOP');
  assert.match(sql, new RegExp(`DELETE TOP \\(${ANALYTICS_DELETE_BATCH}\\) FROM \\[dbo\\]\\.\\[WebAnalyticsEvents\\] WHERE \\[receivedAt\\]`, 'u'));
  assert.match(sql, /RegistryAdministrators/u);
  // The deletion and its audit record commit together; empty retention batches are not recorded.
  before(sql, 'BEGIN TRANSACTION', 'DELETE TOP');
  before(sql, 'DELETE TOP', 'INSERT INTO [dbo].[WebAnalyticsDeletions]');
  before(sql, 'INSERT INTO [dbo].[WebAnalyticsDeletions]', 'COMMIT TRANSACTION');
  assert.match(sql, /IF @deleted > 0 OR @auditScope = N'user'/u);
  assert.equal(params.auditScope, 'retention');
  assert.equal(params.auditCutoff, '2026-06-07T00:00:00.000Z');
  assert.equal(params.cutoff, '2026-06-07T00:00:00.000Z');
  assert.equal(params.actor, 'owner');
  assert.equal(params.configuredAdmin, false);
  const denied = fake([sqlError(50001)]);
  assert.equal((await safe(() => purgeExpiredAnalytics(denied))).code, 'forbidden');
  const done = fake([[{ deleted: 3, more: false }]]);
  assert.equal((await purgeExpiredAnalytics(done)).more, false);
});

test("deleting a person's analytics binds the user ID and never interpolates it", async () => {
  const ctx = fake([[{ deleted: 12, more: false }]]);
  const subject = "victim'; DELETE FROM [dbo].[RegistryProjects];--";
  assert.deepEqual(await deleteUserAnalytics(ctx, ` ${subject} `), { deleted: 12, more: false });
  const { sql, params } = ctx.calls[0];
  assert.ok(!sql.includes('victim'));
  assert.equal(params.subject, subject);
  assert.equal(params.auditScope, 'user');
  assert.equal(params.auditSubject, subject);
  assert.match(sql, /INSERT INTO \[dbo\]\.\[WebAnalyticsDeletions\]/u);
  assert.match(sql, /\[owner_id\] COLLATE Latin1_General_100_BIN2 = @subject/u);
  before(sql, 'THROW 50001', 'DELETE TOP');
  for (const bad of ['', '   ', 'x'.repeat(LIMITS.subject + 1), 42, null]) {
    await assert.rejects(deleteUserAnalytics(fake(), bad), InputError);
  }
});

test('administrator list is administrator-only and includes the configured bootstrap emails', async () => {
  const entry = { subject: 'person-1', note: 'Pat Example', addedBy: 'owner', addedAt: '2026-12-01T00:00:00.000Z' };
  const ctx = fake([[{ administrators: [entry] }]]);
  assert.deepEqual(await listAdministrators(ctx), { configured: [...CONFIGURED_ADMIN_EMAILS], administrators: [entry] });
  before(ctx.calls[0].sql, 'THROW 50001', 'SELECT (SELECT JSON_QUERY');
  const text = fake([[{ administrators: JSON.stringify([entry]) }]]);
  assert.deepEqual((await listAdministrators(text)).administrators, [entry]);
  assert.equal((await safe(() => listAdministrators(fake([sqlError(50001)])))).code, 'forbidden');
  assert.deepEqual(CONFIGURED_ADMIN_EMAILS, ['jeff.card@gov.bc.ca', 'omprakash.2.mishra@gov.bc.ca', 'andrew.schwenker@gov.bc.ca']);
  assert.ok(Object.isFrozen(CONFIGURED_ADMIN_EMAILS));
});

test('granting an administrator is checked, rate limited and audited in one transaction', async () => {
  const ctx = fake([[{ administrators: [] }]]);
  await grantAdministrator(ctx, '  person-2 ', ' Pat Example ');
  const { sql, params } = ctx.calls[0];
  before(sql, 'BEGIN TRANSACTION', 'THROW 50001');
  before(sql, 'THROW 50001', 'THROW 50004');
  before(sql, 'THROW 50004', 'THROW 50003');
  before(sql, 'THROW 50003', 'INSERT INTO [dbo].[RegistryAdministrators]');
  before(sql, 'INSERT INTO [dbo].[RegistryAdministrators]', 'INSERT INTO [dbo].[RegistryAdministratorChanges]');
  before(sql, 'COMMIT TRANSACTION', 'SELECT (SELECT JSON_QUERY');
  assert.match(sql, /'granted',@actor,@now/u);
  assert.match(sql, /ROLLBACK TRANSACTION/u);
  assert.equal(params.subject, 'person-2');
  assert.equal(params.note, 'Pat Example');
  assert.ok(!sql.includes('person-2') && !sql.includes('Pat Example'));
  assert.equal((await safe(() => grantAdministrator(fake([sqlError(50004)]), 'person-2', ''))).code, 'duplicate');
  assert.equal((await safe(() => grantAdministrator(fake([sqlError(50006)]), 'person-3', ''))).code, 'validation');
  await assert.rejects(grantAdministrator(fake(), '', ''), InputError);
  await assert.rejects(grantAdministrator(fake(), 'person', 'x'.repeat(LIMITS.adminNote + 1)), InputError);
  assert.equal((await grantAdministrator(fake([[{ administrators: [] }]]), 'person', undefined)).administrators.length, 0);
});

test('revoking an administrator is audited, cannot remove yourself and reports unknown users', async () => {
  const ctx = fake([[{ administrators: [] }]]);
  await revokeAdministrator(ctx, 'person-2');
  const { sql, params } = ctx.calls[0];
  before(sql, 'THROW 50001', 'THROW 50005');
  before(sql, 'THROW 50005', 'THROW 50003');
  before(sql, 'THROW 50003', 'DELETE FROM [dbo].[RegistryAdministrators]');
  before(sql, 'DELETE FROM [dbo].[RegistryAdministrators]', 'INSERT INTO [dbo].[RegistryAdministratorChanges]');
  assert.match(sql, /'revoked',@actor,@now/u);
  assert.equal(params.subject, 'person-2');
  await assert.rejects(revokeAdministrator(fake(), 'owner'), InputError);
  const missing = await safe(() => revokeAdministrator(fake([sqlError(50005)]), 'person-9'));
  assert.deepEqual(missing, { ok: false, code: 'not_found', message: 'That user is not an administrator granted in the app.' });
});

test('API contract changes require a newer version, and removals a new major version', async () => {
  const { checkContract } = await import('../../../scripts/generate-openapi.mjs');
  const schema = { properties: { a: { type: 'object', properties: { input: {}, output: { x: 1 } } }, b: { type: 'object' } } };
  const accepted = JSON.parse(await checkContract(schema, ['a', 'b'], '1.0.0', null));
  assert.equal(accepted.version, '1.0.0');
  assert.deepEqual(Object.keys(accepted.functions), ['a', 'b']);
  await checkContract(schema, ['a', 'b'], '1.0.0', accepted);
  const changed = { properties: { ...schema.properties, a: { type: 'object', properties: { input: {}, output: { x: 2 } } } } };
  await assert.rejects(checkContract(changed, ['a', 'b'], '1.0.0', accepted), /contract changed .*changed a.*API_VERSION is still 1\.0\.0/u);
  await checkContract(changed, ['a', 'b'], '1.1.0', accepted);
  await assert.rejects(checkContract(schema, ['a'], '1.1.0', accepted), /removing b is a breaking change/u);
  await checkContract(schema, ['a'], '2.0.0', accepted);
  await assert.rejects(checkContract(schema, ['a', 'b'], '0.9.0', accepted), /older than the accepted contract/u);
  await assert.rejects(checkContract(schema, ['a', 'b'], 'v1', accepted), /not a MAJOR\.MINOR\.PATCH/u);
});

test('administrators and analytics deletions accept an email, resolved only behind the administrator check', async () => {
  const grant = fake([[{ subject: 'person-2' }], [{ administrators: [] }]]);
  await grantAdministrator(grant, 'Pat@Example.TEST', '');
  before(grant.calls[0].sql, 'THROW 50001', '[RegistryUsers]');
  assert.equal(grant.calls[0].params.lookupEmail, 'pat@example.test');
  assert.equal(grant.calls[1].params.subject, 'person-2');
  const remove = fake([[{ subject: 'person-2' }], [{ deleted: 3, more: false }]]);
  assert.deepEqual(await deleteUserAnalytics(remove, 'pat@example.test'), { deleted: 3, more: false });
  before(remove.calls[0].sql, 'THROW 50001', '[RegistryUsers]');
  assert.equal(remove.calls[1].params.subject, 'person-2');
  // A non-administrator's lookup is denied by the database before it reads the directory.
  assert.equal((await safe(() => grantAdministrator(fake([sqlError(50001)]), 'pat@example.test', ''))).code, 'forbidden');
  assert.equal((await safe(() => grantAdministrator(fake([[]]), 'nobody@example.test', ''))).code, 'validation');
});

test('administrator entries carry emails for the administrator and who added them', async () => {
  const ctx = fake([[{ administrators: [] }]]);
  await listAdministrators(ctx);
  assert.match(ctx.calls[0].sql, /AS \[email\]/u);
  assert.match(ctx.calls[0].sql, /AS \[addedByEmail\]/u);
});
