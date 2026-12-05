/**
 * In-memory stand-in for the Rayfin function backend, used only by the browser
 * tests. It answers `POST {api}/functions/{name}/invoke` with the same result
 * envelope and the same authorization rules as packages/functions:
 * owners and delegated managers edit, only owners delegate, administrators read
 * everything, versions guard concurrent writes, and every change adds a revision.
 *
 * It is deliberately small. The SQL, transactions and validation limits are
 * covered by the functions' own unit tests; these tests prove the web app drives
 * the API correctly end to end.
 */
import { randomUUID } from 'node:crypto';

export interface E2eUser { id: string; email: string; name: string }
type Code = 'validation' | 'forbidden' | 'not_found' | 'conflict' | 'duplicate' | 'unavailable' | 'rate_limited';
type Result = { ok: true; value: unknown } | { ok: false; code: Code; message: string };
export interface Location { label: string; address?: string; latitude: number; longitude: number }
export interface Project {
  id: string; projectId: string; name: string; description: string; locations: Location[];
  ownerId: string; managers: string[]; version: number; createdAt: string; updatedAt: string; updatedBy: string;
}
interface Person { userId: string; email: string }
interface Revision { id: string; projectId: string; version: number; action: string; actorId: string; at: string; snapshot: Project }
interface ProjectInput { projectId: string; name: string; description: string; locations: Location[] }

const BC = { minLatitude: 48.2, maxLatitude: 60, minLongitude: -139.1, maxLongitude: -114 };
const PAGE = 100;

class Failure extends Error {
  constructor(readonly code: Code, message: string) { super(message); }
}
const denied = () => new Failure('forbidden', 'Project not available or permission denied.');

export class MockBackend {
  readonly projects = new Map<string, Project>();
  readonly revisions: Revision[] = [];
  readonly administrators = new Map<string, { subject: string; note: string; addedBy: string; addedAt: string }>();
  /** People directory: account ID to email, recorded when someone opens the app (`registryContext`). */
  readonly directory = new Map<string, string>();
  readonly administratorChanges: { subject: string; action: string; actorId: string }[] = [];
  readonly analytics: { ownerId: string; receivedAt: string; eventType: string }[] = [];
  readonly calls: { user: string; name: string; input: Record<string, unknown> }[] = [];
  /** Results to return instead of running a function, for failure-path tests. */
  readonly overrides = new Map<string, Result>();
  private clock = Date.parse('2026-12-01T16:00:00.000Z');

  constructor(readonly configuredAdminEmails: readonly string[] = ['admin@gov.bc.ca']) {}

  /** Strictly increasing timestamps keep "newest first" ordering deterministic. */
  now(): string {
    this.clock += 60_000;
    return new Date(this.clock).toISOString();
  }

  isAdmin(user: E2eUser): boolean {
    return this.configuredAdminEmails.includes(user.email.toLowerCase()) || this.administrators.has(user.id);
  }

  /** Adds a project directly, as if its owner had created it earlier. */
  seed(owner: E2eUser, input: ProjectInput, managers: string[] = []): Project {
    const project = this.projects.get(this.create(owner, input).id)!;
    project.managers = [...managers];
    return project;
  }

  invoke(user: E2eUser, name: string, input: Record<string, unknown>): Result {
    this.calls.push({ user: user.id, name, input });
    const override = this.overrides.get(name);
    if (override) {
      this.overrides.delete(name);
      return override;
    }
    try {
      return { ok: true, value: this.run(user, name, input) };
    } catch (error) {
      if (error instanceof Failure) return { ok: false, code: error.code, message: error.message };
      throw error;
    }
  }

  private run(user: E2eUser, name: string, input: Record<string, unknown>): unknown {
    switch (name) {
      case 'registryContext':
        if (user.email) this.directory.set(user.id, user.email.trim().toLowerCase());
        return { userId: user.id, displayName: user.email, email: user.email, isAdmin: this.isAdmin(user) };
      case 'registryList': return this.list(user, String(input.scope), Number(input.offset));
      case 'registryCreate': return this.create(user, input.input as ProjectInput);
      case 'registryUpdate': return this.mutate(user, String(input.id), Number(input.expectedVersion), 'updated', input.input as ProjectInput);
      case 'registryGrant': return this.mutate(user, String(input.id), Number(input.expectedVersion), 'manager_granted', undefined, String(input.managerId));
      case 'registryRevoke': return this.mutate(user, String(input.id), Number(input.expectedVersion), 'manager_revoked', undefined, String(input.managerId));
      case 'registryHistory': return this.history(user, String(input.id), Number(input.offset));
      case 'registrySeedSamples': return this.seedSamples(user);
      case 'analyticsRecord': {
        const events = input.events as { eventType: string }[];
        for (const event of events) this.analytics.push({ ownerId: user.id, receivedAt: this.now(), eventType: event.eventType });
        return { accepted: events.length };
      }
      case 'registryAdmins': return this.registryAdmins(user);
      case 'registryAdminGrant': this.requireAdmin(user); return this.registryAdminGrant(user, this.resolve(String(input.subject ?? '')), String(input.note ?? '').trim());
      case 'registryAdminRevoke': this.requireAdmin(user); return this.registryAdminRevoke(user, this.resolve(String(input.subject ?? '')));
      case 'analyticsPurgeExpired': {
        this.requireAdmin(user);
        const cutoff = new Date(this.clock - 180 * 86_400_000).toISOString();
        const before = this.analytics.length;
        this.removeAnalytics((row) => row.receivedAt < cutoff);
        return { deleted: before - this.analytics.length, more: false, cutoff, retentionDays: 180 };
      }
      case 'analyticsDeleteUser': {
        this.requireAdmin(user);
        const before = this.analytics.length;
        const subject = this.resolve(String(input.subject));
        this.removeAnalytics((row) => row.ownerId === subject);
        return { deleted: before - this.analytics.length, more: false };
      }
      default: throw new Failure('not_found', `Unknown function ${name}.`);
    }
  }

