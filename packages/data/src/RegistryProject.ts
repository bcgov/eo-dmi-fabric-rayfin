import { entity, int, role, text, uuid } from '@microsoft/rayfin-core';

/**
 * Direct data API is read-only and owner-scoped. All mutations and delegated/admin
 * reads go through trusted functions, which enforce authorization in SQL.
 */
@entity()
@role('authenticated', 'read', { policy: (claims, row) => claims.sub.eq(row.owner_id) })
export class RegistryProject {
  @uuid() id!: string;
  @text({ max: 100, unique: true }) projectId!: string;
  @text({ max: 200 }) name!: string;
  @text({ max: 4000 }) description!: string;
  @text({ max: 4000 }) locationsJson!: string;
  @text({ max: 4000 }) managersJson!: string;
  @text({ max: 200 }) owner_id!: string;
  @int() version!: number;
  @text({ max: 30 }) createdAt!: string;
  @text({ max: 30 }) updatedAt!: string;
  @text({ max: 200 }) updatedBy!: string;
}
