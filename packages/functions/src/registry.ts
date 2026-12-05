import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { RayfinContext, WithSql, SqlParameters } from '@microsoft/fabric-user-data-functions';
import type {
  ProjectInput, ProjectRow, ProjectLocation, RegistryPerson, RegistryProject, RegistryIdentity, ProjectRevision,
  RegistryPage, RegistryResult, RegistryAction, UniversalAppSchema,
} from '@rayfin-app/shared';
import { boundedText, InputError, LIMITS, LIST_SCOPES, pageOffset, projectInput, uuid, version } from './validation.js';
import { administratorIdentity, IdentityError, signedInProfile } from './administrators.js';
import { GeocoderUnavailableError, verifyAddresses } from './geocoder.js';
import { normalizeEmail, peopleColumn, recordCaller, subjectsForEmail } from './directory.js';
import { RATE_LIMITED_SQL_ERROR, RATE_LIMITS, rateEventGuard, rateLimitGuard, windowStart } from './rate-limits.js';

export type RegistryContext = RayfinContext<UniversalAppSchema> & WithSql;
// Verified against installed 2.1.0 EntityNameResolver.getPlural, not inferred
// from an older snake_case naming convention.
const projects = '[dbo].[RegistryProjects]';
const revisions = '[dbo].[RegistryRevisions]';
const administrators = '[dbo].[RegistryAdministrators]';
export const isAdmin = `(@configuredAdmin = 1 OR EXISTS (SELECT 1 FROM ${administrators} a WHERE a.[subject] COLLATE Latin1_General_100_BIN2 = @actor COLLATE Latin1_General_100_BIN2))`;
const isManager = `EXISTS (SELECT 1 FROM OPENJSON(p.[managersJson]) m WHERE m.[value] COLLATE Latin1_General_100_BIN2 = @actor COLLATE Latin1_General_100_BIN2)`;
const owns = `p.[owner_id] COLLATE Latin1_General_100_BIN2 = @actor COLLATE Latin1_General_100_BIN2`;
const canManage = `(${owns} OR ${isManager})`;
const canRead = `(${canManage} OR ${isAdmin})`;

/** Denies the whole batch unless the caller is a configured or app-granted administrator. */
export const requireAdmin = `IF NOT (${isAdmin}) THROW 50001, 'Denied', 1;`;
/** Lookup guard for administrator-only changes. */
export function adminGuard(ctx: RegistryContext): LookupGuard {
  return { sql: requireAdmin, params: administratorIdentity(ctx) };
}
/** Registry writes per caller, counted from the audit trail the write itself extends. */
const registryWriteLimit = rateLimitGuard(revisions, 'actorId', 'occurredAt', RATE_LIMITS.registryWrites);

