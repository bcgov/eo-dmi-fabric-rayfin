import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Button, Footer, Form, Header, InlineAlert, TextField, ToggleButton } from '@bcgov/design-system-react-components';
import {
  ArrowLeft, ChevronDown, ChevronRight, Clock3, FileText, FolderOpen,
  History, MapPin, Pencil, Plus, RefreshCw, Search, ShieldCheck, Trash2, Users,
} from 'lucide-react';

import { ANALYTICS_RETENTION_DAYS, type RegistryPerson } from '@rayfin-app/shared';
import { ProjectForm, type ProjectFormValues } from './components/registry/project-form';
import { registryApi } from './lib/registry-api';
import { readView, useViewInUrl, type AppView } from './lib/url-view';

// Loaded on demand: the map brings Leaflet, and only administrators open the Administration page.
const AdminPanel = lazy(() => import('./components/admin/admin-panel').then((module) => ({ default: module.AdminPanel })));
const ProjectMap = lazy(() => import('./components/registry/project-map').then((module) => ({ default: module.ProjectMap })));
/** Sample seeding is offered in development and in builds that opt in; administrators can still call the function directly. */
const SAMPLE_DATA_ENABLED = import.meta.env.DEV || import.meta.env.VITE_ENABLE_SAMPLE_DATA === 'true';

type Project = Awaited<ReturnType<typeof registryApi.list>>[number];
type RegistryContext = Awaited<ReturnType<typeof registryApi.context>>;
type Revision = Awaited<ReturnType<typeof registryApi.history>>[number];
type Scope = 'mine' | 'all';
type Tab = 'overview' | 'access' | 'history';

const revisionLabels: Record<Revision['action'], string> = {
  created: 'Project created',
  updated: 'Project updated',
  manager_granted: 'Manager added',
  manager_revoked: 'Manager removed',
};

function message(error: unknown): string {
  return error instanceof Error ? error.message : 'The request could not be completed. Try again.';
}

function isConflict(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && 'code' in error && error.code === 'conflict');
}

function Loading({ label }: { label: string }) {
  return <div role="status" className="flex items-center gap-300 p-800 text-muted-foreground"><RefreshCw className="icon-size-300 animate-spin" />{label}</div>;
}

function date(value: string): string {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? 'Date unavailable' : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(parsed);
}

/**
 * The signed-in person. Their own email is known from sign-in even before the
 * server's people directory has recorded it (on a first visit, the project list
 * can load before that record is written).
 */
const SignedInPerson = createContext<RegistryPerson | null>(null);
function emailFor(people: RegistryPerson[], id: string, self: RegistryPerson | null): string {
  return people.find((person) => person.userId === id)?.email || (self?.userId === id ? self.email : '');
}
/** A person's email when the app knows it (they have opened the app), otherwise their account ID. */
function PersonName({ people, id }: { people: RegistryPerson[]; id: string }) {
  const email = emailFor(people, id, useContext(SignedInPerson));
  return email ? <span className="break-all" title={`Account ID ${id}`}>{email}</span> : <span className="break-all font-monospace text-200">{id}</span>;
}
function usePersonLabel(): (people: RegistryPerson[], id: string) => string {
  const self = useContext(SignedInPerson);
  return (people, id) => emailFor(people, id, self) || id;
}

function initials(name: string): string {
  const parts = (name.split('@')[0] ?? '').split(/[^\p{L}]+/u).filter(Boolean);
  return ((parts[0]?.[0] ?? '?') + (parts.length > 1 ? (parts.at(-1)?.[0] ?? '') : '')).toLocaleUpperCase();
}

