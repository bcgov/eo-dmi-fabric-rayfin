import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  context: vi.fn(),
  list: vi.fn(),
  listPage: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  grant: vi.fn(),
  revoke: vi.fn(),
  history: vi.fn(),
  seedSamples: vi.fn(),
  administrators: vi.fn(),
  grantAdministrator: vi.fn(),
  revokeAdministrator: vi.fn(),
  purgeExpiredAnalytics: vi.fn(),
  deleteUserAnalytics: vi.fn(),
}));
vi.mock('./lib/registry-api', () => ({ registryApi: api }));
vi.mock('./components/registry/project-map', () => ({ ProjectMap: ({ projects, onOpen }: { projects: { id: string; locations: { label: string }[] }[]; onOpen: (id: string) => void }) => <section aria-label="Project location map">{projects.flatMap((item) => item.locations.map((location) => <button key={location.label} onClick={() => onOpen(item.id)}>{location.label}</button>))}</section> }));

import App from './App';

const ownerId = '11111111-1111-4111-8111-111111111111';
const managerId = '22222222-2222-4222-8222-222222222222';
const project = {
  id: '33333333-3333-4333-8333-333333333333',
  projectId: 'NR-042',
  name: 'Watershed restoration',
  description: 'Restore a riparian habitat.',
  locations: [{ label: 'Upper watershed', latitude: 49.2, longitude: -123.1 }, { label: 'Downstream site', latitude: 49.1, longitude: -123.2 }],
  ownerId,
  managers: [],
  people: [{ userId: ownerId, email: 'olivia.owner@gov.bc.ca' }],
  version: 1,
  createdAt: '2026-12-01T12:00:00Z',
  updatedAt: '2026-12-01T12:00:00Z',
  updatedBy: ownerId,
};

