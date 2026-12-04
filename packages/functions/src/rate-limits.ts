// Mirrors RATE_LIMITS in @rayfin-app/shared; duplicated so the deployed function has no runtime import from another workspace.
/**
 * Per-user request limits, counted in the database over a sliding window so
 * they hold across every function instance. Limits are per signed-in user
 * (Rayfin subject), not per IP address.
 *
 * - `registryWrites`: project creates, updates and manager changes, counted from
 *   the caller's `RegistryRevisions` rows.
 * - `analyticsEvents`: web-analytics events stored for the caller, counted from
 *   `RegistryRateEvents` so a batch never has to count the large analytics table.
 * - `administratorChanges`: administrator grants and revocations by the caller.
 * - `geocoderLookups`: BC Address Geocoder verifications the server makes for the
 *   caller. They are reserved, and committed, before the geocoder is called, so
 *   a save that then fails (unclean address, duplicate project ID) still counts.
 *
 * A request over a limit is rejected with SQL error 50003, which `safe()`
 * returns as the `rate_limited` result code. Nothing is written.
 */
export const RATE_LIMITS = { windowSeconds: 60, registryWrites: 30, analyticsEvents: 300, administratorChanges: 20, geocoderLookups: 100 } as const;

/** Short-lived counter table; see `packages/data/src/RegistryRateEvent.ts`. Verified against EntityNameResolver.getPlural. */
export const RATE_EVENTS_TABLE = '[dbo].[RegistryRateEvents]';
export type RateEventKind = 'analytics' | 'geocoder';

/** SQL error number thrown by a rate-limit guard. */
export const RATE_LIMITED_SQL_ERROR = 50003;

/** Start of the current window, in the same ISO-8601 UTC format the app stores (`Date#toISOString`). */
export function windowStart(now: Date = new Date()): string {
  return new Date(now.getTime() - RATE_LIMITS.windowSeconds * 1000).toISOString();
}

/**
 * Builds a guard that throws 50003 when the caller already has `limit` or more
 * rows in `table` since `@windowStart`, plus `@incoming` rows being added now
 * (pass `'1'` for single writes). It must run inside a transaction: an
 * exclusive application lock per caller and table, held until the transaction
 * ends, makes the count and the caller's insert atomic, so parallel requests
 * cannot all pass the same count. A request that cannot get the lock within
 * the timeout is also rejected as rate limited. Identifiers are fixed by
 * callers; values are bound parameters.
 */
export function rateLimitGuard(table: string, actorColumn: string, timeColumn: string, limit: number, incoming = '1'): string {
  return `DECLARE @rateResource nvarchar(255) = CONCAT(N'rate:${table}:', @actor);
      DECLARE @rateLock int;
      EXEC @rateLock = sp_getapplock @Resource = @rateResource, @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = ${RATE_LOCK_TIMEOUT_MS};
      IF @rateLock < 0 THROW ${RATE_LIMITED_SQL_ERROR}, 'RateLimited', 1;
      -- Binary collation keeps ISO-8601 text comparisons in code-point order on any database collation.
      IF (SELECT COUNT(*) FROM ${table} WHERE [${actorColumn}] COLLATE Latin1_General_100_BIN2 = @actor COLLATE Latin1_General_100_BIN2
        AND [${timeColumn}] COLLATE Latin1_General_100_BIN2 >= @windowStart COLLATE Latin1_General_100_BIN2) + ${incoming} > ${limit}
      THROW ${RATE_LIMITED_SQL_ERROR}, 'RateLimited', 1;`;
}

/** How long a request waits for the same caller's previous write before it is rejected as rate limited. */
export const RATE_LOCK_TIMEOUT_MS = 10000;

/**
 * Like {@link rateLimitGuard}, but counts the caller's rows in the small
 * `RegistryRateEvents` table and records this request there. It first deletes
 * the caller's rows of this kind older than the window, so the table only ever
 * holds recent activity and the count never scans a large table. Must run
 * inside a transaction, with `@actor`, `@windowStart` and `@now` bound;
 * `weight` is a bound parameter name or a literal (`'1'`). A rejected request
 * rolls back, so it records nothing.
 */
export function rateEventGuard(kind: RateEventKind, limit: number, weight = '1'): string {
  const mine = `[actorId] COLLATE Latin1_General_100_BIN2 = @actor COLLATE Latin1_General_100_BIN2 AND [kind] = N'${kind}'`;
  return `DECLARE @rateResource nvarchar(255) = CONCAT(N'rate:${kind}:', @actor);
      DECLARE @rateLock int;
      EXEC @rateLock = sp_getapplock @Resource = @rateResource, @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = ${RATE_LOCK_TIMEOUT_MS};
      IF @rateLock < 0 THROW ${RATE_LIMITED_SQL_ERROR}, 'RateLimited', 1;
      DELETE FROM ${RATE_EVENTS_TABLE} WHERE ${mine} AND [occurredAt] COLLATE Latin1_General_100_BIN2 < @windowStart COLLATE Latin1_General_100_BIN2;
      IF (SELECT ISNULL(SUM([weight]), 0) FROM ${RATE_EVENTS_TABLE} WHERE ${mine}) + ${weight} > ${limit}
      THROW ${RATE_LIMITED_SQL_ERROR}, 'RateLimited', 1;
      INSERT INTO ${RATE_EVENTS_TABLE} ([id],[actorId],[kind],[weight],[occurredAt]) VALUES (NEWID(), @actor, N'${kind}', ${weight}, @now);`;
}
