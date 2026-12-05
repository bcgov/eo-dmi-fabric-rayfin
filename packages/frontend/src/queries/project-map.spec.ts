import { describe, expect, it } from 'vitest';
import type { RegistryProject } from '@rayfin-app/shared';

import { BASEMAP, mapBounds, mapPoints } from './project-map';

const point = (latitude: number, longitude: number) => ({ label: 'Site', latitude, longitude });
const base = { description: '', ownerId: 'owner', managers: [], people: [], version: 1, createdAt: '', updatedAt: '', updatedBy: 'owner' };
const projects = [
  { ...base, id: 'p1', projectId: 'NR-1', name: 'Creek', locations: [point(49.1, -123.1), point(49.2, -123.2)] },
  { ...base, id: 'p2', projectId: 'NR-2', name: 'Ridge', locations: [point(54.5, -128.6), point(Number.NaN, -120), point(95, -120)] },
] as RegistryProject[];

describe('project map points', () => {
  it('flattens every valid location with its project reference', () => {
    const points = mapPoints(projects);
    expect(points).toHaveLength(3);
    expect(points[2]).toEqual({ label: 'Site', latitude: 54.5, longitude: -128.6, recordId: 'p2', reference: 'NR-2', name: 'Ridge' });
  });

  it('limits points to the focused project', () => {
    expect(mapPoints(projects, 'p1').map((item) => item.recordId)).toEqual(['p1', 'p1']);
    expect(mapPoints(projects, 'missing')).toEqual([]);
  });
});

describe('project map bounds', () => {
  it('returns the south-west and north-east corners of all points', () => {
    expect(mapBounds([point(49, -123), point(55, -120), point(50, -130)])).toEqual([[49, -130], [55, -120]]);
  });

  it('collapses to one corner for a single point and is null when empty', () => {
    expect(mapBounds([point(50, -120)])).toEqual([[50, -120], [50, -120]]);
    expect(mapBounds([])).toBeNull();
  });

  it('uses the Province of B.C. basemap, row-then-column, with its attribution and coverage', () => {
    expect(BASEMAP.url).toBe('https://maps.gov.bc.ca/arcgis/rest/services/province/web_mercator_cache/MapServer/tile/{z}/{y}/{x}');
    expect(BASEMAP.attribution).toContain('Government of British Columbia');
    expect(BASEMAP.maxNativeZoom).toBe(17);
    // Every location the registry accepts (the B.C. bounding box) lies inside the tiled extent.
    const [[south, west], [north, east]] = BASEMAP.bounds;
    expect([south <= 48.2, west <= -139.1, north >= 60, east >= -114]).toEqual([true, true, true, true]);
  });
});
