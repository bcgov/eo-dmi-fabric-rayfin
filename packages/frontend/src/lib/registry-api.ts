import type { RegistryApi, RegistryPage, RegistryResult, RegistryErrorCode } from '@rayfin-app/shared';
import { getRayfinClient } from './rayfin-client';
import { trackEvent, withSpan } from './telemetry';
export type { Project, ProjectInput, Revision, RegistryIdentity, RegistryApi, AdministratorList, AnalyticsPurgeResult, AnalyticsDeleteResult } from '@rayfin-app/shared';

export class RegistryApiError extends Error {
  constructor(readonly code: RegistryErrorCode, message: string) {
    super(message);
    this.name = 'RegistryApiError';
  }
}
function unwrap<T>(result: RegistryResult<T>): T {
  if (!result.ok) throw new RegistryApiError(result.code, result.message);
  return result.value;
}
/** Collect every page; never present the service's first page as all projects. */
async function collect<T>(page: (offset: number) => Promise<RegistryResult<RegistryPage<T>>>): Promise<T[]> {
  const items: T[] = [];
  let offset = 0;
  for (;;) {
    const result = unwrap(await page(offset));
    items.push(...result.items);
    if (result.nextOffset === null) return items;
    if (result.nextOffset <= offset) throw new RegistryApiError('unavailable', 'Registry returned an invalid page cursor.');
    offset = result.nextOffset;
  }
}
/** One span per registry call; attributes are operation names and counts only. */
function op<T>(name: string, work: () => Promise<T>, attributes: Record<string, string | number> = {}): Promise<T> {
  return withSpan(`registry.${name}`, { 'registry.operation': name, ...attributes }, work);
}
export const registryApi: RegistryApi = {
  seedSamples: () => op('seed_samples', async () => {
    const result = unwrap(await (await getRayfinClient()).functions.registrySeedSamples.invoke());
    trackEvent('registry.samples_seeded', { 'registry.created': result.created, 'registry.existing': result.existing });
    return result;
  }),
  context: () => op('context', async () => unwrap(await (await getRayfinClient()).functions.registryContext.invoke())),
  list: (scope) => op('list', async () => {
    const client = await getRayfinClient();
    return collect((offset) => client.functions.registryList.invoke({ scope, offset }));
  }, { 'registry.scope': scope }),
  listPage: (scope, offset) => op('list_page', async () => {
    const page = unwrap(await (await getRayfinClient()).functions.registryList.invoke({ scope, offset }));
    if (page.nextOffset !== null && page.nextOffset <= offset) throw new RegistryApiError('unavailable', 'Registry returned an invalid page cursor.');
    return page;
  }, { 'registry.scope': scope, 'registry.offset': offset }),
  create: (input) => op('create', async () => {
    const project = unwrap(await (await getRayfinClient()).functions.registryCreate.invoke({ input }));
    trackEvent('registry.project_created', { 'registry.location_count': input.locations.length });
    return project;
  }),
  update: (id, input, expectedVersion) => op('update', async () => {
    const project = unwrap(await (await getRayfinClient()).functions.registryUpdate.invoke({ id, input, expectedVersion }));
    trackEvent('registry.project_updated', { 'registry.location_count': input.locations.length, 'registry.version': project.version });
    return project;
  }),
  grant: (id, managerId, expectedVersion) => op('grant', async () => {
    const project = unwrap(await (await getRayfinClient()).functions.registryGrant.invoke({ id, managerId, expectedVersion }));
    trackEvent('registry.manager_granted', { 'registry.manager_count': project.managers.length });
    return project;
  }),
  revoke: (id, managerId, expectedVersion) => op('revoke', async () => {
    const project = unwrap(await (await getRayfinClient()).functions.registryRevoke.invoke({ id, managerId, expectedVersion }));
    trackEvent('registry.manager_revoked', { 'registry.manager_count': project.managers.length });
    return project;
  }),
  history: (id) => op('history', async () => {
    const client = await getRayfinClient();
    return collect((offset) => client.functions.registryHistory.invoke({ id, offset }));
  }),
  administrators: () => op('admin_list', async () => unwrap(await (await getRayfinClient()).functions.registryAdmins.invoke())),
  grantAdministrator: (subject, note) => op('admin_grant', async () => {
    const list = unwrap(await (await getRayfinClient()).functions.registryAdminGrant.invoke({ subject, note }));
    trackEvent('registry.administrator_granted', { 'registry.administrator_count': list.administrators.length });
    return list;
  }),
  revokeAdministrator: (subject) => op('admin_revoke', async () => {
    const list = unwrap(await (await getRayfinClient()).functions.registryAdminRevoke.invoke({ subject }));
    trackEvent('registry.administrator_revoked', { 'registry.administrator_count': list.administrators.length });
    return list;
  }),
  purgeExpiredAnalytics: () => op('analytics_purge', async () => {
    const result = unwrap(await (await getRayfinClient()).functions.analyticsPurgeExpired.invoke());
    trackEvent('analytics.purged', { 'analytics.deleted': result.deleted });
    return result;
  }),
  deleteUserAnalytics: (subject) => op('analytics_delete_user', async () => {
    const result = unwrap(await (await getRayfinClient()).functions.analyticsDeleteUser.invoke({ subject }));
    trackEvent('analytics.user_deleted', { 'analytics.deleted': result.deleted });
    return result;
  }),
};