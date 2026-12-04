import { useEffect } from 'react';

/**
 * The registry's top-level views, mirrored into `?view=` so each switch is a
 * history navigation. That lets the OpenTelemetry page-view instrumentation
 * record it as a page view (with time on page) without any manual tracking,
 * and gives users working back/forward buttons and shareable links.
 */
export const APP_VIEWS = ['browse', 'map', 'create', 'edit', 'admin'] as const;
export type AppView = (typeof APP_VIEWS)[number];
const PARAM = 'view';

/**
 * `edit` needs an in-memory selection, so a reloaded or shared edit URL opens the list.
 * `admin` is only a navigation hint; the app shows it to administrators and the server checks every call.
 */
export function readView(search: string = window.location.search): AppView {
  const value = new URLSearchParams(search).get(PARAM);
  return value === 'map' || value === 'create' || value === 'admin' ? value : 'browse';
}

export function viewUrl(view: AppView, location: Pick<Location, 'pathname' | 'search'> = window.location): string {
  const params = new URLSearchParams(location.search);
  if (view === 'browse') params.delete(PARAM);
  else params.set(PARAM, view);
  const search = params.toString();
  return `${location.pathname}${search ? `?${search}` : ''}`;
}

/** Route pattern for page-view names, e.g. `/map`; never contains record identifiers. */
export function viewRoute(search: string = window.location.search): string {
  const value = new URLSearchParams(search).get(PARAM);
  return `/${value && (APP_VIEWS as readonly string[]).includes(value) ? value : 'browse'}`;
}

export function useViewInUrl(view: AppView, setView: (view: AppView) => void): void {
  useEffect(() => {
    const target = viewUrl(view);
    if (target !== `${window.location.pathname}${window.location.search}`) window.history.pushState(window.history.state, '', target);
  }, [view]);
  useEffect(() => {
    const onPopState = () => setView(readView());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [setView]);
}
