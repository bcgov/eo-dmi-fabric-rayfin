# Production readiness findings

Code-reviewed against the current app implementation and configuration. This is
a checklist, not a claim that Fabric's hosting defaults or tenant policies were
audited. Items marked "verify" need an operational check in the target Fabric
workspace.

## Already in place

- [x] **Authentication and protected hosting:** Fabric authentication is enabled,
  password authentication is disabled, and static assets are protected in
  `rayfin/rayfin.yml`.
- [x] **Project authorization:** server functions enforce owner/manager access
  and administrator-only all-project listing. The configured administrator
  emails are in `packages/functions/src/administrators.ts`.
- [x] **Input and write safety:** server-side project fields, coordinates,
  identifiers, versions, and page offsets are validated and bounded in
  `packages/functions/src/validation.ts`. SQL uses bound parameters;
  mutations and revision snapshots are transactional and use optimistic
  concurrency checks in `packages/functions/src/registry.ts`.
- [x] **Pagination and errors:** project and history lists use bounded
  offset-based pages. Functions return a consistent result envelope with
  validation, forbidden, conflict, duplicate, and unavailable codes.
- [x] **Audit history:** project changes are recorded as snapshots with actor,
  action, version, and timestamp in the same transaction as the mutation.
- [x] **API contract:** function shapes and limits generate the OpenAPI
  specification and `docs/API.md`; `npm run openapi:check` checks generated
  output against the implementation.
- [x] **Observability:** the app sends OpenTelemetry signals to Application
  Insights and stores page views, time-on-page, and click events in
  `WebAnalyticsEvents`. Function logs use structured operation, outcome, and
  duration fields.
- [x] **Automated tests:** frontend and function tests cover UI, auth, analytics,
  and registry behavior.
- [x] **Configuration hygiene:** `rayfin/.env` and
  `packages/frontend/.env.local` are generated/local and ignored by Git.
  Their values configure endpoints and Fabric identifiers. The `VITE_*`
  publishable key is public configuration, not a secret. Deployment runtime
  configuration is resolved by `packages/frontend/src/lib/rayfin-client.ts`.
- [x] **No app secrets are currently declared:** `rayfin.yml` has no secrets
  section and `packages/functions/src/secrets.generated.ts` confirms the
  Rayfin secret registry is empty. `.gitignore` also excludes
  `rayfin/.env.secrets` and local Functions settings.

## Remaining work

### High priority

- [x] **Set analytics privacy and retention rules.** *Done in code:* 180-day
  retention (`ANALYTICS_RETENTION_DAYS`), administrator-only purge
  (`analyticsPurgeExpired`) and per-person deletion (`analyticsDeleteUser`),
  both on the Administration page; process in `docs/OPERATIONS.md`. The
  privacy notice and approval are out of scope for this change.
  *Original finding:* `WebAnalyticsEvents`
  stores the signed-in user's ID, email, and name as well as behavior events.
  Define the privacy notice/approval, who may query the table, a retention
  period, and a deletion/purge process. The entity is append-only through the
  app and no retention policy was found in the repository. Confirm applicable
  organizational privacy requirements before production use.
- [x] **Make administrator configuration maintainable.** *Done:* bootstrap
  emails stay in code under CODEOWNERS review; everyday administrators are
  granted and removed in the app by email or user ID (`registryAdminGrant`, `registryAdminRevoke`),
  audited in `RegistryAdministratorChanges`. See `docs/OPERATIONS.md`.
  *Original finding:* The three admin
  emails are hard-coded in `packages/functions/src/administrators.ts`. Decide
  how authorized staff are added/removed and documented; move this
  deployment-specific allowlist to an appropriate managed configuration if
  supported, or keep it in code with controlled review and redeployment.
  Treat the allowlist as access-control configuration, not a secret.
- [x] **Check abuse controls.** *Done:* per-user limits enforced in SQL
  (30 project writes, 300 analytics events, 20 administrator changes per
  minute; `rate_limited` result), and client-side address-lookup limits and
  caching. *Verify:* Fabric platform limits for the capacity.
  *Original finding:* No application-level rate limiting was found
  for function calls or geocoder requests. Verify Fabric/Rayfin limits and
  configure suitable throttling or quotas for registry writes, analytics
  ingestion, and address verification. Add app-level controls if platform
  limits do not meet the need.
