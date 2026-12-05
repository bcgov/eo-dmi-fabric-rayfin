import { entity, role, text, uuid } from '@microsoft/rayfin-core';

/**
 * Directory of people who have opened the app: their account ID (`subject`) and
 * the email from their verified sign-in token. `registryContext` records the
 * caller's own row each time the app opens, so the app can show emails instead
 * of account IDs and resolve an email to an account ID when access is granted.
 * Written only by the server functions; each person can read only their own row.
 */
@entity()
@role('authenticated', 'read', { policy: (claims, row) => claims.sub.eq(row.subject) })
export class RegistryUser {
  @uuid() id!: string;
  @text({ max: 200, unique: true }) subject!: string;
  /** Lower-cased email from the sign-in token. */
  @text({ max: 320 }) email!: string;
  @text({ max: 30 }) updatedAt!: string;
}
