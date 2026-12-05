# Operations guide

This page tells operators how to run the project registry safely.
It covers administrators, web-analytics retention, request limits, security headers, service targets and alerts, backup and recovery, and releases.

Values in this page come from code.
If a value changes, change the code first, then update this page.

## Administrators

There are two kinds of administrator.

| Kind | Where it is set | How to change it |
| --- | --- | --- |
| Bootstrap | `CONFIGURED_ADMIN_EMAILS` in `packages/functions/src/administrators.ts`. It is matched against the verified email in the sign-in token. | Make a pull request. A code owner must approve it (see `.github/CODEOWNERS`). Then deploy. |
| App-granted | The `RegistryAdministrators` table, by user ID. | An administrator opens **Administration** in the app and adds or removes the person. |

Rules:

- Keep the bootstrap list short. Use it only to recover access. Use app-granted administrators for daily work.
- The list is access-control configuration. It is not a secret. Do not put it in a secret store.
- An administrator cannot remove their own access. Another administrator must do it.
- The app can hold at most 100 app-granted administrators.
- Each grant and removal is written to `RegistryAdministratorChanges` in the same transaction. The row has the user ID, the note, the action, the actor and the time.
- To review changes, query `RegistryAdministratorChanges` in Fabric. Review the list each quarter and remove people who no longer need access.

To add an administrator:

1. Ask the person to open the registry once, so the app records their email.
2. Open **Administration**, enter their email, add a note such as their name or role, and select **Add administrator**.
3. If their email isn't found, or more than one account uses it, ask them to copy the **Microsoft account ID** from the menu under their name at the top right, and enter that instead.

### Bootstrap administrators and how they are checked

The three user-approved application administrators are
`jeff.card@gov.bc.ca`, `omprakash.2.mishra@gov.bc.ca`, and
`andrew.schwenker@gov.bc.ca`. The functions compare the host-authenticated
Rayfin base email claim against the server-owned allowlist and verify its
subject matches the runtime caller. They do not trust browser inputs, assign
workspace roles, equate Entra object IDs with app subjects, or enable dynamic
claims. These users still need normal access to open the Fabric app.

There is no public "become admin" endpoint and the first registrant is not
automatically an administrator. See
[backend setup and integration gates](../packages/functions/BACKEND_SETUP.md).

## Sample projects

**Add sample projects** is administrator-only and is shown only in development
builds and builds that set `VITE_ENABLE_SAMPLE_DATA=true` (the browser-test build
does, through `packages/frontend/.env.e2e`). Hiding the button does not remove the
`registrySeedSamples` function, which administrators can still call directly. It writes real database records
and creation history owned by the invoking administrator, skips existing
`SAMPLE-BC-001` through `SAMPLE-BC-005` references, and never overwrites existing
records. A failed batch may have committed earlier sample projects; rerun safely
to finish. Samples are explicitly fictional and use approximate community
locations, not proposed sites or actual permit records.

## People directory

`RegistryUsers` maps each account ID to the verified email from that person's sign-in. A row is written or refreshed each time someone opens the app, so the app can show emails instead of account IDs and resolve an email when an owner or administrator adds someone. People who haven't opened the app have no row and are shown by account ID. An email used by more than one account is refused when adding someone; enter the account ID instead. Each person can read only their own row through the data API.

## Web analytics: retention and deletion

`WebAnalyticsEvents` stores page views, time on page and clicks.
Each row has the user's ID, email and name.

| Control | Value | Where it is set |
| --- | --- | --- |
| Retention period | 180 days after `receivedAt` | `ANALYTICS_RETENTION_DAYS` in `packages/functions/src/analytics.ts` and `packages/shared/src/index.ts` |
| Rows deleted per call | 5,000 | `ANALYTICS_DELETE_BATCH` in `packages/functions/src/analytics.ts` |
| Who can read rows through the app's data API | Each user, their own rows only | Row policy on `WebAnalyticsEvent` |
| Who can delete rows | Administrators, through the functions below | `analyticsPurgeExpired`, `analyticsDeleteUser` |
| Deletion log | One row per deletion, written in the same transaction | `WebAnalyticsDeletions` (`scope` is `retention` or `user`) |

