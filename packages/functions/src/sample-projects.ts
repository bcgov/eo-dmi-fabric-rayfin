import type { ProjectInput } from '@rayfin-app/shared';
import { context, create, type RegistryContext } from './registry.js';

const samples: ProjectInput[] = [
  {
    projectId: 'SAMPLE-BC-001', name: '[SAMPLE] North Thompson forest access',
    description: 'Fictional forestry access review for demonstration only. Approximate town-centre points, not actual proposed sites or permit records.',
    locations: [
      { label: 'Mock Clearwater staging point', latitude: 51.651, longitude: -120.038 },
      { label: 'Mock Barriere access point', latitude: 51.1833, longitude: -120.1333 },
    ],
  },
  {
    projectId: 'SAMPLE-BC-002', name: '[SAMPLE] Island watershed restoration',
    description: 'Fictional riparian habitat project for demonstration only. Approximate town-centre points, not actual proposed sites or permit records.',
    locations: [
      { label: 'Mock Nanaimo watershed point', latitude: 49.1659, longitude: -123.9401 },
      { label: 'Mock Duncan monitoring point', latitude: 48.7787, longitude: -123.7079 },
    ],
  },
  {
    projectId: 'SAMPLE-BC-003', name: '[SAMPLE] Interior reclamation study',
    description: 'Fictional mineral-site reclamation study for demonstration only. Approximate Kamloops point, not an actual site or permit record.',
    locations: [{ label: 'Mock Kamloops study point', latitude: 50.6745, longitude: -120.3273 }],
  },
  {
    projectId: 'SAMPLE-BC-004', name: '[SAMPLE] Northern renewable-energy review',
    description: 'Fictional renewable-energy review for demonstration only. Approximate Prince George point, not an actual site or permit record.',
    locations: [{ label: 'Mock Prince George assessment point', latitude: 53.9171, longitude: -122.7497 }],
  },
  {
    projectId: 'SAMPLE-BC-005', name: '[SAMPLE] Skeena habitat monitoring',
    description: 'Fictional aquatic-habitat monitoring project for demonstration only. Approximate community-centre points, not actual proposed sites or permit records.',
    locations: [
      { label: 'Mock Terrace monitoring point', latitude: 54.5182, longitude: -128.6032 },
      { label: 'Mock Kitimat monitoring point', latitude: 54.0524, longitude: -128.6534 },
    ],
  },
];

export async function seedSamples(ctx: RegistryContext): Promise<{ created: number; existing: number }> {
  if (!(await context(ctx)).isAdmin) throw Object.assign(new Error('Denied'), { sqlErrorNumber: 50001 });
  let created = 0;
  let existing = 0;
  for (const sample of samples) {
    try { await create(ctx, sample); created++; }
    catch (error: unknown) {
      if (error && typeof error === 'object' && 'sqlErrorNumber' in error && (error.sqlErrorNumber === 2601 || error.sqlErrorNumber === 2627)) existing++;
      else throw error;
    }
  }
  return { created, existing };
}
