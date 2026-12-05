# Production readiness findings

This checklist comes from a review of the code and the configuration of the app.
It does not show an audit of the Fabric hosting defaults or the tenant policies.
An item with "Verify" needs an operational check in the target Fabric workspace.

## Items that are complete

- [x] **Authentication and protected hosting:** Fabric authentication is on. Password authentication is off.
  Static assets are protected in `rayfin/rayfin.yml`.
- [x] **Project authorization:** the server functions apply owner and manager access.
  Only administrators can list all projects.
  The configured administrator emails are in `packages/functions/src/administrators.ts`.
- [x] **Input and write safety:** `packages/functions/src/validation.ts` validates and limits the project fields, coordinates, identifiers, versions and page offsets on the server.
  SQL uses bound parameters.
  In `packages/functions/src/registry.ts`, changes and revision snapshots use transactions and optimistic concurrency checks.
- [x] **Pages and errors:** the project and history lists use offset-based pages of a limited size.
  The functions return the same result envelope, with the codes `validation`, `forbidden`, `conflict`, `duplicate` and `unavailable`.
- [x] **Audit history:** the app records each project change as a snapshot, with the actor, the action, the version and the time.
  It writes the snapshot in the same transaction as the change.
- [x] **API contract:** the function shapes and limits make the OpenAPI specification and `docs/API.md`.
  `npm run openapi:check` compares the generated output with the code.
- [x] **Observability:** the app sends OpenTelemetry signals to Application Insights.
  It keeps page views, time on page and clicks in `WebAnalyticsEvents`.
  The function logs have structured operation, outcome and duration fields.
- [x] **Automated tests:** the frontend and function tests cover the user interface, authentication, analytics and the registry.
- [x] **Configuration hygiene:** `rayfin/.env` and `packages/frontend/.env.local` are local, generated files. Git ignores them.
  Their values set endpoints and Fabric identifiers.
  The `VITE_*` publishable key is public configuration. It is not a secret.
  `packages/frontend/src/lib/rayfin-client.ts` gets the runtime configuration of the deployment.
- [x] **The app declares no secrets:** `rayfin.yml` has no secrets section.
  `packages/functions/src/secrets.generated.ts` shows that the Rayfin secret registry is empty.
  `.gitignore` also excludes `rayfin/.env.secrets` and the local Functions settings.

## Remaining work

### High priority

- [x] **Set analytics privacy and retention rules.** *Done in the code:*
  - a retention period of 180 days (`ANALYTICS_RETENTION_DAYS`);
  - a purge that only administrators can do (`analyticsPurgeExpired`);
  - deletion for one person (`analyticsDeleteUser`).

  Both are on the **Administration** page. The process is in `docs/OPERATIONS.md`.
  The privacy notice and its approval were not in the scope of this change.
  *Initial finding:* `WebAnalyticsEvents` kept the ID, the email and the name of the signed-in user, and behavior events.
  The finding asked for a privacy notice and approval, the people who can query the table, a retention period and a deletion process.
  The app only added rows to the entity, and the repository had no retention policy.
  Confirm the privacy requirements of the organization before production use.
- [x] **Make the administrator configuration easy to maintain.** *Done:*
  bootstrap emails stay in the code, with CODEOWNERS review.
  Administrators add and remove daily administrators in the app by email or user ID (`registryAdminGrant`, `registryAdminRevoke`).
  `RegistryAdministratorChanges` records each change. Refer to `docs/OPERATIONS.md`.
  *Initial finding:* the three administrator emails were hard-coded in `packages/functions/src/administrators.ts`.
  The finding asked for a documented process to add and remove staff.
  It also asked to keep the allowlist as access-control configuration, not as a secret.
- [x] **Add controls against abuse.** *Done:* the SQL applies limits for each user:
  30 project writes, 300 analytics events and 20 administrator changes each minute, with a `rate_limited` result.
  The browser also limits address lookups and keeps their results for some time.
  *Verify:* the Fabric platform limits for the capacity.
  *Initial finding:* the app had no rate limits for function calls or geocoder requests.
  The finding asked for limits on registry writes, analytics ingestion and address verification.
- [x] **Verify the hosting security headers.** *Done:*
  the build adds a Content Security Policy and a referrer policy as `<meta>` tags.
  The browser tests fail for a violation.
  `npm run security:headers -- <url>` shows the headers that the host sends.
  *Verify:* run it against the deployed URL, and test the embedded Fabric sign-in.
  *Initial finding:* the repository had no Content Security Policy or security-header policy.
  The finding asked to examine the deployed headers and the Fabric hosting capabilities, and to set a policy where possible.

### Operations and delivery

- [x] **Set operational targets and alerts.** *Done:* `docs/OPERATIONS.md` gives the proposed targets, the alert queries and the response steps.
  *Verify:* make the alert rules in Azure and confirm their owners.
  *Initial finding:* Application Insights collected data, but the repository had no service targets, alert rules or runbook.
- [ ] **Verify backup and recovery.** *Partly done:* `docs/OPERATIONS.md` gives the checks and the steps of a restore test.
  An operator must still confirm the Fabric settings and do a restore test.
  *Initial finding:* the repository had no backup and restore procedure.
  The finding asked to confirm the Fabric retention, backup and restore capabilities, and to record a tested recovery process.
- [x] **Add automated delivery checks.** *Done:* `.github/workflows/ci.yml`, and the manual release workflow `.github/workflows/deploy.yml`.
  The release workflow deploys as a managed identity. It was verified end to end in December 2026. Refer to `docs/DEPLOYMENT.md`.
  *Initial finding:* the repository had root scripts for checks, but no CI workflow.
  The finding asked for a pipeline for these checks, and for an approved environment before deployment.
- [x] **Add browser regression tests.** *Done:* the Playwright tests in `e2e/` (`npm run test:e2e`).
  *Initial finding:* the repository had component and function tests, but no end-to-end browser tests.
- [x] **Do an accessibility review.** *Done (automated):* axe WCAG 2.2 AA scans of all screens and keyboard tests in `e2e/accessibility.spec.ts`.
  A manual test with a screen reader is also recommended.
  *Initial finding:* the user interface used the B.C. design system and had a skip link, but it had no automated accessibility tests.

### API lifecycle

- [x] **Decide the API versioning policy.** *Done:* semantic versioning in `packages/functions/src/api-version.ts`.
  `npm run openapi` applies it against `packages/functions/api-contract.json`. The policy is in `docs/API.md`.
  *Initial finding:* the repository had no version and deprecation policy for the function contract.
- [x] **Document the operational API limits.** *Done:* `docs/API.md` and the OpenAPI description have a generated "Service limits and retries" section and retry guidance for each error code.
  *Initial finding:* the API limits, retry guidance, authentication requirements and error codes were not easy for API users to find.

## Environment and secret handling

- Do not put secrets in `VITE_*` variables, frontend code or committed files. Users can see the browser configuration.
- If the app needs a credential for a third party, declare it with the server-side secret mechanism of Rayfin. Use it only from a function.
  Do not add a credential to this app until an integration needs it.
- Keep local `.env` files and local settings that contain secrets out of Git.
  If a credential is exposed or committed, rotate it.
- After a change to a secret or a configuration value, make sure that the deployment environment has the value.
  Do not show the value in logs or build output.
