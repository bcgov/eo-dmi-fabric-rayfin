import { SpanStatusCode, trace, type Attributes } from '@opentelemetry/api';
import { logs } from '@opentelemetry/api-logs';
import { getRayfinClient } from './rayfin-client';

/**
 * Application telemetry (Application Insights through OpenTelemetry).
 *
 * Privacy rule for every caller: attributes are fixed, bounded values only —
 * operation names, outcome codes, counts, and durations. Never pass user IDs,
 * emails, tokens, addresses, project text, or raw error messages.
 *
 * Without initialization (local dev, or before the backend serves a
 * connection string) the OpenTelemetry global APIs are no-ops, so callers
 * never need to check whether telemetry is active.
 */
export const SERVICE_NAME = 'nr-project-registry-frontend';
const instrumentation = 'nr-project-registry';

export type TelemetryValue = string | number | boolean;
export type TelemetryAttributes = Record<string, TelemetryValue | undefined>;

function clean(attributes: TelemetryAttributes | undefined): Attributes {
  const result: Attributes = {};
  for (const [key, value] of Object.entries(attributes ?? {})) {
    if (value !== undefined) result[key] = value;
  }
  return result;
}

/** Emits a named log record; Application Insights stores it in `customEvents`. */
export function trackEvent(name: string, attributes?: TelemetryAttributes): void {
  try {
    logs.getLogger(instrumentation).emit({ eventName: name, attributes: clean(attributes) });
  } catch (error) {
    // Telemetry must never break the app.
    console.warn('[telemetry] event dropped', name, error instanceof Error ? error.name : typeof error);
  }
}

/** Fixed, non-identifying classification of a thrown value. */
export function errorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error && typeof error.code === 'string' && /^[a-z_]{1,32}$/u.test(error.code)) {
    return error.code;
  }
  return error instanceof Error ? error.name.slice(0, 64) : 'unknown';
}

/**
 * Runs `work` inside a span (exported to Application Insights `dependencies`).
 * Records outcome and duration, and emits `app.operation_failed` on failure.
 */
export async function withSpan<T>(name: string, attributes: TelemetryAttributes, work: () => Promise<T>): Promise<T> {
  const tracer = trace.getTracer(instrumentation);
  return tracer.startActiveSpan(name, { attributes: clean(attributes) }, async (span) => {
    const started = performance.now();
    try {
      const result = await work();
      span.setAttribute('app.outcome', 'ok');
      span.setStatus({ code: SpanStatusCode.OK });
      return result;
    } catch (error) {
      const code = errorCode(error);
      span.setAttributes({ 'app.outcome': 'error', 'app.error.code': code });
      span.setStatus({ code: SpanStatusCode.ERROR, message: code });
      trackEvent('app.operation_failed', {
        ...attributes, 'app.operation': name, 'app.error.code': code,
        'app.duration_ms': Math.round(performance.now() - started),
      });
      throw error;
    } finally {
      span.end();
    }
  });
}

let started = false;

/**
 * Initializes the browser SDK once per page from the existing Rayfin client's
 * runtime configuration. Missing configuration (local dev) is a visible
 * warning from the SDK, not a failure; SDK errors are logged for developers
 * and never block the app from rendering.
 */
export async function startTelemetry(): Promise<void> {
  if (started) return;
  started = true;
  try {
    const [{ initTelemetry }, { getInstrumentations }, { AnalyticsNotReadyError, AnalyticsTableProcessor }, { viewRoute }] = await Promise.all([
      import('@microsoft/rayfin-telemetry/browser'),
      import('@microsoft/opentelemetry-browser/instrumentations'),
      import('./web-analytics'),
      import('./url-view'),
    ]);
    const client = await getRayfinClient();
    const handle = await initTelemetry({
      runtimeConfig: client.runtimeConfig,
      serviceName: SERVICE_NAME,
      samplingPercentage: 100,
      // Do not copy secrets or signed parameters from URLs into page views.
      redactQueryParams: ['code', 'state', 'token', 'access_token', 'id_token'],
      // Out-of-the-box web analytics: page views (each `?view=` navigation),
      // time on page, and clicks. Fetch/XHR stay off per the volume guidance.
      pageView: { autoTrackPageVisitTime: true, routeResolver: () => viewRoute() },
      instrumentations: await getInstrumentations({ fetch: { enabled: false }, xhr: { enabled: false }, userAction: { enabled: true } }),
      // The single cross-cutting sink that also stores those records in WebAnalyticsEvent.
      logRecordProcessors: [new AnalyticsTableProcessor(async (events) => {
        const client = await getRayfinClient();
        // Events recorded before sign-in wait in the buffer instead of failing as an unauthenticated call.
        const session = client.auth.getSession();
        if (!session.isAuthenticated || session.isAnonymous) throw new AnalyticsNotReadyError();
        const result = await client.functions.analyticsRecord.invoke({ events });
        if (!result.ok) throw new Error(result.code);
      })],
    });
    if (!handle) return;
    installErrorHandlers();
    trackEvent('app.started', { 'app.embedded': window.self !== window.top });
  } catch (error) {
    started = false;
    console.error('[telemetry] initialization failed; the app continues without telemetry.', error instanceof Error ? error.name : error);
  }
}

function installErrorHandlers(): void {
  // Only the error type is recorded; messages can contain user content.
  window.addEventListener('error', (event) => {
    trackEvent('app.unhandled_error', { 'app.error.code': errorCode(event.error), 'app.error.kind': 'error' });
  });
  window.addEventListener('unhandledrejection', (event) => {
    trackEvent('app.unhandled_error', { 'app.error.code': errorCode(event.reason), 'app.error.kind': 'unhandledrejection' });
  });
}
