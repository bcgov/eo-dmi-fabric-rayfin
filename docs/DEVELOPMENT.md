# Development and validation

This page tells you how to run, test and extend the app on your computer.

## Prerequisites

- Node.js 22.13 or later. CI uses Node 22.
- Azure Functions Core Tools, for `npm run dev`.

## Run the app

Install the dependencies from the workspace root only. Then start the app:

```powershell
npm install
npm run dev
```

`npm run dev` uses the normal Rayfin development workflow for the workspace.
It needs Azure Functions Core Tools.
To install them, run `npx rayfin dev functions apply` one time and give your consent.

`npm run dev:frontend` starts only Vite.

- If `packages/frontend/.env.local` exists, Vite uses the deployed Fabric backend and functions with CLI-backed sign-in.
  To make this file, run `npx rayfin env --framework vite`.
  The live verification in [DEPLOYMENT.md](DEPLOYMENT.md#deployment-record) used this method.
- If the file does not exist, the app shows the protected configuration screen. It does not use a database.

If the default Node version of your computer is not supported, use a supported version for one command.
This does not change the global installation:

```powershell
npm exec --yes --package=node@22 -- npm run typecheck
npm exec --yes --package=node@22 -- npm run build
```

## Validate a change

Run the checks one after the other. Do not run them at the same time, because typecheck and build share workspace output.

```powershell
npm run typecheck
npm run typecheck:e2e
npm run build
npm run lint
npm test                    # frontend (Vitest) + backend (node:test)
npm run test:coverage       # the same tests; fails if coverage is under 80%
npm run validate:functions
npm run test:e2e:install    # one time: downloads Chromium for Playwright
npm run test:e2e            # browser + accessibility tests (Playwright, axe-core)
```

To run only the backend tests, run `npm run test:functions`. It builds the functions package first.

## Continuous integration

`.github/workflows/ci.yml` runs all of these checks for each pull request, with coverage.
It also runs `npm audit` on the production dependencies.
For the deployment workflows, refer to [DEPLOYMENT.md](DEPLOYMENT.md).

The `Results` job of `ci.yml` is the only required check in the `main` ruleset.
A change gets to `main` only through a squash-merged pull request. The pull request must have:

- one approval;
- resolved conversations;
- a passing `Results` check;
- no High or Critical CodeQL alerts. CodeQL runs through the default setup of the organization.

Commits on `main` must be signed. GitHub signs squash merges.

CI does not run for pull requests from forks.
A maintainer examines the change and opens it again from a branch in this repository.

[SECURITY.md](../SECURITY.md) gives the process and the time limits to fix vulnerabilities.
Renovate ([renovate.json](../renovate.json), with the bcgov preset) proposes dependency updates.
Renovate proposes Rayfin and Fabric runtime packages only after approval on its Dependency Dashboard.

## Browser tests

`npm run test:e2e` builds the production frontend into `dist-e2e` and serves it with `vite preview`.
Then it runs the tests in Chromium, on a desktop layout and on a phone layout for the accessibility checks.

- The tests answer the backend, geocoder and map-tile calls (`e2e/support/`). Thus, they do not need a Fabric workspace.
- The tests sign in with a stored Rayfin session.
- A request to an unexpected service fails the run. A Content Security Policy violation also fails the run.
- To test an app that is already served, set `E2E_BASE_URL`.

## Test coverage

| Area | Tests |
| --- | --- |
| Sign-in gate, B.C. branding, configuration and error states | `src/components/auth-gate.component.spec.tsx`, `src/Root.spec.tsx` |
| Registry flows: create, edit, scope switch, delegated manager, revoke, sample-data visibility | `src/App.spec.tsx` |
| Project form validation and latitude and longitude points | `src/components/registry/project-form.spec.tsx` |
| Leaflet map: pins, popups, focus, fit bounds, location list, empty state, invalid coordinates, failed-tile retry | `src/components/registry/project-map.spec.tsx`, `src/queries/project-map.spec.ts` |
| Function adapter: unwrap, paging, cursor guard, errors | `src/lib/registry-api.spec.ts` |
| Server validation (with B.C. bounds), authorization SQL, concurrency, audit, delegation limits, sample data, administrators, OpenAPI drift | `packages/functions/test/registry.test.mjs` |
| Rate limits, analytics retention and deletion, administrator grant and revoke with audit, API version guard | `packages/functions/test/safeguards.test.mjs` |
| Administration page, batch deletion, address-lookup limits, Content Security Policy | `src/components/admin/admin-panel.spec.tsx`, `src/lib/delete-in-batches.spec.ts`, `src/lib/geocoder.spec.ts`, `src/lib/content-security-policy.spec.ts` |
| Browser tasks: sign-in gate, create, edit and reload, conflict and rate-limit errors, history, search, delegation between two users, administrator views and tools, map, security policy | `e2e/*.spec.ts` |
| Accessibility: axe WCAG 2.2 AA scans of all screens, skip link, project creation with the keyboard only, focus indicator, menu Escape | `e2e/accessibility.spec.ts` |
| Hosting security-header check | `scripts/check-security-headers.test.mjs` |
| Deployment log masks and the sign-in origin step | `scripts/report-rayfin-result.test.mjs`, `scripts/add-redirect-origin.test.mjs` |

Unit tests and browser fixtures do not prove Fabric persistence or database transactions.
These tasks were done live: create and reload, edit and reload, manager grant and revoke, history, the administrator list and the map.
For the record, refer to [Deployment record](DEPLOYMENT.md#deployment-record).

Before production use, do these tests also:

1. Make a stale edit.
2. Make the audit insert fail.
3. Use separate sessions for an owner, a manager, an unrelated user and an administrator.
4. Make sure that an unrelated user cannot read records.
5. Make sure that a direct Data API write fails.

The app does not let users delete a project. The registry keeps all records and their history.

## Extend the app

New capabilities come from the packs of the template.
Apply one pack at a time with `npm run pack:add -- <pack>`. For more information, refer to `AGENTS.md`.
For file uploads and attachments, use `npm run pack:add -- storage`.
Storage is not available in all Fabric environments yet.

## Template self-tests

`scripts/` also has the self-tests of the Rayfin template, for example scaffold, pack combination and template text tests.
They check an unchanged template. Thus, most of them fail on this app, and CI does not run them.
The checks for this app are in `.github/workflows/ci.yml`.
Of the test files in `scripts/`, CI runs only these three:
`check-security-headers.test.mjs`, `report-rayfin-result.test.mjs` and `add-redirect-origin.test.mjs`.
