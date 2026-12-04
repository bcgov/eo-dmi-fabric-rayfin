import { entity, role, text, uuid } from '@microsoft/rayfin-core';

/**
 * Append-only audit of administrator grants and revocations, written in the same
 * transaction as the change. There are no DAB write/delete grants; the actor can
 * read the rows they wrote, and operators review the full table in Fabric.
 */
@entity()
@role('authenticated', 'read', { policy: (claims, row) => claims.sub.eq(row.actorId) })
export class RegistryAdministratorChange {
  @uuid() id!: string;
  @text({ max: 200 }) subject!: string;
  @text({ max: 320, optional: true }) note?: string;
  @text({ max: 20 }) action!: string;
  @text({ max: 200 }) actorId!: string;
  @text({ max: 30 }) occurredAt!: string;
}