- [x] **Verify hosting security headers.** *Done:* the build adds a Content
  Security Policy and referrer policy as `<meta>` tags; browser tests fail on
  any violation; `npm run security:headers -- <url>` reports the headers the
  host sends. *Verify:* run it against the deployed URL and test embedded
  Fabric sign-in.
  *Original finding:* No CSP or security-header policy is
  defined in the repository. Inspect the deployed response headers and
  Fabric hosting capabilities; configure an appropriate Content Security
  Policy and other headers where supported, then test embedded Fabric sign-in
  and map/geocoder resources against it.

### Operations and delivery

- [x] **Set operational targets and alerts.** *Done:* proposed targets,
  alert queries and response steps in `docs/OPERATIONS.md`. *Verify:* create
  the alert rules in Azure and confirm owners.
  *Original finding:* Application Insights collection
  exists, but no SLOs, alert rules, or on-call/runbook configuration were found
  in the repository. Define availability/error/latency targets, alert owners,
  and response steps; verify the rules in the target workspace.
- [ ] **Verify backup and recovery.** *Partly done:* the checks and restore
  test steps are in `docs/OPERATIONS.md`. The Fabric settings and a tested
  restore still need an operator.
  *Original finding:* No backup/restore procedure is documented
  here. Confirm Fabric data retention, backup, and restore capabilities for
  the app database and revision history, and record a tested recovery process
  outside the app repository if those settings are managed in Fabric.
- [x] **Add automated delivery checks.** *Done:* `.github/workflows/ci.yml`
  and a manual release workflow, `.github/workflows/deploy.yml`, which deploys as a
  managed identity (verified end to end in December 2026; see `docs/DEPLOYMENT.md`).
  *Original finding:* Root scripts provide typecheck, build,
  lint, tests, and OpenAPI validation, but no `.github/workflows` CI workflow
  is present. Add a pipeline to run the appropriate gates on changes and
  protect deployment behind an approved environment/release step.
- [x] **Add browser-level regression coverage.** *Done:* Playwright suite in
  `e2e/` (`npm run test:e2e`).
  *Original finding:* Component and function tests
  exist, but no dedicated automated end-to-end browser suite was found. Cover
  sign-in gating, project create/update, manager delegation, admin all-project
  access, history, and map navigation in a suitable test environment.
- [x] **Run an accessibility review.** *Done (automated):* axe WCAG 2.2 AA
  scans of every screen and keyboard tests in `e2e/accessibility.spec.ts`.
  A manual screen-reader pass is still recommended.
  *Original finding:* The UI uses the B.C. design system and
  includes a skip link, but no dedicated automated accessibility test suite
  was found. Check keyboard operation, focus order, screen-reader labels,
  contrast, and representative WCAG 2.2 AA criteria.

### API lifecycle

- [x] **Decide the API versioning policy.** *Done:* semantic versioning in
  `packages/functions/src/api-version.ts`, enforced by `npm run openapi`
  against `packages/functions/api-contract.json`; policy in `docs/API.md`.
  *Original finding:* OpenAPI is generated and kept in
  sync, but no explicit version/deprecation policy was found for the Rayfin
  function contract. Document how breaking changes will be announced and
  handled before external clients depend on it.
- [x] **Document operational API limits.** *Done:* generated "Service limits
  and retries" section and retry guidance per error code in `docs/API.md` and
  the OpenAPI description.
  *Original finding:* The API has a 100-row page size,
  offset pagination, bounded offsets, and function-level input limits. Make
  these limits, retry guidance, authentication requirements, and error
  semantics easy for API consumers to find in the generated API documentation.

## Environment and secret handling

- Keep secrets out of `VITE_*` variables, frontend code, and committed files;
  browser configuration is visible to users.
- When a third-party credential is needed, declare it using Rayfin's
  server-side secret mechanism and access it only from a function. Do not add a
  credential to this app until there is an actual integration that requires it.
- Continue to keep local `.env` files and secret-bearing local settings ignored.
  Rotate any credential if it is ever exposed or committed.
- For any future secret/config change, verify the value is set in the intended
  deployment environment without printing it in logs or build output.
