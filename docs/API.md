# Project Registry API

You can read and change registry data over HTTPS through the app's Rayfin functions, the same API the web app uses.

The OpenAPI 3.1 specification is in [`packages/frontend/public/openapi.json`](../packages/frontend/public/openapi.json).
It is also published with the app at `/openapi.json` on the app's hosted URL.
Both the specification and the marked tables on this page are generated from code, so they can't drift. See [How this page stays current](#how-this-page-stays-current).
The app's hosting is protected, so you must sign in to open that URL.

> **Verification status (December 3, 2026):** the operations, ranges and rules below match the deployed code and are checked by unit tests.
> Calling the API with plain HTTP from outside the app has not been verified against the live app yet.
> The one attempt used an Azure CLI token without the required scope, and the token exchange returned 401.
> Test with a correctly scoped token before relying on this flow.

## Connection values

| Setting | Where to find it |
| --- | --- |
| Base URL (`{base}` below) | `VITE_RAYFIN_API_URL`. It has the form `https://<region>.pbidedicated.windows.net/v1/tenants/<tenant-id>/workspaces/<workspace-id>/appbackends/<app-item-id>/BaaSService`. |
| Publishable key | `VITE_RAYFIN_PUBLISHABLE_KEY`. It's public and safe to embed, but it unlocks nothing on its own. |
| Tenant | The Microsoft Entra tenant of the Fabric workspace. |

After a deployment, `rayfin env --framework vite` writes these values to `packages/frontend/.env.local`, and `rayfin up status` shows them.
They aren't recorded in this repository: they belong to whichever workspace the app is deployed to.

## Authentication

Every call runs as a signed-in user.
The same owner, manager and administrator rules apply as in the app.
There is no app-only access and no API key that unlocks data on its own.

1. Get a **delegated** Microsoft Entra access token for the user.
   - It must come from the Fabric workspace's tenant.
   - It must have the scope `https://analysis.windows.net/powerbi/api/Item.Execute.All`.
   - Request it through an Entra app registration that is allowed to ask for that Power BI permission, for example with MSAL.
     The Azure CLI's built-in client can't request this scope.
   - The user needs access to the app item in the Fabric workspace.
2. Exchange the Entra token for a Rayfin session:

   ```http
   POST {base}/api/auth/v1/brokered/token
   Authorization: Bearer <entra token>
   X-Publishable-Key: <publishable key>
   ```

   The response is `{ accessToken, tokenType, expiresIn, refreshToken, scope }`.
3. Send `Authorization: Bearer <accessToken>` and the `X-Publishable-Key` header on every function call.
   Exchange the token again when the session expires after `expiresIn` seconds or a call returns 401.

In TypeScript, the Rayfin SDK does the exchange and refresh for you:

```ts
import { RayfinClient } from '@microsoft/rayfin-client';
import { browserSession } from '@microsoft/rayfin-auth';
import { functionsService } from '@microsoft/rayfin-functions';
import { signInWithEntraToken } from '@microsoft/rayfin-auth-provider-fabric';
import type { AppFunctionsSchema } from '@rayfin-app/functions/types';

const client = RayfinClient.create({
  baseUrl,
  publishableKey,
  auth: browserSession(),
  services: { functions: functionsService<AppFunctionsSchema>() },
});
await signInWithEntraToken(client.auth, { entraToken });
const page = await client.functions.registryList.invoke({ scope: 'mine', offset: 0 });
```

For Node.js without a browser, and for full details, see `auth/direct-entra-auth.md` in the installed `@microsoft/rayfin-guide` package.
`packages/frontend/src/lib/registry-api.ts` shows the app's own typed calls.

## Calling a function

Every operation is `POST {base}/functions/{name}/invoke`.
The JSON body holds the named parameters, or `{}` when there are none.

```bash
curl -sS -X POST "$BASE/functions/registryList/invoke" \
  -H "Authorization: Bearer $RAYFIN_TOKEN" \
  -H "X-Publishable-Key: <publishable key>" \
  -H "Content-Type: application/json" \
  -d '{"scope":"mine","offset":0}'
```

HTTP 200 means the function ran.
The result is in `output`:

```json
{
  "functionName": "registryList",
  "invocationId": "7c76975c-…",
  "status": "Succeeded",
  "output": { "ok": true, "value": { "items": [], "nextOffset": null } },
  "errors": []
}
```

A rejected request still returns HTTP 200, with an `output` such as `{ "ok": false, "code": "validation", "message": "…" }`.

Other HTTP statuses come from the platform, not the app:

| Status | Meaning |
| --- | --- |
| 401 | The session is missing or has expired. |
| 403 | Access was refused. |
| 404 | The function name doesn't exist. |
| 429 | The request was throttled. |
| 5xx | A server error. |

The SDK also accepts `output` sent as a JSON string, so parse `output` when it is a string.

## Operations

