/**
 * Function schema types for RayfinClient.
 *
 * AUTO-GENERATED — do not edit manually.
 * Re-generated automatically when function source files change.
 *
 * If this file is not updating automatically, run:
 *   rayfin dev functions apply
 *
 * The schema is a closed object type: only the function names listed
 * below are accepted by RayfinClient.functions.<name>.invoke(...).
 * Adding, renaming, or changing the signature of a udf.func() call
 * regenerates this file and surfaces type errors at every consumer.
 *
 * IMPORTANT: This file must NOT import any Node.js packages — it is
 * resolved by the frontend app's TypeScript compiler.
 */

export type AppFunctionsSchema = {
  registryContext: {
    input: Record<string, never>;
    output: { ok: false; code: 'validation' | 'forbidden' | 'not_found' | 'conflict' | 'duplicate' | 'unavailable' | 'rate_limited'; message: string } | { ok: true; value: { userId: string; displayName: string; email: string; isAdmin: boolean } };
  };
  registryList: {
    input: { scope: string; offset: number };
    output: { ok: false; code: 'validation' | 'forbidden' | 'not_found' | 'conflict' | 'duplicate' | 'unavailable' | 'rate_limited'; message: string } | { ok: true; value: { items: { locations: { label: string; address?: undefined | string; latitude: number; longitude: number }[]; people: { userId: string; email: string }[]; id: string; ownerId: string; managers: string[]; version: number; createdAt: string; updatedAt: string; updatedBy: string; projectId: string; name: string; description: string }[]; nextOffset: null | number } };
  };
  registryCreate: {
    input: { input: { locations: { label: string; address?: undefined | string; latitude: number; longitude: number }[]; projectId: string; name: string; description: string } };
    output: { ok: false; code: 'validation' | 'forbidden' | 'not_found' | 'conflict' | 'duplicate' | 'unavailable' | 'rate_limited'; message: string } | { ok: true; value: { locations: { label: string; address?: undefined | string; latitude: number; longitude: number }[]; people: { userId: string; email: string }[]; id: string; ownerId: string; managers: string[]; version: number; createdAt: string; updatedAt: string; updatedBy: string; projectId: string; name: string; description: string } };
  };
  registryUpdate: {
    input: { id: string; input: { locations: { label: string; address?: undefined | string; latitude: number; longitude: number }[]; projectId: string; name: string; description: string }; expectedVersion: number };
    output: { ok: false; code: 'validation' | 'forbidden' | 'not_found' | 'conflict' | 'duplicate' | 'unavailable' | 'rate_limited'; message: string } | { ok: true; value: { locations: { label: string; address?: undefined | string; latitude: number; longitude: number }[]; people: { userId: string; email: string }[]; id: string; ownerId: string; managers: string[]; version: number; createdAt: string; updatedAt: string; updatedBy: string; projectId: string; name: string; description: string } };
  };
  registryGrant: {
    input: { id: string; managerId: string; expectedVersion: number };
    output: { ok: false; code: 'validation' | 'forbidden' | 'not_found' | 'conflict' | 'duplicate' | 'unavailable' | 'rate_limited'; message: string } | { ok: true; value: { locations: { label: string; address?: undefined | string; latitude: number; longitude: number }[]; people: { userId: string; email: string }[]; id: string; ownerId: string; managers: string[]; version: number; createdAt: string; updatedAt: string; updatedBy: string; projectId: string; name: string; description: string } };
  };
  registryRevoke: {
    input: { id: string; managerId: string; expectedVersion: number };
    output: { ok: false; code: 'validation' | 'forbidden' | 'not_found' | 'conflict' | 'duplicate' | 'unavailable' | 'rate_limited'; message: string } | { ok: true; value: { locations: { label: string; address?: undefined | string; latitude: number; longitude: number }[]; people: { userId: string; email: string }[]; id: string; ownerId: string; managers: string[]; version: number; createdAt: string; updatedAt: string; updatedBy: string; projectId: string; name: string; description: string } };
  };
  registryHistory: {
    input: { id: string; offset: number };
    output: { ok: false; code: 'validation' | 'forbidden' | 'not_found' | 'conflict' | 'duplicate' | 'unavailable' | 'rate_limited'; message: string } | { ok: true; value: { items: { snapshot: { locations: { label: string; address?: undefined | string; latitude: number; longitude: number }[]; people: { userId: string; email: string }[]; id: string; ownerId: string; managers: string[]; version: number; createdAt: string; updatedAt: string; updatedBy: string; projectId: string; name: string; description: string }; id: string; projectId: string; version: number; action: 'created' | 'updated' | 'manager_granted' | 'manager_revoked'; actorId: string; actorEmail: string; at: string }[]; nextOffset: null | number } };
  };
  registrySeedSamples: {
    input: Record<string, never>;
    output: { ok: false; code: 'validation' | 'forbidden' | 'not_found' | 'conflict' | 'duplicate' | 'unavailable' | 'rate_limited'; message: string } | { ok: true; value: { created: number; existing: number } };
  };
  analyticsRecord: {
    input: { events: { eventType: 'page_view' | 'page_visit' | 'click'; occurredAt: string; sessionId?: undefined | string; pageViewId?: undefined | string; pageName?: undefined | string; path?: undefined | string; referrer?: undefined | string; navigationType?: undefined | string; pageIndex?: undefined | number; durationMs?: undefined | number; loadNetworkMs?: undefined | number; loadServerMs?: undefined | number; loadDomMs?: undefined | number; elementTag?: undefined | string; elementSelector?: undefined | string; elementTags?: undefined | string; mouseButton?: undefined | string; pageX?: undefined | number; pageY?: undefined | number; viewportWidth?: undefined | number; viewportHeight?: undefined | number }[] };
    output: { ok: false; code: 'validation' | 'forbidden' | 'not_found' | 'conflict' | 'duplicate' | 'unavailable' | 'rate_limited'; message: string } | { ok: true; value: { accepted: number } };
  };
  registryAdmins: {
    input: Record<string, never>;
    output: { ok: false; code: 'validation' | 'forbidden' | 'not_found' | 'conflict' | 'duplicate' | 'unavailable' | 'rate_limited'; message: string } | { ok: true; value: { administrators: { subject: string; email: string; note: string; addedBy: string; addedByEmail: string; addedAt: string }[]; configured: string[] } };
  };
  registryAdminGrant: {
    input: { subject: string; note: string };
    output: { ok: false; code: 'validation' | 'forbidden' | 'not_found' | 'conflict' | 'duplicate' | 'unavailable' | 'rate_limited'; message: string } | { ok: true; value: { administrators: { subject: string; email: string; note: string; addedBy: string; addedByEmail: string; addedAt: string }[]; configured: string[] } };
  };
  registryAdminRevoke: {
    input: { subject: string };
    output: { ok: false; code: 'validation' | 'forbidden' | 'not_found' | 'conflict' | 'duplicate' | 'unavailable' | 'rate_limited'; message: string } | { ok: true; value: { administrators: { subject: string; email: string; note: string; addedBy: string; addedByEmail: string; addedAt: string }[]; configured: string[] } };
  };
  analyticsPurgeExpired: {
    input: Record<string, never>;
    output: { ok: false; code: 'validation' | 'forbidden' | 'not_found' | 'conflict' | 'duplicate' | 'unavailable' | 'rate_limited'; message: string } | { ok: true; value: { deleted: number; more: boolean; cutoff: string; retentionDays: number } };
  };
  analyticsDeleteUser: {
    input: { subject: string };
    output: { ok: false; code: 'validation' | 'forbidden' | 'not_found' | 'conflict' | 'duplicate' | 'unavailable' | 'rate_limited'; message: string } | { ok: true; value: { deleted: number; more: boolean } };
  };
};
