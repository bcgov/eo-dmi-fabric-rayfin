import { beforeEach, describe, expect, it, vi } from 'vitest';

const functions = vi.hoisted(() => {
  const names = ['registryContext', 'registryList', 'registryCreate', 'registryUpdate', 'registryGrant', 'registryRevoke', 'registryHistory', 'registrySeedSamples',
    'registryAdmins', 'registryAdminGrant', 'registryAdminRevoke', 'analyticsPurgeExpired', 'analyticsDeleteUser'] as const;
  return Object.fromEntries(names.map((name) => [name, { invoke: vi.fn() }])) as Record<(typeof names)[number], { invoke: ReturnType<typeof vi.fn> }>;
});
vi.mock('./rayfin-client', () => ({ getRayfinClient: vi.fn(async () => ({ functions })) }));
import { registryApi } from './registry-api';

describe('typed registry adapter', () => {
  beforeEach(() => vi.resetAllMocks());
  it('collects every page instead of silently dropping projects', async () => {
    functions.registryList.invoke
      .mockResolvedValueOnce({ ok: true, value: { items: [{ id: 'one' }], nextOffset: 100 } })
      .mockResolvedValueOnce({ ok: true, value: { items: [{ id: 'two' }], nextOffset: null } });
    expect(await registryApi.list('all')).toEqual([{ id: 'one' }, { id: 'two' }]);
    expect(functions.registryList.invoke).toHaveBeenNthCalledWith(1, { scope: 'all', offset: 0 });
    expect(functions.registryList.invoke).toHaveBeenNthCalledWith(2, { scope: 'all', offset: 100 });
  });
  it('unwraps expected backend failures as safe errors', async () => {
    functions.registryGrant.invoke.mockResolvedValue({ ok: false, code: 'forbidden', message: 'Permission denied.' });
    await expect(registryApi.grant('record', 'recipient', 3)).rejects.toMatchObject({ code: 'forbidden', message: 'Permission denied.' });
    expect(functions.registryGrant.invoke).toHaveBeenCalledWith({ id: 'record', managerId: 'recipient', expectedVersion: 3 });
  });
  it('passes current version and complete inputs to the generated client', async () => {
    const input = { projectId: 'NR-1', name: 'Restoration', description: '', locations: [{ label: 'Creek', latitude: 49, longitude: -123 }] };
    functions.registryUpdate.invoke.mockResolvedValue({ ok: true, value: { id: 'record', version: 4 } });
    expect(await registryApi.update('record', input, 3)).toEqual({ id: 'record', version: 4 });
    expect(functions.registryUpdate.invoke).toHaveBeenCalledWith({ id: 'record', input, expectedVersion: 3 });
  });
  it('wraps create, revoke, context, and sample seeding calls', async () => {
    const input = { projectId: 'NR-2', name: 'Survey', description: '', locations: [{ label: 'Ridge', latitude: 54, longitude: -128 }] };
    functions.registryCreate.invoke.mockResolvedValue({ ok: true, value: { id: 'new' } });
    functions.registryRevoke.invoke.mockResolvedValue({ ok: true, value: { id: 'record', managers: [] } });
    functions.registryContext.invoke.mockResolvedValue({ ok: true, value: { userId: 'me', isAdmin: true } });
    functions.registrySeedSamples.invoke.mockResolvedValue({ ok: true, value: { created: 5, existing: 0 } });
    expect(await registryApi.create(input)).toEqual({ id: 'new' });
    expect(functions.registryCreate.invoke).toHaveBeenCalledWith({ input });
    expect(await registryApi.revoke('record', 'recipient', 2)).toEqual({ id: 'record', managers: [] });
    expect(functions.registryRevoke.invoke).toHaveBeenCalledWith({ id: 'record', managerId: 'recipient', expectedVersion: 2 });
    expect(await registryApi.context()).toEqual({ userId: 'me', isAdmin: true });
    expect(await registryApi.seedSamples()).toEqual({ created: 5, existing: 0 });
  });
  it('pages through project history', async () => {
    functions.registryHistory.invoke
      .mockResolvedValueOnce({ ok: true, value: { items: [{ id: 'r2' }], nextOffset: 100 } })
      .mockResolvedValueOnce({ ok: true, value: { items: [{ id: 'r1' }], nextOffset: null } });
    expect(await registryApi.history('record')).toEqual([{ id: 'r2' }, { id: 'r1' }]);
    expect(functions.registryHistory.invoke).toHaveBeenLastCalledWith({ id: 'record', offset: 100 });
  });
  it('rejects a non-advancing page cursor instead of looping forever', async () => {
    functions.registryList.invoke.mockResolvedValue({ ok: true, value: { items: [{ id: 'one' }], nextOffset: 0 } });
    await expect(registryApi.list('mine')).rejects.toMatchObject({ code: 'unavailable' });
    expect(functions.registryList.invoke).toHaveBeenCalledTimes(1);
  });
  it('surfaces duplicate project IDs from create', async () => {
    functions.registryCreate.invoke.mockResolvedValue({ ok: false, code: 'duplicate', message: 'That project ID is already registered.' });
    await expect(registryApi.create({ projectId: 'NR-1', name: 'x', description: '', locations: [] })).rejects.toMatchObject({ code: 'duplicate' });
  });
  it('wraps administrator and analytics retention calls with their exact inputs', async () => {
    const list = { configured: ['a@gov.bc.ca'], administrators: [] };
    functions.registryAdmins.invoke.mockResolvedValue({ ok: true, value: list });
    functions.registryAdminGrant.invoke.mockResolvedValue({ ok: true, value: list });
    functions.registryAdminRevoke.invoke.mockResolvedValue({ ok: true, value: list });
    functions.analyticsPurgeExpired.invoke.mockResolvedValue({ ok: true, value: { deleted: 2, more: false, cutoff: '2026-06-07T00:00:00.000Z', retentionDays: 180 } });
    functions.analyticsDeleteUser.invoke.mockResolvedValue({ ok: true, value: { deleted: 4, more: false } });
    expect(await registryApi.administrators()).toEqual(list);
    expect(await registryApi.grantAdministrator('person', 'Pat')).toEqual(list);
    expect(functions.registryAdminGrant.invoke).toHaveBeenCalledWith({ subject: 'person', note: 'Pat' });
    expect(await registryApi.revokeAdministrator('person')).toEqual(list);
    expect(functions.registryAdminRevoke.invoke).toHaveBeenCalledWith({ subject: 'person' });
    expect((await registryApi.purgeExpiredAnalytics()).deleted).toBe(2);
    expect(await registryApi.deleteUserAnalytics('person')).toEqual({ deleted: 4, more: false });
    expect(functions.analyticsDeleteUser.invoke).toHaveBeenCalledWith({ subject: 'person' });
  });
  it('surfaces rate limiting as a typed error', async () => {
    functions.registryAdminGrant.invoke.mockResolvedValue({ ok: false, code: 'rate_limited', message: 'Too many requests in a short time.' });
    await expect(registryApi.grantAdministrator('person', '')).rejects.toMatchObject({ code: 'rate_limited' });
  });
});
