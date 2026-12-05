import { UserDataFunctions, type RayfinContext, type WithSql } from '@microsoft/fabric-user-data-functions';
import type {
  AdministratorEntry, AdministratorList, AnalyticsDeleteResult, AnalyticsEventInput, AnalyticsPurgeResult, ProjectInput, ProjectLocation, RegistryPerson, RegistryProject, RegistryIdentity, ProjectRevision,
  RegistryPage, RegistryResult, UniversalAppSchema,
} from '@rayfin-app/shared';
import { context, create, history, list, logged, mutate } from './registry.js';
import { deleteUserAnalytics, purgeExpiredAnalytics, recordAnalytics } from './analytics.js';
import { grantAdministrator, listAdministrators, revokeAdministrator } from './admin.js';
import { seedSamples } from './sample-projects.js';

// Boundary interfaces retain shared-contract compatibility while allowing the
// installed generator to inline workspace types instead of emitting unresolved
// names from another package's .d.ts declarations.
interface FunctionLocation extends ProjectLocation {}
interface FunctionInput extends ProjectInput { locations: FunctionLocation[] }
interface FunctionPerson extends RegistryPerson {}
interface FunctionProject extends RegistryProject { locations: FunctionLocation[]; people: FunctionPerson[] }
interface FunctionIdentity extends RegistryIdentity {}
interface FunctionRevision extends ProjectRevision { snapshot: FunctionProject }
interface FunctionPage<T> extends RegistryPage<T> {}
interface FunctionAnalyticsEvent extends AnalyticsEventInput {}
interface FunctionAdministrator extends AdministratorEntry {}
interface FunctionAdministratorList extends AdministratorList { administrators: FunctionAdministrator[] }
interface FunctionAnalyticsPurge extends AnalyticsPurgeResult {}
interface FunctionAnalyticsDelete extends AnalyticsDeleteResult {}

const udf = new UserDataFunctions();
udf.func('registryContext', async (
  ctx: RayfinContext<UniversalAppSchema> & WithSql,
): Promise<RegistryResult<FunctionIdentity>> => logged('context', () => context(ctx)), []);
udf.func('registryList', async (
  scope: string, offset: number, ctx: RayfinContext<UniversalAppSchema> & WithSql,
): Promise<RegistryResult<FunctionPage<FunctionProject>>> => logged('list', () => list(ctx, scope, offset)), []);
udf.func('registryCreate', async (
  input: FunctionInput, ctx: RayfinContext<UniversalAppSchema> & WithSql,
): Promise<RegistryResult<FunctionProject>> => logged('create', () => create(ctx, input)), []);
udf.func('registryUpdate', async (
  id: string, input: FunctionInput, expectedVersion: number, ctx: RayfinContext<UniversalAppSchema> & WithSql,
): Promise<RegistryResult<FunctionProject>> => logged('update', () => mutate(ctx, id, expectedVersion, 'updated', input)), []);
udf.func('registryGrant', async (
  id: string, managerId: string, expectedVersion: number, ctx: RayfinContext<UniversalAppSchema> & WithSql,
): Promise<RegistryResult<FunctionProject>> => logged('grant', () => mutate(ctx, id, expectedVersion, 'manager_granted', undefined, managerId)), []);
udf.func('registryRevoke', async (
  id: string, managerId: string, expectedVersion: number, ctx: RayfinContext<UniversalAppSchema> & WithSql,
): Promise<RegistryResult<FunctionProject>> => logged('revoke', () => mutate(ctx, id, expectedVersion, 'manager_revoked', undefined, managerId)), []);
udf.func('registryHistory', async (
  id: string, offset: number, ctx: RayfinContext<UniversalAppSchema> & WithSql,
): Promise<RegistryResult<FunctionPage<FunctionRevision>>> => logged('history', () => history(ctx, id, offset)), []);
udf.func('registrySeedSamples', async (
  ctx: RayfinContext<UniversalAppSchema> & WithSql,
): Promise<RegistryResult<{ created: number; existing: number }>> => logged('seed_samples', () => seedSamples(ctx)), []);
udf.func('analyticsRecord', async (
  events: FunctionAnalyticsEvent[], ctx: RayfinContext<UniversalAppSchema> & WithSql,
): Promise<RegistryResult<{ accepted: number }>> => logged('analytics_record', () => recordAnalytics(ctx, events)), []);
udf.func('registryAdmins', async (
  ctx: RayfinContext<UniversalAppSchema> & WithSql,
): Promise<RegistryResult<FunctionAdministratorList>> => logged('admin_list', () => listAdministrators(ctx)), []);
udf.func('registryAdminGrant', async (
  subject: string, note: string, ctx: RayfinContext<UniversalAppSchema> & WithSql,
): Promise<RegistryResult<FunctionAdministratorList>> => logged('admin_grant', () => grantAdministrator(ctx, subject, note)), []);
udf.func('registryAdminRevoke', async (
  subject: string, ctx: RayfinContext<UniversalAppSchema> & WithSql,
): Promise<RegistryResult<FunctionAdministratorList>> => logged('admin_revoke', () => revokeAdministrator(ctx, subject)), []);
udf.func('analyticsPurgeExpired', async (
  ctx: RayfinContext<UniversalAppSchema> & WithSql,
): Promise<RegistryResult<FunctionAnalyticsPurge>> => logged('analytics_purge', () => purgeExpiredAnalytics(ctx)), []);
udf.func('analyticsDeleteUser', async (
  subject: string, ctx: RayfinContext<UniversalAppSchema> & WithSql,
): Promise<RegistryResult<FunctionAnalyticsDelete>> => logged('analytics_delete_user', () => deleteUserAnalytics(ctx, subject)), []);
