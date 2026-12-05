# Natural Resource Project Registry - Government of British Columbia

A React and TypeScript application built with the official Microsoft Fabric
skills/plugin and Rayfin 2.1.0.

## What it does

- Register projects with a unique project reference ID, name, optional
  description, and multiple WGS84 point locations (label, latitude, longitude).
- Search projects by name, reference, description, or location.
- See projects you own or have been invited to manage.
- Let project owners add and remove managers by email. An email works once
  that person has opened the app; otherwise use their account ID from the
  signed-in user menu.
- Show people by email instead of account ID (owners, managers, history and
  administrators). Opening the app records the signed-in person's verified
  email against their account ID in `RegistryUsers`; anyone who hasn't opened
  the app yet is shown by account ID.
- Show the signed-in user in the top-right of the header: initials, email
  (from the verified token's `email` claim), and role (Administrator or
  Project user). Opening the menu shows the Microsoft account ID, for when
  an owner can't find someone by email; clicking outside the menu, moving focus away, or pressing Escape closes it.
- Update project records with optimistic concurrency checks.
- View revision snapshots, including who made each change and when. Access
  changes also create revisions.
- Give configured administrators an **All projects** view.
- Map the current authorized project scope as pins on an interactive Leaflet
  map over the Province of B.C. basemap, with pan/zoom, project focus,
  "Fit all", popups that open the project, and a location list that centres
  each point.
- Let administrators persist five clearly labeled fictional sample projects
  containing eight approximate British Columbia locations.
- Support responsive layouts, keyboard navigation, and light/dark themes.
- Show the official B.C. government logo in the header and on the sign-in
  screen, under the title "Natural Resource Project Registry". The header logo
  returns to the registry home page. The footer is
  the design system's standard B.C. government footer (land acknowledgement,
  B.C. logo, Service BC contact, gov.bc.ca links and the © copyright line), and
  the browser tab
  icon is the B.C. logo emblem (`packages/frontend/public/favicon.svg`).
  Because hosting is protected, signed-out visitors first see Fabric's own
  "Sign in required" page, whose title and branding the app cannot change.
- Use the official B.C. government React components, bundled BC Sans fonts,
  and design tokens, with aligned header/content/footer edges and responsive
  project and coordinate fields. Official components retain their supplied
  light surfaces when the surrounding app canvas uses dark mode.

