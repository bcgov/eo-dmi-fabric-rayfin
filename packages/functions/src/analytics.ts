import type { AnalyticsDeleteResult, AnalyticsEventInput, AnalyticsPurgeResult } from '@rayfin-app/shared';
import { adminGuard, documents, requireAdmin, resolveUser, type RegistryContext } from './registry.js';
import { boundedText, InputError, LIMITS } from './validation.js';
import { administratorIdentity, signedInUser } from './administrators.js';
import { RATE_LIMITS, rateEventGuard, windowStart } from './rate-limits.js';

// Mirrors ANALYTICS_EVENT_TYPES / ANALYTICS_MAX_BATCH in @rayfin-app/shared; duplicated so the
// deployed function has no runtime import from another workspace.
export const ANALYTICS_EVENT_TYPES = ['page_view', 'page_visit', 'click'] as const;
export const ANALYTICS_MAX_BATCH = 50;
// Verified against installed 2.1.0 EntityNameResolver.getPlural.
const table = '[dbo].[WebAnalyticsEvents]';
const deletions = '[dbo].[WebAnalyticsDeletions]';
export const ANALYTICS_MAX_INT = 2147483647;
/**
 * Web analytics rows are kept for this many days after the server received them, then removed by
 * `analyticsPurgeExpired`. Mirrors ANALYTICS_RETENTION_DAYS in @rayfin-app/shared. Change both, then
 * update docs/OPERATIONS.md, when the approved retention period differs.
 */
export const ANALYTICS_RETENTION_DAYS = 180;
/** Rows deleted per purge or deletion call, so one call never holds long locks; repeat while `more` is true. */
export const ANALYTICS_DELETE_BATCH = 5000;
// Counted in the small RegistryRateEvents table, never by scanning WebAnalyticsEvents.
const analyticsLimit = rateEventGuard('analytics', RATE_LIMITS.analyticsEvents, '@incoming');

type Text = Exclude<{ [K in keyof AnalyticsEventInput]-?: AnalyticsEventInput[K] extends string | undefined ? K : never }[keyof AnalyticsEventInput], 'eventType' | 'occurredAt' | undefined>;
type Whole = Exclude<{ [K in keyof AnalyticsEventInput]-?: AnalyticsEventInput[K] extends number | undefined ? K : never }[keyof AnalyticsEventInput], undefined>;
export const ANALYTICS_TEXT_LIMITS: Record<Text, number> = {
  sessionId: 64, pageViewId: 64, pageName: 200, path: 500, referrer: 500, navigationType: 20,
  elementTag: 30, elementSelector: 500, elementTags: 500, mouseButton: 10,
};
export const ANALYTICS_INT_MIN: Record<Whole, { min: number }> = {
  pageIndex: { min: 0 }, durationMs: { min: 0 }, loadNetworkMs: { min: 0 }, loadServerMs: { min: 0 }, loadDomMs: { min: 0 },
  pageX: { min: -ANALYTICS_MAX_INT }, pageY: { min: -ANALYTICS_MAX_INT }, viewportWidth: { min: 0 }, viewportHeight: { min: 0 },
};

/** Validates one browser analytics record; unknown keys are dropped, never stored. */
export function analyticsEvent(input: AnalyticsEventInput): AnalyticsEventInput {
  if (!input || typeof input !== 'object') throw new InputError('Each analytics event must be an object.');
  if (!(ANALYTICS_EVENT_TYPES as readonly string[]).includes(input.eventType)) throw new InputError('Unknown analytics event type.');
  const occurred = typeof input.occurredAt === 'string' ? Date.parse(input.occurredAt) : Number.NaN;
  if (!Number.isFinite(occurred)) throw new InputError('Analytics occurredAt must be an ISO timestamp.');
  const clean: AnalyticsEventInput = { eventType: input.eventType, occurredAt: new Date(occurred).toISOString() };
  for (const [key, max] of Object.entries(ANALYTICS_TEXT_LIMITS) as [Text, number][]) {
    const value = input[key];
    if (value === undefined || value === null || value === '') continue;
    const text = boundedText(value, `Analytics ${key}`, max, true);
    if (text) clean[key] = text;
  }
  for (const [key, { min }] of Object.entries(ANALYTICS_INT_MIN) as [Whole, { min: number }][]) {
    const value = input[key];
    if (value === undefined || value === null) continue;
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new InputError(`Analytics ${key} must be a number.`);
    clean[key] = Math.min(ANALYTICS_MAX_INT, Math.max(min, Math.round(value)));
  }
  return clean;
}

