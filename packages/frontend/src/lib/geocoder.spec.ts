import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./telemetry', () => ({
  trackEvent: vi.fn(),
  withSpan: (_name: string, _attributes: unknown, work: () => Promise<unknown>) => work(),
}));
import { GEOCODER_CLIENT_LIMITS, geocodeBcAddress, resetGeocoderLimits, takeLookupSlot } from './geocoder';

const match = (fullAddress: string) => ({
  ok: true,
  json: async () => ({ features: [{ geometry: { coordinates: [-123.367, 48.4284] }, properties: { fullAddress, score: 99, matchPrecision: 'CIVIC_NUMBER' } }] }),
});

describe('address lookup limits', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    resetGeocoderLimits();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('answers a repeated address from the cache without another request', async () => {
    fetchMock.mockResolvedValue(match('525 Superior St, Victoria, BC'));
    const first = await geocodeBcAddress('525 Superior St Victoria');
    const second = await geocodeBcAddress('  525   superior st victoria ');
    expect(second).toEqual(first);
    expect(first.status).toBe('clean');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not cache an outage', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 503 }).mockResolvedValueOnce(match('1 Main St, Nelson, BC'));
    expect((await geocodeBcAddress('1 Main St Nelson')).status).toBe('unavailable');
    expect((await geocodeBcAddress('1 Main St Nelson')).status).toBe('clean');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('refuses new lookups once the window is full and says how long to wait', async () => {
    fetchMock.mockImplementation(async (url: URL) => match(`${url.searchParams.get('addressString')}, BC`));
    for (let i = 0; i < GEOCODER_CLIENT_LIMITS.maxLookups; i++) expect((await geocodeBcAddress(`${i} Main St`)).status).toBe('clean');
    const refused = await geocodeBcAddress('99 Main St');
    expect(refused.status).toBe('rate_limited');
    expect(refused.status === 'rate_limited' && refused.retryAfterMs).toBeGreaterThan(0);
    expect(fetchMock).toHaveBeenCalledTimes(GEOCODER_CLIENT_LIMITS.maxLookups);
    // A cached address still answers while the window is full.
    expect((await geocodeBcAddress('0 Main St')).status).toBe('clean');
  });

  it('frees slots as the window slides', () => {
    const start = 1_000_000;
    for (let i = 0; i < GEOCODER_CLIENT_LIMITS.maxLookups; i++) expect(takeLookupSlot(start + i)).toBe(0);
    expect(takeLookupSlot(start + 100)).toBe(GEOCODER_CLIENT_LIMITS.windowMs - 100);
    expect(takeLookupSlot(start + GEOCODER_CLIENT_LIMITS.windowMs)).toBe(0);
  });
});
