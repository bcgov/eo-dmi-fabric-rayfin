import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { AuthContext, type AuthContextValue } from '@/hooks/auth.context';
import { AuthGate } from './auth-gate.component';

function renderGate(overrides: Partial<AuthContextValue> = {}) {
  const value: AuthContextValue = {
    session: null,
    isAuthenticated: false,
    isLoading: false,
    canSignIn: true,
    signIn: vi.fn(async () => {}),
    isSigningIn: false,
    signInError: null,
    config: { kind: 'ready' },
    error: null,
    ...overrides,
  };
  render(<AuthContext.Provider value={value}><AuthGate><p>Protected registry</p></AuthGate></AuthContext.Provider>);
  return value;
}

describe('sign-in gate', () => {
  it('shows Government of B.C. branding and starts sign-in without exposing content', () => {
    const auth = renderGate();
    expect(screen.getByTitle('Government of British Columbia')).toBeInTheDocument();
    expect(screen.getByText('Natural Resource Project Registry')).toBeVisible();
    expect(screen.queryByText(/Fieldnote|Fabric App/)).toBeNull();
    expect(screen.queryByText('Protected registry')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Sign in with Microsoft' }));
    expect(auth.signIn).toHaveBeenCalledTimes(1);
  });

  it('disables the button while signing in and surfaces sign-in failures', () => {
    renderGate({ isSigningIn: true, signInError: new Error('ACCESS_DENIED') });
    expect(screen.getByRole('button', { name: 'Signing in…' })).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent('ACCESS_DENIED');
  });

  it('keeps branding on an unrecoverable sign-in error', () => {
    renderGate({ canSignIn: false, error: new Error('Tenant blocked') });
    expect(screen.getByTitle('Government of British Columbia')).toBeInTheDocument();
    expect(screen.getByText('Tenant blocked')).toBeVisible();
    expect(screen.queryByText('Protected registry')).toBeNull();
  });

  it.each([
    [{ kind: 'not-deployed' } as const, 'Configure this app to sign in'],
    [{ kind: 'incomplete', missing: ['RAYFIN_PUBLIC_API_URL'] } as const, 'This app is missing its Rayfin configuration'],
    [{ kind: 'config-error', message: 'bad config' } as const, "Couldn't load this app's configuration"],
  ])('explains configuration state %o instead of rendering content', (config, heading) => {
    renderGate({ config, canSignIn: false });
    expect(screen.getByRole('heading', { name: heading })).toBeVisible();
    expect(screen.queryByText('Protected registry')).toBeNull();
  });

  it('shows a loading state, then content only once authenticated', () => {
    renderGate({ isLoading: true });
    expect(screen.getByText('Connecting to Fabric…')).toBeVisible();
    expect(screen.queryByText('Protected registry')).toBeNull();
  });

  it('renders protected content for an authenticated session', () => {
    renderGate({ isAuthenticated: true });
    expect(screen.getByText('Protected registry')).toBeVisible();
  });
});
