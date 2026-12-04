import type { ProjectInput } from '@rayfin-app/shared';

// Mirrors BC_BOUNDS in @rayfin-app/shared; duplicated so the deployed function has no runtime import from another workspace.
export const BC_BOUNDS = { minLatitude: 48.2, maxLatitude: 60, minLongitude: -139.1, maxLongitude: -114 } as const;
// Single source for every enforced limit; scripts/generate-openapi.mjs publishes these values.
export const LIST_SCOPES = ['mine', 'all'] as const;

export const LIMITS = {
  projectId: 100, name: 200, description: 4000, locationLabel: 500, locationAddress: 300,
  minLocations: 1, maxLocations: 10, locationsJson: 4000,
  maxOffset: 1000000, maxVersion: 2147483646, pageSize: 100, maxManagers: 20, managerId: 200,
  subject: 200, adminNote: 320, maxAdministrators: 100,
} as const;

export class InputError extends Error {}
export function boundedText(value: unknown, label: string, max: number, optional = false): string {
  if (typeof value !== 'string') throw new InputError(`${label} must be text.`);
  const text = value.trim();
  if ((!optional && !text) || text.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(text)) {
    throw new InputError(`${label} must contain ${optional ? '0' : '1'}–${max} characters.`);
  }
  return text;
}
export function projectInput(input: ProjectInput): ProjectInput {
  if (!input || typeof input !== 'object') throw new InputError('Project details are required.');
  if (!Array.isArray(input.locations) || input.locations.length < LIMITS.minLocations || input.locations.length > LIMITS.maxLocations) {
    throw new InputError(`Provide between ${LIMITS.minLocations} and ${LIMITS.maxLocations} locations.`);
  }
  const clean = {
    projectId: boundedText(input.projectId, 'Project ID', LIMITS.projectId),
    name: boundedText(input.name, 'Project name', LIMITS.name),
    description: boundedText(input.description, 'Description', LIMITS.description, true),
    locations: input.locations.map((location) => {
      if (!location || typeof location !== 'object') throw new InputError('Each location needs a label, latitude, and longitude.');
      if (typeof location.latitude !== 'number' || !Number.isFinite(location.latitude)
        || location.latitude < BC_BOUNDS.minLatitude || location.latitude > BC_BOUNDS.maxLatitude) {
        throw new InputError(`Latitude must be a number from ${BC_BOUNDS.minLatitude} to ${BC_BOUNDS.maxLatitude} (British Columbia).`);
      }
      if (typeof location.longitude !== 'number' || !Number.isFinite(location.longitude)
        || location.longitude < BC_BOUNDS.minLongitude || location.longitude > BC_BOUNDS.maxLongitude) {
        throw new InputError(`Longitude must be a number from ${BC_BOUNDS.minLongitude} to ${BC_BOUNDS.maxLongitude} (British Columbia).`);
      }
      const address = location.address === undefined || location.address === null ? '' : boundedText(location.address, 'Location address', LIMITS.locationAddress, true);
      return {
        label: boundedText(location.label, 'Location label', LIMITS.locationLabel),
        ...(address ? { address } : {}),
        latitude: location.latitude,
        longitude: location.longitude,
      };
    }),
  };
  if (JSON.stringify(clean.locations).length > LIMITS.locationsJson) {
    throw new InputError(`Combined locations exceed the ${LIMITS.locationsJson.toLocaleString('en-CA')}-character storage limit. Shorten location details.`);
  }
  return clean;
}
export function uuid(value: unknown): string {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(value)) {
    throw new InputError('Invalid registry record identifier.');
  }
  return value;
}
export function version(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1 || value > LIMITS.maxVersion) {
    throw new InputError('A valid current version is required.');
  }
  return value;
}
export function pageOffset(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > LIMITS.maxOffset) {
    throw new InputError('Invalid page offset.');
  }
  return value;
}
