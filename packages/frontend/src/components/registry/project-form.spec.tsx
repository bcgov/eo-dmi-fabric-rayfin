import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ProjectForm } from './project-form';

describe('project registration', () => {
  it('submits every location and trims input without losing the project reference', () => {
    const save = vi.fn(async () => {});
    render(<ProjectForm pending={false} error={null} onSave={save} onCancel={vi.fn()} />);
    fireEvent.change(screen.getByLabelText(/Project ID/), { target: { value: ' NR-042 ' } });
    fireEvent.change(screen.getByLabelText(/Project name/), { target: { value: ' Watershed restoration ' } });
    fireEvent.change(screen.getByLabelText(/Project description/), { target: { value: ' Restore a riparian habitat. ' } });
    fireEvent.change(screen.getByLabelText(/Location 1/), { target: { value: ' Upper watershed ' } });
    fireEvent.change(screen.getByLabelText(/Latitude 1/), { target: { value: '49.2' } });
    fireEvent.change(screen.getByLabelText(/Longitude 1/), { target: { value: '-123.1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add another location' }));
    fireEvent.change(screen.getByLabelText(/Location 2/), { target: { value: ' Downstream site ' } });
    fireEvent.change(screen.getByLabelText(/Latitude 2/), { target: { value: '60' } });
    fireEvent.change(screen.getByLabelText(/Longitude 2/), { target: { value: '-114' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }));
    expect(save).toHaveBeenCalledWith({
      projectId: 'NR-042',
      name: 'Watershed restoration',
      description: 'Restore a riparian habitat.',
      locations: [{ label: 'Upper watershed', latitude: 49.2, longitude: -123.1 }, { label: 'Downstream site', latitude: 60, longitude: -114 }],
    });
  });

  it('keeps entered data after a failed save and prevents duplicate submissions while pending', () => {
    const save = vi.fn(async () => {});
    const initial = { projectId: 'NR-042', name: 'Watershed', description: 'Restoration', locations: [{ label: 'Site A', latitude: 49, longitude: -123 }, { label: 'Site B', latitude: 50, longitude: -124 }] };
    const { rerender } = render(<ProjectForm initial={initial} pending={false} error={null} onSave={save} onCancel={vi.fn()} />);
    fireEvent.change(screen.getByLabelText(/Project name/), { target: { value: 'Updated watershed' } });
    rerender(<ProjectForm initial={initial} pending={false} error="Another manager changed this project. Reload before saving." onSave={save} onCancel={vi.fn()} />);
    expect(screen.getByLabelText(/Project name/)).toHaveValue('Updated watershed');
    expect(screen.getByRole('alert')).toHaveTextContent('Another manager changed');
    rerender(<ProjectForm initial={initial} pending error={null} onSave={save} onCancel={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Saving project...' })).toBeDisabled();
    expect(screen.getByLabelText(/Project name/)).toBeDisabled();
  });

  it('requires a meaningful value for every location and preserves at least one', () => {
    const save = vi.fn(async () => {});
    render(<ProjectForm initial={{ projectId: 'NR-042', name: 'Watershed', description: 'Restoration', locations: [{ label: '   ', latitude: 49, longitude: -123 }] }} pending={false} error={null} onSave={save} onCancel={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Remove location 1' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('every location');
  });

  it('rejects locations whose combined stored size exceeds the database limit', () => {
    const save = vi.fn(async () => {});
    render(<ProjectForm initial={{ projectId: 'NR-042', name: 'Watershed', description: 'Restoration', locations: Array.from({ length: 8 }, () => ({ label: 'x'.repeat(500), latitude: 49, longitude: -123 })) }} pending={false} error={null} onSave={save} onCancel={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('4,000 stored characters');
  });

  it('does not coerce missing coordinates to a zero point or accept points outside British Columbia', () => {
    const save = vi.fn(async () => {});
    render(<ProjectForm initial={{ projectId: 'NR-042', name: 'Watershed', description: 'Restoration', locations: [{ label: 'Site', latitude: 49, longitude: -123 }] }} pending={false} error={null} onSave={save} onCancel={vi.fn()} />);
    const form = screen.getByRole('button', { name: 'Save changes' }).closest('form')!;
    fireEvent.change(screen.getByLabelText(/Latitude 1/), { target: { value: '' } });
    fireEvent.submit(form);
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('must be in British Columbia');
    for (const [latitude, longitude] of [['47.6', '-122.3'], ['61', '-130'], ['53.5', '-113.5'], ['49', '123']]) {
      fireEvent.change(screen.getByLabelText(/Latitude 1/), { target: { value: latitude } });
      fireEvent.change(screen.getByLabelText(/Longitude 1/), { target: { value: longitude } });
      fireEvent.submit(form);
    }
    expect(save).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/Latitude 1/), { target: { value: '48.2' } });
    fireEvent.change(screen.getByLabelText(/Longitude 1/), { target: { value: '-139.1' } });
    fireEvent.submit(form);
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ locations: [{ label: 'Site', latitude: 48.2, longitude: -139.1 }] }));
  });

  describe('BC Address Geocoder lookup', () => {
    afterEach(() => vi.unstubAllGlobals());
    function geocoder(properties: Record<string, unknown>, coordinates = [-123.367, 48.4194]) {
      const fetchMock = vi.fn(async (url: URL | string) => { void url; return { ok: true, json: async () => ({ features: [{ geometry: { coordinates }, properties }] }) }; });
      vi.stubGlobal('fetch', fetchMock);
      return fetchMock;
    }
    function fillProject() {
      fireEvent.change(screen.getByLabelText(/Project ID/), { target: { value: 'NR-1' } });
      fireEvent.change(screen.getByLabelText(/Project name/), { target: { value: 'Parliament' } });
      fireEvent.change(screen.getByLabelText(/Project description/), { target: { value: 'Office' } });
    }

    it('fills coordinates and the canonical address from a clean match and saves the address', async () => {
      const fetchMock = geocoder({ fullAddress: '525 Superior St, Victoria, BC', score: 100, matchPrecision: 'CIVIC_NUMBER' }, [-123.3670219, 48.4194011]);
      const save = vi.fn(async () => {});
      render(<ProjectForm pending={false} error={null} onSave={save} onCancel={vi.fn()} />);
      fillProject();
      fireEvent.change(screen.getByLabelText(/Address 1/), { target: { value: '525 superior street victoria' } });
      fireEvent.click(screen.getByRole('button', { name: 'Find address 1' }));
      expect(await screen.findByText(/Verified address \(score 100\)/)).toBeInTheDocument();
      const url = new URL(String(fetchMock.mock.calls[0]![0]));
      expect(url.origin + url.pathname).toBe('https://geocoder.api.gov.bc.ca/addresses.json');
      expect(url.searchParams.get('addressString')).toBe('525 superior street victoria');
      expect(url.searchParams.get('outputSRS')).toBe('4326');
      expect(screen.getByLabelText(/Address 1/)).toHaveValue('525 Superior St, Victoria, BC');
      expect(screen.getByLabelText(/Location 1/)).toHaveValue('525 Superior St, Victoria, BC');
      expect(screen.getByLabelText(/Latitude 1/)).toHaveValue('48.419401');
      expect(screen.getByLabelText(/Longitude 1/)).toHaveValue('-123.367022');
      fireEvent.click(screen.getByRole('button', { name: 'Create project' }));
      expect(save).toHaveBeenCalledWith(expect.objectContaining({
        locations: [{ label: '525 Superior St, Victoria, BC', address: '525 Superior St, Victoria, BC', latitude: 48.419401, longitude: -123.367022 }],
      }));
    });

    it('rejects a low-confidence match without changing coordinates and blocks saving', async () => {
      geocoder({ fullAddress: 'BC', score: 1, matchPrecision: 'PROVINCE' });
      const save = vi.fn(async () => {});
      render(<ProjectForm initial={{ projectId: 'NR-1', name: 'Site', description: 'Remote', locations: [{ label: 'Camp', latitude: 55, longitude: -125 }] }} pending={false} error={null} onSave={save} onCancel={vi.fn()} />);
      fireEvent.change(screen.getByLabelText(/Address 1/), { target: { value: '123 Nowhere Lane' } });
      fireEvent.click(screen.getByRole('button', { name: 'Find address 1' }));
      expect(await screen.findByText(/Not a clean match\. Closest result: BC \(score 1, province precision\)/)).toBeInTheDocument();
      expect(screen.getByLabelText(/Latitude 1/)).toHaveValue('55');
      fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
      expect(save).not.toHaveBeenCalled();
      expect(screen.getByRole('alert')).toHaveTextContent('Find address');
      fireEvent.change(screen.getByLabelText(/Address 1/), { target: { value: '' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
      expect(save).toHaveBeenCalledWith(expect.objectContaining({ locations: [{ label: 'Camp', latitude: 55, longitude: -125 }] }));
    });

    it('keeps a stored verified address, but requires re-verification after it is edited', () => {
      const save = vi.fn(async () => {});
      render(<ProjectForm initial={{ projectId: 'NR-1', name: 'Site', description: 'Office', locations: [{ label: 'HQ', address: '525 Superior St, Victoria, BC', latitude: 48.42, longitude: -123.37 }] }} pending={false} error={null} onSave={save} onCancel={vi.fn()} />);
      expect(screen.getByText('Verified address.')).toBeInTheDocument();
      fireEvent.change(screen.getByLabelText(/Address 1/), { target: { value: '527 Superior St, Victoria, BC' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
      expect(save).not.toHaveBeenCalled();
      fireEvent.change(screen.getByLabelText(/Address 1/), { target: { value: '525 Superior St, Victoria, BC' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
      expect(save).toHaveBeenCalledWith(expect.objectContaining({ locations: [{ label: 'HQ', address: '525 Superior St, Victoria, BC', latitude: 48.42, longitude: -123.37 }] }));
    });

    it('reports an unavailable geocoder instead of guessing', async () => {
      vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
      render(<ProjectForm pending={false} error={null} onSave={vi.fn(async () => {})} onCancel={vi.fn()} />);
      fireEvent.change(screen.getByLabelText(/Address 1/), { target: { value: '525 Superior St' } });
      fireEvent.click(screen.getByRole('button', { name: 'Find address 1' }));
      expect(await screen.findByText(/geocoder is unavailable/i)).toBeInTheDocument();
      expect(screen.getByLabelText(/Latitude 1/)).toHaveValue('');
    });
  });
});
