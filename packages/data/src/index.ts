import { RegistryProject } from './RegistryProject.js';
import { RegistryRevision } from './RegistryRevision.js';
import { RegistryAdministrator } from './RegistryAdministrator.js';
import { RegistryAdministratorChange } from './RegistryAdministratorChange.js';
import { RegistryRateEvent } from './RegistryRateEvent.js';
import { RegistryUser } from './RegistryUser.js';
import { WebAnalyticsEvent } from './WebAnalyticsEvent.js';
import { WebAnalyticsDeletion } from './WebAnalyticsDeletion.js';
export type { UniversalAppSchema } from '@rayfin-app/shared';
export {
  RegistryProject, RegistryRevision, RegistryAdministrator, RegistryAdministratorChange, RegistryRateEvent, RegistryUser, WebAnalyticsEvent, WebAnalyticsDeletion,
};
export const schema = [
  RegistryProject, RegistryRevision, RegistryAdministrator, RegistryAdministratorChange, RegistryRateEvent, RegistryUser, WebAnalyticsEvent, WebAnalyticsDeletion,
];
