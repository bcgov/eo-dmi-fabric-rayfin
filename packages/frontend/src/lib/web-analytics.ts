import { ANALYTICS_MAX_BATCH, type AnalyticsEventInput } from '@rayfin-app/shared';

/**
 * Cross-cutting web-analytics sink.
 *
 * Collection is entirely out of the box: the Microsoft OpenTelemetry browser
 * distribution (initialized by @microsoft/rayfin-telemetry) emits page views,
 * page-visit durations, and clicks as log records. This single OpenTelemetry
 * `LogRecordProcessor` is registered once at startup and copies those records
 * into the app's `WebAnalyticsEvent` table, alongside the Azure Monitor export.
 * No component or function calls it directly.
 */
export const ANALYTICS_EVENTS = {
  'browser.page_view': 'page_view',
  'browser.page_visit': 'page_visit',
  'browser.user_action.click': 'click',
} as const satisfies Record<string, AnalyticsEventInput['eventType']>;

/** Structural subset of the SDK's log record, so no SDK internals are imported. */
export interface AnalyticsLogRecord {
  readonly eventName?: string;
  readonly hrTime: readonly [number, number];
  readonly attributes: Readonly<Record<string, unknown>>;
  readonly spanContext?: { readonly traceId: string };
}
export type AnalyticsSender = (events: AnalyticsEventInput[]) => Promise<void>;

/**
 * Thrown by a sender that cannot deliver yet because no one is signed in. The
 * processor keeps the batch (within `maxBuffered`) and retries later, so page
 * views recorded before sign-in are not lost.
 */
export class AnalyticsNotReadyError extends Error {
  constructor() {
    super('Analytics delivery is waiting for sign-in.');
    this.name = 'AnalyticsNotReadyError';
  }
}

const KEPT_QUERY_PARAMS = ['view'];

function text(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string' || !value) return undefined;
  return value.slice(0, max);
}
function whole(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : undefined;
}
function sum(...values: unknown[]): number | undefined {
  const numbers = values.map(whole).filter((value): value is number => value !== undefined);
  return numbers.length ? numbers.reduce((a, b) => a + b, 0) : undefined;
}

/** Path plus allow-listed query parameters only; drops other parameters, fragments, and foreign origins. */
export function analyticsPath(url: unknown, origin: string = window.location.origin): string | undefined {
  if (typeof url !== 'string' || !url) return undefined;
  try {
    const parsed = new URL(url, origin);
    const kept = new URLSearchParams();
    for (const name of KEPT_QUERY_PARAMS) {
      const value = parsed.searchParams.get(name);
      if (value) kept.set(name, value);
    }
    const search = kept.toString();
    const local = `${parsed.pathname}${search ? `?${search}` : ''}`;
    return (parsed.origin === origin ? local : `${parsed.origin}${parsed.pathname}`).slice(0, 500);
  } catch {
    return undefined;
  }
}

