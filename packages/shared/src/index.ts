/**
 * Browser-safe contracts shared by the data registration package and frontend.
 *
 * Keep each record shape aligned with its decorated runtime entity in
 * `@rayfin-app/data`. This package must stay isomorphic, so do not import the
 * decorated classes here.
 */
export interface ProjectLocation {
  label: string;
  /** Canonical civic address verified by the BC Address Geocoder. Optional for remote sites. */
  address?: string;
  /** WGS84 decimal degrees, north positive. */
  latitude: number;
  /** WGS84 decimal degrees, east positive. */
  longitude: number;
}
/**
 * WGS84 bounding box that encloses British Columbia. It is a range check, not
 * a border test: points just across the Alberta, Yukon, Alaska or Washington
 * borders inside the box are accepted. Keep in sync with
 * `packages/functions/src/validation.ts`.
 */
export const BC_BOUNDS = { minLatitude: 48.2, maxLatitude: 60, minLongitude: -139.1, maxLongitude: -114 } as const;
export function isWithinBc(latitude: number, longitude: number): boolean {
  return Number.isFinite(latitude) && Number.isFinite(longitude)
    && latitude >= BC_BOUNDS.minLatitude && latitude <= BC_BOUNDS.maxLatitude
    && longitude >= BC_BOUNDS.minLongitude && longitude <= BC_BOUNDS.maxLongitude;
}
/** BC Address Geocoder acceptance rules shared by the form and documented for API callers. */
export const GEOCODER = {
  url: 'https://geocoder.api.gov.bc.ca/addresses.json',
  minScore: 90,
  precisions: ['CIVIC_NUMBER', 'SITE'],
  timeoutMs: 8000,
} as const;
export interface ProjectInput {
  projectId: string;
  name: string;
  description: string;
  locations: ProjectLocation[];
}
/** A person known to the app: their account ID and, once they have opened the app, their email. */
export interface RegistryPerson { userId: string; email: string }
export interface RegistryProject extends ProjectInput {
  id: string;
  ownerId: string;
  managers: string[];
  /** Emails for the owner, managers and last editor, for those who have opened the app. Show the account ID for anyone missing. */
  people: RegistryPerson[];
  version: number;
  createdAt: string;
  updatedAt: string;
  updatedBy: string;
}
export type Project = RegistryProject;
export interface RegistryIdentity { userId: string; displayName: string; email: string; isAdmin: boolean }
export type RegistryAction = 'created' | 'updated' | 'manager_granted' | 'manager_revoked';
export interface ProjectRevision {
  id: string;
  projectId: string;
  version: number;
  action: RegistryAction;
  actorId: string;
  /** The actor's email, or '' when they have not opened the app since emails were recorded. */
  actorEmail: string;
  at: string;
  snapshot: RegistryProject;
}
export type Revision = ProjectRevision;
export interface RegistryPage<T> { items: T[]; nextOffset: number | null }
export type RegistryErrorCode = 'validation' | 'forbidden' | 'not_found' | 'conflict' | 'duplicate' | 'unavailable' | 'rate_limited';
export type RegistryResult<T> = { ok: true; value: T } | { ok: false; code: RegistryErrorCode; message: string };
/**
 * UI boundary. Subject identifiers are Rayfin session.user.id values. Where a call takes a
 * user, it also accepts the email of someone who has opened the app; the server resolves it
 * to their account ID and never guesses an ID from an email.
 */
export interface RegistryApi {
  context(): Promise<RegistryIdentity>;
  /** Every project in the scope. Use for `mine`, which is bounded by the caller's own projects. */
  list(scope: 'mine' | 'all'): Promise<RegistryProject[]>;
  /** One page of projects, for scopes too large to load at once (`all`). */
  listPage(scope: 'mine' | 'all', offset: number): Promise<RegistryPage<RegistryProject>>;
  create(input: ProjectInput): Promise<RegistryProject>;
  update(id: string, input: ProjectInput, expectedVersion: number): Promise<RegistryProject>;
  grant(id: string, userId: string, expectedVersion: number): Promise<RegistryProject>;
  revoke(id: string, userId: string, expectedVersion: number): Promise<RegistryProject>;
  history(id: string): Promise<ProjectRevision[]>;
  seedSamples(): Promise<{ created: number; existing: number }>;
  administrators(): Promise<AdministratorList>;
  grantAdministrator(subject: string, note: string): Promise<AdministratorList>;
  revokeAdministrator(subject: string): Promise<AdministratorList>;
  purgeExpiredAnalytics(): Promise<AnalyticsPurgeResult>;
  deleteUserAnalytics(subject: string): Promise<AnalyticsDeleteResult>;
}

