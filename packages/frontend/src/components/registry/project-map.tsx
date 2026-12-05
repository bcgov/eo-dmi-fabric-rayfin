import { useEffect, useMemo, useRef, useState } from 'react';
import * as L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { RegistryProject } from '@rayfin-app/shared';
import { Crosshair, MapPin, RotateCcw } from 'lucide-react';
import { Button, Form, Select } from '@bcgov/design-system-react-components';
import { BASEMAP, BC_VIEW, mapBounds, mapPoints, type MapPoint } from '../../queries/project-map';

const TILE_RETRIES = 3;

const pinIcon = L.divIcon({
  className: 'registry-pin',
  html: '<svg viewBox="0 0 28 40" width="28" height="40" aria-hidden="true"><path d="M14 1C6.8 1 1 6.7 1 13.8 1 23.4 14 39 14 39s13-15.6 13-25.2C27 6.7 21.2 1 14 1Z" fill="#013366" stroke="#fff" stroke-width="2"/><circle cx="14" cy="14" r="5.5" fill="#FCBA19"/></svg>',
  iconSize: [28, 40],
  iconAnchor: [14, 39],
  popupAnchor: [0, -34],
});

function fitPoints(map: L.Map, points: MapPoint[]) {
  const bounds = mapBounds(points);
  if (!bounds) map.setView(BC_VIEW.center, BC_VIEW.zoom);
  else if (points.length === 1) map.setView(bounds[0], 11);
  else map.fitBounds(bounds, { padding: [48, 48], maxZoom: 12 });
}

function popupContent(point: MapPoint, open: () => void) {
  const root = document.createElement('div');
  root.className = 'registry-popup';
  const line = (text: string, className: string) => {
    const element = document.createElement('p');
    element.className = className;
    element.textContent = text;
    root.append(element);
  };
  line(point.reference, 'registry-popup__ref');
  line(point.name, 'registry-popup__name');
  line(point.label, 'registry-popup__label');
  if (point.address && point.address !== point.label) line(point.address, 'registry-popup__coords');
  line(`${point.latitude.toFixed(5)}, ${point.longitude.toFixed(5)}`, 'registry-popup__coords');
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'registry-popup__open';
  button.textContent = 'Open project';
  button.addEventListener('click', open);
  root.append(button);
  return root;
}

