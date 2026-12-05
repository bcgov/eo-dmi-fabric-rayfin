# Operations guide

This page tells operators how to operate the project registry safely.
It gives the procedures for administrators, sample projects, the people directory, web-analytics retention, request limits, security headers, service targets and alerts, backup and recovery, and releases.

The values on this page come from the code.
If a value changes, change the code first. Then update this page.

## Administrators

There are two kinds of administrator.

| Kind | Where it is set | How to change it |
| --- | --- | --- |
| Bootstrap | `CONFIGURED_ADMIN_EMAILS` in `packages/functions/src/administrators.ts`. The functions compare it with the verified email in the sign-in token. | Make a pull request. A code owner must approve it (refer to `.github/CODEOWNERS`). Then deploy. |
| App-granted | The `RegistryAdministrators` table, by user ID. | An administrator opens **Administration** in the app and adds or removes the person. |

Rules:

- Keep the bootstrap list short. Use it only to recover access. Use app-granted administrators for daily work.
- The list is access-control configuration. It is not a secret. Do not put it in a secret store.
- An administrator cannot remove their own access. Another administrator must do it.
- The app can have no more than 100 app-granted administrators.
- The app writes each grant and each removal to `RegistryAdministratorChanges` in the same transaction.
  The row has the user ID, the note, the action, the actor and the time.
- To examine the changes, query `RegistryAdministratorChanges` in Fabric.
  Examine the list each quarter. Remove the people who do not need access.

To add an administrator:

1. Ask the person to open the registry one time. The app then records their email.
2. Open **Administration**.
3. Enter the email of the person and a note, for example their name or role.
4. Select **Add administrator**.
5. If the app does not find the email, or if more than one account uses it, ask the person for their **Microsoft account ID**.
   The person finds it in the menu under their name, at the top right. Enter the ID in place of the email.

### Bootstrap administrators

The three approved bootstrap administrators are
`jeff.card@gov.bc.ca`, `omprakash.2.mishra@gov.bc.ca` and `andrew.schwenker@gov.bc.ca`.

- The functions compare the base email claim from the host authentication with the allowlist on the server.
- The functions also make sure that the subject of the claim is the same as the runtime caller.
- The functions do not trust browser input. They do not assign workspace roles.
  They do not treat an Entra object ID as an app subject, and they do not use dynamic claims.
- These users also need normal access to open the Fabric app.

There is no public "become admin" endpoint. The first user to register does not become an administrator.
For more information, refer to [backend setup and integration gates](../packages/functions/BACKEND_SETUP.md).

## Sample projects

Only administrators can use **Add sample projects**.
The app shows the button only in development builds and in builds that set `VITE_ENABLE_SAMPLE_DATA=true`.
The browser-test build sets it, in `packages/frontend/.env.e2e`.

- When the button is hidden, the `registrySeedSamples` function is still available. Administrators can call it directly.
- The function writes real database records and their creation history. The administrator who calls it is the owner.
- The function does not add a sample if its reference (`SAMPLE-BC-001` to `SAMPLE-BC-005`) exists.
  It does not overwrite a record.
- If a batch fails, some sample projects can be saved. Run the function again to add the rest. This is safe.
- The samples are fictional. They use approximate community locations. They are not proposed sites or real permit records.

## People directory

`RegistryUsers` connects each account ID to the verified email from the sign-in of that person.

- The app writes or updates the row each time that the person opens the app.
  Thus, the app can show emails, not account IDs. It can also find a person by email when an owner or an administrator adds that person.
- A person who did not open the app has no row. The app shows that person by account ID.
- If more than one account uses an email, the app refuses that email. Enter the account ID.
- Through the Data API, each person can read only their own row.

## Web analytics: retention and deletion

`WebAnalyticsEvents` keeps page views, time on page and clicks.
Each row has the ID, the email and the name of the user.

| Control | Value | Where it is set |
| --- | --- | --- |
| Retention period | 180 days after `receivedAt` | `ANALYTICS_RETENTION_DAYS` in `packages/functions/src/analytics.ts` and `packages/shared/src/index.ts` |
| Rows deleted in each call | 5,000 | `ANALYTICS_DELETE_BATCH` in `packages/functions/src/analytics.ts` |
| Who can read rows through the Data API of the app | Each user, their own rows only | Row policy on `WebAnalyticsEvent` |
| Who can delete rows | Administrators, through the functions below | `analyticsPurgeExpired`, `analyticsDeleteUser` |
| Deletion log | One row for each deletion, in the same transaction | `WebAnalyticsDeletions` (`scope` is `retention` or `user`) |