/**
 * Per-user request limits enforced by the functions in SQL. Keep in sync with
 * `packages/functions/src/rate-limits.ts`.
 */
export const RATE_LIMITS = { windowSeconds: 60, registryWrites: 30, analyticsEvents: 300, administratorChanges: 20, geocoderLookups: 100 } as const;
/** Web analytics rows older than this are deleted by the retention purge. Keep in sync with `packages/functions/src/analytics.ts`. */
export const ANALYTICS_RETENTION_DAYS = 180;

/** An administrator granted in the app (stored in `RegistryAdministrators`). */
export interface AdministratorEntry { subject: string; email: string; note: string; addedBy: string; addedByEmail: string; addedAt: string }
export interface AdministratorList {
  /** Bootstrap administrators configured in code (`packages/functions/src/administrators.ts`), by email. */
  configured: string[];
  /** Administrators granted in the app, by user ID. */
  administrators: AdministratorEntry[];
}
export type AdministratorAction = 'granted' | 'revoked';
export interface AnalyticsPurgeResult { deleted: number; more: boolean; cutoff: string; retentionDays: number }
export interface AnalyticsDeleteResult { deleted: number; more: boolean }
export interface ProjectRow {
  id: string; projectId: string; name: string; description: string;
  locationsJson: string; managersJson: string; owner_id: string; version: number;
  createdAt: string; updatedAt: string; updatedBy: string;
}
export interface RevisionRow {
  id: string; project_id: string; owner_id: string; version: number;
  actorId: string; action: string; occurredAt: string;
  projectId: string; name: string; description: string;
  locationsJson: string; managersJson: string; createdAt: string;
}
export interface AdministratorRow { id: string; subject: string; note?: string; addedBy?: string; addedAt?: string }
/** Directory row (`RegistryUser`): one per person who has opened the app. */
export interface RegistryUserRow { id: string; subject: string; email: string; updatedAt: string }
export interface AdministratorChangeRow { id: string; subject: string; note?: string; action: string; actorId: string; occurredAt: string }

/** Web analytics captured from OpenTelemetry browser log records. */
export const ANALYTICS_EVENT_TYPES = ['page_view', 'page_visit', 'click'] as const;
export type AnalyticsEventType = (typeof ANALYTICS_EVENT_TYPES)[number];
export const ANALYTICS_MAX_BATCH = 50;
/** One analytics record sent to `analyticsRecord`; identity is added by the server. */
export interface AnalyticsEventInput {
  eventType: AnalyticsEventType;
  occurredAt: string;
  sessionId?: string;
  pageViewId?: string;
  pageName?: string;
  path?: string;
  referrer?: string;
  navigationType?: string;
  pageIndex?: number;
  /** Page load time for `page_view`; time spent on the page for `page_visit`. */
  durationMs?: number;
  loadNetworkMs?: number;
  loadServerMs?: number;
  loadDomMs?: number;
  elementTag?: string;
  elementSelector?: string;
  /** JSON object of the clicked element's `data-otel-*` attributes. */
  elementTags?: string;
  mouseButton?: string;
  pageX?: number;
  pageY?: number;
  viewportWidth?: number;
  viewportHeight?: number;
}
/** Short-lived per-caller request counts used by the rate limits (`RegistryRateEvent`). */
export interface RateEventRow { id: string; actorId: string; kind: string; weight: number; occurredAt: string }
/** Audit of web-analytics deletions: retention purges and per-person deletion requests. */
export interface AnalyticsDeletionRow {
  id: string; actorId: string; scope: string; subject?: string; cutoff?: string; deleted: number; occurredAt: string;
}
export interface WebAnalyticsEventRow extends Omit<AnalyticsEventInput, 'eventType'> {
  id: string; owner_id: string; userEmail?: string; userName?: string; eventType: string; receivedAt: string;
}
export type UniversalAppSchema = {
  RegistryProject: ProjectRow;
  RegistryRevision: RevisionRow;
  RegistryAdministrator: AdministratorRow;
  RegistryAdministratorChange: AdministratorChangeRow;
  WebAnalyticsEvent: WebAnalyticsEventRow;
  RegistryRateEvent: RateEventRow;
  RegistryUser: RegistryUserRow;
  WebAnalyticsDeletion: AnalyticsDeletionRow;
};
