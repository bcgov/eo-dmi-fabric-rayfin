import type { RegistryContext } from './registry.js';

/**
 * Bootstrap ("break-glass") administrators, matched against the host-verified
 * email claim. This list is access-control configuration, not a secret:
 * changes need a reviewed pull request (see .github/CODEOWNERS) and a
 * redeployment. Keep it short; grant everyday administrators in the app
 * instead (Administration page, `registryAdminGrant`), which is audited and needs no
 * deployment. See docs/OPERATIONS.md#administrators.
 */
export const CONFIGURED_ADMIN_EMAILS: readonly string[] = Object.freeze([
  'jeff.card@gov.bc.ca',
  'omprakash.2.mishra@gov.bc.ca',
  'andrew.schwenker@gov.bc.ca',
]);
const approvedEmails = new Set(CONFIGURED_ADMIN_EMAILS);

/** The token's subject does not match the runtime caller: the sign-in cannot be trusted. */
export class IdentityError extends Error {}

/** Verified claims for the caller. A missing email is allowed; a subject mismatch is not. */
function verifiedClaims(ctx: RegistryContext): { email: string } {
  const claims = ctx.getClaims();
  if (claims.sub !== ctx.user.id) throw new IdentityError('Authenticated identity claims are invalid.');
  return { email: typeof claims.email === 'string' ? claims.email.trim().slice(0, 320) : '' };
}

/**
 * The caller's subject and whether they are a bootstrap administrator. A token
 * without an email claim is a normal user, never a configured administrator.
 */
export function administratorIdentity(ctx: RegistryContext) {
  const { email } = verifiedClaims(ctx);
  return { actor: ctx.user.id, configuredAdmin: email !== '' && approvedEmails.has(email.toLowerCase()) };
}

/**
 * Verified email plus a person's name for reporting. Rayfin base claims carry no name,
 * so a `name` claim is used only if the token has one; otherwise the name is derived
 * from the email's local part (`jeff.card@gov.bc.ca` → `Jeff Card`). Both are empty
 * when the token has no email.
 */
export function signedInUser(ctx: RegistryContext): { email: string; name: string } {
  const { email } = verifiedClaims(ctx);
  const claimed = (ctx.getClaims() as { name?: unknown }).name;
  if (typeof claimed === 'string' && claimed.trim()) return { email, name: claimed.trim().slice(0, 200) };
  const words = (email.split('@')[0] ?? '').split(/[^\p{L}]+/u).filter(Boolean);
  const name = words.map((word) => word.charAt(0).toLocaleUpperCase() + word.slice(1).toLocaleLowerCase()).join(' ');
  return { email, name: (name || email).slice(0, 200) };
}

/**
 * Display profile from the verified token. Rayfin base claims carry no name, so the email is
 * the display name; without an email the account ID is shown instead.
 */
export function signedInProfile(ctx: RegistryContext): { email: string; displayName: string } {
  const { email } = verifiedClaims(ctx);
  return { email, displayName: email || ctx.user.id };
}
