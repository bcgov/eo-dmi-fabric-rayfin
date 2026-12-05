import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  administrators: vi.fn(),
  grantAdministrator: vi.fn(),
  revokeAdministrator: vi.fn(),
  purgeExpiredAnalytics: vi.fn(),
  deleteUserAnalytics: vi.fn(),
}));
vi.mock('@/lib/registry-api', () => ({ registryApi: api }));

import { AdminPanel } from './admin-panel';

const me = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const list = {
  configured: ['first.admin@gov.bc.ca'],
  administrators: [
    { subject: other, email: 'pat.example@gov.bc.ca', note: 'Pat Example', addedBy: me, addedByEmail: 'me@gov.bc.ca', addedAt: '2026-12-01T12:00:00Z' },
    { subject: me, email: '', note: '', addedBy: 'operator', addedByEmail: '', addedAt: '' },
  ],
};

describe('administration page', () => {
  const onNotice = vi.fn();
  beforeEach(() => {
    vi.resetAllMocks();
    api.administrators.mockResolvedValue(list);
    api.purgeExpiredAnalytics.mockResolvedValue({ deleted: 0, more: false, cutoff: '2026-06-07T00:00:00.000Z', retentionDays: 180 });
  });

  it('lists bootstrap and app-granted administrators and never offers to remove yourself', async () => {
    render(<AdminPanel currentUserId={me} onNotice={onNotice} />);
    const granted = await screen.findByRole('list', { name: 'Administrators added in the app' });
    expect(within(screen.getByRole('list', { name: 'Administrators set in code' })).getByText('first.admin@gov.bc.ca')).toBeVisible();
    expect(within(granted).getByText('Pat Example')).toBeVisible();
    expect(within(granted).getByText('You')).toBeVisible();
    // Emails replace account IDs where known; an unknown person still shows their ID.
    expect(within(granted).getByText('pat.example@gov.bc.ca')).toBeVisible();
    expect(within(granted).getByText('me@gov.bc.ca', { exact: false })).toBeVisible();
    expect(within(granted).queryByText(other)).toBeNull();
    expect(within(granted).getByText(me)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Remove administrator Pat Example' })).toBeVisible();
    expect(screen.queryByRole('button', { name: `Remove administrator ${me}` })).toBeNull();
  });

  it('adds an administrator by trimmed user ID and note', async () => {
    api.grantAdministrator.mockResolvedValue({ ...list, administrators: [{ subject: 'new-id', email: '', note: 'New person', addedBy: me, addedByEmail: '', addedAt: '2026-12-02T00:00:00Z' }, ...list.administrators] });
    render(<AdminPanel currentUserId={me} onNotice={onNotice} />);
    fireEvent.change(await screen.findByRole('textbox', { name: /Administrator email or user ID/ }), { target: { value: '  new-id ' } });
    fireEvent.change(screen.getByRole('textbox', { name: /Note/ }), { target: { value: ' New person ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add administrator' }));
    await waitFor(() => expect(api.grantAdministrator).toHaveBeenCalledWith('new-id', 'New person'));
    expect(await screen.findByText('New person')).toBeVisible();
    expect(onNotice).toHaveBeenCalledWith(expect.stringContaining('Administrator added'));
  });

  it('asks for confirmation before removing an administrator and shows server errors', async () => {
    api.revokeAdministrator.mockRejectedValue(new Error('Too many requests in a short time. Wait 60 seconds, then try again.'));
    render(<AdminPanel currentUserId={me} onNotice={onNotice} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Remove administrator Pat Example' }));
    expect(api.revokeAdministrator).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Remove administrator' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many requests');
    expect(api.revokeAdministrator).toHaveBeenCalledWith(other);
  });

  it('applies the retention period automatically when the page opens', async () => {
    api.purgeExpiredAnalytics
      .mockResolvedValueOnce({ deleted: 5000, more: true, cutoff: '2026-06-07T00:00:00.000Z', retentionDays: 180 })
      .mockResolvedValueOnce({ deleted: 2, more: false, cutoff: '2026-06-07T00:00:00.000Z', retentionDays: 180 });
    render(<AdminPanel currentUserId={me} onNotice={onNotice} />);
    expect(await screen.findByText(/^Retention period applied when this page opened: deleted 5,002 records older than 180 days\.$/)).toBeVisible();
    expect(api.purgeExpiredAnalytics).toHaveBeenCalledTimes(2);
  });

  it('reports, without blocking the page, when automatic retention fails', async () => {
    api.purgeExpiredAnalytics.mockRejectedValueOnce(new Error('Project not available or permission denied.'));
    render(<AdminPanel currentUserId={me} onNotice={onNotice} />);
    expect(await screen.findByText(/could not be applied automatically: Project not available/)).toBeVisible();
    expect(await screen.findByRole('list', { name: 'Administrators added in the app' })).toBeVisible();
  });

  it('applies the retention period in batches on request and reports the total', async () => {
    render(<AdminPanel currentUserId={me} onNotice={onNotice} />);
    await screen.findByText(/no records were older than 180 days/);
    api.purgeExpiredAnalytics.mockReset();
    api.purgeExpiredAnalytics
      .mockResolvedValueOnce({ deleted: 5000, more: true, cutoff: '2026-06-07T00:00:00.000Z', retentionDays: 180 })
      .mockResolvedValueOnce({ deleted: 10, more: false, cutoff: '2026-06-07T00:00:00.000Z', retentionDays: 180 });
    fireEvent.click(await screen.findByRole('button', { name: 'Delete expired analytics' }));
    await waitFor(() => expect(onNotice).toHaveBeenCalledWith(expect.stringMatching(/^Deleted 5,010 records of web analytics received before /)));
    expect(api.purgeExpiredAnalytics).toHaveBeenCalledTimes(2);
  });

  it("confirms before deleting one person's analytics", async () => {
    api.deleteUserAnalytics.mockResolvedValue({ deleted: 7, more: false });
    render(<AdminPanel currentUserId={me} onNotice={onNotice} />);
    fireEvent.change(await screen.findByRole('textbox', { name: /Email or user ID for analytics deletion/ }), { target: { value: other } });
    fireEvent.click(screen.getByRole('button', { name: 'Delete analytics for this user' }));
    expect(api.deleteUserAnalytics).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole('group', { name: 'Confirm analytics deletion' })).getByRole('button', { name: 'Delete records' }));
    await waitFor(() => expect(api.deleteUserAnalytics).toHaveBeenCalledWith(other));
    expect(onNotice).toHaveBeenCalledWith('Deleted 7 records of web analytics for that user.');
  });

  it('shows a load failure with a retry instead of an endless loading state', async () => {
    api.administrators.mockRejectedValueOnce(new Error('Project not available or permission denied.')).mockResolvedValueOnce(list);
    render(<AdminPanel currentUserId={me} onNotice={onNotice} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('permission denied');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Pat Example')).toBeVisible();
  });
});
