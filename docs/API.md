# Project Registry API

You can read and change registry data over HTTPS through the Rayfin functions of the app.
The web app uses the same API.

The OpenAPI 3.1 specification is in [`packages/frontend/public/openapi.json`](../packages/frontend/public/openapi.json).
The app also publishes it at `/openapi.json` on the hosted URL of the app.
The hosting is protected. Thus, you must sign in to open that URL.
The generator makes the specification and the marked tables on this page from the code. Thus, they stay the same as the code.
For more information, refer to [How this page stays current](#how-this-page-stays-current).

> **Verification status (December 3, 2026):** the operations, ranges and rules on this page agree with the deployed code. Unit tests check them.
> Nobody has tested a plain HTTP call from outside the app against the live app yet.
> The only test used an Azure CLI token without the necessary scope. The token exchange returned 401.
> Test with a token that has the correct scope before you use this flow.

## Connection values

| Setting | Where to find it |
| --- | --- |
| Base URL (`{base}` below) | `VITE_RAYFIN_API_URL`. Its format is `https://<region>.pbidedicated.windows.net/v1/tenants/<tenant-id>/workspaces/<workspace-id>/appbackends/<app-item-id>/BaaSService`. |
| Publishable key | `VITE_RAYFIN_PUBLISHABLE_KEY`. It is public and you can put it in a client. It does not give access to data alone. |
| Tenant | The Microsoft Entra tenant of the Fabric workspace. |

After a deployment, `rayfin env --framework vite` writes these values to `packages/frontend/.env.local`. `rayfin up status` also shows them.
This repository does not record them, because they are different for each workspace.

## Authentication

Each call runs as a signed-in user.
The owner, manager and administrator rules of the app apply.
There is no app-only access. There is no API key that gives access to data alone.

1. Get a **delegated** Microsoft Entra access token for the user.
   - The token must come from the tenant of the Fabric workspace.
   - The token must have the scope `https://analysis.windows.net/powerbi/api/Item.Execute.All`.
   - Request the token through an Entra app registration that can ask for that Power BI permission, for example with MSAL.
     The built-in client of the Azure CLI cannot request this scope.
   - The user must have access to the app item in the Fabric workspace.
2. Exchange the Entra token for a Rayfin session:

   ```http
   POST {base}/api/auth/v1/brokered/token
   Authorization: Bearer <entra token>
   X-Publishable-Key: <publishable key>
   ```

   The response is `{ accessToken, tokenType, expiresIn, refreshToken, scope }`.
3. Send `Authorization: Bearer <accessToken>` and the `X-Publishable-Key` header with each function call.
4. If the session expires after `expiresIn` seconds, or if a call returns 401, exchange the token again.

In TypeScript, the Rayfin SDK does the exchange and the refresh:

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

For Node.js without a browser, and for all the details, refer to `auth/direct-entra-auth.md` in the installed `@microsoft/rayfin-guide` package.
`packages/frontend/src/lib/registry-api.ts` shows the typed calls of the app.

## Call a function

Each operation is `POST {base}/functions/{name}/invoke`.
The JSON body contains the named parameters. If there are no parameters, the body is `{}`.

```bash
curl -sS -X POST "$BASE/functions/registryList/invoke" \
  -H "Authorization: Bearer $RAYFIN_TOKEN" \
  -H "X-Publishable-Key: <publishable key>" \
  -H "Content-Type: application/json" \
  -d '{"scope":"mine","offset":0}'
```

HTTP 200 tells you that the function ran.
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

A refused request also returns HTTP 200, with an `output` such as `{ "ok": false, "code": "validation", "message": "…" }`.

The platform, not the app, sends the other HTTP statuses:

| Status | Meaning |
| --- | --- |
| 401 | The session is missing or expired. |
| 403 | The platform refused access. |
| 404 | The function name does not exist. |
| 429 | The platform limited the request rate. |
| 5xx | A server error. |

The SDK also accepts `output` as a JSON string. If `output` is a string, parse it.

## Operations

<!-- BEGIN GENERATED: operations -->
| Function | Body | Who can call it | Summary |
| --- | --- | --- | --- |
| `registryContext` | `{}` | Anyone signed in | Identify the signed-in user and show if the user is an administrator |
| `registryList` | `{ scope, offset }` | Anyone; only an administrator can use `all` | List projects, newest first |
| `registryCreate` | `{ input }` | Anyone who is signed in. That person becomes the owner. | Create a project. The caller is the owner. |
| `registryUpdate` | `{ id, input, expectedVersion }` | The owner or a delegated manager | Replace the details of a project |
| `registryGrant` | `{ id, managerId, expectedVersion }` | The owner | Let another user manage a project |
| `registryRevoke` | `{ id, managerId, expectedVersion }` | The owner | Remove a manager from a project |
| `registryHistory` | `{ id, offset }` | The owner, a manager or an administrator | List the revisions of a project, newest first |
| `registrySeedSamples` | `{}` | An administrator | Add the B.C. sample projects (idempotent) |
| `analyticsRecord` | `{ events }` | Anyone who is signed in. The rows belong to the caller. | Keep a batch of web-analytics events (page views, time on page, clicks) |
| `registryAdmins` | `{}` | An administrator | List administrators |
| `registryAdminGrant` | `{ subject, note }` | An administrator | Make a user an administrator |
| `registryAdminRevoke` | `{ subject }` | An administrator | Remove an administrator that was added in the app |
| `analyticsPurgeExpired` | `{}` | An administrator | Delete web-analytics rows that are older than the retention period |
| `analyticsDeleteUser` | `{ subject }` | An administrator | Delete the web-analytics rows of one person |
<!-- END GENERATED: operations -->

Administrators can read all projects and their history.
They cannot edit or delegate a project that they do not own or manage.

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
  The check uses a bounding box, not the provincial border.
  Thus, a point near the border with Alberta, Yukon or the U.S. can pass if it is in the box.
- **Text:** the function removes the spaces at the start and the end before it checks the length. It refuses control characters.
- **Paging:** lists return the newest rows first.
  Start at `offset: 0`. Then send the request again with `nextOffset` until `nextOffset` is `null`.
- **Concurrent changes:** updates and manager changes need the current `version` of the project as `expectedVersion`.
  - A `conflict` result tells you that another user changed the project first. Read the project again and try again.
  - Each successful change adds 1 to `version` and records one revision.
- **Delegation:** `managerId` is the user ID of the other person.
  The person finds it in the menu under their name, at the top right of the app. It is also `userId` in the result of `registryContext`.
  Managers can edit the project. They cannot give or remove access.

### Error codes

<!-- BEGIN GENERATED: errors -->
| `code` | Meaning | What to do |
| --- | --- | --- |
| `validation` | The body does not obey a rule. `message` tells which rule. | Do not try again. Correct the request with the information in `message`. |
| `forbidden` | You do not have permission for this project or action. | Do not try again. Ask the project owner or an administrator for access. |
| `not_found` | No project has that `id`, or the user is not an administrator that was added in the app. | Do not try again. Examine the identifier. |
| `conflict` | `expectedVersion` is not current. | Read the project again. Apply your change to the latest `version`. Then try again one time. |
| `duplicate` | Another project already uses that `projectId`. | Do not try again. Use a different `projectId`, or use the existing record as the result. |
| `unavailable` | The database had a temporary problem. Try again after a delay. | Try reads again with exponential backoff (for example 1, 2 and 4 seconds, with no more than 3 attempts). Writes are not idempotent. Thus, before you try a write again, read the record to find if the first attempt saved it. |
| `rate_limited` | You sent too many requests in a short time. Nothing was saved. | Wait until the rate-limit window ends. Then try again. Do not try again in a fast loop. |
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

- The limits apply to each signed-in user. The database counts them in a sliding window. Thus, they apply to all function instances.
- If a user goes above a limit, the function returns `rate_limited` and does not save. Wait until the window ends before you try again.
- The platform can also return HTTP 429 before your call gets to a function. Wait and try again. If `Retry-After` is present, obey it.
- Writes are not idempotent. After a timeout or an `unavailable` result, read the record before you try a write again.
- Each call needs a current Rayfin session and the `X-Publishable-Key` header. Refer to [Authentication](#authentication).

## Versioning and deprecation

The API version is in `info.version` of the OpenAPI specification. It is also at the top of [Service limits and retries](#service-limits-and-retries).
The version uses [semantic versioning](https://semver.org/):

| Change | Version part | Examples |
| --- | --- | --- |
| Breaking | MAJOR | Remove or rename a function, an input, an output field or an error code. Add a required input. Make a limit stricter when callers depend on the old limit. |
| Backward compatible | MINOR | Add a function, an optional input, an output field or an error code. Make a limit less strict. |
| Documentation only | PATCH | Correct or clarify the text. |

Rules for changes:

1. Set the new version in `packages/functions/src/api-version.ts`. Then run `npm run openapi`.
   The generator stops with an error if the contract changed but the version did not.
   It also stops if a function was removed without a new MAJOR version.
   It records the accepted contract in `packages/functions/api-contract.json`.
2. Before a breaking change, mark the old function or field as deprecated in `packages/functions/api-docs.json`. Tell the known API users.
   Keep the old behavior for 90 days or one release cycle. Use the longer period.
3. Record each version and its changes in the pull request that makes them. Tell the API users through the support channel of the app.
4. Clients must ignore output fields that they do not know. Clients must process an unknown error code as `unavailable`.

## Read-only Data API

The Rayfin Data API (GraphQL) also gives access to `RegistryProject`, `RegistryRevision`, `RegistryAdministrator`, `RegistryAdministratorChange` and `WebAnalyticsEvent`.
This access is **read-only**. Row-level security limits it to the rows that you own.
For `RegistryAdministrator`, you can read only your own entry. For `RegistryAdministratorChange`, you can read only the changes that you made.
Use the functions for all writes, and for all data that needs manager or administrator access.

## How this page stays current

Rayfin does not publish an OpenAPI document.
Its only generated API contract is the TypeScript type `AppFunctionsSchema` in `packages/functions/src/types.ts`.
Rayfin typegen builds this type again from the function source.

`scripts/generate-openapi.mjs` makes all the other items from that type:

| Output | Source |
| --- | --- |
| Request and response schemas | `AppFunctionsSchema`, converted with `ts-json-schema-generator` |
| Ranges, lengths, page size and scopes | `BC_BOUNDS`, `LIMITS` and `LIST_SCOPES` in `packages/functions/src/validation.ts`. The functions use the same constants. |
| Server URL and publishable key | Placeholders only. The real values come from each deployment (refer to [Connection values](#connection-values)). |
| Summaries, access and error descriptions | `packages/functions/api-docs.json` |

The generator writes `packages/frontend/public/openapi.json` and the tables between the `GENERATED` markers on this page.
It runs in each build. Thus, a deployed app always serves a specification that agrees with its code.

The generator stops with an error in these conditions:

- A function is added or removed without an entry in `api-docs.json`.
- An error code is added or removed without a description.
- A function has a new input field that has no published rule.

`npm test` runs `npm run openapi:check`. This check fails if the committed specification or this page is not current.
To update them, run `npm run openapi`.
People write the text outside the markers. The generator does not change it.