Signed-in users see a short notice in their account menu that pages viewed and clicks are recorded and kept for 180 days.
That notice states what the app does; it is not a formal privacy collection notice. Confirm the approved notice and privacy impact assessment before production use.

Rayfin 2.1.0 functions have no scheduled trigger, so the app applies the retention period whenever an administrator opens **Administration**.
Each visit deletes expired rows in bounded batches and shows the result. Retention therefore depends on an administrator opening that page:

1. Open **Administration** at least once a month.
2. Check the **Apply the retention period** status under **Web analytics data**.
3. If it says more expired records remain, select **Delete expired analytics**.

Retention batches that delete nothing are not logged. Every other deletion is.

To delete one person's analytics (for a deletion request):

1. Get the person's email, or their user ID if they haven't opened the app since emails were recorded.
2. Open **Administration**. Under **Delete one person's analytics**, enter the email or ID and confirm.
3. The deletion, including the user ID and the number of rows, is recorded in `WebAnalyticsDeletions`. Record the request itself in your request log.

This does not change projects or their history.

To change the retention period, change both constants, run `npm test`, and deploy.
The new period applies the next time the purge runs.

## Request limits

The functions limit each signed-in user over a sliding 60-second window.
The database counts the rows, so the limits apply across every function instance.
Each write takes a lock for its user before it counts, so parallel requests cannot pass the same count.

| Limit | Value | Counted from |
| --- | --- | --- |
| Project writes (create, update, grant, revoke) | 30 | `RegistryRevisions.actorId` |
| Analytics events | 300 | `RegistryRateEvents` (`kind` = `analytics`) |
| Administrator changes | 20 | `RegistryAdministratorChanges.actorId` |
| Server address checks (BC Address Geocoder) | 100 | `RegistryRateEvents` (`kind` = `geocoder`) |

`RegistryRateEvents` is a small counter table. Each check first deletes that user's rows older than the window, so it holds only recent activity and a count never scans the large analytics table.

Over a limit, the function returns `rate_limited` and saves nothing.
The function log line has `"outcome":"rate_limited"` at warning level.

Address checks:

- The server checks addresses with the BC Address Geocoder only during project writes, and only for new or changed addresses.
- Each check is reserved, and committed, before the geocoder is called, so a save that then fails (an unclean address or a duplicate project ID) still counts against the limit.
- In the browser, each page allows 10 address lookups per minute and reuses answers for 10 minutes (`GEOCODER_CLIENT_LIMITS` in `packages/frontend/src/lib/geocoder.ts`).

Fabric also applies its own platform limits and can return HTTP 429.
Verify the current Fabric capacity limits for the workspace before a large rollout.
To change an app limit, change `RATE_LIMITS` in `packages/functions/src/rate-limits.ts` and `packages/shared/src/index.ts`, then run `npm run openapi` to update the API documentation.

### Database indexes

Rayfin 2.1.0 data decorators cannot declare indexes, so the tables have only their primary keys and unique constraints.
The project, revision and administrator tables grow slowly and are fine at current volumes.
`WebAnalyticsEvents` grows fastest; only the retention purge and per-person deletion scan it.
If those become slow, ask a database operator to add nonclustered indexes on `WebAnalyticsEvents (receivedAt)`, `WebAnalyticsEvents (owner_id)`, `RegistryRevisions (project_id, version)` and `RegistryRevisions (actorId, occurredAt)`.
Keep a record of them, because a schema redeploy does not know about them.

## Security headers

Fabric static hosting sets the HTTP response headers. The repository cannot set them.
The build adds what it can as `<meta>` tags:

- A Content Security Policy (`packages/frontend/src/lib/content-security-policy.ts`). It allows scripts only from the app and the hashed theme script. It allows connections only to the Rayfin backend, Fabric sign-in, Application Insights and the BC Address Geocoder. It allows map tiles only from the Province of B.C. basemap (`maps.gov.bc.ca`).
- `Referrer-Policy: strict-origin-when-cross-origin`.

The browser tests fail if any page causes a policy violation or contacts an unexpected service.

A `<meta>` policy cannot set `frame-ancestors`, HSTS, `X-Content-Type-Options` or `Permissions-Policy`.
Check what the host sends after each deployment:

```bash
npm run security:headers -- <hosted app URL>
```

