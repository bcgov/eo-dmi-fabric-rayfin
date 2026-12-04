import { beforeEach, describe, expect, it, vi } from 'vitest';

const emit = vi.hoisted(() => vi.fn());
const initTelemetry = vi.hoisted(() => vi.fn());
vi.mock('@opentelemetry/api-logs', () => ({ logs: { getLogger: () => ({ emit }) } }));
vi.mock('@microsoft/rayfin-telemetry/browser', () => ({ initTelemetry }));
vi.mock('./rayfin-client', () => ({ getRayfinClient: vi.fn(async () => ({ runtimeConfig: { workspaceId: 'ws' } })) }));
import { errorCode, startTelemetry, trackEvent, withSpan } from './telemetry';

describe('telemetry helpers', () => {
  beforeEach(() => vi.clearAllMocks());

  it('passes results through spans and drops undefined attributes from events', async () => {
    expect(await withSpan('registry.list', { 'registry.scope': 'mine' }, async () => 3)).toBe(3);
    trackEvent('registry.project_created', { 'registry.location_count': 2, skipped: undefined });
    expect(emit).toHaveBeenCalledWith({ eventName: 'registry.project_created', attributes: { 'registry.location_count': 2 } });
  });

  it('rethrows failures and records only a bounded error code', async () => {
    const failure = Object.assign(new Error('owner@example.com cannot edit'), { code: 'forbidden' });
    await expect(withSpan('registry.update', { 'registry.operation': 'update' }, async () => { throw failure; })).rejects.toBe(failure);
    const [{ eventName, attributes }] = emit.mock.calls[0] as [{ eventName: string; attributes: Record<string, unknown> }];
    expect(eventName).toBe('app.operation_failed');
    expect(attributes).toMatchObject({ 'app.operation': 'registry.update', 'app.error.code': 'forbidden' });
    expect(JSON.stringify(attributes)).not.toContain('example.com');
  });

  it('classifies untrusted error values without exposing messages', () => {
    expect(errorCode(new TypeError('secret'))).toBe('TypeError');
    expect(errorCode({ code: 'Not A Safe Code' })).toBe('unknown');
  });

  it('never blocks startup when the SDK fails, and allows a later retry', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    initTelemetry.mockRejectedValueOnce(new Error('sdk failed'));
    await expect(startTelemetry()).resolves.toBeUndefined();
    expect(error).toHaveBeenCalled();
    initTelemetry.mockResolvedValueOnce({ forceFlush: vi.fn() });
    await startTelemetry();
    expect(initTelemetry).toHaveBeenLastCalledWith(expect.objectContaining({
      runtimeConfig: { workspaceId: 'ws' }, serviceName: 'nr-project-registry-frontend',
    }));
    expect(emit).toHaveBeenCalledWith(expect.objectContaining({ eventName: 'app.started' }));
    error.mockRestore();
  });
});