/** SQL uses only fixed identifiers; all caller values use bound parameters. */
export async function documents<T>(ctx: RegistryContext, sql: string, params: SqlParameters, readOnly = false): Promise<T[]> {
  const result = await query();
  const index = result.columns.findIndex((column) => column.name === 'document');
  if (index < 0) throw new Error('Registry result missing.');
  return result.rows.map((row) => {
    const raw = row[index];
    if (typeof raw !== 'string') throw new Error('Invalid registry result.');
    return JSON.parse(raw) as T;
  });
  async function query() {
    for (let attempt = 0; ; attempt++) {
      try { return await ctx.sql.query(sql, params); }
      catch (error: unknown) {
        const transient = error && typeof error === 'object' && 'retryable' in error && error.retryable === true;
        // Never replay a mutation after an ambiguous response: a committed write
        // and a lost response must not create two audit revisions.
        if (!readOnly || !transient || attempt >= 2) throw error;
        await delay(150 * 2 ** attempt);
      }
    }
  }
}
export function subject(ctx: RegistryContext): string {
  return boundedText(ctx.user.id, 'Authenticated subject', 200);
}
/** A project row with the `people` column added by {@link peopleColumn}. */
type ProjectDocument = ProjectRow & { people?: RegistryPerson[] | string | null };
function people(value: ProjectDocument['people']): RegistryPerson[] {
  // JSON_QUERY embeds the array as JSON; accept text as well in case a driver returns it escaped.
  const rows = typeof value === 'string' ? JSON.parse(value) as unknown : value;
  return Array.isArray(rows)
    ? rows.flatMap((row: { userId?: unknown; email?: unknown }) => typeof row?.userId === 'string' && typeof row.email === 'string' ? [{ userId: row.userId, email: row.email }] : [])
    : [];
}
const projectSelect = `p.*, ${peopleColumn('p', 'updatedBy')}`;
function project(row: ProjectDocument): RegistryProject {
  return {
    id: row.id, projectId: row.projectId, name: row.name, description: row.description,
    locations: JSON.parse(row.locationsJson) as ProjectLocation[],
    managers: JSON.parse(row.managersJson) as string[],
    ownerId: row.owner_id, version: row.version,
    createdAt: row.createdAt, updatedAt: row.updatedAt, updatedBy: row.updatedBy,
    people: people(row.people),
  };
}
export async function safe<T>(work: () => Promise<T>): Promise<RegistryResult<T>> {
  try { return { ok: true, value: await work() }; }
  catch (error: unknown) {
    if (error instanceof InputError) return { ok: false, code: 'validation', message: error.message };
    if (error instanceof IdentityError) {
      return { ok: false, code: 'forbidden', message: 'Your sign-in could not be verified. Sign out, sign in again, and retry.' };
    }
    if (error instanceof GeocoderUnavailableError) return { ok: false, code: 'unavailable', message: 'Address verification is unavailable right now. Try again, or clear the address and save with coordinates only.' };
    const number = error && typeof error === 'object' && 'sqlErrorNumber' in error ? error.sqlErrorNumber : undefined;
    if (number === 50001) return { ok: false, code: 'forbidden', message: 'Project not available or permission denied.' };
    if (number === 50002) return { ok: false, code: 'conflict', message: 'This project changed. Reload before saving.' };
    if (number === RATE_LIMITED_SQL_ERROR) {
      return { ok: false, code: 'rate_limited', message: `Too many requests in a short time. Wait ${RATE_LIMITS.windowSeconds} seconds, then try again.` };
    }
    if (number === 50004) return { ok: false, code: 'duplicate', message: 'That user is already an administrator.' };
    if (number === 50005) return { ok: false, code: 'not_found', message: 'That user is not an administrator granted in the app.' };
    if (number === 2601 || number === 2627) return { ok: false, code: 'duplicate', message: 'That project ID is already registered.' };
    if (typeof number === 'number' && Number.isSafeInteger(number)) {
      return { ok: false, code: 'unavailable', message: `Registry database error ${number}. Contact the app administrator.` };
    }
    const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
    if (typeof code === 'string' && /^[A-Za-z][A-Za-z0-9_]{2,63}$/u.test(code)) {
      return { ok: false, code: 'unavailable', message: `Registry service error ${code}. Contact the app administrator.` };
    }
    return { ok: false, code: 'unavailable', message: 'Registry service unavailable. Please try again later.' };
  }
}
/**
 * Runs one function invocation through `safe` and writes one structured log
 * line (collected by the functions runtime into Application Insights `traces`).
 * Logged values are the operation, outcome code, and duration only — never
 * caller identity, inputs, SQL text, or raw error messages.
 */