`rayfin up status` reports the hosted app URL. It isn't recorded in this repository.

The check fails (with `--strict`) when HSTS, `X-Content-Type-Options` or a Content Security Policy is missing.
It warns about framing, referrer and permissions policies.
If a header is missing, raise it with the Fabric platform team.

If a new feature calls another service, add its origin to `CSP_SOURCES`, then run the browser tests.
In an emergency, build with `RAYFIN_CSP=off` to remove the policy. Fix the policy and rebuild as soon as possible.

After each deployment, also test sign-in inside the Fabric portal, in a standalone browser, the map and **Find address**.
Open the browser console and check that there are no Content Security Policy errors.

## Service targets and alerts

Telemetry goes to Application Insights. See [Viewing telemetry in Fabric](VIEWING_TELEMETRY_IN_FABRIC.md) for how to query it.
These targets are a starting point. The service owner must approve them.

| Target | Objective | Measured from |
| --- | --- | --- |
| Availability | 99.5% of function calls each month do not return `unavailable` | `traces`, `registry.function` lines |
| Latency | 95% of function calls finish in less than 2 seconds | `durationMs` on `registry.function` lines |
| Browser errors | Fewer than 1% of page views have an unhandled error | `customEvents` `app.unhandled_error` and `pageViews` |

Create these alert rules on the Application Insights resource. Send them to the on-call action group.

| Alert | Query | Condition | Severity |
| --- | --- | --- | --- |
| Function failures | `traces \| where message has '"event":"registry.function"' \| extend d = parse_json(message) \| where tostring(d.outcome) == "unavailable"` | More than 5 in 15 minutes | 2 |
| Slow functions | `traces \| where message has '"event":"registry.function"' \| extend d = parse_json(message) \| summarize p95 = percentile(todouble(d.durationMs), 95)` | p95 above 2000 ms for 30 minutes | 3 |
| Rate limiting | `traces \| where message has '"outcome":"rate_limited"'` | More than 20 in 15 minutes | 3 |
| Browser errors | `customEvents \| where name == "app.unhandled_error"` | More than 10 in 15 minutes | 3 |
| No traffic | `traces \| where message has '"event":"registry.function"'` | 0 in 60 minutes during business hours | 2 |

When an alert fires:

1. Open the query in Application Insights and find the `operation` and `outcome` values.
2. For `unavailable`, read the `detail` field. It has only the SQL error number or service code.
3. For database errors, check the Fabric workspace and SQL database health. For geocoder errors, check the BC Address Geocoder status.
4. For many `rate_limited` results from one user, check for a script or a stuck browser tab. Contact the user.
5. Record the incident, the cause and the fix.

## Backup and recovery

The app data is in the Fabric SQL database: projects, revisions, administrators, administrator changes and web analytics.
Revisions hold a full snapshot of each project after each change. You can rebuild a project from its latest revision.

Before production, the service owner must:

1. Confirm the Fabric SQL database backup and point-in-time restore settings for the workspace, and the retention period.
2. Restore a copy of the database to a test workspace. Check that the row counts and the latest revisions match.
3. Record the recovery point objective, the recovery time objective, the restore steps and the test date outside this repository.
4. Repeat the restore test each year and after a major Fabric change.

## Releases

- Every pull request runs `.github/workflows/ci.yml`: typecheck, lint, unit tests, the API contract check, a production build, and the browser and accessibility tests.
- Deployments run either from a workstation with `npx rayfin up` (preview first with `npx rayfin up -n`), or from GitHub Actions with `.github/workflows/deploy.yml`, which signs in as a user-assigned managed identity through OIDC with no stored secret and has a `preview` mode that changes nothing. Pull requests also run a preview against the `test` environment (`.github/workflows/deploy-preview.yml`). `scripts/setup-deploy-identity.sh` does the one-time setup. See [DEPLOYMENT.md](DEPLOYMENT.md).
- **A Rayfin app created by a user can never be taken over by a managed identity.** Only the identity that created an app can deploy to it, so the workstation and GitHub Actions paths each deploy their own app. Don't delete and recreate the deploy identity: a new identity doesn't own the apps the old one created.
- Changes to administrators, request limits, the API version and the data model need a code owner's review (`.github/CODEOWNERS`).
