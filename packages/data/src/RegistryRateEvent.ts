import { entity, int, role, text, uuid } from '@microsoft/rayfin-core';

/**
 * Short-lived request counts behind the per-caller rate limits that would
 * otherwise have to count a large table (web analytics) or that have no table
 * of their own (BC Address Geocoder lookups). Each guard deletes the caller's
 * rows older than the window before counting, so the table only holds recent
 * activity. Written only by the server functions; there are no DAB write or
 * delete grants. See `packages/functions/src/rate-limits.ts`.
 */
@entity()
@role('authenticated', 'read', { policy: (claims, row) => claims.sub.eq(row.actorId) })
export class RegistryRateEvent {
  @uuid() id!: string;
  @text({ max: 200 }) actorId!: string;
  /** Which limit the row counts against, for example `analytics` or `geocoder`. */
  @text({ max: 30 }) kind!: string;
  /** How many requests the row stands for (an analytics batch counts each event). */
  @int() weight!: number;
  @text({ max: 30 }) occurredAt!: string;
}
