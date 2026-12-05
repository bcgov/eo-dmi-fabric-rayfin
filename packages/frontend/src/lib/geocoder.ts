import { GEOCODER } from '@rayfin-app/shared';
import { trackEvent, withSpan } from './telemetry';

export interface GeocodeMatch {
  fullAddress: string;
  latitude: number;
  longitude: number;
  score: number;
  precision: string;
}
export type GeocodeResult =
  | ({ status: 'clean' } & GeocodeMatch)
  | ({ status: 'unclean' } & GeocodeMatch)
  | { status: 'not_found' }
  | { status: 'unavailable' }
  /** This browser made too many lookups recently; nothing was sent. */
  | { status: 'rate_limited'; retryAfterMs: number };

/**
 * Client-side abuse control for the public BC Address Geocoder. Lookups are
 * user-initiated, so these limits only stop runaway or scripted use from one
 * page: repeated lookups of the same address are answered from a short-lived
 * cache, and at most `maxLookups` network requests run per `windowMs`.
 * Server-side, addresses are re-verified only inside rate-limited project writes.
 */
export const GEOCODER_CLIENT_LIMITS = { maxLookups: 10, windowMs: 60_000, cacheMs: 10 * 60_000, cacheSize: 50 } as const;

const recent: number[] = [];
const cache = new Map<string, { at: number; result: GeocodeResult }>();
const cacheKey = (address: string) => address.trim().replace(/\s+/gu, ' ').toLocaleLowerCase('en-CA');

/** Clears the lookup history and cache. For tests. */
export function resetGeocoderLimits(): void {
  recent.length = 0;
  cache.clear();
}

/**
 * Decides whether a lookup may go to the network now. Returns the wait in
 * milliseconds when the window is full, or 0 and records the lookup.
 */
export function takeLookupSlot(now: number = Date.now()): number {
  while (recent[0] !== undefined && now - recent[0] >= GEOCODER_CLIENT_LIMITS.windowMs) recent.shift();
  const oldest = recent[0];
  if (oldest !== undefined && recent.length >= GEOCODER_CLIENT_LIMITS.maxLookups) return GEOCODER_CLIENT_LIMITS.windowMs - (now - oldest);
  recent.push(now);
  return 0;
}

const round = (value: number) => Math.round(value * 1e6) / 1e6;

/** Looks up one address with the public BC Address Geocoder (no API key, CORS enabled). */
export function geocodeBcAddress(address: string, signal?: AbortSignal): Promise<GeocodeResult> {
  // Records only the outcome status, never the address or the match.
  return withSpan('geocoder.lookup', {}, async () => {
    const key = cacheKey(address);
    const now = Date.now();
    const cached = cache.get(key);
    if (cached && now - cached.at < GEOCODER_CLIENT_LIMITS.cacheMs) {
      trackEvent('geocoder.lookup_completed', { 'geocoder.status': cached.result.status, 'geocoder.cached': 1 });
      return cached.result;
    }
    const wait = takeLookupSlot(now);
    if (wait > 0) {
      trackEvent('geocoder.lookup_completed', { 'geocoder.status': 'rate_limited' });
      return { status: 'rate_limited', retryAfterMs: wait };
    }
    const result = await lookup(address, signal);
    // Cache definite answers only; an outage should not be remembered.
    if (result.status !== 'unavailable') {
      cache.delete(key);
      cache.set(key, { at: now, result });
      if (cache.size > GEOCODER_CLIENT_LIMITS.cacheSize) cache.delete(cache.keys().next().value as string);
    }
    trackEvent('geocoder.lookup_completed', { 'geocoder.status': result.status });
    return result;
  });
}

async function lookup(address: string, signal?: AbortSignal): Promise<GeocodeResult> {
  const url = new URL(GEOCODER.url);
  url.search = new URLSearchParams({ addressString: address.trim(), maxResults: '1', outputSRS: '4326', echo: 'false' }).toString();
  let body: { features?: { geometry?: { coordinates?: unknown }; properties?: Record<string, unknown> }[] };
  try {
    const response = await fetch(url, { signal: signal ?? AbortSignal.timeout(GEOCODER.timeoutMs) });
    if (!response.ok) return { status: 'unavailable' };
    body = await response.json() as typeof body;
  } catch (error) {
    if (signal?.aborted) throw error;
    return { status: 'unavailable' };
  }
  const feature = body.features?.[0];
  const properties = feature?.properties ?? {};
  const coordinates = feature?.geometry?.coordinates;
  const fullAddress = typeof properties.fullAddress === 'string' ? properties.fullAddress.trim() : '';
  if (!fullAddress || !Array.isArray(coordinates) || typeof coordinates[0] !== 'number' || typeof coordinates[1] !== 'number') {
    return { status: 'not_found' };
  }
  const match: GeocodeMatch = {
    fullAddress,
    longitude: round(coordinates[0]),
    latitude: round(coordinates[1]),
    score: typeof properties.score === 'number' ? properties.score : 0,
    precision: typeof properties.matchPrecision === 'string' ? properties.matchPrecision : 'UNKNOWN',
  };
  const clean = match.score >= GEOCODER.minScore && (GEOCODER.precisions as readonly string[]).includes(match.precision);
  return { status: clean ? 'clean' : 'unclean', ...match };
}
