import { afterEach, describe, expect, it, vi } from 'vitest';
import { AnalyticsNotReadyError, AnalyticsTableProcessor, analyticsPath, type AnalyticsSender, toAnalyticsEvent, type AnalyticsLogRecord } from './web-analytics';
import { readView, viewRoute, viewUrl } from './url-view';

const at: [number, number] = [1_780_000_000, 500_000_000];
const record = (eventName: string, attributes: Record<string, unknown> = {}): AnalyticsLogRecord => ({ eventName, hrTime: at, attributes });
const viewport = { width: 1280, height: 720 };

afterEach(() => { vi.useRealTimers(); });

describe('toAnalyticsEvent', () => {
  it('maps out-of-the-box page views with load timing and strips private URL parts', () => {
    expect(toAnalyticsEvent(record('browser.page_view', {
      'session.id': 's1', 'browser.page_view.id': 'pv1', 'browser.page_view.name': '/map',
      'url.full': 'http://localhost:3000/?view=map&code=secret#token', 'browser.page_view.referrer': 'https://login.example/cb?code=1',
      'browser.page_view.type': 'push', 'browser.page_view.index': 2, 'browser.page_view.duration': 12.4,
      'browser.page_view.performance.network_connect': 3, 'browser.page_view.performance.sent_request': 4,
      'browser.page_view.performance.received_response': 5.6, 'browser.page_view.performance.dom_processing': 7,
    }), viewport)).toEqual({
      eventType: 'page_view', occurredAt: new Date(1_780_000_000_500).toISOString(), sessionId: 's1', pageViewId: 'pv1',
      pageName: '/map', path: '/?view=map', referrer: 'https://login.example/cb', navigationType: 'push', pageIndex: 2,
      durationMs: 12, loadNetworkMs: 3, loadServerMs: 10, loadDomMs: 7, viewportWidth: 1280, viewportHeight: 720,
    });
  });

  it('maps visit durations and clicks without element text', () => {
    expect(toAnalyticsEvent(record('browser.page_visit', { 'browser.page_visit.duration': 4200.7, 'url.full': '/' }), viewport))
      .toMatchObject({ eventType: 'page_visit', durationMs: 4201, path: '/' });
    expect(toAnalyticsEvent(record('browser.user_action.click', {
      'browser.tag_name': 'BUTTON', 'browser.css_selector': 'main > button', 'browser.element.attributes': { name: 'save' },
      'browser.mouse_event.button': 'left', 'browser.page.x': 10.2, 'browser.page.y': 20,
    }), viewport)).toMatchObject({ eventType: 'click', elementTag: 'BUTTON', elementSelector: 'main > button', elementTags: '{"name":"save"}', mouseButton: 'left', pageX: 10, pageY: 20 });
  });

  it('ignores every other log record', () => {
    expect(toAnalyticsEvent(record('app.started'), viewport)).toBeUndefined();
    expect(toAnalyticsEvent({ hrTime: at, attributes: {} }, viewport)).toBeUndefined();
    expect(analyticsPath('not a url', 'x')).toBeUndefined();
  });
});

describe('AnalyticsTableProcessor', () => {
  it('batches on a timer and on flush, and never throws when delivery fails', async () => {
    vi.useFakeTimers();
    const send = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const processor = new AnalyticsTableProcessor(send, { flushIntervalMs: 1000 });
    processor.onEmit(record('browser.page_view'));
    processor.onEmit(record('app.started'));
    processor.onEmit(record('browser.user_action.click'));
    expect(send).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]?.[0].map((event: { eventType: string }) => event.eventType)).toEqual(['page_view', 'click']);
    expect(warn).toHaveBeenCalled();
    processor.onEmit(record('browser.page_visit'));
    await processor.shutdown();
    expect(send).toHaveBeenCalledTimes(2);
    processor.onEmit(record('browser.page_view'));
    await processor.forceFlush();
    expect(send).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  it('sends full batches immediately, split at the server limit', async () => {
    const send = vi.fn().mockResolvedValue(undefined);
    const processor = new AnalyticsTableProcessor(send);
    for (let i = 0; i < 50; i += 1) processor.onEmit(record('browser.user_action.click'));
    await processor.forceFlush();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]?.[0]).toHaveLength(50);
  });
});

describe('AnalyticsTableProcessor before sign-in', () => {
  it('keeps events recorded before sign-in and delivers them once a session exists', async () => {
    vi.useFakeTimers();
    let signedIn = false;
    const delivered: number[] = [];
    const send = vi.fn(async (events: unknown[]) => {
      if (!signedIn) throw new AnalyticsNotReadyError();
      delivered.push(events.length);
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const processor = new AnalyticsTableProcessor(send, { flushIntervalMs: 1000 });
    processor.onEmit(record('browser.page_view'));
    processor.onEmit(record('browser.user_action.click'));
    await processor.forceFlush();
    expect(delivered).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
    signedIn = true;
    processor.onEmit(record('browser.page_visit'));
    await vi.advanceTimersByTimeAsync(1000);
    await processor.forceFlush();
    expect(delivered).toEqual([3]);
    warn.mockRestore();
  });

  it('still caps what it keeps while waiting for sign-in', async () => {
    const send = vi.fn<AnalyticsSender>(async () => { throw new AnalyticsNotReadyError(); });
    const processor = new AnalyticsTableProcessor(send, { flushIntervalMs: 60_000, maxBuffered: 3 });
    for (let i = 0; i < 5; i += 1) processor.onEmit(record('browser.user_action.click'));
    await processor.forceFlush();
    send.mockImplementation(async () => {});
    await processor.forceFlush();
    expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ length: 3 }));
    await processor.shutdown();
  });
});

describe('url view', () => {
  it('round-trips views through the query string and never restores edit', () => {
    expect(viewUrl('map', { pathname: '/', search: '?x=1' })).toBe('/?x=1&view=map');
    expect(viewUrl('browse', { pathname: '/', search: '?view=map' })).toBe('/');
    expect(readView('?view=create')).toBe('create');
    expect(readView('?view=edit')).toBe('browse');
    expect(readView('?view=admin')).toBe('admin');
    expect(viewRoute('?view=bogus')).toBe('/browse');
    expect(viewRoute('?view=map')).toBe('/map');
  });
});