export function ProjectMap({ projects, onOpen }: { projects: RegistryProject[]; onOpen: (id: string) => void }) {
  const [chosenFocus, setFocus] = useState('');
  // A focused project that is no longer listed (for example, hidden by a search) falls back to every project.
  const focus = projects.some((project) => project.id === chosenFocus) ? chosenFocus : '';
  const points = useMemo(() => mapPoints(projects, focus), [projects, focus]);
  const element = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const pins = useRef<L.LayerGroup | null>(null);
  const markers = useRef<L.Marker[]>([]);
  const open = useRef(onOpen);
  useEffect(() => { open.current = onOpen; }, [onOpen]);

  useEffect(() => {
    if (!element.current) return;
    const instance = L.map(element.current, { center: BC_VIEW.center, zoom: BC_VIEW.zoom, scrollWheelZoom: false });
    const tiles = L.tileLayer(BASEMAP.url, { attribution: BASEMAP.attribution, maxNativeZoom: BASEMAP.maxNativeZoom, maxZoom: BASEMAP.maxZoom, bounds: BASEMAP.bounds });
    // Leaflet leaves a failed tile grey forever; retry transient network failures a few times.
    tiles.on('tileerror', (event: L.TileErrorEvent) => {
      const attempt = Number(event.tile.dataset.retry ?? 0);
      if (attempt >= TILE_RETRIES) return;
      event.tile.dataset.retry = String(attempt + 1);
      window.setTimeout(() => { event.tile.src = tiles.getTileUrl(event.coords); }, 500 * 2 ** attempt);
    });
    tiles.addTo(instance);
    L.control.scale({ imperial: false }).addTo(instance);
    instance.on('focus', () => instance.scrollWheelZoom.enable());
    instance.on('blur', () => instance.scrollWheelZoom.disable());
    pins.current = L.layerGroup().addTo(instance);
    map.current = instance;
    const observer = new ResizeObserver(() => instance.invalidateSize());
    observer.observe(element.current);
    return () => { observer.disconnect(); instance.remove(); map.current = null; pins.current = null; };
  }, []);

  useEffect(() => {
    const instance = map.current;
    const group = pins.current;
    if (!instance || !group) return;
    group.clearLayers();
    markers.current = points.map((point) => L.marker([point.latitude, point.longitude], {
      icon: pinIcon, title: `${point.reference}: ${point.label}`, alt: `${point.reference}: ${point.label}`, riseOnHover: true,
    }).bindPopup(() => popupContent(point, () => open.current(point.recordId))).addTo(group));
    fitPoints(instance, points);
  }, [points]);

  function showOnMap(index: number) {
    const marker = markers.current[index];
    const instance = map.current;
    if (!marker || !instance) return;
    instance.setView(marker.getLatLng(), Math.max(instance.getZoom(), 11));
    marker.openPopup();
    element.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  function fitAll() {
    setFocus('');
    if (map.current) fitPoints(map.current, mapPoints(projects));
  }

  return <section aria-label="Project location map" className="space-y-400 p-400 sm:p-600">
    <header className="flex flex-wrap items-end justify-between gap-400">
      <div><h2 className="text-500 font-semibold">Projects on the land</h2><p className="mt-100 text-muted-foreground">{points.length} mapped points. Select a pin to see its project, or choose a location from the list.</p></div>
      <div className="registry-inputs w-full min-w-0 rounded-lg bg-card p-300 sm:w-auto"><Form><Select label="Focus project" selectedKey={focus || 'all'} onSelectionChange={(key) => setFocus(key === 'all' ? '' : String(key))} items={[{ id: 'all', label: 'All visible projects' }, ...projects.map((project) => ({ id: project.id, label: `${project.projectId} / ${project.name}` }))]} /></Form></div>
    </header>
    <div className="grid gap-500 lg:grid-cols-3">
      <div className="min-w-0 lg:col-span-2">
        <div className="mb-300 flex flex-wrap items-center justify-between gap-200">
          <span className="text-200 text-muted-foreground">Drag to pan. Use the + and - controls, or click the map then scroll, to zoom.</span>
          <Button type="button" variant="secondary" onPress={fitAll}><RotateCcw className="icon-size-200" />Fit all</Button>
        </div>
        <div className="relative isolate">
          <div ref={element} data-testid="project-map" className="registry-map h-map overflow-hidden rounded-lg border border-border" role="region" aria-label="Geographic map with project pins" />
          {points.length ? null : <p className="absolute inset-x-400 top-400 z-[1000] rounded-lg border border-border bg-card p-400 shadow-sm">No locations match this project. Choose All visible projects.</p>}
        </div>
        <p className="mt-200 text-200 text-muted-foreground">Basemap: © Government of British Columbia, DataBC. Pins show the WGS84 coordinates stored with each project; they are not survey or legal boundaries.</p>
      </div>
      <aside className="min-w-0">
        <h3 className="mb-300 flex h-900 items-center font-semibold">Mapped locations</h3>
        <ol aria-label="Mapped locations" className="m-0 list-none space-y-200 p-none lg:max-h-map lg:overflow-y-auto">
        {points.map((point, index) => <li key={`${point.recordId}-${index}`} className="flex items-stretch gap-200 rounded-lg border border-border">
          <button type="button" className="min-w-0 flex-1 rounded-lg p-400 text-left hover:bg-accent" onClick={() => onOpen(point.recordId)}>
            <span className="flex items-start gap-200"><MapPin className="icon-size-300 shrink-0 text-primary" /><span className="min-w-0 break-words"><span className="block break-all font-monospace text-200 text-primary">{point.reference}</span><span className="mt-100 block font-semibold">{point.label}</span><span className="mt-200 block font-monospace text-200 text-muted-foreground">{point.latitude.toFixed(5)}, {point.longitude.toFixed(5)}</span></span></span>
          </button>
          <button type="button" className="shrink-0 rounded-lg px-300 text-primary hover:bg-accent" aria-label={`Show ${point.label} on the map`} title="Show on map" onClick={() => showOnMap(index)}><Crosshair className="icon-size-300" /></button>
        </li>)}
        </ol>
      </aside>
    </div>
  </section>;
}
