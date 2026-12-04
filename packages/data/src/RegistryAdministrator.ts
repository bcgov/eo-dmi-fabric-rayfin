import { entity, role, text, uuid } from '@microsoft/rayfin-core';

/**
 * Administrators granted in the app by an existing administrator (`registryAdminGrant`), or
 * provisioned by a database operator. Writes go only through the admin functions,
 * which record every grant and revocation in `RegistryAdministratorChange`.
 */
@entity()
@role('authenticated', 'read', { policy: (claims, row) => claims.sub.eq(row.subject) })
export class RegistryAdministrator {
  @uuid() id!: string;
  @text({ max: 200, unique: true }) subject!: string;
  // Optional so rows provisioned before these columns existed stay valid.
  /** Who this is, for people reading the list (for example a name or email). Not used for access checks. */
  @text({ max: 320, optional: true }) note?: string;
  @text({ max: 200, optional: true }) addedBy?: string;
  @text({ max: 30, optional: true }) addedAt?: string;
}
