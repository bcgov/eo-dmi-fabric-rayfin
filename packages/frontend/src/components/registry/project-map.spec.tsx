import { fireEvent, render, screen } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const leaflet = vi.hoisted(() => {
  const state = {
    markers: [] as Array<{ latLng: [number, number]; options: Record<string, unknown>; popup?: () => HTMLElement; openPopup: ReturnType<typeof vi.fn> }>,
    tileUrl: '',
    tileError: null as null | ((event: { tile: HTMLImageElement; coords: object }) => void),
    map: null as null | Record<string, ReturnType<typeof vi.fn>>,
  };
  const chain = <T extends object>(value: T) => Object.assign(value, { addTo: vi.fn(() => value) });
  const api = {
    divIcon: vi.fn((options: unknown) => options),
    map: vi.fn(() => {
      state.map = {
        setView: vi.fn(), fitBounds: vi.fn(), invalidateSize: vi.fn(), remove: vi.fn(), on: vi.fn(), getZoom: vi.fn(() => 5),
      };
      return { ...state.map, scrollWheelZoom: { enable: vi.fn(), disable: vi.fn() } };
    }),
    tileLayer: vi.fn((url: string) => {
      state.tileUrl = url;
      return chain({
        on: vi.fn((_name: string, handler: NonNullable<typeof state.tileError>) => { state.tileError = handler; }),
        getTileUrl: vi.fn(() => 'https://tiles.example/5/10/4'),
      });
    }),
    control: { scale: vi.fn(() => chain({})) },
    layerGroup: vi.fn(() => chain({ clearLayers: vi.fn(() => { state.markers = []; }) })),
    marker: vi.fn((latLng: [number, number], options: Record<string, unknown>) => {
      const marker = {
        latLng, options, openPopup: vi.fn(),
        getLatLng: () => latLng,
        bindPopup: (popup: () => HTMLElement) => { marker.popup = popup; return marker; },
        addTo: () => { state.markers.push(marker); return marker; },
      } as (typeof state.markers)[number] & Record<string, unknown>;
      return marker;
    }),
  };
  return { state, api };
});

vi.mock('leaflet', () => leaflet.api);
vi.mock('leaflet/dist/leaflet.css', () => ({}));

import { ProjectMap } from './project-map';

beforeAll(() => {
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  Element.prototype.scrollIntoView = vi.fn();
});
beforeEach(() => { leaflet.state.markers = []; });

const base = { description: '', ownerId: 'owner', managers: [], people: [], version: 1, createdAt: '', updatedAt: '', updatedBy: 'owner' };
const projects = [
  { ...base, id: 'p1', projectId: 'NR-1', name: 'Creek', locations: [{ label: 'Upper creek', latitude: 49.1, longitude: -123.1 }, { label: 'Lower creek', latitude: 49.2, longitude: -123.2 }] },
  { ...base, id: 'p2', projectId: 'NR-2', name: 'Ridge', locations: [{ label: 'North ridge', latitude: 54.5, longitude: -128.6 }] },
];

describe('project map', () => {
  it('retries a failed basemap tile a bounded number of times', () => {
    vi.useFakeTimers();
    try {
      render(<ProjectMap projects={projects} onOpen={vi.fn()} />);
      const tile = document.createElement('img');
      for (let attempt = 0; attempt < 5; attempt += 1) {
        tile.removeAttribute('src');
        leaflet.state.tileError?.({ tile, coords: {} });
        vi.runAllTimers();
        expect(tile.getAttribute('src')).toBe(attempt < 3 ? 'https://tiles.example/5/10/4' : null);
      }
      expect(tile.dataset.retry).toBe('3');
    } finally {
      vi.useRealTimers();
    }
  });

  it('draws the B.C. basemap with one pin per location and fits them all', () => {
    render(<ProjectMap projects={projects} onOpen={vi.fn()} />);
    expect(leaflet.state.tileUrl).toContain('maps.gov.bc.ca');
    expect(screen.getByText(/Basemap: © Government of British Columbia, DataBC\./u)).toBeVisible();
    expect(leaflet.state.markers.map((marker) => marker.latLng)).toEqual([[49.1, -123.1], [49.2, -123.2], [54.5, -128.6]]);
    expect(leaflet.state.markers[2]?.options.title).toBe('NR-2: North ridge');
    expect(leaflet.state.map?.fitBounds).toHaveBeenLastCalledWith([[49.1, -128.6], [54.5, -123.1]], expect.objectContaining({ maxZoom: 12 }));
    expect(screen.getByText('3 mapped points. Select a pin to see its project, or choose a location from the list.')).toBeVisible();
    expect(screen.getByRole('list', { name: 'Mapped locations' }).querySelectorAll('li')).toHaveLength(3);
    expect(screen.getByText('54.50000, -128.60000')).toBeVisible();
  });

  it('shows project details in a pin popup that opens the project', () => {
    const onOpen = vi.fn();
    render(<ProjectMap projects={projects} onOpen={onOpen} />);
    const popup = leaflet.state.markers[2]!.popup!();
    expect(popup.textContent).toContain('NR-2');
    expect(popup.textContent).toContain('Ridge');
    expect(popup.textContent).toContain('North ridge');
    expect(popup.textContent).toContain('54.50000, -128.60000');
    popup.querySelector('button')!.click();
    expect(onOpen).toHaveBeenCalledWith('p2');
  });

  it('renders popup text safely rather than as HTML', () => {
    const hostile = [{ ...projects[0]!, name: '<img src=x onerror=alert(1)>', locations: [projects[0]!.locations[0]!] }];
    render(<ProjectMap projects={hostile} onOpen={vi.fn()} />);
    const popup = leaflet.state.markers[0]!.popup!();
    expect(popup.querySelector('img')).toBeNull();
    expect(popup.textContent).toContain('<img src=x onerror=alert(1)>');
  });

  it('opens a project from the list and can centre a location on the map', () => {
    const onOpen = vi.fn();
    render(<ProjectMap projects={projects} onOpen={onOpen} />);
    fireEvent.click(screen.getByRole('button', { name: /^NR-2/ }));
    expect(onOpen).toHaveBeenLastCalledWith('p2');
    fireEvent.click(screen.getByRole('button', { name: 'Show North ridge on the map' }));
    expect(leaflet.state.map?.setView).toHaveBeenLastCalledWith([54.5, -128.6], 11);
    expect(leaflet.state.markers[2]?.openPopup).toHaveBeenCalled();
  });

  it('zooms to a single pin and fits everything again on Fit all', () => {
    render(<ProjectMap projects={[projects[1]!]} onOpen={vi.fn()} />);
    expect(leaflet.state.map?.setView).toHaveBeenLastCalledWith([54.5, -128.6], 11);
    fireEvent.click(screen.getByRole('button', { name: 'Fit all' }));
    expect(leaflet.state.map?.setView).toHaveBeenLastCalledWith([54.5, -128.6], 11);
  });

  it('centres on British Columbia and explains when there are no locations', () => {
    render(<ProjectMap projects={[]} onOpen={vi.fn()} />);
    expect(leaflet.state.markers).toHaveLength(0);
    expect(leaflet.state.map?.setView).toHaveBeenLastCalledWith([54.5, -125.5], 5);
    expect(screen.getByText(/No locations match this project/)).toBeVisible();
  });
});
