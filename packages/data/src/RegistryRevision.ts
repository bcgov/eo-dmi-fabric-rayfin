import { entity, int, role, text, uuid } from '@microsoft/rayfin-core';

/** Append-only through the application; there are no DAB write/delete grants. */
@entity()
@role('authenticated', 'read', { policy: (claims, row) => claims.sub.eq(row.owner_id) })
export class RegistryRevision {
  @uuid() id!: string;
  @uuid() project_id!: string;
  @text({ max: 200 }) owner_id!: string;
  @int() version!: number;
  @text({ max: 200 }) actorId!: string;
  @text({ max: 30 }) action!: string;
  @text({ max: 30 }) occurredAt!: string;
  @text({ max: 100 }) projectId!: string;
  @text({ max: 200 }) name!: string;
  @text({ max: 4000 }) description!: string;
  @text({ max: 4000 }) locationsJson!: string;
  @text({ max: 4000 }) managersJson!: string;
  @text({ max: 30 }) createdAt!: string;
}
