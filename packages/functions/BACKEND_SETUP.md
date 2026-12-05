# Registry backend: trust boundaries and open checks

The backend is a set of Fabric user data functions (`src/function_app.ts`) over
the app's Rayfin MSSQL database. Current details live in maintained documents:

- [`docs/FEATURES.md`](../../docs/FEATURES.md): what the app does and its access model.
- [`docs/API.md`](../../docs/API.md): every function, its inputs, outputs, limits
  and error codes (generated from code by `npm run openapi`).
- [`docs/OPERATIONS.md`](../../docs/OPERATIONS.md): administrators, the people
  directory, rate limits, analytics retention and deletion.

## Trust boundaries

- Every data entity grants only authenticated, owner- or self-scoped **read**
  access. There are no data API create, update or delete permissions; all writes
  go through the functions. Never add write permissions to the entities.
- `WithSql` functions bypass the data API, so each statement authorizes the
  caller itself from `ctx.user.id`, with bound parameters only. Never expose
  arbitrary SQL through a function.
- The caller's identity comes from the runtime: `ctx.user.id`, checked against
  `ctx.getClaims().sub`, plus the host-verified `email` claim. No identity,
  role or owner value is ever taken from the request.
- Owners and current managers can update a project; only owners change its
  managers. Administrators (bootstrap emails in `src/administrators.ts`, or
  people granted in the app and audited in `RegistryAdministratorChanges`) can
  read every project and its history, but can't edit projects they don't own or
  manage.
- Where a function accepts a person, it accepts their account ID or the email of
  someone who has opened the app (resolved through `RegistryUsers`). The lookup
  runs behind the same permission check as the change it serves.
- Mutations run in one SQL batch with `XACT_ABORT`, an explicit transaction,
  locked authorization, an optimistic version check and an audit insert.
  Audit rows can't be changed through the app; that is application-level
  immutability, not protection against database operators.

## Checks not yet done

The unit tests cover validation and SQL construction against a mock SQL
endpoint, and the browser tests cover the UI against an in-memory backend. These
still need to be exercised against a real Fabric environment:

- a forced audit-insert failure, to prove the project change rolls back with it;
- separate owner, manager, unrelated-user and administrator sessions, including
  attempted direct data API writes and forged owner or administrator inputs;
- concurrent edits and revoke-versus-edit races.
