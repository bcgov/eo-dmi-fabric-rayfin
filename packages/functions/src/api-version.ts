/**
 * Version of the function API contract published in openapi.json and docs/API.md.
 * Semantic versioning (see docs/API.md#versioning-and-deprecation):
 * - MAJOR: a breaking change, such as removing or renaming a function, input, output field or
 *   error code, adding a required input, or tightening a limit callers already rely on.
 * - MINOR: a backward-compatible addition, such as a new function, optional input, output field,
 *   error code or a looser limit.
 * - PATCH: documentation-only changes.
 * `npm run openapi` fails when the contract changed but this value did not, and records the
 * accepted contract in packages/functions/api-contract.json.
 */
// 3.0.0: server address checks gained their own limit, and granting an existing manager or
// revoking a non-manager now returns `validation` instead of writing an empty revision.
// 3.1.0: projects list `people` (emails for account IDs), revisions add `actorEmail`, administrator
// entries add `email` and `addedByEmail`, and user inputs also accept the email of someone who has opened the app.
export const API_VERSION = '3.1.0';
