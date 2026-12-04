import { entity, int, role, text, uuid } from '@microsoft/rayfin-core';

/**
 * Append-only audit of web-analytics deletions, written in the same
 * transaction as the deletion: retention purges (`scope` = `retention`) and
 * per-person deletion requests (`scope` = `user`). There are no DAB write or
 * delete grants; the administrator who acted can read their own rows, and
 * operators review the full table in Fabric.
 */
@entity()
@role('authenticated', 'read', { policy: (claims, row) => claims.sub.eq(row.actorId) })
export class WebAnalyticsDeletion {
  @uuid() id!: string;
  @text({ max: 200 }) actorId!: string;
  @text({ max: 20 }) scope!: string;
  /** User ID whose records were deleted, for a deletion request. */
  @text({ max: 200, optional: true }) subject?: string;
  /** Retention cutoff applied, for a retention purge. */
  @text({ max: 30, optional: true }) cutoff?: string;
  @int() deleted!: number;
  @text({ max: 30 }) occurredAt!: string;
}
