import { entity, int, role, text, uuid } from '@microsoft/rayfin-core';

/**
 * Web analytics (page views, time on page, clicks) captured by the browser
 * OpenTelemetry instrumentation. Written only by the `analyticsRecord`
 * function and deleted only by the administrator functions
 * `analyticsPurgeExpired` (retention) and `analyticsDeleteUser` (deletion
 * requests); there are no DAB write/delete grants. Signed-in users can read
 * only their own rows; administrators query the table in Fabric.
 * See docs/OPERATIONS.md for the retention period and purge process.
 */
@entity()
@role('authenticated', 'read', { policy: (claims, row) => claims.sub.eq(row.owner_id) })
export class WebAnalyticsEvent {
  @uuid() id!: string;
  @text({ max: 200 }) owner_id!: string;
  // Set by the server from the verified token; nullable only because rows recorded before these columns existed lack them.
  @text({ max: 320, optional: true }) userEmail?: string;
  @text({ max: 200, optional: true }) userName?: string;
  @text({ max: 20 }) eventType!: string;
  @text({ max: 30 }) occurredAt!: string;
  @text({ max: 30 }) receivedAt!: string;
  @text({ max: 64, optional: true }) sessionId?: string;
  @text({ max: 64, optional: true }) pageViewId?: string;
  @text({ max: 200, optional: true }) pageName?: string;
  @text({ max: 500, optional: true }) path?: string;
  @text({ max: 500, optional: true }) referrer?: string;
  @text({ max: 20, optional: true }) navigationType?: string;
  @int({ optional: true }) pageIndex?: number;
  @int({ optional: true }) durationMs?: number;
  @int({ optional: true }) loadNetworkMs?: number;
  @int({ optional: true }) loadServerMs?: number;
  @int({ optional: true }) loadDomMs?: number;
  @text({ max: 30, optional: true }) elementTag?: string;
  @text({ max: 500, optional: true }) elementSelector?: string;
  @text({ max: 500, optional: true }) elementTags?: string;
  @text({ max: 10, optional: true }) mouseButton?: string;
  @int({ optional: true }) pageX?: number;
  @int({ optional: true }) pageY?: number;
  @int({ optional: true }) viewportWidth?: number;
  @int({ optional: true }) viewportHeight?: number;
}