  private removeAnalytics(match: (row: MockBackend['analytics'][number]) => boolean) {
    const kept = this.analytics.filter((row) => !match(row));
    this.analytics.splice(0, this.analytics.length, ...kept);
  }

  /** Account ID for an account ID or an email recorded in the directory, as the functions resolve it. */
  private resolve(value: string): string {
    const given = value.trim();
    if (!given.includes('@')) return given;
    const email = given.toLowerCase();
    const matches = [...this.directory].filter(([, known]) => known === email).map(([subject]) => subject);
    if (matches.length === 0) throw new Failure('validation', `No one with the email ${email} has opened this app yet. Ask them to open it once, then try again, or enter their account ID.`);
    if (matches.length > 1) throw new Failure('validation', `More than one account uses the email ${email}. Enter the person's account ID instead.`);
    return matches[0];
  }

  private people(project: Project, actorId: string): Person[] {
    const ids = new Set([project.ownerId, actorId, ...project.managers]);
    return [...ids].flatMap((userId) => this.directory.has(userId) ? [{ userId, email: this.directory.get(userId)! }] : []);
  }

  /** A project as the functions return it, with emails for its people. */
  private view(project: Project) {
    return { ...structuredClone(project), people: this.people(project, project.updatedBy) };
  }

  private requireAdmin(user: E2eUser) {
    if (!this.isAdmin(user)) throw denied();
  }

  private canManage(user: E2eUser, project: Project) {
    return project.ownerId === user.id || project.managers.includes(user.id);
  }

  private list(user: E2eUser, scope: string, offset: number) {
    if (scope !== 'mine' && scope !== 'all') throw new Failure('validation', 'Invalid registry scope.');
    if (scope === 'all') this.requireAdmin(user);
    const rows = [...this.projects.values()]
      .filter((project) => scope === 'all' || this.canManage(user, project))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const page = rows.slice(offset, offset + PAGE);
    return { items: page.map((project) => this.view(project)), nextOffset: rows.length > offset + PAGE ? offset + PAGE : null };
  }

  private validate(input: ProjectInput): ProjectInput {
    const text = (value: unknown, label: string, max: number, optional = false) => {
      const trimmed = typeof value === 'string' ? value.trim() : '';
      if ((!optional && !trimmed) || trimmed.length > max) throw new Failure('validation', `${label} must contain ${optional ? '0' : '1'}–${max} characters.`);
      return trimmed;
    };
    if (!Array.isArray(input?.locations) || input.locations.length < 1 || input.locations.length > 10) {
      throw new Failure('validation', 'Provide between 1 and 10 locations.');
    }
    return {
      projectId: text(input.projectId, 'Project ID', 100),
      name: text(input.name, 'Project name', 200),
      description: text(input.description, 'Description', 4000, true),
      locations: input.locations.map((location) => {
        if (!(location.latitude >= BC.minLatitude && location.latitude <= BC.maxLatitude)) throw new Failure('validation', 'Latitude must be in British Columbia.');
        if (!(location.longitude >= BC.minLongitude && location.longitude <= BC.maxLongitude)) throw new Failure('validation', 'Longitude must be in British Columbia.');
        const address = location.address ? text(location.address, 'Location address', 300, true) : '';
        return { label: text(location.label, 'Location label', 500), ...(address ? { address } : {}), latitude: location.latitude, longitude: location.longitude };
      }),
    };
  }

  private record(project: Project, action: string, actorId: string, at: string) {
    this.revisions.push({ id: randomUUID(), projectId: project.id, version: project.version, action, actorId, at, snapshot: structuredClone(project) });
  }