export async function logged<T>(operation: string, work: () => Promise<T>): Promise<RegistryResult<T>> {
  const started = performance.now();
  const result = await safe(work);
  const entry = {
    event: 'registry.function', operation, outcome: result.ok ? 'ok' : result.code,
    durationMs: Math.round(performance.now() - started),
    // `unavailable` messages are fixed templates carrying only SQL/service error codes.
    ...(!result.ok && result.code === 'unavailable' ? { detail: result.message } : {}),
  };
  const expected = result.ok || ['validation', 'conflict', 'duplicate', 'not_found', 'rate_limited'].includes(result.code);
  // Rate-limited calls are logged at warn so they can be alerted on separately from failures.
  if (!result.ok && result.code === 'rate_limited') console.warn(JSON.stringify(entry));
  else if (expected) console.info(JSON.stringify(entry));
  else console.error(JSON.stringify(entry));
  return result;
}
export async function context(ctx: RegistryContext): Promise<RegistryIdentity> {
  const actor = subject(ctx);
  const profile = signedInProfile(ctx);
  // Opening the app records the caller's email in the people directory. The
  // upsert is idempotent, so retrying this call after a transient error is safe.
  const [record] = await documents<{ isAdmin: boolean }>(ctx,
    `SET NOCOUNT ON; ${recordCaller}
    SELECT (SELECT CAST(CASE WHEN ${isAdmin} THEN 1 ELSE 0 END AS bit) AS [isAdmin] FOR JSON PATH, WITHOUT_ARRAY_WRAPPER) AS [document]`,
    { ...administratorIdentity(ctx), directoryEmail: normalizeEmail(profile.email), directoryId: randomUUID(), now: new Date().toISOString() }, true);
  if (!record) throw new Error('No identity result.');
  return { userId: actor, ...profile, isAdmin: record.isAdmin };
}
export async function list(ctx: RegistryContext, scope: string, offset: number): Promise<RegistryPage<RegistryProject>> {
  if (!(LIST_SCOPES as readonly string[]).includes(scope)) throw new InputError('Invalid registry scope.');
  const rows = await documents<ProjectDocument>(ctx, `
    IF @scope = 'all' AND NOT (${isAdmin}) THROW 50001, 'Denied', 1;
    SELECT (SELECT ${projectSelect} FOR JSON PATH, WITHOUT_ARRAY_WRAPPER) AS [document]
    FROM ${projects} p WHERE (@scope = 'all' OR ${canManage})
    ORDER BY p.[createdAt] DESC, p.[id] OFFSET CAST(@offset AS int) ROWS FETCH NEXT ${LIMITS.pageSize + 1} ROWS ONLY;`,
  { ...administratorIdentity(ctx), scope, offset: pageOffset(offset) }, true);
  return { items: rows.slice(0, LIMITS.pageSize).map(project), nextOffset: rows.length > LIMITS.pageSize ? offset + LIMITS.pageSize : null };
}
async function read(ctx: RegistryContext, id: string): Promise<ProjectDocument> {
  const [row] = await documents<ProjectDocument>(ctx, `
    SELECT (SELECT ${projectSelect} FOR JSON PATH, WITHOUT_ARRAY_WRAPPER) AS [document]
    FROM ${projects} p WHERE p.[id] = @id AND ${canRead};`, { ...administratorIdentity(ctx), id: uuid(id) }, true);
  if (!row) {
    // Same response for nonexistent and unauthorized IDs prevents record discovery.
    throw Object.assign(new Error('Denied'), { sqlErrorNumber: 50001 });
  }
  return row;
}
/** SQL that throws 50001 unless the caller may make the change a lookup serves, with its parameters. */
export interface LookupGuard { sql: string; params: SqlParameters }
/**
 * The account ID for a user given by account ID or by email. An email resolves
 * only for someone who has opened the app (see `RegistryUser`); an email
 * recorded for more than one account is refused rather than guessed. The lookup
 * runs behind `guard`, the same permission check as the change it serves, so
 * it can't be used to find out who has used the app.
 */
