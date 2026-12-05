import type { ProjectLocation, RegistryProject } from '@rayfin-app/shared';

export interface MapPoint extends ProjectLocation {
  recordId: string;
  reference: string;
  name: string;
}

export type LatLng = [number, number];

/** Approximate centre of British Columbia, used when there is nothing to fit. */
export const BC_VIEW = { center: [54.5, -125.5] as LatLng, zoom: 5 };

/**
 * Province of British Columbia basemap from DataBC (Web Mercator raster cache,
 * no account or key). Native tiles stop at zoom 17; zoom 18 enlarges them.
 * The service covers B.C. and its surroundings only, so `bounds` stops Leaflet
 * requesting tiles outside it. Service metadata:
 * https://maps.gov.bc.ca/arcgis/rest/services/province/web_mercator_cache/MapServer?f=json
 */
export const BASEMAP = {
  // ArcGIS tile endpoints are row-then-column: /tile/{level}/{row}/{column}.
  url: 'https://maps.gov.bc.ca/arcgis/rest/services/province/web_mercator_cache/MapServer/tile/{z}/{y}/{x}',
  attribution: '&copy; Government of British Columbia, <a href="https://www2.gov.bc.ca/gov/content/data/about-data-management/databc">DataBC</a>',
  maxNativeZoom: 17,
  maxZoom: 18,
  /** South-west and north-east corners of the service's tiled extent. */
  bounds: [[44.64, -149.33], [63.59, -103.15]] as [LatLng, LatLng],
};

function isValidPoint(location: ProjectLocation) {
  return Number.isFinite(location.latitude) && Number.isFinite(location.longitude)
    && Math.abs(location.latitude) <= 90 && Math.abs(location.longitude) <= 180;
}

export function mapPoints(projects: RegistryProject[], focus = ''): MapPoint[] {
  return projects
    .filter((project) => !focus || project.id === focus)
    .flatMap((project) => project.locations.filter(isValidPoint).map((location) => ({
      ...location, recordId: project.id, reference: project.projectId, name: project.name,
    })));
}

/** South-west and north-east corners of every point, or null when there are none. */
export function mapBounds(points: ProjectLocation[]): [LatLng, LatLng] | null {
  if (!points.length) return null;
  const latitudes = points.map((point) => point.latitude);
  const longitudes = points.map((point) => point.longitude);
  return [[Math.min(...latitudes), Math.min(...longitudes)], [Math.max(...latitudes), Math.max(...longitudes)]];
}