describe('project registry', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    api.context.mockResolvedValue({ userId: ownerId, displayName: 'Test owner', isAdmin: false });
    api.list.mockResolvedValue([project]);
    api.listPage.mockResolvedValue({ items: [project], nextOffset: null });
    api.history.mockResolvedValue([{ id: 'revision-1', version: 1, action: 'created', actorId: ownerId, actorEmail: 'olivia.owner@gov.bc.ca', at: project.createdAt, snapshot: project }]);
  });

  it('shows all locations and searches project references and sites', async () => {
    render(<App />);
    expect(await screen.findByText('Downstream site')).toBeVisible();
    fireEvent.change(screen.getByRole('textbox', { name: 'Search projects' }), { target: { value: 'NR-042' } });
    expect(screen.getByText('Downstream site')).toBeVisible();
    fireEvent.change(screen.getByRole('textbox', { name: 'Search projects' }), { target: { value: 'missing site' } });
    expect(screen.getByRole('heading', { name: 'No matching projects' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(screen.getByText('Downstream site')).toBeVisible();
  });

  it('requests the server all-project scope only through the administrator control', async () => {
    api.context.mockResolvedValue({ userId: ownerId, displayName: 'Test administrator', isAdmin: true });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'All projects' }));
    await waitFor(() => expect(api.listPage).toHaveBeenLastCalledWith('all', 0));
    expect(api.list).not.toHaveBeenCalledWith('all');
    await screen.findByText('Downstream site');
    expect(screen.getByRole('button', { name: 'All projects' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('does not expose administrator or owner actions to a read-only global viewer', async () => {
    api.context.mockResolvedValue({ userId: managerId, displayName: 'Test user', isAdmin: false });
    render(<App />);
    await screen.findByText('Downstream site');
    expect(screen.queryByRole('button', { name: 'All projects' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit project' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'People & access' }));
    expect(screen.queryByRole('button', { name: 'Add manager' })).toBeNull();
  });

  it('preserves an unsuccessful edit and sends the current revision for concurrency checks', async () => {
    api.update.mockRejectedValue(new Error('Project changed. Reload the latest revision before saving.'));
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit project' }));
    fireEvent.change(screen.getByLabelText(/Project name/), { target: { value: 'Updated watershed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Reload the latest revision');
    expect(screen.getByLabelText(/Project name/)).toHaveValue('Updated watershed');
    expect(api.update).toHaveBeenCalledWith(project.id, {
      projectId: project.projectId,
      name: 'Updated watershed',
      description: project.description,
      locations: project.locations,
    }, 1);
  });

  it('shows historical snapshots separately from current project information', async () => {
    api.history.mockResolvedValue([{ id: 'revision-1', version: 1, action: 'created', actorId: ownerId, actorEmail: 'olivia.owner@gov.bc.ca', at: project.createdAt, snapshot: { ...project, name: 'Original project name' } }]);
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Change history' }));
    await screen.findByText('Project created');
    fireEvent.click(screen.getByText('View saved revision'));
    expect(screen.getByText(/Original project name/)).toBeVisible();
    expect(api.history).toHaveBeenCalledWith(project.id);
  });

  it('lets an owner grant management access using the exact registry user ID', async () => {
    api.grant.mockResolvedValue({ ...project, managers: [managerId], version: 2 });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'People & access' }));
    fireEvent.change(screen.getByLabelText(/Add a project manager/), { target: { value: managerId } });
    fireEvent.click(screen.getByRole('button', { name: 'Add manager' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Manager added');
    expect(api.grant).toHaveBeenCalledWith(project.id, managerId, 1);
    // No email is known for this person yet, so their account ID is shown.
    expect(screen.getByText(managerId)).toBeVisible();
  });

  it('shows people by email and lets an owner add a manager by email', async () => {
    const people = [...project.people, { userId: managerId, email: 'manny.manager@gov.bc.ca' }];
    api.grant.mockResolvedValue({ ...project, managers: [managerId], people, version: 2 });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'People & access' }));
    expect(screen.getByText('olivia.owner@gov.bc.ca')).toBeVisible();
    expect(within(screen.getByRole('main')).queryByText(ownerId)).toBeNull();
    fireEvent.change(screen.getByLabelText(/Add a project manager/), { target: { value: ' manny.manager@gov.bc.ca ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add manager' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Manager added');
    expect(api.grant).toHaveBeenCalledWith(project.id, 'manny.manager@gov.bc.ca', 1);
    expect(screen.getByText('manny.manager@gov.bc.ca')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Remove manager manny.manager@gov.bc.ca' })).toBeVisible();
    expect(within(screen.getByRole('main')).queryByText(managerId)).toBeNull();
  });

  it('surfaces a permanent backend failure rather than displaying an empty registry', async () => {
    api.list.mockRejectedValue(new Error('Registry backend is not configured.'));
    render(<App />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Registry backend is not configured.');
    expect(screen.queryByRole('heading', { name: 'Your next project starts here' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Create a project' })).toBeDisabled();
  });

  it('shows only the current authorized search results on the map and opens the selected project', async () => {
    render(<App />);
    await screen.findByText('Downstream site');
    fireEvent.click(screen.getByRole('button', { name: 'Map' }));
    expect(await screen.findByRole('region', { name: 'Project location map' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Downstream site' }));
    expect(screen.getByRole('article', { name: 'Selected project' })).toHaveTextContent('49.10000, -123.20000');
    expect(screen.getByRole('button', { name: 'Registry list' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('lets an administrator persist samples, then reloads the authorized project list', async () => {
    api.context.mockResolvedValue({ userId: ownerId, displayName: 'Administrator', isAdmin: true });
    api.seedSamples.mockResolvedValue({ created: 5, existing: 0 });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add sample projects' }));
    expect(await screen.findByRole('status')).toHaveTextContent('5 sample projects added');
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
  });

  it('uses Government of B.C. branding instead of the previous product name', async () => {
    render(<App />);
    await screen.findByText('Downstream site');
    expect(screen.getByText('Natural Resource Project Registry')).toBeVisible();
    expect(screen.getByRole('banner').querySelector('svg')).not.toBeNull();
    expect(screen.queryByRole('button', { name: /use (light|dark) theme/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/Fieldnote/)).toBeNull();
  });

  it('links the header logo to the registry home page, not gov.bc.ca', async () => {
    render(<App />);
    await screen.findByText('Downstream site');
    const logo = within(screen.getByRole('banner')).getByRole('link', { name: 'Natural Resource Project Registry home' });
    expect(logo).toHaveAttribute('href', '/');
    expect(screen.getByRole('banner').querySelector('a[href*="gov.bc.ca"]')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Map' }));
    expect(screen.getByRole('button', { name: 'Map' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(logo);
    expect(screen.getByRole('button', { name: 'Registry list' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows the signed-in user in the header', async () => {
    api.context.mockResolvedValue({ userId: ownerId, displayName: 'Jane Doe', email: 'jane.doe@gov.bc.ca', isAdmin: true });
    render(<App />);
    await screen.findByText('Downstream site');
    const banner = screen.getByRole('banner');
    expect(within(banner).getByText('Jane Doe', { selector: '.truncate' })).toBeInTheDocument();
    expect(banner.querySelector('[data-initials="JD"]')).not.toBeNull();
    expect(within(banner).getByLabelText('Signed in as Jane Doe, Administrator')).toBeInTheDocument();
    expect(within(banner).getByText('jane.doe@gov.bc.ca')).toBeInTheDocument();
    expect(within(banner).getByText(ownerId)).toBeInTheDocument();
  });

  it('closes the header user menu on outside click or Escape, but not on inside clicks', async () => {
    render(<App />);
    await screen.findByText('Downstream site');
    const summary = within(screen.getByRole('banner')).getByLabelText('Signed in as Test owner, Project user');
    const menu = summary.closest('details') as HTMLDetailsElement;

    menu.open = true;
    fireEvent.pointerDown(within(menu).getByText(ownerId));
    expect(menu.open).toBe(true);

    fireEvent.pointerDown(screen.getByRole('heading', { name: 'Project registry' }));
    expect(menu.open).toBe(false);

    menu.open = true;
    fireEvent.focusIn(screen.getByRole('textbox', { name: 'Search projects' }));
    expect(menu.open).toBe(false);

    menu.open = true;
    fireEvent.keyDown(document, { key: 'Enter' });
    expect(menu.open).toBe(true);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(menu.open).toBe(false);
    expect(summary).toHaveFocus();
  });

  it('shows the standard B.C. government footer', async () => {
    render(<App />);
    await screen.findByText('Downstream site');
    const footer = screen.getByRole('contentinfo');
    expect(footer).toHaveTextContent(/acknowledge/i);
    expect(footer.querySelector('svg')).not.toBeNull();
    for (const name of ['Disclaimer', 'Privacy', 'Accessibility', 'Copyright', 'Contact us']) {
      expect(within(footer).getByRole('link', { name })).toBeVisible();
    }
    expect(footer).toHaveTextContent(`© ${new Date().getUTCFullYear()} Government of British Columbia.`);
    expect(screen.queryByText(/Powered by/)).toBeNull();
  });

  it('hides sample seeding from users who are not administrators', async () => {
    render(<App />);
    await screen.findByText('Downstream site');
    expect(screen.queryByRole('button', { name: 'Add sample projects' })).toBeNull();
  });

  it('creates a project with point locations and shows it as the selected record', async () => {
    const created = { ...project, id: '44444444-4444-4444-8444-444444444444', projectId: 'NR-100', name: 'New mine review', description: 'Mine plan review', locations: [{ label: 'Pit', latitude: 55.5, longitude: -122.5 }] };
    api.create.mockResolvedValue(created);
    render(<App />);
    await screen.findByText('Downstream site');
    fireEvent.click(screen.getByRole('button', { name: 'Create a project' }));
    fireEvent.change(screen.getByLabelText(/Project ID/), { target: { value: 'NR-100' } });
    fireEvent.change(screen.getByLabelText(/Project name/), { target: { value: 'New mine review' } });
    fireEvent.change(screen.getByLabelText(/Project description/), { target: { value: 'Mine plan review' } });
    fireEvent.change(screen.getByLabelText(/Location 1/), { target: { value: 'Pit' } });
    fireEvent.change(screen.getByLabelText(/Latitude 1/), { target: { value: '55.5' } });
    fireEvent.change(screen.getByLabelText(/Longitude 1/), { target: { value: '-122.5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Project created and saved.');
    expect(api.create).toHaveBeenCalledWith({ projectId: 'NR-100', name: 'New mine review', description: 'Mine plan review', locations: [{ label: 'Pit', latitude: 55.5, longitude: -122.5 }] });
    expect(screen.getByRole('article', { name: 'Selected project' })).toHaveTextContent('55.50000, -122.50000');
  });

  it('records a successful update and returns to the project overview', async () => {
    api.update.mockResolvedValue({ ...project, name: 'Updated watershed', version: 2 });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit project' }));
    fireEvent.change(screen.getByLabelText(/Project name/), { target: { value: 'Updated watershed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByRole('status')).toHaveTextContent('A new revision has been recorded');
    expect(screen.getByRole('article', { name: 'Selected project' })).toHaveTextContent('Updated watershed');
  });

  it('lets a delegated manager edit but not change who has access', async () => {
    api.context.mockResolvedValue({ userId: managerId, displayName: 'Manager', isAdmin: false });
    api.list.mockResolvedValue([{ ...project, managers: [managerId] }]);
    render(<App />);
    expect(await screen.findByRole('button', { name: 'Edit project' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'People & access' }));
    expect(screen.queryByRole('button', { name: 'Add manager' })).toBeNull();
    expect(screen.queryByRole('button', { name: `Remove manager ${managerId}` })).toBeNull();
  });

  it('requires confirmation before an owner revokes a manager', async () => {
    api.list.mockResolvedValue([{ ...project, managers: [managerId] }]);
    api.revoke.mockResolvedValue({ ...project, managers: [], version: 2 });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'People & access' }));
    fireEvent.click(screen.getByRole('button', { name: `Remove manager ${managerId}` }));
    expect(api.revoke).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Remove manager' }));
    await waitFor(() => expect(api.revoke).toHaveBeenCalledWith(project.id, managerId, 1));
    expect(await screen.findByText(/No additional managers/)).toBeVisible();
  });

  it('lets an administrator switch back from all projects to their own', async () => {
    api.context.mockResolvedValue({ userId: ownerId, displayName: 'Administrator', isAdmin: true });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'All projects' }));
    await waitFor(() => expect(api.listPage).toHaveBeenLastCalledWith('all', 0));
    fireEvent.click(await screen.findByRole('button', { name: 'My projects' }));
    await waitFor(() => expect(api.list).toHaveBeenLastCalledWith('mine'));
  });
  it('offers the Administration page only to administrators', async () => {
    api.context.mockResolvedValue({ userId: ownerId, displayName: 'Test administrator', isAdmin: true });
    api.administrators.mockResolvedValue({ configured: ['first.admin@gov.bc.ca'], administrators: [] });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Administration' }));
    expect(await screen.findByRole('heading', { name: 'Administrators' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Web analytics data' })).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Registered projects' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Registry list' }));
    expect(await screen.findByText('Downstream site')).toBeVisible();
  });

  it('opens the list instead of the Administration page for a non-administrator link', async () => {
    window.history.replaceState(null, '', '/?view=admin');
    render(<App />);
    expect(await screen.findByText('Downstream site')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Administration' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Administrators' })).toBeNull();
    expect(api.administrators).not.toHaveBeenCalled();
    window.history.replaceState(null, '', '/');
  });

  it('loads all projects a page at a time and says search covers loaded projects only', async () => {
    api.context.mockResolvedValue({ userId: ownerId, displayName: 'Administrator', isAdmin: true });
    const second = { ...project, id: '44444444-4444-4444-8444-444444444444', projectId: 'NR-043', name: 'Second project' };
    api.listPage.mockResolvedValueOnce({ items: [project], nextOffset: 100 }).mockResolvedValueOnce({ items: [second], nextOffset: null });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'All projects' }));
    expect(await screen.findByText(/Showing the first 1 projects\. Search and the map cover loaded projects only\./)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Load more projects' }));
    expect(await screen.findByText('Second project')).toBeVisible();
    expect(api.listPage).toHaveBeenLastCalledWith('all', 100);
    expect(screen.queryByRole('button', { name: 'Load more projects' })).toBeNull();
  });

  it('after a conflict, keeps the form, then loads the latest version once the user leaves it', async () => {
    const conflict = Object.assign(new Error('This project changed. Reload before saving.'), { code: 'conflict' });
    api.update.mockRejectedValueOnce(conflict);
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit project' }));
    // Someone else saves version 2 while this edit is open.
    api.list.mockResolvedValue([{ ...project, version: 2, name: 'Renamed elsewhere' }]);
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(project.id, expect.anything(), 1));
    expect(await screen.findByText(/Someone saved a newer version while you were editing/)).toBeVisible();
    expect(screen.getByRole('textbox', { name: /Project name/ })).toHaveValue('Watershed restoration');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByRole('heading', { name: 'Renamed elsewhere' })).toBeVisible();
    api.update.mockResolvedValueOnce({ ...project, version: 3, name: 'Renamed elsewhere' });
    fireEvent.click(screen.getByRole('button', { name: 'Edit project' }));
    expect(screen.getByRole('textbox', { name: /Project name/ })).toHaveValue('Renamed elsewhere');
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(api.update).toHaveBeenLastCalledWith(project.id, expect.anything(), 2));
  });

  it('keeps a chosen project selected and says so when a search hides it', async () => {
    const second = { ...project, id: '44444444-4444-4444-8444-444444444444', projectId: 'NR-043', name: 'Second project', locations: [{ label: 'Second site', latitude: 50, longitude: -124 }] };
    api.list.mockResolvedValue([project, second]);
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /Second project/ }));
    expect(screen.getByRole('article', { name: 'Selected project' })).toHaveTextContent('Second site');
    fireEvent.change(screen.getByRole('textbox', { name: 'Search projects' }), { target: { value: 'NR-042' } });
    expect(screen.queryByRole('article', { name: 'Selected project' })).toBeNull();
    expect(screen.getByText("The project you selected doesn't match this search.")).toBeVisible();
    fireEvent.change(screen.getByRole('textbox', { name: 'Search projects' }), { target: { value: '' } });
    expect(screen.getByRole('article', { name: 'Selected project' })).toHaveTextContent('Second site');
  });

  it('tells signed-in users that usage analytics are recorded and for how long', async () => {
    render(<App />);
    await screen.findByText('Downstream site');
    expect(screen.getByText(/records the pages you view, how long you stay, and what you click, with your account, and keeps those records for 180 days/)).toBeInTheDocument();
  });
});