/** Appends a batch of analytics records for the signed-in caller. */
export async function recordAnalytics(ctx: RegistryContext, events: AnalyticsEventInput[]): Promise<{ accepted: number }> {
  if (!Array.isArray(events) || events.length === 0 || events.length > ANALYTICS_MAX_BATCH) {
    throw new InputError(`Send between 1 and ${ANALYTICS_MAX_BATCH} analytics events.`);
  }
  const rows = events.map(analyticsEvent);
  const user = signedInUser(ctx);
  const now = new Date();
  // One transaction, so the per-caller rate-limit lock covers the count and the insert.
  await ctx.sql.query(`
    SET NOCOUNT ON; SET XACT_ABORT ON;
    BEGIN TRY
    BEGIN TRANSACTION;
    ${analyticsLimit}
    INSERT INTO ${table} ([id],[owner_id],[userEmail],[userName],[eventType],[occurredAt],[receivedAt],[sessionId],[pageViewId],[pageName],[path],[referrer],
      [navigationType],[pageIndex],[durationMs],[loadNetworkMs],[loadServerMs],[loadDomMs],[elementTag],[elementSelector],[elementTags],
      [mouseButton],[pageX],[pageY],[viewportWidth],[viewportHeight])
    SELECT NEWID(), @actor, NULLIF(@email, ''), NULLIF(@name, ''), e.[eventType], e.[occurredAt], @now, e.[sessionId], e.[pageViewId],
      e.[pageName], e.[path], e.[referrer], e.[navigationType], e.[pageIndex], e.[durationMs], e.[loadNetworkMs], e.[loadServerMs],
      e.[loadDomMs], e.[elementTag], e.[elementSelector], e.[elementTags], e.[mouseButton], e.[pageX], e.[pageY], e.[viewportWidth], e.[viewportHeight]
    FROM OPENJSON(@events) WITH (
      [eventType] nvarchar(20), [occurredAt] nvarchar(30), [sessionId] nvarchar(64), [pageViewId] nvarchar(64), [pageName] nvarchar(200),
      [path] nvarchar(500), [referrer] nvarchar(500), [navigationType] nvarchar(20), [pageIndex] int, [durationMs] int,
      [loadNetworkMs] int, [loadServerMs] int, [loadDomMs] int, [elementTag] nvarchar(30), [elementSelector] nvarchar(500),
      [elementTags] nvarchar(500), [mouseButton] nvarchar(10), [pageX] int, [pageY] int, [viewportWidth] int, [viewportHeight] int) e;
    COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
      IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
      THROW;
    END CATCH;`,
  {
    actor: boundedText(ctx.user.id, 'Authenticated subject', 200), email: user.email, name: user.name, events: JSON.stringify(rows),
    incoming: rows.length, now: now.toISOString(), windowStart: windowStart(now),
  });
  return { accepted: rows.length };
}

/** Start of the retention period: rows received before this instant are expired. Same text format as `receivedAt`. */
export function retentionCutoff(now: Date = new Date(), days: number = ANALYTICS_RETENTION_DAYS): string {
  return new Date(now.getTime() - days * 86_400_000).toISOString();
}

/**
 * Deletes one bounded batch matching `where`, records the deletion in `WebAnalyticsDeletions` in the
 * same transaction, and reports whether more matching rows remain. Administrators only. A retention
 * batch that deletes nothing is not recorded; a per-person request always is.
 */
async function deleteBatch(
  ctx: RegistryContext, where: string, params: Record<string, unknown>,
  audit: { scope: 'retention' | 'user'; subject?: string; cutoff?: string },
): Promise<AnalyticsDeleteResult> {
  const [record] = await documents<AnalyticsDeleteResult>(ctx, `
    SET NOCOUNT ON; SET XACT_ABORT ON;
    ${requireAdmin}
    DECLARE @deleted int;
    BEGIN TRY
      BEGIN TRANSACTION;
      DELETE TOP (${ANALYTICS_DELETE_BATCH}) FROM ${table} WHERE ${where};
      SET @deleted = @@ROWCOUNT;
      IF @deleted > 0 OR @auditScope = N'user'
        INSERT INTO ${deletions} ([id],[actorId],[scope],[subject],[cutoff],[deleted],[occurredAt])
        VALUES (NEWID(), @actor, @auditScope, NULLIF(@auditSubject, ''), NULLIF(@auditCutoff, ''), @deleted, @now);
      COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
      IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
      THROW;
    END CATCH;
    SELECT (SELECT @deleted AS [deleted], CAST(CASE WHEN EXISTS (SELECT 1 FROM ${table} WHERE ${where}) THEN 1 ELSE 0 END AS bit) AS [more]
      FOR JSON PATH, WITHOUT_ARRAY_WRAPPER) AS [document];`, {
    ...administratorIdentity(ctx), ...params,
    auditScope: audit.scope, auditSubject: audit.subject ?? '', auditCutoff: audit.cutoff ?? '', now: new Date().toISOString(),
  });
  if (!record) throw new Error('No analytics deletion result.');
  return { deleted: record.deleted, more: record.more === true };
}

/**
 * Applies the retention period: deletes up to ANALYTICS_DELETE_BATCH rows received before the cutoff.
 * Call again while `more` is true. Administrators only.
 */
export async function purgeExpiredAnalytics(ctx: RegistryContext, now: Date = new Date()): Promise<AnalyticsPurgeResult> {
  const cutoff = retentionCutoff(now);
  const result = await deleteBatch(ctx, '[receivedAt] COLLATE Latin1_General_100_BIN2 < @cutoff COLLATE Latin1_General_100_BIN2', { cutoff },
    { scope: 'retention', cutoff });
  return { ...result, cutoff, retentionDays: ANALYTICS_RETENTION_DAYS };
}

/**
 * Deletes a person's analytics rows by their user ID, for a deletion request. Call again while `more`
 * is true. Administrators only.
 */
export async function deleteUserAnalytics(ctx: RegistryContext, userId: string): Promise<AnalyticsDeleteResult> {
  const subject = await resolveUser(ctx, userId, 'User email or ID', LIMITS.subject, adminGuard(ctx));
  return deleteBatch(ctx, '[owner_id] COLLATE Latin1_General_100_BIN2 = @subject COLLATE Latin1_General_100_BIN2', { subject },
    { scope: 'user', subject });
}