<!-- BEGIN GENERATED: operations -->
| Function | Body | Who can call it | Summary |
| --- | --- | --- | --- |
| `registryContext` | `{}` | Anyone signed in | Identify the signed-in user and whether they are an administrator |
| `registryList` | `{ scope, offset }` | Anyone; `all` needs an administrator | List projects, newest first |
| `registryCreate` | `{ input }` | Anyone signed in, who becomes the owner | Create a project owned by the caller |
| `registryUpdate` | `{ id, input, expectedVersion }` | The owner or a delegated manager | Replace a project's details |
| `registryGrant` | `{ id, managerId, expectedVersion }` | The owner | Let another user manage a project |
| `registryRevoke` | `{ id, managerId, expectedVersion }` | The owner | Remove a manager from a project |
| `registryHistory` | `{ id, offset }` | The owner, a manager or an administrator | List a project's revisions, newest first |
| `registrySeedSamples` | `{}` | An administrator | Load the B.C. sample projects (idempotent) |
| `analyticsRecord` | `{ events }` | Anyone signed in; rows are attributed to the caller | Store a batch of web-analytics events (page views, time on page, clicks) |
| `registryAdmins` | `{}` | An administrator | List administrators |
| `registryAdminGrant` | `{ subject, note }` | An administrator | Make a user an administrator |
| `registryAdminRevoke` | `{ subject }` | An administrator | Remove an app-granted administrator |
| `analyticsPurgeExpired` | `{}` | An administrator | Delete web-analytics rows older than the retention period |
| `analyticsDeleteUser` | `{ subject }` | An administrator | Delete one person's web-analytics rows |
<!-- END GENERATED: operations -->

Administrators can read every project and its history, but they can't edit or delegate projects they don't own or manage.

<!-- BEGIN GENERATED: shapes -->
A `ProjectInput` has `locations`, `projectId`, `name`, `description`; each location has `label`, `address`, `latitude`, `longitude`.

A `Project` has `locations`, `people`, `id`, `ownerId`, `managers`, `version`, `createdAt`, `updatedAt`, `updatedBy`, `projectId`, `name`, `description`.

A `Revision` has `snapshot`, `id`, `projectId`, `version`, `action`, `actorId`, `actorEmail`, `at`:
- `action` is `created`, `updated`, `manager_granted`, `manager_revoked`.
- `snapshot` is the project as it was after that change.
<!-- END GENERATED: shapes -->

### Rules and limits

