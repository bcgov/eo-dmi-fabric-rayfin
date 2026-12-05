# Registry backend: trust boundaries and open checks

The backend is a set of Fabric user data functions (`src/function_app.ts`).
They use the Rayfin MSSQL database of the app. These documents give the current details:

- [`docs/FEATURES.md`](../../docs/FEATURES.md): what the app does and its access model.
- [`docs/API.md`](../../docs/API.md): each function, with its inputs, outputs, limits and error codes.
  `npm run openapi` makes this information from the code.
- [`docs/OPERATIONS.md`](../../docs/OPERATIONS.md): administrators, the people directory, rate limits, analytics retention and deletion.

## Trust boundaries

- Each data entity gives only **read** access to authenticated users, and only to their own rows or the rows that they own.
  The Data API has no create, update or delete permissions. All writes go through the functions.
  Do not add write permissions to the entities.
- `WithSql` functions do not use the Data API. Thus, each statement does its own authorization from `ctx.user.id`, with bound parameters only.
  Do not let a function run arbitrary SQL.
- The identity of the caller comes from the runtime: `ctx.user.id`, checked against `ctx.getClaims().sub`, and the `email` claim that the host verified.
  The functions never take an identity, a role or an owner value from the request.
- Owners and current managers can update a project. Only owners can change its managers.
- Administrators can read all projects and their history. They cannot edit a project that they do not own or manage.
  An administrator is a bootstrap email in `src/administrators.ts`, or a person that an administrator added in the app.
  `RegistryAdministratorChanges` records each grant and removal.
- If a function accepts a person, it accepts the account ID of the person.
  It also accepts the email of a person who opened the app. `RegistryUsers` gives the account ID for this email.
  The lookup occurs after the same permission check as the change.
- Each change runs in one SQL batch with `XACT_ABORT`, an explicit transaction, locked authorization, an optimistic version check and an audit insert.
- Nobody can change audit rows through the app.
  This protection is in the application only. It does not protect against database operators.

## Checks that are not done yet

The unit tests check the validation and the SQL construction against a mock SQL endpoint.
The browser tests check the user interface against an in-memory backend.
These checks must also be done in a real Fabric environment:

- Make the audit insert fail, and make sure that the project change is rolled back.
- Use separate sessions for an owner, a manager, an unrelated user and an administrator.
  Try direct Data API writes and false owner or administrator inputs.
- Make concurrent edits, and make a revoke and an edit at the same time.
