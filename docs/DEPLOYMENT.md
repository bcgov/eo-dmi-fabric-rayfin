# Deploy to Microsoft Fabric

> [!CAUTION]
> **A managed identity can NEVER take over a Rayfin app that a user created.**
> **Only the identity that CREATED a Rayfin app can deploy to it, for the life of that app.**
>
> - **If you create an app with `npx rayfin up` from a workstation, only you can deploy it.** GitHub Actions cannot deploy it, also when its managed identity is a workspace Admin.
> - **If the managed identity creates an app, only that identity can deploy it.** Nobody can deploy it with `rayfin up` from a workstation.
> - **Do not delete the managed identity and make it again.** A new identity is a different principal. It is not the owner of the apps that the old identity created.
>
> To deploy from GitHub Actions, set `FABRIC_ITEM_NAME` to a **new** app name. The first deployment of the identity creates the app. After that, the identity is the owner of the app.

These are the results of tests with Rayfin 2.1 in December 2026:

| Test | Result |
| --- | --- |
| The managed identity deploys an app that a user created. The identity is workspace Contributor or Admin. | Rayfin `403`: "Only AppBackend artifact owner can perform this operation" (in the data API configuration step) |
| Assign a different identity to the app with the Fabric REST API (`items/{id}/identities/default/assign`) | Fabric `400`: "Operation not supported for requested item". Fabric supports this operation only for some item types. It does not support it for Rayfin apps. |
| The Rayfin `--allow-takeover` flag | No effect. A Rayfin feature flag controls it, and the flag is off. Do not turn it on. |
| The managed identity deploys an app that it created | Success. The first deployment creates the app. The subsequent deployments update it. |

## Contents