<!-- BEGIN GENERATED: limits -->
| Rule | Value |
| --- | --- |
| `latitude` | 48.2 to 60 |
| `longitude` | -139.1 to -114 (west is negative) |
| Locations per project | 1 to 10, 4,000 characters combined |
| Location `label` | 1 to 500 characters |
| Location `address` | optional, up to 300 characters; must match the [BC Address Geocoder](https://geocoder.api.gov.bc.ca/addresses.json) with score 90+ at `CIVIC_NUMBER` or `SITE` precision, and is replaced with the geocoder's `fullAddress` |
| `projectId` | 1 to 100 characters, unique |
| `name` | 1 to 200 characters |
| `description` | 0 to 4,000 characters |
| `scope` | `mine` or `all` |
| Page size | 100 rows; `offset` 0 to 1,000,000 |
| Managers per project | up to 20; `managerId` 1 to 200 characters |
<!-- END GENERATED: limits -->

- **Locations** are WGS 84 decimal-degree points.
  The check uses a bounding box, not the provincial border, so a point just across the Alberta, Yukon or U.S. border can pass if it is still inside the box.
- **Text** is trimmed before its length is checked, and control characters are rejected.
- **Paging:** lists return rows newest first.
  Start at `offset: 0`, then repeat with `nextOffset` until it is `null`.
- **Concurrent changes:** updates and manager changes need the project's current `version` as `expectedVersion`.
  - A `conflict` result means someone else changed the project first, so read it again and retry.
  - Each successful change increases `version` by 1 and records one revision.
- **Delegation:** `managerId` is the other person's user ID.
  They can find it in the app by opening the signed-in user menu (top right), or as `userId` from `registryContext`.
  Managers can edit the project but can't give or remove access.

### Error codes

<!-- BEGIN GENERATED: errors -->
| `code` | Meaning | What to do |
| --- | --- | --- |
| `validation` | The body broke one of the rules; `message` says which. | Don't retry. Fix the request using `message`. |
| `forbidden` | You don't have permission for this project or action. | Don't retry. Ask the project owner or an administrator for access. |
| `not_found` | There is no project with that `id`, or the user isn't an administrator granted in the app. | Don't retry. Check the identifier. |
| `conflict` | `expectedVersion` is out of date. | Read the project again, reapply your change to the latest `version`, then retry once. |
| `duplicate` | Another project already uses that `projectId`. | Don't retry. Use a different `projectId`, or treat the existing record as the result. |
| `unavailable` | The database had a temporary problem; retry with backoff. | Retry reads with exponential backoff (for example 1, 2 and 4 seconds, at most 3 attempts). Before retrying a write, read the record to check whether the first attempt was saved, because writes aren't idempotent. |
| `rate_limited` | You sent too many requests in a short time. Nothing was saved. | Wait for the rate-limit window to pass, then retry. Don't retry in a tight loop. |
<!-- END GENERATED: errors -->

## Service limits and retries

<!-- BEGIN GENERATED: service-limits -->
API version: **3.1.0**.

| Limit | Value |
| --- | --- |
| Project writes (`registryCreate`, `registryUpdate`, `registryGrant`, `registryRevoke`, and each project `registrySeedSamples` adds) | 30 per user per 60 seconds |
| Server address checks with the BC Address Geocoder (each new or changed address in `registryCreate` or `registryUpdate`, counted even when the save then fails) | 100 per user per 60 seconds |
| Analytics events (`analyticsRecord`) | 300 per user per 60 seconds, in batches of 1 to 50 |
| Administrator changes (`registryAdminGrant`, `registryAdminRevoke`) | 20 per administrator per 60 seconds; at most 100 app-granted administrators |
| Address verification | Only inside project writes, for new or changed addresses (up to 10 per write), so the project-write limit also bounds it |
| List and history pages | 100 rows per page; `offset` 0 to 1,000,000 |
| Web-analytics retention | 180 days after `receivedAt`; `analyticsPurgeExpired` and `analyticsDeleteUser` delete up to 5,000 rows per call |
<!-- END GENERATED: service-limits -->

- Limits apply to each signed-in user, counted in the database over a sliding window, so they hold across all function instances.
- Over a limit, the function returns `rate_limited` and saves nothing. Wait for the window to pass before you try again.
- The platform can also return HTTP 429 before your call reaches a function. Wait and retry, and honour `Retry-After` when it is present.
- Writes aren't idempotent. After a timeout or `unavailable` result, read the record before you retry a write.
- Every call needs a current Rayfin session and the `X-Publishable-Key` header. See [Authentication](#authentication).

## Versioning and deprecation

The API version is in `info.version` of the OpenAPI specification and at the top of [Service limits and retries](#service-limits-and-retries).
It follows [semantic versioning](https://semver.org/):

| Change | Version part | Examples |
| --- | --- | --- |
| Breaking | MAJOR | Remove or rename a function, input, output field or error code. Add a required input. Make a limit stricter in a way callers already depend on. |
| Backward compatible | MINOR | Add a function, an optional input, an output field or an error code. Make a limit less strict. |
| Documentation only | PATCH | Fix or clarify wording. |

Rules for changes:

1. Set the new version in `packages/functions/src/api-version.ts`, then run `npm run openapi`.
   The generator stops with an error when the contract changed but the version did not, or when a function was removed without a new MAJOR version.
   It records the accepted contract in `packages/functions/api-contract.json`.
2. Before a breaking change, mark the old function or field as deprecated in `packages/functions/api-docs.json` and announce it to known API users.
   Keep the old behaviour for at least 90 days, or one release cycle if that is longer.
3. Record each version and its changes in the pull request that makes them, and tell API users through the app's support channel.
4. Clients must ignore output fields they don't know, and handle error codes they don't know as `unavailable`.

## Read-only Data API

The Rayfin Data API (GraphQL) also exposes `RegistryProject`, `RegistryRevision`, `RegistryAdministrator`, `RegistryAdministratorChange` and `WebAnalyticsEvent`.
These are **read-only**, and row-level security limits them to rows you own (for `RegistryAdministrator`, your own entry; for `RegistryAdministratorChange`, changes you made).
Use the functions above for every write, and for anything that needs manager or administrator visibility.

## How this page stays current

Rayfin doesn't publish an OpenAPI document.
Its only generated API contract is the TypeScript type `AppFunctionsSchema` in `packages/functions/src/types.ts`, which Rayfin typegen rebuilds from the function source.

`scripts/generate-openapi.mjs` builds everything else from that type:

| Output | Source |
| --- | --- |
| Request and response schemas | `AppFunctionsSchema`, converted with `ts-json-schema-generator` |
| Ranges, lengths, page size and scopes | `BC_BOUNDS`, `LIMITS` and `LIST_SCOPES` in `packages/functions/src/validation.ts`, the same constants the functions enforce |
| Server URL and publishable key | Placeholders only; the real values come from each deployment (see [Connection values](#connection-values)) |
| Summaries, access and error descriptions | `packages/functions/api-docs.json` |

The generator writes `packages/frontend/public/openapi.json` and the tables between the `GENERATED` markers on this page.
It runs in every build, so a deployed app always serves a matching spec.

It stops with an error when:
- a function is added or removed without a matching entry in `api-docs.json`;
- an error code is added or removed without a description;
- a function takes a new input field that has no published rule.

`npm test` runs `npm run openapi:check`, which fails when the committed spec or this page is out of date.
Run `npm run openapi` to refresh them.
Text outside the markers is still written by hand.