  private create(user: E2eUser, input: ProjectInput): Project {
    const clean = this.validate(input);
    if ([...this.projects.values()].some((project) => project.projectId === clean.projectId)) {
      throw new Failure('duplicate', 'That project ID is already registered.');
    }
    const now = this.now();
    const project: Project = { id: randomUUID(), ...clean, ownerId: user.id, managers: [], version: 1, createdAt: now, updatedAt: now, updatedBy: user.id };
    this.projects.set(project.id, project);
    this.record(project, 'created', user.id, now);
    return this.view(project);
  }

  private mutate(user: E2eUser, id: string, expectedVersion: number, action: string, input?: ProjectInput, managerId?: string): Project {
    const project = this.projects.get(id);
    if (!project || !(this.canManage(user, project) || this.isAdmin(user))) throw denied();
    if (project.version !== expectedVersion) throw new Failure('conflict', 'This project changed. Reload before saving.');
    if (action === 'updated') {
      if (!this.canManage(user, project)) throw denied();
      Object.assign(project, this.validate(input as ProjectInput));
    } else {
      if (project.ownerId !== user.id) throw denied();
      if (!(managerId ?? '').trim()) throw new Failure('validation', 'Manager email or account ID must contain 1–200 characters.');
      const target = this.resolve(managerId ?? '');
      if (target === project.ownerId) throw new Failure('validation', 'The owner already manages this project.');
      if (action === 'manager_granted' && project.managers.includes(target)) throw new Failure('validation', 'That user already manages this project.');
      if (action === 'manager_revoked' && !project.managers.includes(target)) throw new Failure('validation', 'That user is not a manager of this project.');
      project.managers = action === 'manager_granted' ? [...new Set([...project.managers, target])] : project.managers.filter((m) => m !== target);
    }
    const now = this.now();
    project.version += 1;
    project.updatedAt = now;
    project.updatedBy = user.id;
    this.record(project, action, user.id, now);
    return this.view(project);
  }

  private history(user: E2eUser, id: string, offset: number) {
    const project = this.projects.get(id);
    if (!project || !(this.canManage(user, project) || this.isAdmin(user))) throw denied();
    const rows = this.revisions.filter((revision) => revision.projectId === id).sort((a, b) => b.version - a.version);
    const items = rows.slice(offset, offset + PAGE).map((revision) => {
      const people = this.people(revision.snapshot, revision.actorId);
      return { ...structuredClone(revision), actorEmail: this.directory.get(revision.actorId) ?? '', snapshot: { ...structuredClone(revision.snapshot), people } };
    });
    return { items, nextOffset: rows.length > offset + PAGE ? offset + PAGE : null };
  }

  private seedSamples(user: E2eUser) {
    this.requireAdmin(user);
    let created = 0;
    let existing = 0;
    const samples: ProjectInput[] = [
      { projectId: 'SAMPLE-BC-001', name: '[SAMPLE] North Thompson forest access', description: 'Fictional forestry access review for demonstration only.', locations: [{ label: 'Mock Clearwater staging point', latitude: 51.651, longitude: -120.038 }] },
      { projectId: 'SAMPLE-BC-003', name: '[SAMPLE] Interior reclamation study', description: 'Fictional mineral-site reclamation study for demonstration only.', locations: [{ label: 'Mock Kamloops study point', latitude: 50.6745, longitude: -120.3273 }] },
    ];
    for (const sample of samples) {
      try { this.create(user, sample); created++; } catch (error) { if (error instanceof Failure && error.code === 'duplicate') existing++; else throw error; }
    }
    return { created, existing };
  }

  private registryAdmins(user: E2eUser) {
    this.requireAdmin(user);
    return {
      administrators: [...this.administrators.values()].sort((a, b) => b.addedAt.localeCompare(a.addedAt))
        .map((entry) => ({ ...entry, email: this.directory.get(entry.subject) ?? '', addedByEmail: this.directory.get(entry.addedBy) ?? '' })),
      configured: [...this.configuredAdminEmails],
    };
  }

  private registryAdminGrant(user: E2eUser, subject: string, note: string) {
    this.requireAdmin(user);
    if (!subject) throw new Failure('validation', 'Administrator email or user ID must contain 1–200 characters.');
    if (this.administrators.has(subject)) throw new Failure('duplicate', 'That user is already an administrator.');
    this.administrators.set(subject, { subject, note, addedBy: user.id, addedAt: this.now() });
    this.administratorChanges.push({ subject, action: 'granted', actorId: user.id });
    return this.registryAdmins(user);
  }

  private registryAdminRevoke(user: E2eUser, subject: string) {
    this.requireAdmin(user);
    if (subject === user.id) throw new Failure('validation', 'You cannot remove your own administrator access. Ask another administrator.');
    if (!this.administrators.delete(subject)) throw new Failure('not_found', 'That user is not an administrator granted in the app.');
    this.administratorChanges.push({ subject, action: 'revoked', actorId: user.id });
    return this.registryAdmins(user);
  }
}
