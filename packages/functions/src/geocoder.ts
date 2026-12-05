import type { ProjectInput } from '@rayfin-app/shared';
import { InputError } from './validation.js';

// Mirrors GEOCODER in @rayfin-app/shared; duplicated so the deployed function has no runtime import from another workspace.
export const GEOCODER = {
  url: 'https://geocoder.api.gov.bc.ca/addresses.json',
  minScore: 90,
  precisions: ['CIVIC_NUMBER', 'SITE'],
  timeoutMs: 8000,
} as const;

export class GeocoderUnavailableError extends Error {
  code = 'GeocoderUnavailable';
}

interface GeocoderFeature {
  geometry?: { coordinates?: unknown };
  properties?: { fullAddress?: unknown; score?: unknown; matchPrecision?: unknown };
}

/** Returns the canonical BC address, or throws when the BC Address Geocoder has no clean match. */
export async function verifyAddress(address: string, fetchImpl: typeof fetch = fetch): Promise<string> {
  const url = new URL(GEOCODER.url);
  url.search = new URLSearchParams({ addressString: address, maxResults: '1', outputSRS: '4326', echo: 'false' }).toString();
  let body: { features?: GeocoderFeature[] };
  try {
    const response = await fetchImpl(url, { signal: AbortSignal.timeout(GEOCODER.timeoutMs) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    body = await response.json() as { features?: GeocoderFeature[] };
  } catch {
    throw new GeocoderUnavailableError('The BC Address Geocoder is unavailable.');
  }
  const properties = body.features?.[0]?.properties;
  const score = typeof properties?.score === 'number' ? properties.score : 0;
  const precision = typeof properties?.matchPrecision === 'string' ? properties.matchPrecision : '';
  const fullAddress = typeof properties?.fullAddress === 'string' ? properties.fullAddress.trim() : '';
  if (!fullAddress || score < GEOCODER.minScore || !(GEOCODER.precisions as readonly string[]).includes(precision)) {
    throw new InputError(`"${address}" is not a verified BC address. Use "Find address" to pick a clean match, or clear the address.`);
  }
  return fullAddress;
}

/**
 * Re-verifies every new or changed address server-side and stores the geocoder's canonical form.
 * Addresses already stored on the project were verified when saved and are not re-checked.
 */
export async function verifyAddresses(input: ProjectInput, alreadyVerified: readonly string[] = [], fetchImpl: typeof fetch = fetch): Promise<ProjectInput> {
  const known = new Set(alreadyVerified);
  const locations = await Promise.all(input.locations.map(async (location) => {
    if (!location.address || known.has(location.address)) return location;
    return { ...location, address: await verifyAddress(location.address, fetchImpl) };
  }));
  return { ...input, locations };
}