function App() {
  const [scope, setScope] = useState<Scope>('mine');
  const [context, setContext] = useState<RegistryContext | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  /** Offset of the next unloaded page of the `all` scope, or null when every project is loaded. */
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [view, setView] = useState<AppView>(() => readView());
  useViewInUrl(view, setView);
  const [tab, setTab] = useState<Tab>('overview');
  /** The project and version an edit started from; saving sends this version, so a newer change is never overwritten. */
  const [editBase, setEditBase] = useState<{ id: string; version: number } | null>(null);
  /** A save hit a newer version; reload the list when the user leaves the form, so the next edit starts from it. */
  const [staleAfterConflict, setStaleAfterConflict] = useState(false);
  const [pending, setPending] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const generation = useRef(0);
  const userMenu = useRef<HTMLDetailsElement>(null);
  const isAdmin = context?.isAdmin === true;

  useEffect(() => {
    function close(event: Event) {
      const menu = userMenu.current;
      if (!menu?.open) return;
      if (event instanceof KeyboardEvent) {
        if (event.key !== 'Escape') return;
        menu.open = false;
        menu.querySelector('summary')?.focus();
        return;
      }
      if (event.target instanceof Node && menu.contains(event.target)) return;
      menu.open = false;
    }
    document.addEventListener('pointerdown', close);
    document.addEventListener('focusin', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('focusin', close);
      document.removeEventListener('keydown', close);
    };
  }, []);

  useEffect(() => {
    let active = true;
    // "My projects" is bounded by the caller's own projects and loads in full; "All projects" loads a page at a time.
    const rows = scope === 'all'
      ? registryApi.listPage('all', 0).then((page) => ({ items: page.items, next: page.nextOffset }))
      : registryApi.list('mine').then((items) => ({ items, next: null }));
    Promise.all([registryApi.context(), rows])
      .then(([identity, page]) => {
        if (!active) return;
        setContext(identity);
        // The Administration page is only offered to administrators; a shared or stale link opens the list.
        if (!identity.isAdmin) setView((current) => current === 'admin' ? 'browse' : current);
        setProjects(page.items);
        setNextOffset(page.next);
        setError(null);
      })
      .catch((cause: unknown) => { if (active) setError(message(cause)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; generation.current += 1; };
  }, [scope, refresh]);

  const normalizedQuery = query.trim().toLocaleLowerCase();
  const visible = projects.filter((project) =>
    [project.name, project.projectId, project.description, ...project.locations.map((location) => `${location.label} ${location.address ?? ''} ${location.latitude} ${location.longitude}`)].some((value) => value.toLocaleLowerCase().includes(normalizedQuery)),
  );
  // A project the user chose stays chosen: when the search hides it, say so instead of silently showing another one.
  const selectionHidden = selectedId !== null && projects.some((project) => project.id === selectedId) && !visible.some((project) => project.id === selectedId);
  const selected = visible.find((project) => project.id === selectedId) ?? (selectionHidden ? null : visible[0] ?? null);
  const editing = view === 'edit' && editBase ? projects.find((project) => project.id === editBase.id) ?? null : null;
  const canEdit = Boolean(context && selected && (selected.ownerId === context.userId || selected.managers.includes(context.userId)));
  const canShare = Boolean(context && selected && selected.ownerId === context.userId);

  function changeScope(next: Scope) {
    if (pending) return;
    setScope(next);
    setNextOffset(null);
    setLoading(true);
    setView((current) => current === 'map' ? 'map' : 'browse');
    setTab('overview');
    setSelectedId(null);
    setActionError(null);
    setNotice(null);
  }

  async function loadMore() {
    if (nextOffset === null || loadingMore) return;
    const revision = generation.current;
    setLoadingMore(true);
    setActionError(null);
    try {
      const page = await registryApi.listPage(scope, nextOffset);
      if (revision !== generation.current) return;
      setProjects((rows) => [...rows, ...page.items.filter((item) => !rows.some((row) => row.id === item.id))]);
      setNextOffset(page.nextOffset);
    } catch (cause) {
      if (revision === generation.current) setActionError(message(cause));
    } finally {
      setLoadingMore(false);
    }
  }

  function startEdit() {
    if (!selected) return;
    setEditBase({ id: selected.id, version: selected.version });
    setView('edit');
    setActionError(null);
    setNotice(null);
  }

  const acceptProject = useCallback((project: Project) => {
    setProjects((rows) => [project, ...rows.filter((row) => row.id !== project.id)]);
    setSelectedId(project.id);
  }, []);

  async function save(values: ProjectFormValues) {
    const revision = generation.current;
    setPending(true);
    setActionError(null);
    try {
      const saved = view === 'edit' && editing && editBase
        ? await registryApi.update(editing.id, values, editBase.version)
        : await registryApi.create(values);
      if (revision !== generation.current) return;
      acceptProject(saved);
      setQuery('');
      setView('browse');
      setTab('overview');
      setNotice(view === 'edit' ? 'Project updated. A new revision has been recorded.' : 'Project created and saved.');
    } catch (cause) {
      if (revision !== generation.current) return;
      if (isConflict(cause)) setStaleAfterConflict(true);
      setActionError(isConflict(cause)
        ? `${message(cause)} Someone saved a newer version while you were editing. Your changes are still in this form: copy anything you need, then choose Cancel to load the latest version and Edit project to start again from it.`
        : message(cause));
    } finally {
      setPending(false);
    }
  }

  function startCreate() {
    setView('create');
    setActionError(null);
    setNotice(null);
  }

  function leaveForm() {
    setView('browse');
    setActionError(null);
    if (staleAfterConflict) {
      setStaleAfterConflict(false);
      reload();
    }
  }

  function reload() {
    setLoading(true);
    setActionError(null);
    setRefresh((value) => value + 1);
  }

  async function addSamples() {
    setPending(true);
    setActionError(null);
    try {
      const result = await registryApi.seedSamples();
      setNotice(`${result.created} sample projects added; ${result.existing} sample references already existed. Existing records were not changed.`);
      setQuery('');
      reload();
    } catch (cause) { setActionError(message(cause)); }
    finally { setPending(false); }
  }

  return (
    <div className="flex min-h-screen flex-col">
      <div className="registry-header bg-card"><Header title="Natural Resource Project Registry" titleElement="span" logoLinkElement={<a href={import.meta.env.BASE_URL} aria-label="Natural Resource Project Registry home" onClick={(event) => { if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return; event.preventDefault(); if (pending) return; leaveForm(); }} />} skipLinks={[<a key="main" href="#main">Skip to main content</a>]}>
        <div className="flex shrink-0 items-center gap-200">
          {context ? <details ref={userMenu} className="registry-user relative text-200">
            <summary aria-label={`Signed in as ${context.displayName}, ${context.isAdmin ? 'Administrator' : 'Project user'}`} className="flex cursor-pointer list-none items-center gap-200 rounded-lg px-200 py-100 hover:bg-muted">
              <span aria-hidden="true" data-initials={initials(context.displayName)} className="flex size-[32px] items-center justify-center rounded-full bg-primary text-200 font-semibold text-primary-foreground before:content-[attr(data-initials)]" />
              <span className="hidden min-w-0 flex-col text-left sm:flex">
                <span className="max-w-[300px] truncate font-semibold">{context.displayName}</span>{' '}
                <span className="text-200 text-muted-foreground">{context.isAdmin ? 'Administrator' : 'Project user'}</span>
              </span>
              <ChevronDown aria-hidden="true" className="icon-size-200 text-muted-foreground" />
            </summary>
            <div className="absolute right-0 z-20 mt-200 w-[min(90vw,360px)] rounded-lg border border-border bg-card p-400 shadow-lg">
              <p className="font-semibold">{context.displayName}</p>
              {context.email && context.email !== context.displayName ? <p className="break-all text-muted-foreground">{context.email}</p> : null}
              {context.isAdmin ? <p className="mt-200 inline-flex items-center gap-100 font-medium"><ShieldCheck aria-hidden="true" className="icon-size-200" />Administrator, can view all projects</p> : null}
              <p className="mt-400 mb-100 font-semibold">Your Microsoft account ID</p>
              <code className="select-all break-all font-monospace">{context.userId}</code>
              <p className="mt-200 text-muted-foreground">Project owners can add you by your email. If they can't find you, share this ID with them.</p>
              <p className="mt-400 border-t border-border pt-300 text-200 text-muted-foreground">Usage analytics: this app records the pages you view, how long you stay, and what you click, with your account, and keeps those records for {ANALYTICS_RETENTION_DAYS} days.</p>
            </div>
          </details> : <span className="text-200 text-muted-foreground" role="status">{error ? 'Account unavailable' : 'Loading account...'}</span>}
        </div>
      </Header></div>

      <SignedInPerson.Provider value={context?.email ? { userId: context.userId, email: context.email.toLowerCase() } : null}>
      <main id="main" tabIndex={-1} className="registry-page mx-auto w-full max-w-app flex-1 px-400 py-600 sm:py-800">
        <p className="mb-600 text-200 font-semibold text-muted-foreground">Natural resource permitting</p>
        <div className="mb-800 flex flex-wrap items-end justify-between gap-500">
          <div>
            <h1 className="font-heading text-hero-800 font-semibold leading-hero-800 tracking-tight sm:text-hero-900 sm:leading-hero-900">Project registry</h1>
            <p className="mt-300 max-w-form text-400 leading-400 text-muted-foreground">One place for your projects, their locations, and the people moving them forward.</p>
          </div>
          {view === 'browse' || view === 'map' || view === 'admin' ? <Button type="button" onPress={startCreate} isDisabled={loading || pending || Boolean(error)}><Plus className="icon-size-300" />Create a project</Button>
            : <Button type="button" variant="secondary" isDisabled={pending} onPress={leaveForm}><ArrowLeft className="icon-size-200" />Back to registry</Button>}
        </div>

        {notice ? <div className="mb-500"><InlineAlert variant="success" role="status" description={notice} isCloseable onClose={() => setNotice(null)} /></div> : null}

        {view === 'create' || (view === 'edit' && editing) ? <ProjectForm
          key={view === 'edit' && editBase ? `edit-${editBase.id}-${editBase.version}` : 'new'}
          initial={view === 'edit' && editing ? { projectId: editing.projectId, name: editing.name, description: editing.description, locations: editing.locations } : undefined}
          pending={pending} error={actionError} onSave={save} onCancel={leaveForm}
        /> : <>
          <nav aria-label="Registry pages" className="mb-500 flex flex-wrap items-center justify-between gap-300">
            <div className="flex flex-wrap gap-200"><ToggleButton isDisabled={pending} isSelected={view === 'browse'} onPress={() => setView('browse')}><FolderOpen className="icon-size-200" />Registry list</ToggleButton><ToggleButton isDisabled={pending} isSelected={view === 'map'} onPress={() => setView('map')}><MapPin className="icon-size-200" />Map</ToggleButton>{isAdmin ? <ToggleButton isDisabled={pending} isSelected={view === 'admin'} onPress={() => { setView('admin'); setActionError(null); }}><ShieldCheck className="icon-size-200" />Administration</ToggleButton> : null}</div>
            {isAdmin && view !== 'admin' && SAMPLE_DATA_ENABLED ? <Button type="button" variant="secondary" isDisabled={pending || loading || Boolean(error)} onPress={() => { void addSamples(); }}>{pending ? 'Adding samples...' : 'Add sample projects'}</Button> : null}
          </nav>
          {actionError ? <div className="mb-400"><InlineAlert variant="danger" role="alert" description={actionError} /></div> : null}
          {view === 'admin' && context && isAdmin ? <Suspense fallback={<Loading label="Loading administration..." />}><AdminPanel currentUserId={context.userId} onNotice={setNotice} /></Suspense> : <>
          {projects.some((project) => project.projectId.startsWith('SAMPLE-BC-')) ? <div className="mb-400"><InlineAlert variant="info" description="SAMPLE projects contain fictional demonstration information and approximate locations. They are not actual permit records." /></div> : null}
          <div className="mb-600 hidden gap-300 sm:grid sm:grid-cols-3">
            <RegistryNote icon={<FolderOpen className="icon-size-300" />} title="A shared point of reference" description="Keep project details together, from the first site to the latest revision." />
            <RegistryNote icon={<Users className="icon-size-300" />} title="Built for collaboration" description="Owners can invite other Microsoft users to manage a project." />
            <RegistryNote icon={<History className="icon-size-300" />} title="Every change has a story" description="Review past revisions and see who changed what, and when." />
          </div>
          <section aria-label="Registered projects" className="overflow-hidden rounded-2xl border border-border bg-card">
            <div className="registry-inputs flex flex-wrap items-end justify-between gap-400 border-b border-border bg-card p-400 sm:px-600">
              <nav aria-label="Project scope" className="flex gap-200">
                <ToggleButton isSelected={scope === 'mine'} isDisabled={pending} onPress={() => changeScope('mine')}>My projects</ToggleButton>
                {context?.isAdmin ? <ToggleButton isSelected={scope === 'all'} isDisabled={pending} onPress={() => changeScope('all')}><ShieldCheck className="icon-size-200" />All projects</ToggleButton> : null}
              </nav>
              <div className="flex w-full min-w-0 items-end gap-200 sm:w-auto">
                <div className="min-w-0 flex-1"><Form onSubmit={(event) => event.preventDefault()}><TextField label="Search projects" value={query} onChange={setQuery} iconLeft={<Search className="icon-size-200 shrink-0" aria-hidden="true" />} /></Form></div>
                <Button type="button" variant="tertiary" isIconButton aria-label="Refresh registry" isDisabled={loading || pending} onPress={reload}><RefreshCw className={`icon-size-200 ${loading ? 'animate-spin' : ''}`} /></Button>
              </div>
            </div>
            {nextOffset !== null && !loading && !error ? <div className="flex flex-wrap items-center justify-between gap-300 border-b border-border bg-secondary px-400 py-300 text-200 sm:px-600">
              <p role="status">Showing the first {projects.length.toLocaleString()} projects. Search and the map cover loaded projects only.</p>
              <Button type="button" variant="secondary" size="small" isDisabled={loadingMore || pending} onPress={() => { void loadMore(); }}>{loadingMore ? 'Loading more...' : 'Load more projects'}</Button>
            </div> : null}
            {loading ? <Loading label="Loading your registry..." />
              : error ? <div className="space-y-400 p-500 sm:p-800"><InlineAlert variant="danger" role="alert" title="The registry could not be loaded" description={error} /><Button type="button" variant="secondary" onPress={reload}>Try again</Button></div>
                : visible.length === 0 ? <div className="flex flex-col items-center px-600 py-1000 text-center">
                  <span className="mb-500 rounded-2xl bg-accent p-500 text-primary"><FolderOpen className="icon-size-700" /></span>
                  <h2 className="text-600 font-semibold leading-600">{query ? 'No matching projects' : 'Your next project starts here'}</h2>
                  <p className="my-400 max-w-form text-muted-foreground">{query ? 'Try a project name, reference ID, or location.' : 'Register a natural resource project and its locations. Projects shared with you will appear here too.'}</p>
                  {query ? <Button type="button" variant="secondary" onPress={() => setQuery('')}>Clear search</Button> : <Button type="button" onPress={startCreate}><Plus className="icon-size-200" />Register your first project</Button>}
                </div> : view === 'map' ? <Suspense fallback={<Loading label="Loading the map..." />}><ProjectMap key={scope} projects={visible} onOpen={(id) => { setSelectedId(id); setQuery(''); setTab('overview'); setView('browse'); }} /></Suspense> : <div className="grid lg:grid-cols-3">
                  <div className="border-b border-border lg:border-r lg:border-b-0">
                    <p className="px-600 py-400 text-200 text-muted-foreground">{visible.length.toLocaleString()} {visible.length === 1 ? 'project' : 'projects'}{scope === 'all' ? ' across the registry' : ' you own or manage'}</p>
                    <ul className="m-0 list-none p-none">
                      {visible.map((project) => <li key={project.id}><button type="button" disabled={pending} aria-current={selected?.id === project.id ? 'true' : undefined} onClick={() => { setSelectedId(project.id); setTab('overview'); setActionError(null); }} className={`flex w-full items-start justify-between gap-300 border-t border-border p-600 text-left transition-colors ${selected?.id === project.id ? 'bg-accent' : 'hover:bg-muted'}`}>
                        <span className="min-w-0">
                          <span className="block break-all font-monospace text-200 text-primary">{project.projectId}</span>
                          <span className="mt-200 block break-words text-400 font-semibold leading-400">{project.name}</span>
                          <span className="mt-300 flex items-center gap-200 text-200 text-muted-foreground"><MapPin className="icon-size-200 shrink-0" />{project.locations.length} {project.locations.length === 1 ? 'location' : 'locations'}<span aria-hidden="true">/</span>{project.ownerId === context?.userId ? 'Owner' : project.managers.includes(context?.userId ?? '') ? 'Manager' : 'Admin view'}</span>
                        </span>
                        <ChevronRight className="icon-size-200 mt-100 shrink-0 text-muted-foreground" />
                      </button></li>)}
                    </ul>
                  </div>
                  {selected ? <article className="min-w-0 p-500 sm:p-800 lg:col-span-2" aria-label="Selected project">
                    <div className="flex flex-col items-start justify-between gap-400 sm:flex-row">
                      <div className="min-w-0 flex-1">
                        <p className="mb-200 break-all font-monospace text-200 text-primary">{selected.projectId}</p>
                        <h2 className="break-words text-600 font-semibold leading-600">{selected.name}</h2>
                        <p className="mt-300 flex items-center gap-200 text-200 text-muted-foreground"><Clock3 className="icon-size-200" />Updated {date(selected.updatedAt)}</p>
                      </div>
                      {canEdit ? <Button type="button" variant="secondary" isDisabled={pending} onPress={startEdit}><Pencil className="icon-size-200" />Edit project</Button> : null}
                    </div>
                    <nav className="my-600 flex flex-wrap gap-200 border-b border-border pb-300" aria-label="Project sections">
                      {([['overview', 'Overview', FileText], ['access', 'People & access', Users], ['history', 'Change history', History]] as const).map(([key, label, Icon]) =>
                        <ToggleButton key={key} size="small" isDisabled={pending} isSelected={tab === key} onPress={() => { setTab(key); setActionError(null); }}><Icon className="icon-size-200" />{label}</ToggleButton>,
                      )}
                    </nav>
                    {tab === 'overview' ? <div className="space-y-600">
                      <section><h3 className="mb-300 text-200 font-semibold uppercase tracking-widest text-muted-foreground">About this project</h3><p className="whitespace-pre-wrap break-words text-400 leading-500">{selected.description}</p></section>
                      <section><h3 className="mb-300 flex items-center gap-200 text-400 font-semibold"><MapPin className="icon-size-300 text-primary" />Project locations</h3><ol className="m-0 list-none space-y-300 p-none">{selected.locations.map((location, index) => <li key={index} className="flex items-start gap-300 rounded-lg border border-border bg-secondary p-400"><span className="rounded-lg bg-accent px-200 py-100 font-monospace text-200 text-primary">{String(index + 1).padStart(2, '0')}</span><span className="min-w-0 break-words pt-100"><span className="block">{location.label}</span>{location.address && location.address !== location.label ? <span className="mt-100 block text-200 text-muted-foreground">{location.address}</span> : null}<span className="mt-100 block font-monospace text-200 text-muted-foreground">{location.latitude.toFixed(5)}, {location.longitude.toFixed(5)}</span></span></li>)}</ol></section>
                      <div className="grid gap-400 border-t border-border pt-500 text-200 sm:grid-cols-2"><div><p className="text-muted-foreground">Registered</p><p className="mt-100">{date(selected.createdAt)}</p></div><div><p className="text-muted-foreground">Current revision</p><p className="mt-100 font-monospace">v{selected.version}</p></div></div>
                    </div> : tab === 'access' ? <ProjectAccess key={selected.id} project={selected} canShare={canShare} onSaved={acceptProject} onNotice={setNotice} /> : <ProjectHistory key={`${selected.id}-${selected.version}`} projectId={selected.id} />}
                  </article> : selectionHidden ? <div className="p-500 text-muted-foreground sm:p-800 lg:col-span-2" role="status">
                    <p>The project you selected doesn't match this search.</p>
                    <p className="mt-200">Choose a project from the list, or clear the search to see it again.</p>
                  </div> : null}
                </div>}
          </section>
          </>}
        </>}
      </main>
      </SignedInPerson.Provider>
      <Footer />
    </div>
  );
}

function RegistryNote({ icon, title, description }: { icon: React.ReactNode; title: string; description: string }) {
  return <div className="flex items-start gap-300 py-300 sm:pr-600"><span className="mt-100 text-primary">{icon}</span><div><h2 className="font-semibold">{title}</h2><p className="mt-100 text-200 leading-300 text-muted-foreground">{description}</p></div></div>;
}

function ProjectAccess({ project, canShare, onSaved, onNotice }: { project: Project; canShare: boolean; onSaved: (project: Project) => void; onNotice: (notice: string) => void }) {
  const [managerId, setManagerId] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const personLabel = usePersonLabel();

  async function changeAccess(kind: 'grant' | 'revoke', userId: string) {
    setPending(true);
    setError(null);
    try {
      const saved = await registryApi[kind](project.id, userId.trim(), project.version);
      onSaved(saved);
      setManagerId('');
      setConfirmId(null);
      onNotice(kind === 'grant' ? 'Manager added. Access change recorded in project history.' : 'Manager removed. Access change recorded in project history.');
    } catch (cause) {
      setError(message(cause));
    } finally {
      setPending(false);
    }
  }

  return <div className="space-y-500">
    <div><h3 className="text-400 font-semibold">The people behind this project</h3><p className="mt-200 text-muted-foreground">Managers can view and update project details and read its history. Only the owner can change access.</p></div>
    <div className="rounded-lg border border-border p-400"><span className="mb-200 inline-block rounded-lg bg-accent px-200 py-100 text-200 font-semibold text-primary">Project owner</span><p><PersonName people={project.people} id={project.ownerId} /></p></div>
    {project.managers.length ? <ul className="m-0 list-none divide-y divide-border rounded-lg border border-border px-400">{project.managers.map((id) => <li key={id} className="flex flex-wrap items-center justify-between gap-300 py-400"><div className="min-w-0"><span className="text-200 text-muted-foreground">Manager</span><p><PersonName people={project.people} id={id} /></p></div>{canShare ? confirmId === id ? <div className="space-y-200"><p className="text-200">Remove this manager's access?</p><div className="flex flex-wrap gap-200"><Button type="button" variant="secondary" isDisabled={pending} onPress={() => setConfirmId(null)}>Keep access</Button><Button type="button" danger isDisabled={pending} onPress={() => void changeAccess('revoke', id)}>Remove manager</Button></div></div> : <Button type="button" variant="tertiary" isIconButton isDisabled={pending} aria-label={`Remove manager ${personLabel(project.people, id)}`} onPress={() => setConfirmId(id)}><Trash2 className="icon-size-200" /></Button> : null}</li>)}</ul> : <p className="rounded-lg border border-dashed border-border p-500 text-muted-foreground">No additional managers. The owner is the only project manager.</p>}
    {canShare ? <div className="registry-inputs rounded-lg border border-border bg-card p-400"><Form onSubmit={(event) => { event.preventDefault(); void changeAccess('grant', managerId); }}>
      <TextField label="Add a project manager" isRequired value={managerId} onChange={setManagerId} isDisabled={pending} description="Enter their email. It works once they have opened this app; otherwise use the account ID shown in their profile menu." />
      <div className="mt-400"><Button type="submit" isDisabled={pending}><Plus className="icon-size-200" />{pending ? 'Saving access...' : 'Add manager'}</Button></div>
    </Form></div> : null}
    {error ? <InlineAlert variant="danger" role="alert" description={error} /> : null}
  </div>;
}

function ProjectHistory({ projectId }: { projectId: string }) {
  const [revisions, setRevisions] = useState<Revision[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const personLabel = usePersonLabel();
  useEffect(() => {
    let active = true;
    registryApi.history(projectId).then((rows) => { if (active) { setRevisions(rows); setError(null); } })
      .catch((cause: unknown) => { if (active) setError(message(cause)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [projectId, refresh]);
  return <section aria-label="Project change history" className="space-y-500">
    <div><h3 className="text-400 font-semibold">A record of every revision</h3><p className="mt-200 text-muted-foreground">Project details and access changes are preserved with the person and time of the change.</p></div>
    {loading ? <p role="status">Loading project history...</p> : error ? <div className="space-y-300"><InlineAlert variant="danger" role="alert" description={error} /><Button type="button" variant="secondary" onPress={() => { setLoading(true); setRefresh((value) => value + 1); }}>Retry history</Button></div> : revisions.length === 0 ? <p className="text-muted-foreground">No revisions were returned for this project.</p> : <ol className="m-0 list-none space-y-400 p-none">{revisions.map((revision) => <li key={revision.id} className="rounded-lg border border-border p-400">
      <div className="flex flex-wrap items-center justify-between gap-200"><p className="font-semibold">{revisionLabels[revision.action]}<span className="ml-200 rounded-lg bg-accent px-200 py-100 font-monospace text-200 text-primary">v{revision.version}</span></p><time className="text-200 text-muted-foreground" dateTime={revision.at}>{date(revision.at)}</time></div>
      <p className="mt-200 text-200 text-muted-foreground">By <PersonName people={revision.snapshot.people} id={revision.actorId} /></p>
      <details className="mt-400"><summary className="cursor-pointer rounded-lg font-medium text-primary">View saved revision</summary><dl className="mt-300 space-y-300 rounded-lg bg-secondary p-400"><div><dt className="text-200 text-muted-foreground">Project</dt><dd className="m-0 break-words">{revision.snapshot.projectId} / {revision.snapshot.name}</dd></div><div><dt className="text-200 text-muted-foreground">Description</dt><dd className="m-0 whitespace-pre-wrap break-words">{revision.snapshot.description}</dd></div><div><dt className="text-200 text-muted-foreground">Locations</dt><dd className="m-0"><ul className="list-inside list-disc">{revision.snapshot.locations.map((location, index) => <li key={index} className="break-words">{location.label}{location.address && location.address !== location.label ? ` (${location.address})` : ''} / {location.latitude.toFixed(5)}, {location.longitude.toFixed(5)}</li>)}</ul></dd></div><div><dt className="text-200 text-muted-foreground">Managers at this revision</dt><dd className="m-0 break-all">{revision.snapshot.managers.length ? revision.snapshot.managers.map((manager) => personLabel(revision.snapshot.people, manager)).join(', ') : 'Owner only'}</dd></div></dl></details>
    </li>)}</ol>}
  </section>;
}

export default App;