- [Two ways to deploy](#two-ways-to-deploy)
- [How the GitHub Actions deployment works](#how-the-github-actions-deployment-works)
- [One-time setup](#one-time-setup)
- [First deployment](#first-deployment)
- [Subsequent deployments](#subsequent-deployments)
- [Pull request previews](#pull-request-previews)
- [Deployment details and public logs](#deployment-details-and-public-logs)
- [Hosting security headers](#hosting-security-headers)
- [Troubleshooting](#troubleshooting)
- [Deployment record](#deployment-record)

## Two ways to deploy

| | From a workstation | From GitHub Actions |
| --- | --- | --- |
| Who signs in | You, with `npx rayfin login` | A user-assigned managed identity, with the GitHub OIDC token. No stored secret. |
| Which app | The app that you created | The app that the identity created |
| Approval | You | The required reviewers of the GitHub environment, if it has reviewers |
| Workflow | None | `.github/workflows/deploy.yml` (manual) and `.github/workflows/deploy-preview.yml` (pull requests, preview only) |

The two ways deploy **different apps**.
Because of the ownership rule, an app cannot move from one way to the other.
Select one way for each app and use only that way.

### From a workstation

You must have:

- Node.js 22.13 or later. CI uses Node 22.
- An account with permission to deploy to the approved Fabric workspace.
- The prerequisites in the installed Rayfin guide.
- Azure Functions Core Tools, for the functions development workflow.

Do these steps from the workspace root:

1. Sign in:

   ```powershell
   npx rayfin login
   ```

2. Do a preview of the deployment to the approved workspace:

   ```powershell
   npx rayfin up -n --workspace-id <approved-workspace-id>
   ```

3. Examine the preview.
4. If the preview is correct, deploy:

   ```powershell
   npx rayfin up --workspace-id <approved-workspace-id> --json
   ```

Rayfin records the workspace and the app in `rayfin/.deployments.json`. Git ignores this file.
Thus, the subsequent deployments go to the same app.

> [!WARNING]
> Do not add `--force`. It allows schema changes that can delete data.

Use the direct hosting URL from Rayfin, or the link to the app in the Fabric portal.
Protected hosting and Microsoft sign-in stay on. Password access and anonymous access stay off.

## How the GitHub Actions deployment works

```text
GitHub Actions job  --(OIDC token for environment X)-->  Microsoft Entra ID
        |                                                       |
        |  <------- access token for the managed identity ------+
        v
npx rayfin up --workspace-id <secret> --item-name <variable> --yes
        |
        v
Fabric workspace: the app that the managed identity created
```

1. The job runs in a GitHub environment (`test` or `production`).
   It gets a GitHub OIDC token. The subject of the token contains the repository and the environment.
2. `azure/login` exchanges this token for a token of the managed identity.
   The federated credential of the identity trusts only that subject.
3. Each step that calls Rayfin gets a Fabric token from the Azure CLI.
   The step masks the token and gives it to `rayfin up` as `RAYFIN_TOKEN`.
   The step does not write the token to `GITHUB_ENV`. Thus, other steps cannot read it.
4. `rayfin up` gets the workspace and the app name from the command, because CI has no `rayfin/.deployments.json`.
   The `--yes` flag uses the app with that name. If the app does not exist, Rayfin creates it.

> [!CAUTION]
> The `--yes` flag also approves the assignment of a capacity to a workspace that has no capacity.
> Use only target workspaces that already have a capacity.

`deploy.yml` runs all the CI checks first (it calls `ci.yml`). Then it does these steps:

| Step | `mode: preview` | `mode: deploy` |
| --- | --- | --- |
| Check the secrets and `FABRIC_ITEM_NAME` of the environment | Yes | Yes |
| Run `rayfin up --dry-run` and show the result | Yes | Yes |
| Add the origin of the hosted app to the sign-in redirect list (in the runner only) | No | Yes |
| Run `rayfin up --yes` and show the result | No | Yes |
| Show the hosting security headers | No | Yes |

## One-time setup

You must have these items for each GitHub environment:

- A user-assigned managed identity, with a federated credential for that environment.
- The Fabric tenant setting that lets service principals call Fabric APIs.
- A role for the identity in the target Fabric workspace.
- The GitHub environment, with its secrets and its variable.

`scripts/setup-deploy-identity.sh` makes all of these items, but not the tenant setting.

1. Open Bash (Git Bash or WSL on Windows).
2. Sign in with `az login` and `gh auth login`.
3. Run the script with `--dry-run` first:

   ```bash
   scripts/setup-deploy-identity.sh -g <resource-group> -n <identity-name> \
     -e test -w <fabric-workspace-id> --item-name <new-app-name> --dry-run
   ```

4. Examine the output. If it is correct, run the same command without `--dry-run`.

| Option | Meaning |
| --- | --- |
| `-g`, `-n` | The resource group and the name of the managed identity. The identity gets no Azure role assignments. |
| `-e` | The GitHub environment: `test` or `production` |
| `-w` | The Fabric workspace for the deployment |
| `--item-name` | Sets `FABRIC_ITEM_NAME`. Use a **new** name. The first deployment of the identity creates the app. |
| `--app-url` | Sets `APP_URL` after the first deployment (refer to [First deployment](#first-deployment)) |
| `--workspace-role` | `Contributor` (default) is sufficient. You can use `Member` or `Admin`, but they are not necessary. |
| `--fabric-group` | Adds the identity to the security group of the tenant setting. You must be an owner of the group. |
| `--reviewer` | A required reviewer for the environment. You can use this option more than one time. If you do not use it, the script keeps the current reviewers. A new environment gets you as the reviewer. |
| `--allow-pull-requests` | Lets pull request runs use the environment, for the preview workflow |
| `-s`, `-r` | The Azure subscription (default: current) and the repository (default: `bcgov/eo-dmi-fabric-rayfin`) |
| `--skip-github` | Does only the Azure and Fabric steps |

Each step of the script first checks what exists. Thus, you can run the script again safely.
At the end, the script sets your Azure CLI subscription back to its initial value.

### What the script sets up

**Federated credential.** The subject must be the same as the `sub` claim of the GitHub OIDC token.
bcgov repositories use the immutable, ID-based subjects of GitHub, for example
`repo:<owner>@<owner-id>/<repo>@<repo-id>:environment:test`.
They do not use the old format `repo:<owner>/<repo>:environment:test`.
The script gets the correct prefix from `GET repos/<owner>/<repo>/actions/oidc/customization/sub`.
If the subject is not correct, sign-in fails with `AADSTS700213`.

**Fabric workspace role.** The script adds the role with the Fabric REST API.
Contributor can create and update apps.
The ownership rule, not the role, controls which app the identity can deploy.

**GitHub environment.**

| Name | Kind | Value |
| --- | --- | --- |
| `AZURE_CLIENT_ID` | Secret | The client ID of the managed identity |
| `AZURE_TENANT_ID` | Secret | The Microsoft Entra tenant |
| `FABRIC_WORKSPACE_ID` | Secret | The target workspace |
| `APP_URL` | Secret | The address of the hosted app, after the first deployment |
| `FABRIC_ITEM_NAME` | Variable | The name of the app that the identity creates and owns |
| `RAYFIN_TOKEN_RESOURCE` | Variable, optional | The token audience. The default is `https://api.fabric.microsoft.com`. |

The identifiers are **secrets**, not variables.
GitHub shows the environment values of a step in the public log before the step can mask them. GitHub masks secrets everywhere.

The deployment branch policy allows `main`.
With `--allow-pull-requests`, it also allows `refs/pull/*/merge`. A `pull_request` run has this ref, not the branch name.

### Fabric tenant setting

A Fabric administrator must turn on **Service principals can call Fabric public APIs**.
The old name of this setting is "Service principals can use Fabric APIs".
The setting must apply to the full organization, or to a security group that contains the identity.
Access to the workspace is not sufficient.

The setting is on by default for new tenants. It is on for the identity of this app.
If a preview fails with `401` or `403` during the Fabric sign-in, ask a Fabric administrator to examine the setting.

## First deployment

GitHub shows a manual workflow under **Actions** only when the workflow file is on the default branch.
Thus, `deploy.yml` must be on `main` first.

1. In GitHub, run **Actions > Deploy**. Select your environment and `mode: preview`.
   The preview does not change Fabric. It shows if the identity can sign in and connect to the workspace.
2. Run the workflow again with `mode: deploy`.
   The identity creates the app with the name in `FABRIC_ITEM_NAME`. After that, the identity is the owner of the app.
   The log shows a warning that `APP_URL` is not set. This is correct for the first deployment.
3. Find the hosted address. Sign in with an account that has access to the workspace. Then do one of these steps:
   - Open the app in the Fabric portal.
   - Get the address from the deployment status API:

     ```bash
     az rest --method get --resource https://api.fabric.microsoft.com \
       --url "https://api.fabric.microsoft.com/v1/workspaces/<workspace-id>/appBackends/<item-id>/__private/deploy/status" \
       --query hostingUrl --output tsv
     ```

4. Save the address as the `APP_URL` secret.
   Run the setup script again with `--app-url`, or run `gh secret set APP_URL --env <environment>`.
5. Give the users of the app access to it in Fabric, as for all Fabric apps. Workspace members already have access.

## Subsequent deployments

1. Run **Actions > Deploy** with `mode: preview`.
2. Examine the result.
3. Run **Actions > Deploy** with `mode: deploy`.

The deployments for one environment run one at a time. GitHub does not cancel a deployment before it ends.

### Why the workflow adds the hosted origin before each deployment

`rayfin up` sends `services.auth.allowedRedirectUris` from `rayfin/rayfin.yml` to the app **before** it uploads the static site.
It adds the hosted origin only after a successful upload.
The committed `rayfin.yml` does not contain the hosted origin, because the origin identifies the deployment host.
Thus, a deployment from a new checkout removes the sign-in origin of the hosted app.
If the upload fails, the origin stays removed.

The **Keep the hosted app's sign-in origin** step runs `node scripts/add-redirect-origin.mjs "$APP_URL"`.
This script adds the origin to the copy of `rayfin.yml` in the runner, before `rayfin up`.
The script does not show the origin. Nobody commits the change.

## Pull request previews

`.github/workflows/deploy-preview.yml` runs `rayfin up --dry-run` against the `test` environment.
It runs for pull requests that change the app. It shows if the change can deploy, and it does not change Fabric.
It does not run for forks or for pull requests from bots.

> [!WARNING]
> **Pull request code runs with the Fabric token of the identity for the test workspace.**
> A pull request can also change the workflow.
> Thus, a person who can push a branch to this repository can act as the identity in that workspace.
> Do one of these steps:
>
> - Add required reviewers to the `test` environment. Then each run waits for approval.
> - Keep the test workspace free of important data.
>
> At this time, the `test` environment has no required reviewers.
> Do not use `--allow-pull-requests` for `production`.

The preview is not a required check.

## Deployment details and public logs

The logs of a public repository are public. The workflows protect the deployment details:

- The identifiers are environment secrets (refer to [GitHub environment](#what-the-script-sets-up)).
- The workflows write the JSON output of Rayfin to a file. Then `scripts/report-rayfin-result.mjs` shows only its status.
  Before it shows a line, the script masks each value under an identifying key, for example IDs, URLs, keys, workspace, item, host, tenant and user.
  For a failed result, it shows the reason, the hint, the error and the failed steps.
- The workflows mask the Fabric token. At the end, they delete the result files and sign out of Azure.

> [!CAUTION]
> Do not add `echo`, `--verbose` or `set -x` to these steps. They can show identifiers in the public log.
> If a value is in a log, delete the logs of the run: **Actions > the run > ... > Delete all logs**.

## Hosting security headers

After a deployment, `scripts/check-security-headers.mjs` shows the headers that the hosted app returns.
The check only shows a report. Fabric hosting controls these headers. This app does not control them.

In the last deployment:

- HSTS passed.
- `X-Content-Type-Options` and `Content-Security-Policy` were missing.
- The framing, referrer and permissions policies had warnings.

When Fabric returns all the necessary headers, add `--strict` to the step. The check then stops a deployment that fails.
For more information, refer to [OPERATIONS.md](OPERATIONS.md#security-headers).

## Troubleshooting

| Symptom | Cause | Repair |
| --- | --- | --- |
| `403` "Only AppBackend artifact owner can perform this operation" | The identity deploys an app that it did not create. | Use a new `FABRIC_ITEM_NAME`. Nobody can take over the app (refer to the caution at the top of this page). |
| `400` "Operation not supported for requested item" when you assign a different identity | Fabric does not support a change of identity for Rayfin apps. | The same repair as for the `403` error. |
| `AADSTS700213: No matching federated identity record found` | The subject of the federated credential is not the same as the subject of the token. | Run the setup script again. It gets the subject format from GitHub. |
| `401` or `403` during the Fabric sign-in | The tenant setting is off for the identity, or the identity has no workspace role. | Ask a Fabric administrator about the tenant setting. Run the setup script again. |
| GitHub refuses the job: "branch is not allowed to deploy to the environment" | The branch policy of the environment has no rule for this ref. | Run the workflow from `main`. For pull requests, run the setup script again with `--allow-pull-requests`. |
| The job waits for approval | The environment has required reviewers. | A reviewer approves the run in GitHub. |
| "Set the ... secret" or "Set the FABRIC_ITEM_NAME variable" | The environment is not configured. | Run the setup script again. |
| Sign-in on the hosted app fails after a deployment | The deployment removed the hosted origin from the redirect list. | Set the `APP_URL` secret and deploy again. |
| Preflight checks stop the preview | A Rayfin check failed, for example the connector check. | Run `npx rayfin up -n` on your computer against the same workspace. It shows the check that failed. |
| `Rayfin result: ***` or other masked words in the log | A value under an identifying key was also a common word. | Add the word to `PLAIN_VALUES` in `scripts/report-rayfin-result.mjs`. |

## Deployment record

The app that was deployed from a workstation is in a Fabric workspace that the project team approved.
This repository does not record the workspace, the app item or the hosting details.
After a deployment, `rayfin up status` shows them. `rayfin/.deployments.json` keeps them on your computer. Git ignores this file.

On December 3, 2026, the last `rayfin up` from a workstation passed for runtime, data, functions and static hosting.
`rayfin up status` showed that the endpoints were available.

On December 3, 2026, a live end-to-end test used CLI-backed sign-in against this deployed backend, as an approved administrator.
The test did these steps:

1. Created a project with two latitude and longitude points, loaded the page again, and confirmed that the project was saved.
2. Edited the project, loaded the page again, and confirmed revision 2.
3. Added a manager and then removed the manager. This made revisions 3 and 4.
4. Opened the full change history: created, updated, manager added, manager removed.
5. Selected **All projects** and saw all records.
6. Opened the map and saw all 10 points.

The test record is `E2E-TEST-20261203`, with the label **[TEST]**.
The app does not let users delete a project. Thus, the record stays in the registry.

When a user was signed out, the hosted URL showed only the Microsoft sign-in gate.
After Microsoft sign-in, the hosted URL showed the registry with the Administrator role, the **All projects** tab and the sample-data action.
No automated test started the app from inside the Fabric portal.

In December 2026, GitHub Actions also deployed a separate app as the managed identity, to the `test` environment.
The first deployment created the app, and a second deployment updated it.

This repository contains no invented workspace IDs, credentials or endpoints.
The app does not start until its real runtime configuration is available.
It does not use browser storage or sample records in place of the real data.