Locations must be inside British Columbia: latitude 48.2 to 60 and longitude
-139.1 to -114 (WGS84 decimal degrees, west is negative). Both the form and the
server functions enforce this. It is a bounding-box check, not a provincial
border test, so points just across the Alberta, Yukon or U.S. border but inside
the box are accepted. Records saved before this rule existed still display, but
must be corrected before they can be saved again. Each location may also carry an optional civic address. **Find address**
looks it up in the [BC Address Geocoder](https://www2.gov.bc.ca/gov/content/data/geographic-data-services/location-services/geocoder)
(public, no API key). A match is clean only when it scores 90 or more at
civic-number or site precision; the geocoder's full address then replaces the
typed text and fills the latitude and longitude, which users may still adjust.
Unclean or missing matches block saving until the address is fixed or cleared.
The server functions re-verify new or changed addresses, so API callers cannot
bypass the check, and return `unavailable` if the geocoder cannot be reached.
Addresses appear in the overview, revision history and map popups. Remote sites
without a civic address can be saved with coordinates only. The map is drawn
with [Leaflet](https://leafletjs.com/) over the Province of British Columbia
basemap published by DataBC (`maps.gov.bc.ca`, © Government of British
Columbia), so the browser requests map tiles from that government service;
project data is never sent to it. No account or API key is needed. The
service covers B.C. and its surroundings only: areas further away show no
map, which suits the registry because every location must be inside B.C.
Tiles go to zoom 17, and the map enlarges them for one more zoom level. To
change the basemap, edit `BASEMAP` in `packages/frontend/src/queries/project-map.ts`
and the `tiles` source in `packages/frontend/src/lib/content-security-policy.ts`.
The basemap is a reference map, not a survey or legal
boundary. Registering a project is not a permit application or an approval.

## Access model

| User | Read project and history | Edit project | Change managers |
| --- | --- | --- | --- |
| Owner | Yes | Yes | Yes |
| Current manager | Yes | Yes | No |
| Administrator | All projects | Only if also owner/manager | Only if also owner |
| Other authenticated user | No | No | No |
| Signed-out user | No | No | No |

Authorization is enforced by trusted server functions, not by the visible tabs
or browser filters. Function calls derive the caller from the authenticated
context; the browser cannot nominate an owner or administrator.

Data API entities do not grant create/update/delete access. Mutations use
parameterized SQL and transactional project/audit writes with version checks.
History is append-only through the application; database operators remain
trusted and can change database content.

Administrators are either bootstrap emails in code or people an administrator
adds on the **Administration** page by email or user ID; each grant and removal is
audited. Administrators also apply the web-analytics retention period and
handle analytics deletion requests there. Each user is limited to 30 project
writes, 300 analytics events and 20 administrator changes a minute. See
[`docs/OPERATIONS.md`](docs/OPERATIONS.md).

## API access

Other systems can read and write registry data over HTTPS as a signed-in user.
They call the same server functions as the app, with the same rules.
[`docs/API.md`](docs/API.md) explains authentication, requests, paging,
concurrency and error codes. The OpenAPI 3.1 specification is
[`packages/frontend/public/openapi.json`](packages/frontend/public/openapi.json),
and the app also serves it at `/openapi.json` once you sign in.

Rayfin doesn't publish OpenAPI itself, so `scripts/generate-openapi.mjs` builds
the spec and the reference tables in `docs/API.md` from the generated function
types and the limits the functions enforce. It runs in every build. Run
`npm run openapi` after changing a function, and `npm test` fails if the
spec or docs are stale.

## Fabric setup

The app is deployed to a Fabric workspace the project team approved. Workspace,
app item and hosting details aren't recorded in this repository: after a
deployment, `rayfin up status` reports them, and `rayfin/.deployments.json`
(git-ignored) holds them locally. The latest `rayfin up` (December 3, 2026)
reported success for runtime, data, functions and static hosting, and
`rayfin up status` reported the endpoints reachable.

Live end-to-end verification on December 3, 2026 used CLI-backed local sign-in
against this deployed backend as an approved administrator:

- create a project with two lat/long points, reload, and confirm it persisted;
- edit it, reload, and confirm revision 2;
- add and then remove a manager, producing revisions 3 and 4;
- view the full change history (created, updated, manager added, manager
  removed);
- switch to **All projects** and see every record;
- open the map and see all 10 points.

The test record is `E2E-TEST-20261203`, labelled **[TEST]**. The application
intentionally has no delete, so it remains in the registry. The hosted URL was
confirmed to show only its Microsoft sign-in gate when signed out. After
Microsoft sign-in, the hosted URL loaded the registry with the Administrator
role, the **All projects** tab and the sample-data action. Launching the app
from inside the Fabric portal has not been exercised by automation.

No fabricated workspace IDs, credentials, or endpoints are included.
The normal application fails closed until its real runtime configuration is
available; it does not silently substitute browser storage or sample records.

### Deploying

> [!CAUTION]
> **A Rayfin app created by a user can NEVER be taken over by a managed identity.**
> **Only the identity that CREATED a Rayfin app can deploy to it.** An app you
> create from a workstation can't be deployed by GitHub Actions, and an app the
> deploy managed identity creates can't be deployed from a workstation. Fabric
> refuses to reassign a Rayfin app's identity. See
> [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

There are two ways to deploy, and each deploys **its own app**:

- **From a workstation**, signed in as yourself. This is how the app described
  above was deployed.
- **From GitHub Actions** (`.github/workflows/deploy.yml`, run by hand), signed
  in as a user-assigned managed identity through OIDC, with no stored secret.
  Its first deployment creates a separate app that the identity owns. This was
  verified end to end in December 2026. Pull requests also get a preview that
  changes nothing (`.github/workflows/deploy-preview.yml`).

[`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) covers both: the one-time setup
(`scripts/setup-deploy-identity.sh`), the GitHub environment's secrets, the
first deployment, pull request previews, keeping identifiers out of public logs,
and troubleshooting.

Use Node.js **22.13 or later** (CI uses Node 22), an account permitted to deploy to the intended Fabric
workspace, and the prerequisites in the installed Rayfin guide. The functions
development workflow also requires Azure Functions Core Tools.

From a workstation, at the workspace root, sign in and preview the explicitly
approved target:

```powershell
npx rayfin login
npx rayfin up -n --workspace-id <approved-workspace-id>
```

Only after reviewing the preview and approving the target, deploy:

```powershell
npx rayfin up --workspace-id <approved-workspace-id> --json
```

Use the direct hosting URL returned by Rayfin, or its Fabric portal link.
Protected hosting and Microsoft sign-in stay enabled; password and anonymous
access are not enabled. Never add `--force`: it allows destructive schema changes.

The three user-approved application administrators are
`jeff.card@gov.bc.ca`, `omprakash.2.mishra@gov.bc.ca`, and
`andrew.schwenker@gov.bc.ca`. The functions compare the host-authenticated
Rayfin base email claim against the server-owned allowlist and verify its
subject matches the runtime caller. They do not trust browser inputs, assign
workspace roles, equate Entra object IDs with app subjects, or enable dynamic
claims. These users still need normal access to open the Fabric app.

There is no public "become admin" endpoint and the first registrant is not
automatically an administrator. See
[backend setup and integration gates](packages/functions/BACKEND_SETUP.md).

**Add sample projects** is administrator-only and is shown only in development
builds and builds that set `VITE_ENABLE_SAMPLE_DATA=true` (the browser-test build
does, through `packages/frontend/.env.e2e`). Hiding the button does not remove the
`registrySeedSamples` function, which administrators can still call directly. It writes real database records
and creation history owned by the invoking administrator, skips existing
`SAMPLE-BC-001` through `SAMPLE-BC-005` references, and never overwrites existing
records. A failed batch may have committed earlier sample projects; rerun safely
to finish. Samples are explicitly fictional and use approximate community
locations, not proposed sites or actual permit records.

## Observability

Rayfin telemetry is enabled (`services.telemetry.enabled: true` in
`rayfin/rayfin.yml`). Deployment allocates an Application Insights resource and
serves its connection string in `/rayfin.config.json`. Nothing is baked into
the bundle, so a promoted build reports to its own stage.

| Signal | Source | Application Insights table |
| --- | --- | --- |
| Page views | Browser SDK default | `pageViews` |
| Time on page (`browser.page_visit`) and clicks (`browser.user_action.click`) | Browser SDK, `pageView.autoTrackPageVisitTime` and `userAction` instrumentation | `customEvents` |
| Spans (tracing) `registry.<operation>`, `geocoder.lookup` | `withSpan` in `packages/frontend/src/lib/telemetry.ts` | `dependencies` |
| Events `app.started`, `registry.project_created`, `registry.project_updated`, `registry.manager_granted`, `registry.manager_revoked`, `registry.samples_seeded`, `geocoder.lookup_completed`, `app.operation_failed`, `app.unhandled_error` | `trackEvent` (OpenTelemetry logs API) | `customEvents` |
| One structured line per function call (`registry.function`: operation, outcome, duration) | `logged` in `packages/functions/src/registry.ts` | `traces` |

How it works:

- The browser SDK starts once in `main.tsx`, after the auth bootstrap, from the
  existing Rayfin client's runtime configuration. It never blocks the app.
  Locally there is no connection string, so it warns and every helper becomes a
  no-op.
- Collection is deliberate. There is no automatic Fetch/XHR, console or error
  instrumentation, so spans exist only around registry and geocoder calls.
  Sampling is 100% because the volume is low. Review it against the telemetry
  budget before heavier use.
- **Privacy:** attributes are fixed names, outcome codes, counts and
  durations. User IDs, emails, addresses, project text, tokens and raw error
  messages are never recorded.

### Web analytics table (`WebAnalyticsEvents`)

Every page view, time on page and click is also stored in the app's own
database, in the `WebAnalyticsEvents` table, so it can be joined and reported
on in Fabric alongside the registry data.

How it is built, in the order the request asked for:

1. **Rayfin out of the box.** `@microsoft/rayfin-telemetry` initializes the
   Microsoft OpenTelemetry browser distribution, which collects all three
   signals itself: page views (`browser.page_view`, including load timing),
   time on page (`pageView.autoTrackPageVisitTime`) and clicks (the
   `userAction` instrumentation from `@microsoft/opentelemetry-browser/instrumentations`).
   Rayfin has no built-in analytics table, so the only custom piece is the sink.
2. **Navigation as page views.** The app's views are mirrored into the URL
   (`?view=map`, `?view=create`; see `src/lib/url-view.ts`). The SDK sees each
   switch as a soft navigation, back/forward work, and `routeResolver` names
   the page (`/browse`, `/map`, `/create`, `/edit`, `/admin`).
3. **One cross-cutting wrapper.** `AnalyticsTableProcessor`
   (`src/lib/web-analytics.ts`) is an OpenTelemetry `LogRecordProcessor`
   registered once in `startTelemetry`. It maps the SDK's records to rows,
   batches them (50 per call, every 10 seconds and when the page is hidden) and
   sends them to the `analyticsRecord` function. No component calls it.
   Application Insights export is unchanged.

| Column | Meaning |
| --- | --- |
| `eventType` | `page_view`, `page_visit` (time on page) or `click` |
| `occurredAt`, `receivedAt` | Browser time of the event; server time of storage |
| `owner_id` | Signed-in user id, set by the server (never trusted from the browser) |
| `userEmail`, `userName` | Signed-in user's email (from the verified token) and display name, set by the server. The name comes from the token's `name` claim when present, otherwise it is derived from the email (`jeff.card@gov.bc.ca` → `Jeff Card`). Rows recorded before these columns were added are `NULL`. |
| `sessionId`, `pageViewId`, `pageIndex` | Browser session, page view and its order within the session |
| `pageName`, `path`, `referrer`, `navigationType` | Route name, path (only `?view=` kept), previous page, and `navigate`/`push`/`replace`/`reload`/`traverse` |
| `durationMs` | Time on page for `page_visit`; load duration for `page_view` |
| `loadNetworkMs`, `loadServerMs`, `loadDomMs` | Initial-load timing breakdown |
| `elementTag`, `elementSelector`, `elementTags`, `mouseButton`, `pageX`, `pageY` | Clicked element (CSS selector and `data-otel-*` attributes, never its text) and position |
| `viewportWidth`, `viewportHeight` | Window size |

Rows are append-only through the function. Through the data API each user can
read only their own rows; administrators query the full table in Fabric, for
example in the SQL analytics endpoint:

```sql
SELECT pageName, COUNT(*) AS views, AVG(CAST(durationMs AS bigint)) AS avgMs
FROM dbo.WebAnalyticsEvents WHERE eventType = 'page_visit'
GROUP BY pageName ORDER BY views DESC;

-- Activity per person
SELECT userEmail, userName, COUNT(*) AS events, MAX(occurredAt) AS lastSeen
FROM dbo.WebAnalyticsEvents
GROUP BY userEmail, userName ORDER BY events DESC;

-- One person's journey
SELECT occurredAt, eventType, pageName, elementSelector, durationMs
FROM dbo.WebAnalyticsEvents WHERE userEmail = 'jeff.card@gov.bc.ca'
ORDER BY occurredAt;
```

Delivery is best effort. A batch that fails is dropped with a console warning
and never affects the user, and the final time-on-page of a closed tab is not
recorded (an SDK limitation).

Query with Write permission on the app item:

```powershell
npx rayfin telemetry query "customEvents | where timestamp > ago(1h) | summarize count() by name" --timespan PT1H --json
npx rayfin telemetry query "dependencies | where timestamp > ago(1h) | summarize count(), avg(duration) by name, success" --timespan PT1H --json
npx rayfin telemetry query "traces | where message has 'registry.function' | order by timestamp desc | take 20" --timespan PT1H --json
```

To view telemetry in the Fabric portal (KQL Queryset or Real-Time Dashboard), see
[Viewing app telemetry in Microsoft Fabric](docs/VIEWING_TELEMETRY_IN_FABRIC.md).

Disabling telemetry deletes the Application Insights resource and its history.
Do it only on purpose.
## Development

Install dependencies from the workspace root only:

```powershell
npm install
npm run dev
```

`npm run dev` follows Rayfin's normal workspace-aware development workflow. It
needs Azure Functions Core Tools; run `npx rayfin dev functions apply` once to
install them with consent.

`npm run dev:frontend` runs only Vite. With `packages/frontend/.env.local`
generated by `npx rayfin env --framework vite`, it uses the deployed Fabric
backend and functions through CLI-backed sign-in. This is how the live
verification above was done. Without that configuration it shows the protected
configuration screen, not a working database.

If the machine's default Node version is unsupported (the workspace needs
Node.js 22.13 or later; CI uses Node 22), use a supported version without
changing the global installation:

```powershell
npm exec --yes --package=node@22 -- npm run typecheck
npm exec --yes --package=node@22 -- npm run build
```

## Validation

Run the gates serially because typecheck/build share workspace outputs:

```powershell
npm run typecheck
npm run typecheck:e2e
npm run build
npm run lint
npm test                    # frontend (Vitest) + backend (node:test)
npm run test:coverage       # the same tests; fails if coverage is under 80%
npm run validate:functions
npm run test:e2e:install    # once: downloads Chromium for Playwright
npm run test:e2e            # browser + accessibility tests (Playwright, axe-core)
```

Run `npm run test:functions` for only the backend suites; it builds the
functions package first.

The pipeline in `.github/workflows/ci.yml` runs all of these on every pull
request, with coverage, and runs `npm audit` against production dependencies.
The deployment workflows are described in [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).
Its `Results` job is the single required check in the `main` ruleset: changes reach `main` only through a squash-merged pull
request that has one approval, resolved conversations, a passing `Results`
check and no High or Critical CodeQL alerts (CodeQL runs through the
organization's default setup). Commits on `main` must be signed; GitHub signs
squash merges itself. Pull requests from forks don't run CI: a maintainer
reviews the change and re-opens it from a branch in this repository. [`SECURITY.md`](SECURITY.md) sets out how vulnerabilities are triaged and
how fast they are fixed. Renovate ([`renovate.json`](renovate.json), extending the
bcgov preset) proposes dependency updates. Rayfin and Fabric runtime packages
are proposed only when approved on its Dependency Dashboard.

`npm run test:e2e` builds the production frontend into `dist-e2e`, serves it
with `vite preview`, and drives it in Chromium (desktop, plus a phone layout
for the accessibility checks). The tests answer backend, geocoder and map-tile
calls themselves (`e2e/support/`), so they need no Fabric workspace, and they
sign in by restoring a stored Rayfin session. Any request to an unexpected
service, and any Content Security Policy violation, fails the run. Set
`E2E_BASE_URL` to test an app that is already being served.

| Area | Covered by |
| --- | --- |
| Sign-in gate, B.C. branding, configuration and error states | `src/components/auth-gate.component.spec.tsx`, `src/Root.spec.tsx` |
| Registry flows: create, edit, scope switch, delegated manager, revoke, seeding visibility | `src/App.spec.tsx` |
| Project form validation and lat/long points | `src/components/registry/project-form.spec.tsx` |
| Leaflet map: pins, popups, focus, fit bounds, location list, empty state, invalid-coordinate filtering, failed-tile retry | `src/components/registry/project-map.spec.tsx`, `src/queries/project-map.spec.ts` |
| Function adapter: unwrap, paging, cursor guard, errors | `src/lib/registry-api.spec.ts` |
| Server validation (including B.C. bounds), authorization SQL, concurrency, audit, delegation limits, seeding, administrators, OpenAPI spec drift | `packages/functions/test/registry.test.mjs` |
| Rate limits, analytics retention and deletion, administrator grant/revoke and audit, API version guard | `packages/functions/test/safeguards.test.mjs` |
| Administration page, batched deletion, address-lookup limits, Content Security Policy | `src/components/admin/admin-panel.spec.tsx`, `src/lib/delete-in-batches.spec.ts`, `src/lib/geocoder.spec.ts`, `src/lib/content-security-policy.spec.ts` |
| Browser journeys: sign-in gate, create/edit/reload, conflict and rate-limit errors, history, search, delegation across two users, administrator views and tools, map, security policy | `e2e/*.spec.ts` |
| Accessibility: axe WCAG 2.2 AA scans of every screen, skip link, keyboard-only project creation, focus indicator, menu Escape | `e2e/accessibility.spec.ts` |
| Hosting security-header check | `scripts/check-security-headers.test.mjs` |
| Deployment log masking and the sign-in origin step | `scripts/report-rayfin-result.test.mjs`, `scripts/add-redirect-origin.test.mjs` |

Unit tests and isolated browser fixtures do not prove Fabric persistence or
database transaction behavior. Create/reload, edit/reload, manager
grant/revoke, history, administrator listing and the map have been exercised
live (see Fabric setup). Before production use, also test stale edits, a forced
audit-insert failure, and separate owner, manager, unrelated and administrator
sessions. Confirm that unrelated users cannot read records and that direct Data
API writes fail.

Project deletion is intentionally not exposed: the requested registry retains
its records and their history.

## Limits and interface

Current bounds: project ID 100 characters, name 200, optional description up to 4,000;
1-10 point locations inside the B.C. bounding box with labels of up to 500 characters each and a combined
serialized limit of 4,000 characters; up to 20 delegated managers. Server-side validation remains
authoritative.

The interface uses `@bcgov/design-system-react-components` 0.9.1 and
`@bcgov/bc-sans` 2.1.2. Layout wrappers, rather than component `className`
overrides, align the supplied Header, controls and Footer. Coordinates remain
text drafts until validation so blanks, negative signs and full numeric
precision are not silently converted or clamped by a numeric control.

## Repository structure

```text
.
├── .agents/skills/          Rayfin template skills for coding agents (one folder per capability)
├── .github/
│   ├── CODEOWNERS           Reviews needed for administrators, limits, API version and data model
│   ├── ISSUE_TEMPLATE/      Vulnerability remediation form, private reporting link
│   └── workflows/
│       ├── ci.yml           Pull request gates and the single required `Results` check
│       ├── deploy.yml       Manual deployment to Fabric as the managed identity
│       └── deploy-preview.yml  Rayfin preview (no changes) on pull requests
├── docs/
│   ├── API.md               Calling the registry API from other systems
│   ├── DEPLOYMENT.md        Deploying from a workstation or GitHub Actions
│   ├── OPERATIONS.md        Administrators, retention, limits, alerts, recovery, releases
│   └── VIEWING_TELEMETRY_IN_FABRIC.md  Querying telemetry in the Fabric portal
├── e2e/                     Playwright browser and accessibility tests
│   └── support/             In-memory backend, geocoder and map-tile stubs, sign-in fixtures
├── packages/
│   ├── data/src/            Rayfin entities (database tables)
│   ├── frontend/            React and Vite app
│   │   ├── public/          Static files: favicon, OpenAPI specification
│   │   └── src/
│   │       ├── components/admin/     Administration page
│   │       ├── components/registry/  Project form and map
│   │       ├── hooks/       Auth and theme contexts
│   │       ├── lib/         Rayfin client, registry API adapter, telemetry, analytics, CSP, geocoder
│   │       ├── queries/     Map data and basemap settings
│   │       ├── services/    Rayfin sign-in
│   │       └── test/        Test setup
│   ├── functions/           Trusted server functions
│   │   ├── src/             Authorization, SQL, validation, rate limits, analytics, geocoder
│   │   └── test/            Backend tests (node:test)
│   └── shared/src/          Browser-safe contracts shared by the app and functions
├── rayfin/rayfin.yml        Fabric services, protected hosting, sign-in redirect list
└── scripts/                 App scripts and the template's own self-tests
    └── __fixtures__/        Fixtures for the template self-tests
```

| Folder | What it holds |
| --- | --- |
| `.agents/skills/` | Guidance from the Rayfin template for coding agents: how to choose capabilities, design the UI, validate and deploy. `AGENTS.md` at the root points to them. Not used at runtime. |
| `.github/workflows/` | `ci.yml` runs on every pull request: typecheck, lint, unit tests with coverage, the API contract check, build, browser and accessibility tests, the script tests and `npm audit`. Its `Results` job is the only required check. `deploy.yml` is run by hand: it runs the CI gates, then previews or deploys as the managed identity through a GitHub environment. `deploy-preview.yml` runs the preview on pull requests. See [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md). |
| `.github/ISSUE_TEMPLATE/` | The form for tracking a vulnerability fix to the deadlines in [`SECURITY.md`](SECURITY.md), and a link to report a vulnerability privately. |
| `docs/` | Guides for people who call, deploy, run and monitor the app. |
| `e2e/` | Playwright tests of every screen, run against a production build. `support/` answers backend, geocoder and map-tile calls in memory, so the tests need no Fabric workspace, and fails the run on any unexpected request or Content Security Policy violation. |
| `packages/data/` | Rayfin entity classes, one file per table: projects, revisions, users, administrators and their changes, rate-limit events, web-analytics events and deletion requests. The data API gives no create, update or delete access to them; changes go through the functions. |
| `packages/frontend/` | The React app: the protected sign-in shell (`Root.tsx`, `components/auth-gate.component.tsx`), the registry (`App.tsx`), the project form and map (`components/registry/`) and the administration page (`components/admin/`). `lib/` has the Rayfin client, the function adapter, telemetry and the web-analytics sink, the Content Security Policy and the address lookup. Unit tests (`*.spec.ts(x)`) sit next to the code. `public/openapi.json` is generated. |
| `packages/functions/` | Server functions that do every write: they check who the caller is and what they may do, validate input (including the B.C. bounds and the address check), write projects and their history in one transaction, and apply rate limits and analytics retention. `BACKEND_SETUP.md` lists the backend setup and integration gates. `api-docs.json` holds the API descriptions for the OpenAPI generator, and `api-contract.json` records the contract so it can't change without an API version bump. |
| `packages/shared/` | Types and constants used by both the browser and the functions, without server-only imports. |
| `rayfin/` | `rayfin.yml` configures the Fabric services: auth (Microsoft sign-in only, protected hosting, the allowed sign-in origins), data, functions and telemetry. |
| `scripts/` | App scripts: `generate-openapi.mjs` (OpenAPI spec and API tables), `check-security-headers.mjs` (hosting header report), `setup-deploy-identity.sh` (deployment identity setup), `report-rayfin-result.mjs` (masked deployment log) and `add-redirect-origin.mjs` (keeps the hosted sign-in origin during CI deployments), each with tests. The rest are the template's own scaffolding and self-tests; see [Template self-tests](#template-self-tests). |

Root files: `package.json` (workspaces, scripts, applied packs),
`playwright.config.ts`, `tsconfig*.json`, `renovate.json` (dependency updates),
`AGENTS.md` (instructions for coding agents), `SECURITY.md`, `MATURITY_REPORT.md`
(the BC Gov repository maturity assessment), `TODO.md` and the license files.

Not in Git, created locally: `rayfin/.deployments.json` (the workspace and app of
your last `rayfin up`), `packages/frontend/.env.local` (from
`npx rayfin env --framework vite`), `node_modules/`, and build output (`dist`,
`dist-e2e`, `coverage`).

## Extending the app

New capabilities come from the template's packs, applied one at a time with
`npm run pack:add -- <pack>` (see `AGENTS.md`). File uploads and attachments
would use `npm run pack:add -- storage`; storage is still rolling out and is
not enabled in every Fabric environment yet.

## Template self-tests

`scripts/` also holds the Rayfin template's own self-tests (scaffolding, pack
combinations, template text). They check an unmodified template, so most of them
fail on this customized app and CI does not run them. The app's checks are the
ones in `.github/workflows/ci.yml`. Of the files in `scripts/`, CI runs only the
app's own script tests: `check-security-headers.test.mjs`,
`report-rayfin-result.test.mjs` and `add-redirect-origin.test.mjs`.

## License

Licensed under the [Apache License 2.0](LICENSE). The project started from
Microsoft's MIT-licensed Rayfin template; see
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
