/**
 * Content Security Policy for the built app, delivered as a `<meta http-equiv>`
 * tag by the `security-meta` Vite plugin (`vite.config.ts`) because Fabric
 * static hosting does not let the app set response headers.
 *
 * A meta policy cannot carry `frame-ancestors`, `report-uri` or `sandbox`, and
 * cannot set other security headers. Those need the host; see
 * docs/OPERATIONS.md#security-headers and `scripts/check-security-headers.mjs`.
 *
 * Every origin below is one the shipped bundle contacts. Keep this list in sync
 * when a feature adds a new service, and run the browser tests, which fail on
 * any policy violation.
 */
export const CSP_SOURCES = {
  /** Rayfin backend (Fabric app backend) and Fabric sign-in. */
  rayfin: ['https://*.pbidedicated.windows.net', 'https://*.fabric.microsoft.com', 'https://*.powerbi.com', 'https://login.microsoftonline.com'],
  /** Application Insights ingestion through the OpenTelemetry exporter. */
  telemetry: ['https://*.applicationinsights.azure.com', 'https://*.monitor.azure.com', 'https://dc.services.visualstudio.com'],
  /** BC Address Geocoder (address lookups from the project form). */
  geocoder: ['https://geocoder.api.gov.bc.ca'],
  /** Province of B.C. (DataBC) basemap tiles for the project map. */
  tiles: ['https://maps.gov.bc.ca'],
  /** Fabric sign-in, which can run in a frame. */
  frames: ['https://*.fabric.microsoft.com', 'https://*.powerbi.com', 'https://login.microsoftonline.com'],
} as const;

export interface CspOptions {
  /** `sha256-…` hashes of inline scripts that must run (for example the theme bootstrap in index.html). */
  scriptHashes?: readonly string[];
  /** Extra `connect-src` origins, for example a local backend. Each must be an https origin or `http://localhost:<port>`. */
  extraConnect?: readonly string[];
}

const ORIGIN = /^(https:\/\/(\*\.)?[a-z0-9.-]+(:\d+)?|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)$/u;

/** Builds the policy string. Throws on a malformed extra origin so a typo cannot weaken the policy. */
export function buildContentSecurityPolicy(options: CspOptions = {}): string {
  for (const origin of options.extraConnect ?? []) {
    if (!ORIGIN.test(origin)) throw new Error(`Invalid Content Security Policy origin: ${origin}`);
  }
  for (const hash of options.scriptHashes ?? []) {
    if (!/^sha256-[A-Za-z0-9+/]+=*$/u.test(hash)) throw new Error(`Invalid script hash: ${hash}`);
  }
  const directives: Record<string, readonly string[]> = {
    'default-src': ["'self'"],
    'script-src': ["'self'", ...(options.scriptHashes ?? []).map((hash) => `'${hash}'`)],
    // React and Leaflet set inline style attributes; styles cannot run script.
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'blob:', ...CSP_SOURCES.tiles],
    'font-src': ["'self'", 'data:'],
    'connect-src': ["'self'", ...CSP_SOURCES.rayfin, ...CSP_SOURCES.telemetry, ...CSP_SOURCES.geocoder, ...(options.extraConnect ?? [])],
    'frame-src': [...CSP_SOURCES.frames],
    'worker-src': ["'self'", 'blob:'],
    'manifest-src': ["'self'"],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
  };
  return Object.entries(directives).map(([name, values]) => `${name} ${[...new Set(values)].join(' ')}`).join('; ');
}