The account menu of each signed-in user shows a short notice.
The notice tells the user that the app records the pages viewed and the clicks, and keeps them for 180 days.
The notice tells what the app does. It is not a formal privacy collection notice.
Before production use, confirm the approved notice and the privacy impact assessment.

### Apply the retention period

Rayfin 2.1.0 functions have no scheduled trigger.
Thus, the app applies the retention period each time an administrator opens **Administration**.
Each visit deletes the expired rows in batches of a limited size and shows the result.
The retention period works only if an administrator opens that page.

1. Open **Administration** one time each month, or more frequently.
2. Under **Web analytics data**, examine the status of **Apply the retention period**.
3. If the status tells you that more expired records remain, select **Delete expired analytics**.

The app does not log a retention batch that deletes no rows. It logs all other deletions.

### Delete the analytics of one person

Use this procedure for a deletion request.

1. Get the email of the person.
   If the person did not open the app after the app started to record emails, get their user ID.
2. Open **Administration**.
3. Under **Delete one person's analytics**, enter the email or the ID, and confirm.
4. The app records the deletion in `WebAnalyticsDeletions`, with the user ID and the number of rows.
   Record the request in your request log.

This procedure does not change projects or their history.

### Change the retention period

1. Change the two constants.
2. Run `npm test`.
3. Deploy.

The new period applies the next time that the purge runs.

## Request limits

The functions limit each signed-in user in a sliding window of 60 seconds.
The database counts the rows. Thus, the limits apply to all function instances.
Each write locks the rows of its user before it counts. Thus, parallel requests cannot use the same count.

| Limit | Value | Counted from |
| --- | --- | --- |
| Project writes (create, update, grant, revoke) | 30 | `RegistryRevisions.actorId` |
| Analytics events | 300 | `RegistryRateEvents` (`kind` = `analytics`) |
| Administrator changes | 20 | `RegistryAdministratorChanges.actorId` |
| Server address checks (BC Address Geocoder) | 100 | `RegistryRateEvents` (`kind` = `geocoder`) |

`RegistryRateEvents` is a small counter table.
Each check first deletes the rows of that user that are older than the window.
Thus, the table has only recent activity, and a count does not scan the large analytics table.

If a user goes above a limit, the function returns `rate_limited` and does not save.
The function log line has `"outcome":"rate_limited"` at the warning level.

Address checks:

- The server checks addresses with the BC Address Geocoder only during project writes, and only for new or changed addresses.
- The server reserves and commits each check before it calls the geocoder.
  Thus, a check counts against the limit also when the save fails, for example for an unclean address or a duplicate project ID.
- In the browser, each page can do 10 address lookups each minute. It uses the same answers again for 10 minutes
  (`GEOCODER_CLIENT_LIMITS` in `packages/frontend/src/lib/geocoder.ts`).

Fabric also has its own platform limits and can return HTTP 429.
Before a large rollout, make sure that you know the current Fabric capacity limits for the workspace.

To change an app limit:

1. Change `RATE_LIMITS` in `packages/functions/src/rate-limits.ts` and `packages/shared/src/index.ts`.
2. Run `npm run openapi` to update the API documentation.

### Database indexes

Rayfin 2.1.0 data decorators cannot declare indexes.
Thus, the tables have only their primary keys and unique constraints.

- The project, revision and administrator tables increase slowly. Their performance is satisfactory at the current volumes.
- `WebAnalyticsEvents` increases fastest. Only the retention purge and the deletion for one person scan it.

If these operations become slow, ask a database operator to add nonclustered indexes on:

- `WebAnalyticsEvents (receivedAt)`;
- `WebAnalyticsEvents (owner_id)`;
- `RegistryRevisions (project_id, version)`;
- `RegistryRevisions (actorId, occurredAt)`.

Keep a record of these indexes. A schema deployment does not know about them.

## Security headers

Fabric static hosting sets the HTTP response headers. The repository cannot set them.
The build adds the headers that it can as `<meta>` tags:

- A Content Security Policy (`packages/frontend/src/lib/content-security-policy.ts`):
  - scripts only from the app and the hashed theme script;
  - connections only to the Rayfin backend, Fabric sign-in, Application Insights and the BC Address Geocoder;
  - map tiles only from the Province of B.C. basemap (`maps.gov.bc.ca`).
- `Referrer-Policy: strict-origin-when-cross-origin`.

The browser tests fail if a page causes a policy violation or connects to an unexpected service.

A `<meta>` policy cannot set `frame-ancestors`, HSTS, `X-Content-Type-Options` or `Permissions-Policy`.
After each deployment, examine the headers that the host sends:

```bash
npm run security:headers -- <hosted app URL>
```

`rayfin up status` gives the hosted app URL. This repository does not record it.

- With `--strict`, the check fails if HSTS, `X-Content-Type-Options` or a Content Security Policy is missing.
- The check shows warnings about framing, referrer and permissions policies.
- If a header is missing, tell the Fabric platform team.

If a new feature calls another service, add its origin to `CSP_SOURCES`. Then run the browser tests.

> [!CAUTION]
> In an emergency, you can build with `RAYFIN_CSP=off` to remove the policy.
> This removes a security control. Correct the policy and build again as soon as possible.

After each deployment, also do these tests:

1. Sign in inside the Fabric portal.
2. Sign in in a standalone browser.
3. Open the map.
4. Use **Find address**.
5. Open the browser console. Make sure that there are no Content Security Policy errors.

## Service targets and alerts

Telemetry goes to Application Insights. For the queries, refer to [Viewing telemetry in Fabric](VIEWING_TELEMETRY_IN_FABRIC.md).
These targets are a starting point. The service owner must approve them.

| Target | Objective | Measured from |
| --- | --- | --- |
| Availability | 99.5% of function calls each month do not return `unavailable` | `traces`, `registry.function` lines |
| Latency | 95% of function calls finish in less than 2 seconds | `durationMs` on `registry.function` lines |
| Browser errors | Less than 1% of page views have an unhandled error | `customEvents` `app.unhandled_error` and `pageViews` |

Make these alert rules on the Application Insights resource. Send them to the on-call action group.

| Alert | Query | Condition | Severity |
| --- | --- | --- | --- |
| Function failures | `traces \| where message has '"event":"registry.function"' \| extend d = parse_json(message) \| where tostring(d.outcome) == "unavailable"` | More than 5 in 15 minutes | 2 |
| Slow functions | `traces \| where message has '"event":"registry.function"' \| extend d = parse_json(message) \| summarize p95 = percentile(todouble(d.durationMs), 95)` | p95 more than 2000 ms for 30 minutes | 3 |
| Rate limits | `traces \| where message has '"outcome":"rate_limited"'` | More than 20 in 15 minutes | 3 |
| Browser errors | `customEvents \| where name == "app.unhandled_error"` | More than 10 in 15 minutes | 3 |
| No traffic | `traces \| where message has '"event":"registry.function"'` | 0 in 60 minutes during business hours | 2 |

When an alert starts:

1. Open the query in Application Insights. Find the `operation` and `outcome` values.
2. For `unavailable`, read the `detail` field. It has only the SQL error number or the service code.
3. For database errors, examine the health of the Fabric workspace and the SQL database.
   For geocoder errors, examine the status of the BC Address Geocoder.
4. If one user has many `rate_limited` results, look for a script or a browser tab that does not stop. Speak to the user.
5. Record the incident, the cause and the repair.

## Backup and recovery

The app data is in the Fabric SQL database: projects, revisions, administrators, administrator changes and web analytics.
Each revision has a full snapshot of the project after the change. You can build a project again from its latest revision.

Before production, the service owner must:

1. Confirm the backup and point-in-time restore settings of the Fabric SQL database for the workspace, and the retention period.
2. Restore a copy of the database to a test workspace. Make sure that the row counts and the latest revisions are the same.
3. Record these items outside this repository: the recovery point objective, the recovery time objective, the restore steps and the test date.
4. Do the restore test again each year and after a major Fabric change.

## Releases

- Each pull request runs `.github/workflows/ci.yml`: typecheck, lint, unit tests, the API contract check, a production build, and the browser and accessibility tests.
- There are two ways to deploy. For the procedures, refer to [DEPLOYMENT.md](DEPLOYMENT.md).
  - From a workstation, with `npx rayfin up`. Do a preview first with `npx rayfin up -n`.
  - From GitHub Actions, with `.github/workflows/deploy.yml`.
    It signs in as a user-assigned managed identity through OIDC, with no stored secret.
    Its `preview` mode does not change Fabric.
- Each pull request also runs a preview against the `test` environment (`.github/workflows/deploy-preview.yml`).
- `scripts/setup-deploy-identity.sh` does the one-time setup for GitHub Actions.
- Changes to administrators, request limits, the API version and the data model need a review by a code owner (`.github/CODEOWNERS`).

> [!WARNING]
> **A managed identity can NEVER take over a Rayfin app that a user created.**
> Only the identity that created an app can deploy to it. Thus, the workstation and GitHub Actions each deploy their own app.
> Do not delete the deploy identity and make it again. A new identity is not the owner of the apps that the old identity created.