export async function resolveUser(ctx: RegistryContext, value: unknown, label: string, limit: number, guard: LookupGuard): Promise<string> {
  const given = boundedText(value, label, Math.max(limit, 320));
  if (!given.includes('@')) return boundedText(given, label, limit);
  const lookupEmail = normalizeEmail(given);
  const rows = await documents<{ subject: string }>(ctx, `${guard.sql}${subjectsForEmail}`, { ...guard.params, lookupEmail }, true);
  const [row, other] = rows;
  if (!row) throw new InputError(`No one with the email ${lookupEmail} has opened this app yet. Ask them to open it once, then try again, or enter their account ID.`);
  if (other) throw new InputError(`More than one account uses the email ${lookupEmail}. Enter the person's account ID instead.`);
  return row.subject;
}
const auditInsert = `
  INSERT INTO ${revisions} ([id],[project_id],[owner_id],[version],[actorId],[action],[occurredAt],
    [projectId],[name],[description],[locationsJson],[managersJson],[createdAt])
  SELECT @revisionId,p.[id],p.[owner_id],p.[version],@actor,@action,@now,
    p.[projectId],p.[name],p.[description],p.[locationsJson],p.[managersJson],p.[createdAt]
  FROM ${projects} p WHERE p.[id] = @id;
  DECLARE @document nvarchar(max) = (SELECT ${projectSelect} FROM ${projects} p WHERE p.[id]=@id FOR JSON PATH, WITHOUT_ARRAY_WRAPPER);`;
function transaction(body: string): string {
  return `SET NOCOUNT ON; SET XACT_ABORT ON;
    BEGIN TRY
      BEGIN TRANSACTION;
      ${body}
      COMMIT TRANSACTION;
      SELECT @document AS [document];
    END TRY
    BEGIN CATCH
      IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
      THROW;
    END CATCH;`;
}
/**
 * Reserves, and commits, one geocoder lookup per address that still needs
 * verification, then verifies them. Reserving first means a save that later
 * fails still counts against the caller's `geocoderLookups` limit.
 */