/** Maps one OpenTelemetry browser log record to a table row, or `undefined` for other records. */
export function toAnalyticsEvent(record: AnalyticsLogRecord, viewport = { width: window.innerWidth, height: window.innerHeight }): AnalyticsEventInput | undefined {
  const eventType = record.eventName ? ANALYTICS_EVENTS[record.eventName as keyof typeof ANALYTICS_EVENTS] : undefined;
  if (!eventType) return undefined;
  const a = record.attributes;
  const [seconds, nanos] = record.hrTime;
  const event: AnalyticsEventInput = {
    eventType,
    occurredAt: new Date(seconds * 1000 + nanos / 1e6).toISOString(),
    sessionId: text(a['session.id'], 64),
    pageViewId: text(a['browser.page_view.id'], 64) ?? text(record.spanContext?.traceId, 64),
    pageName: text(a['browser.page_view.name'], 200),
    path: analyticsPath(a['url.full']),
    viewportWidth: whole(viewport.width),
    viewportHeight: whole(viewport.height),
  };
  if (eventType === 'page_view') {
    Object.assign(event, {
      referrer: analyticsPath(a['browser.page_view.referrer']),
      navigationType: text(a['browser.page_view.type'], 20),
      pageIndex: whole(a['browser.page_view.index']),
      durationMs: whole(a['browser.page_view.duration']),
      loadNetworkMs: whole(a['browser.page_view.performance.network_connect']),
      loadServerMs: sum(a['browser.page_view.performance.sent_request'], a['browser.page_view.performance.received_response']),
      loadDomMs: whole(a['browser.page_view.performance.dom_processing']),
    });
  } else if (eventType === 'page_visit') {
    event.durationMs = whole(a['browser.page_visit.duration']);
  } else {
    const tags = a['browser.element.attributes'];
    Object.assign(event, {
      path: event.path ?? analyticsPath(window.location.href),
      elementTag: text(a['browser.tag_name'], 30),
      elementSelector: text(a['browser.css_selector'], 500),
      elementTags: tags && typeof tags === 'object' && Object.keys(tags).length ? JSON.stringify(tags).slice(0, 500) : undefined,
      mouseButton: text(a['browser.mouse_event.button'], 10),
      pageX: whole(a['browser.page.x']),
      pageY: whole(a['browser.page.y']),
    });
  }
  for (const key of Object.keys(event) as (keyof AnalyticsEventInput)[]) if (event[key] === undefined) delete event[key];
  return event;
}

/**
 * Buffers analytics rows and sends them in batches: when a batch fills, after
 * `flushIntervalMs`, and whenever the SDK flushes (including on page hide).
 * Delivery is best effort; failures are reported to the console and never
 * surface to the user or block the app.
 */
export class AnalyticsTableProcessor {
  private buffer: AnalyticsEventInput[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private sending: Promise<void> = Promise.resolve();
  private closed = false;

  constructor(
    private readonly send: AnalyticsSender,
    private readonly options: { flushIntervalMs?: number; maxBuffered?: number } = {},
  ) {}

  onEmit(record: AnalyticsLogRecord): void {
    if (this.closed) return;
    let event: AnalyticsEventInput | undefined;
    try { event = toAnalyticsEvent(record); } catch { return; }
    if (!event) return;
    this.buffer.push(event);
    this.trim();
    if (this.buffer.length >= ANALYTICS_MAX_BATCH) void this.forceFlush();
    else this.timer ??= setTimeout(() => { void this.forceFlush(); }, this.options.flushIntervalMs ?? 10_000);
  }

  forceFlush(): Promise<void> {
    if (this.timer !== undefined) { clearTimeout(this.timer); this.timer = undefined; }
    const batches: AnalyticsEventInput[][] = [];
    while (this.buffer.length) batches.push(this.buffer.splice(0, ANALYTICS_MAX_BATCH));
    // Serialize sends so batches arrive in order and never overlap.
    this.sending = this.sending.then(async () => {
      for (const [index, batch] of batches.entries()) {
        try { await this.send(batch); }
        catch (error) {
          if (error instanceof AnalyticsNotReadyError && !this.closed) {
            // Not signed in yet: keep this batch and the rest, ahead of newer events, and try again later.
            this.buffer.unshift(...batches.slice(index).flat());
            this.trim();
            this.timer ??= setTimeout(() => { void this.forceFlush(); }, this.options.flushIntervalMs ?? 10_000);
            return;
          }
          console.warn('[analytics] batch dropped', batch.length, error instanceof Error ? error.name : typeof error);
        }
      }
    });
    return this.sending;
  }

  /** Keeps at most `maxBuffered` events, dropping the oldest. */
  private trim(): void {
    const max = this.options.maxBuffered ?? 500;
    if (this.buffer.length > max) this.buffer.splice(0, this.buffer.length - max);
  }

  shutdown(): Promise<void> {
    const flushed = this.forceFlush();
    this.closed = true;
    return flushed;
  }
}
