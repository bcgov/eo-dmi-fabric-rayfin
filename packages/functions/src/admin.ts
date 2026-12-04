import { randomUUID } from 'node:crypto';
import type { AdministratorList } from '@rayfin-app/shared';
import { administratorIdentity, CONFIGURED_ADMIN_EMAILS } from './administrators.js';
import { emailOf } from './directory.js';
import { adminGuard, documents, requireAdmin, resolveUser, subject, type RegistryContext } from './registry.js';
import { RATE_LIMITS, rateLimitGuard, windowStart } from './rate-limits.js';
import { boundedText, InputError, LIMITS } from './validation.js';

const administrators = '[dbo].[RegistryAdministrators]';
const changes = '[dbo].[RegistryAdministratorChanges]';
const changeLimit = rateLimitGuard(changes, 'actorId', 'occurredAt', RATE_LIMITS.administratorChanges);
const exact = (left: string, right: string) => `${left} COLLATE Latin1_General_100_BIN2 = ${right} COLLATE Latin1_General_100_BIN2`;

/** Returns the full administrator list in the same batch, so every call reflects committed state. */
const listSelect = `
  SELECT (SELECT JSON_QUERY(ISNULL((SELECT a.[subject], ${emailOf('a.[subject]', 'email')}, ISNULL(a.[note], '') AS [note], ISNULL(a.[addedBy], '') AS [addedBy],
      ${emailOf('a.[addedBy]', 'addedByEmail')}, ISNULL(a.[addedAt], '') AS [addedAt]
    FROM ${administrators} a ORDER BY a.[addedAt] DESC, a.[subject] FOR JSON PATH), '[]')) AS [administrators] FOR JSON PATH, WITHOUT_ARRAY_WRAPPER) AS [document];`;

function transaction(body: string): string {
  return `SET NOCOUNT ON; SET XACT_ABORT ON;
    BEGIN TRY
      BEGIN TRANSACTION;
      ${body}
      COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
      IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
      THROW;
    END CATCH;
    ${listSelect}`;
}

async function run(ctx: RegistryContext, sql: string, params: Record<string, unknown>, readOnly = false): Promise<AdministratorList> {
  const [record] = await documents<{ administrators: string | AdministratorList['administrators'] }>(ctx, sql,
    { ...administratorIdentity(ctx), ...params }, readOnly);
  if (!record) throw new Error('No administrator result.');
  // JSON_QUERY embeds the array as JSON; accept text as well in case a driver returns it escaped.
  const rows = typeof record.administrators === 'string' ? JSON.parse(record.administrators) as AdministratorList['administrators'] : record.administrators;
  return { configured: [...CONFIGURED_ADMIN_EMAILS], administrators: rows };
}

function target(ctx: RegistryContext, value: unknown): Promise<string> {
  return resolveUser(ctx, value, 'Administrator email or user ID', LIMITS.subject, adminGuard(ctx));
}

/** Lists configured (code) and app-granted administrators. Administrators only. */
export function listAdministrators(ctx: RegistryContext): Promise<AdministratorList> {
  return run(ctx, `${requireAdmin}${listSelect}`, {}, true);
}

/** Grants administration to a user, by user ID or by the email of someone who has opened the app, and records the change. Administrators only. */
export async function grantAdministrator(ctx: RegistryContext, userId: string, note: string): Promise<AdministratorList> {
  const id = await target(ctx, userId);
  const label = note === undefined || note === null ? '' : boundedText(note, 'Administrator note', LIMITS.adminNote, true);
  return run(ctx, transaction(`
    ${requireAdmin}
    IF EXISTS (SELECT 1 FROM ${administrators} a WITH (UPDLOCK,HOLDLOCK) WHERE ${exact('a.[subject]', '@subject')}) THROW 50004, 'AlreadyAdministrator', 1;
    IF (SELECT COUNT(*) FROM ${administrators}) >= ${LIMITS.maxAdministrators} THROW 50006, 'TooManyAdministrators', 1;
    ${changeLimit}
    INSERT INTO ${administrators} ([id],[subject],[note],[addedBy],[addedAt]) VALUES (@id,@subject,NULLIF(@note,''),@actor,@now);
    INSERT INTO ${changes} ([id],[subject],[note],[action],[actorId],[occurredAt]) VALUES (@changeId,@subject,NULLIF(@note,''),'granted',@actor,@now);`), {
    id: randomUUID(), changeId: randomUUID(), subject: id, note: label, now: new Date().toISOString(), windowStart: windowStart(),
  }).catch((error: unknown) => {
    if (error && typeof error === 'object' && 'sqlErrorNumber' in error && error.sqlErrorNumber === 50006) {
      throw new InputError(`The app can hold at most ${LIMITS.maxAdministrators} granted administrators.`);
    }
    throw error;
  });
}

/** Revokes an app-granted administrator and records the change. Administrators only. */
export async function revokeAdministrator(ctx: RegistryContext, userId: string): Promise<AdministratorList> {
  const id = await target(ctx, userId);
  if (id === subject(ctx)) throw new InputError('You cannot remove your own administrator access. Ask another administrator.');
  return run(ctx, transaction(`
    ${requireAdmin}
    DECLARE @note nvarchar(320) = (SELECT TOP 1 a.[note] FROM ${administrators} a WITH (UPDLOCK,HOLDLOCK) WHERE ${exact('a.[subject]', '@subject')});
    IF NOT EXISTS (SELECT 1 FROM ${administrators} a WHERE ${exact('a.[subject]', '@subject')}) THROW 50005, 'NotAdministrator', 1;
    ${changeLimit}
    DELETE FROM ${administrators} WHERE ${exact('[subject]', '@subject')};
    INSERT INTO ${changes} ([id],[subject],[note],[action],[actorId],[occurredAt]) VALUES (@changeId,@subject,@note,'revoked',@actor,@now);`), {
    changeId: randomUUID(), subject: id, now: new Date().toISOString(), windowStart: windowStart(),
  });
}