async function verifyNewAddresses(ctx: RegistryContext, input: ProjectInput, alreadyVerified: readonly string[] = []): Promise<ProjectInput> {
  const known = new Set(alreadyVerified);
  const lookups = input.locations.filter((location) => location.address && !known.has(location.address)).length;
  if (lookups === 0) return input;
  const now = new Date();
  await ctx.sql.query(`SET NOCOUNT ON; SET XACT_ABORT ON;
    BEGIN TRY
      BEGIN TRANSACTION;
      ${rateEventGuard('geocoder', RATE_LIMITS.geocoderLookups, '@lookups')}
      COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
      IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
      THROW;
    END CATCH;`, { actor: subject(ctx), lookups, now: now.toISOString(), windowStart: windowStart(now) });
  return verifyAddresses(input, alreadyVerified);
}
export async function create(ctx: RegistryContext, input: ProjectInput): Promise<RegistryProject> {
  const clean = await verifyNewAddresses(ctx, projectInput(input));
  const [row] = await documents<ProjectDocument>(ctx, transaction(`
    ${registryWriteLimit}
    INSERT INTO ${projects} ([id],[projectId],[name],[description],[locationsJson],[managersJson],[owner_id],[version],[createdAt],[updatedAt],[updatedBy])
    VALUES (@id,@projectId,@name,@description,@locations,'[]',@actor,1,@now,@now,@actor);
    ${auditInsert}`), {
    ...clean, locations: JSON.stringify(clean.locations), id: randomUUID(), revisionId: randomUUID(),
    actor: subject(ctx), action: 'created', now: new Date().toISOString(), windowStart: windowStart(),
  });
  if (!row) throw new Error('No created project.');
  return project(row);
}
export async function mutate(
  ctx: RegistryContext, id: string, expectedVersion: number,
  action: Exclude<RegistryAction, 'created'>, input?: ProjectInput, managerId?: string,
): Promise<RegistryProject> {
  uuid(id); version(expectedVersion);
  // Pre-read only shapes the proposed update. Authorization and version are
  // checked AGAIN under the same exclusive transaction as data and audit writes.
  const current = await read(ctx, id);
  if (current.version !== expectedVersion) throw Object.assign(new Error('Conflict'), { sqlErrorNumber: 50002 });
  const stored = projectInput(project(current));
  const clean = input
    ? await verifyNewAddresses(ctx, projectInput(input), stored.locations.flatMap((location) => location.address ? [location.address] : []))
    : stored;
  const managers = JSON.parse(current.managersJson) as string[];
  let nextManagers = managers;
  if (action !== 'updated') {
    const target = await resolveUser(ctx, managerId, 'Manager email or account ID', LIMITS.managerId, {
      sql: `IF NOT EXISTS (SELECT 1 FROM ${projects} p WHERE p.[id] = @id AND ${owns}) THROW 50001, 'Denied', 1;`,
      params: { id, actor: subject(ctx) },
    });
    if (target === current.owner_id) throw new InputError('The owner already manages this project.');
    // A change that would not change anything is rejected, so it never adds a revision.
    if (action === 'manager_granted' && managers.includes(target)) throw new InputError('That user already manages this project.');
    if (action === 'manager_revoked' && !managers.includes(target)) throw new InputError('That user is not a manager of this project.');
    if (action === 'manager_granted') nextManagers = [...managers, target];
    else nextManagers = managers.filter((manager) => manager !== target);
    if (nextManagers.length > LIMITS.maxManagers) throw new InputError(`A project can have at most ${LIMITS.maxManagers} delegated managers.`);
    if (JSON.stringify(nextManagers).length > 4000) throw new InputError('Combined manager identifiers exceed the storage limit.');
  }
  const authorization = action === 'updated' ? canManage : owns;
  const [row] = await documents<ProjectDocument>(ctx, transaction(`
    IF NOT EXISTS (SELECT 1 FROM ${projects} p WITH (UPDLOCK,HOLDLOCK) WHERE p.[id]=@id AND ${authorization})
      THROW 50001, 'Denied', 1;
    IF NOT EXISTS (SELECT 1 FROM ${projects} p WHERE p.[id]=@id AND p.[version]=@expectedVersion)
      THROW 50002, 'Conflict', 1;
    ${registryWriteLimit}
    UPDATE ${projects} SET [projectId]=@projectId,[name]=@name,[description]=@description,
      [locationsJson]=@locations,[managersJson]=@managers,[version]=[version]+1,[updatedAt]=@now,[updatedBy]=@actor WHERE [id]=@id;
    ${auditInsert}`), {
    id, expectedVersion, projectId: clean.projectId, name: clean.name, description: clean.description,
    locations: JSON.stringify(clean.locations), managers: JSON.stringify(nextManagers),
    actor: subject(ctx), action, revisionId: randomUUID(), now: new Date().toISOString(), windowStart: windowStart(),
  });
  if (!row) throw new Error('No updated project.');
  return project(row);
}
export async function history(ctx: RegistryContext, id: string, offset: number): Promise<RegistryPage<ProjectRevision>> {
  const rows = await documents<{
    id: string; project_id: string; version: number; actorId: string; action: RegistryAction;
    occurredAt: string; owner_id: string; projectId: string; name: string; description: string;
    locationsJson: string; managersJson: string; createdAt: string; people?: ProjectDocument['people'];
  }>(ctx, `
    IF NOT EXISTS (SELECT 1 FROM ${projects} p WHERE p.[id]=@id AND ${canRead}) THROW 50001, 'Denied', 1;
    SELECT (SELECT r.*, ${peopleColumn('r', 'actorId')} FOR JSON PATH, WITHOUT_ARRAY_WRAPPER) AS [document]
    FROM ${revisions} r
    WHERE r.[project_id]=@id AND EXISTS (SELECT 1 FROM ${projects} p WHERE p.[id]=@id AND ${canRead})
    ORDER BY r.[version] DESC OFFSET CAST(@offset AS int) ROWS FETCH NEXT ${LIMITS.pageSize + 1} ROWS ONLY;`,
  { id: uuid(id), offset: pageOffset(offset), ...administratorIdentity(ctx) }, true);
  return {
    items: rows.slice(0, LIMITS.pageSize).map((row) => {
      const snapshot = project({ ...row, id: row.project_id, updatedAt: row.occurredAt, updatedBy: row.actorId });
      return {
        id: row.id, projectId: row.project_id, version: row.version, action: row.action,
        actorId: row.actorId, actorEmail: snapshot.people.find((person) => person.userId === row.actorId)?.email ?? '', at: row.occurredAt,
        snapshot,
      };
    }),
    nextOffset: rows.length > LIMITS.pageSize ? offset + LIMITS.pageSize : null,
  };
}
