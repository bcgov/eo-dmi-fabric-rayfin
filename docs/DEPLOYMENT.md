# Deploying to Microsoft Fabric

> [!CAUTION]
> **A Rayfin app created by a user can NEVER be taken over by a managed identity.**
> **Only the identity that CREATED a Rayfin app can deploy to it, for the life of that app.**
>
> - **An app you created with `npx rayfin up` from a workstation can only ever be deployed by you.** GitHub Actions can't deploy it, even if its managed identity is a workspace Admin.
> - **An app the managed identity created can only ever be deployed by that identity.** Nobody can `rayfin up` it from a workstation.
> - **Don't delete and recreate the managed identity.** A new identity is a different principal, so it isn't the owner of the apps the old one created.
>
> To deploy from GitHub Actions, point `FABRIC_ITEM_NAME` at a **new** app name. The identity's first deployment creates the app, and the identity owns it from then on.

What we saw (Rayfin 2.1, December 2026):

| Attempt | Result |
| --- | --- |
| The managed identity deploys a user-created app, as workspace Contributor or Admin | Rayfin `403`: "Only AppBackend artifact owner can perform this operation" (the data API configuration step) |
| Reassign the app's identity through the Fabric REST API (`items/{id}/identities/default/assign`) | Fabric `400`: "Operation not supported for requested item". Fabric supports this only for some item types, not Rayfin apps |
| Rayfin's `--allow-takeover` flag | Does nothing. It sits behind a Rayfin feature flag that is off. Don't turn it on |
| The managed identity deploys an app it created | Works: first deployment creates the app, later ones update it |

## Contents

- [Two ways to deploy](#two-ways-to-deploy)
- [How the GitHub Actions deployment works](#how-the-github-actions-deployment-works)
- [One-time setup](#one-time-setup)
- [First deployment](#first-deployment)
- [Later deployments](#later-deployments)
- [Pull request previews](#pull-request-previews)
- [Keeping deployment details out of public logs](#keeping-deployment-details-out-of-public-logs)
- [Hosting security headers](#hosting-security-headers)
- [Troubleshooting](#troubleshooting)
- [Deployment record](#deployment-record)

## Two ways to deploy

| | From a workstation | From GitHub Actions |
| --- | --- | --- |
| Who signs in | You, with `npx rayfin login` | A user-assigned managed identity, through GitHub's OIDC token. No stored secret |
| Which app | The app you created | The app the identity created |
| Approval | You decide | The GitHub environment's required reviewers, if it has any |
| Workflow | none | `.github/workflows/deploy.yml` (manual), `.github/workflows/deploy-preview.yml` (pull requests, preview only) |

The two paths deploy **different apps**. Because of the ownership rule above, an
app can't move from one path to the other. Pick one path per app and stay on it.

### From a workstation

Use Node.js **22.13 or later** (CI uses Node 22), an account permitted to deploy to the intended Fabric
workspace, and the prerequisites in the installed Rayfin guide. The functions
development workflow also requires Azure Functions Core Tools.

From the workspace root, sign in, preview the approved target, and deploy only
after reviewing the preview:

```powershell
npx rayfin login
npx rayfin up -n --workspace-id <approved-workspace-id>
npx rayfin up --workspace-id <approved-workspace-id> --json
```

Rayfin records the workspace and app in `rayfin/.deployments.json` (git-ignored),
so later deployments go to the same app. Never add `--force`: it allows
destructive schema changes.

## How the GitHub Actions deployment works

```text
GitHub Actions job  --(OIDC token for environment X)-->  Microsoft Entra ID
        |                                                       |
        |  <------- access token for the managed identity ------+
        v
npx rayfin up --workspace-id <secret> --item-name <variable> --yes
        |
        v
Fabric workspace: the app the managed identity created
```

1. The job runs in a GitHub environment (`test` or `production`) and gets a
   GitHub OIDC token whose subject names the repository and that environment.
2. `azure/login` exchanges it for a token of the managed identity. The identity's
   federated credential trusts only that subject.
3. Each step that calls Rayfin asks the Azure CLI for a Fabric token, masks it,
   and passes it to `rayfin up` as `RAYFIN_TOKEN`. The token is never written to
   `GITHUB_ENV`, so other steps can't read it.
4. `rayfin up` names the workspace and the app explicitly (CI has no
   `rayfin/.deployments.json`) and passes `--yes`, which reuses the app with that
   name or creates it. `--yes` would also approve assigning a capacity to a
   workspace without one, so only target workspaces that already have capacity.

`deploy.yml` runs every CI gate first (it calls `ci.yml`), then:

| Step | `mode: preview` | `mode: deploy` |
| --- | --- | --- |
| Check the environment's secrets and `FABRIC_ITEM_NAME` | yes | yes |
| `rayfin up --dry-run` and report the result | yes | yes |
| Add the hosted app's origin to the sign-in redirect list (in the runner only) | no | yes |
| `rayfin up --yes` and report the result | no | yes |
| Report the hosting security headers | no | yes |

## One-time setup

You need, for each GitHub environment:

- a user-assigned managed identity with a federated credential for that environment;
- the Fabric tenant setting that lets service principals call Fabric APIs;
- a role for the identity in the target Fabric workspace;
- the GitHub environment, with its secrets and variable.

`scripts/setup-deploy-identity.sh` does all of it except the tenant setting.
Run it from Bash (Git Bash or WSL on Windows) after `az login` and
`gh auth login`, with `--dry-run` first:

```bash
scripts/setup-deploy-identity.sh -g <resource-group> -n <identity-name> \
  -e test -w <fabric-workspace-id> --item-name <new-app-name> --dry-run
```

| Option | Meaning |
| --- | --- |
| `-g`, `-n` | Resource group and name of the managed identity. It gets no Azure role assignments |
| `-e` | GitHub environment: `test` or `production` |
| `-w` | Fabric workspace the app deploys to |
| `--item-name` | Sets `FABRIC_ITEM_NAME`. Use a **new** name; the identity's first deployment creates the app |
| `--app-url` | Sets `APP_URL` after the first deployment (see [First deployment](#first-deployment)) |
| `--workspace-role` | `Contributor` (default) is enough. `Member` and `Admin` are allowed but not needed |
| `--fabric-group` | Adds the identity to the security group the tenant setting is scoped to (you must own the group) |
| `--reviewer` | Required reviewer for the environment; repeatable. Without it, the environment's reviewers are kept as they are (a new environment gets you) |
| `--allow-pull-requests` | Lets pull request runs use the environment, for the preview workflow |
| `-s`, `-r` | Azure subscription (default: current) and repository (default: `bcgov/eo-dmi-fabric-rayfin`) |
| `--skip-github` | Azure and Fabric only |

Every step checks what exists first, so it's safe to re-run. It restores your
Azure CLI subscription when it finishes.

### What the script sets up

**Federated credential.** The subject must match the `sub` claim of GitHub's
OIDC token exactly. bcgov repositories use GitHub's immutable, ID-based subjects,
for example `repo:<owner>@<owner-id>/<repo>@<repo-id>:environment:test`, not the
older `repo:<owner>/<repo>:environment:test`. The script reads the right prefix
from `GET repos/<owner>/<repo>/actions/oidc/customization/sub`. A mismatch fails
sign-in with `AADSTS700213`.

**Fabric workspace role.** Added through the Fabric REST API. Contributor can
create and update apps; the ownership rule, not the role, decides which app the
identity can deploy.

**GitHub environment.**

| Name | Kind | Value |
| --- | --- | --- |
| `AZURE_CLIENT_ID` | secret | The managed identity's client ID |
| `AZURE_TENANT_ID` | secret | The Microsoft Entra tenant |
| `FABRIC_WORKSPACE_ID` | secret | The target workspace |
| `APP_URL` | secret | The hosted app's address, after the first deployment |
| `FABRIC_ITEM_NAME` | variable | The app name the identity creates and owns |
| `RAYFIN_TOKEN_RESOURCE` | variable, optional | Token audience. Default `https://api.fabric.microsoft.com` |

The identifiers are **secrets**, not variables, because GitHub prints a step's
environment values in the public log before the step can mask them. Secrets are
masked everywhere.

Deployment branch policy: `main`, plus `refs/pull/*/merge` with
`--allow-pull-requests` (a `pull_request` run has that ref, not the branch name).

### Fabric tenant setting

A Fabric administrator must turn on **Service principals can call Fabric public
APIs** (formerly "Service principals can use Fabric APIs"), for the whole
organization or for a security group that contains the identity. Workspace
access alone isn't enough. The setting is on by default for new tenants, and it
is on for the identity used here. If a preview fails with `401` or `403` when it
signs in to Fabric, ask a Fabric administrator to check it.

## First deployment

GitHub lists a manually run workflow under **Actions** only once its file is on
the default branch, so `deploy.yml` must be on `main` first.

1. In GitHub, run **Actions > Deploy** with your environment and `mode: preview`.
   It changes nothing and shows whether the identity can sign in and reach the
   workspace.
2. Run it again with `mode: deploy`. The identity creates the app named by
   `FABRIC_ITEM_NAME` and owns it from now on. The log warns that `APP_URL` is
   not set; that's expected the first time.
3. Find the hosted address. Signed in as someone with access to the workspace,
   open the app in the Fabric portal, or read it from the deployment status API:

   ```bash
   az rest --method get --resource https://api.fabric.microsoft.com \
     --url "https://api.fabric.microsoft.com/v1/workspaces/<workspace-id>/appBackends/<item-id>/__private/deploy/status" \
     --query hostingUrl --output tsv
   ```

4. Save it as the `APP_URL` secret (re-run the setup script with `--app-url`, or
   `gh secret set APP_URL --env <environment>`).
5. Give the people who use the app access to it in Fabric, as for any Fabric
   app. Workspace members already have it.

## Later deployments

Run **Actions > Deploy** with `mode: preview`, check the result, then
`mode: deploy`. Deployments run one at a time per environment and are never
cancelled part-way.

### Why the hosted origin is added before each deployment

`rayfin up` sends `services.auth.allowedRedirectUris` from `rayfin/rayfin.yml`
to the app **before** it uploads the static site, and adds the hosted origin
only after a successful upload. The committed `rayfin.yml` leaves the hosted
origin out, because it names the deployment's host. So a deployment from a
fresh checkout would drop the hosted app's sign-in origin, and leave it dropped
if the upload failed.

The **Keep the hosted app's sign-in origin** step runs
`node scripts/add-redirect-origin.mjs "$APP_URL"`, which adds the origin to the
runner's copy of `rayfin.yml` before `rayfin up`. It never prints the origin and
the change is never committed.

## Pull request previews

`.github/workflows/deploy-preview.yml` runs `rayfin up --dry-run` against the
`test` environment on pull requests that change the app. It shows whether the
change would deploy, and changes nothing. It skips forks and bot pull requests.

> [!WARNING]
> **Pull request code runs with the identity's Fabric token for the test workspace.**
> A pull request can also edit the workflow, so anyone who can push a branch to
> this repository can act as the identity in that workspace. Either add required
> reviewers to the `test` environment, so every run waits for approval, or keep
> the test workspace free of anything that matters. Today the `test` environment
> has no required reviewers. Never use `--allow-pull-requests` on `production`.

The preview is not a required check.

## Keeping deployment details out of public logs

Logs of a public repository are public. The workflows:

- keep identifiers in environment secrets (see above);
- send Rayfin's JSON output to a file, then print only its status through
  `scripts/report-rayfin-result.mjs`. That script masks every value under an
  identifying key (IDs, URLs, keys, workspace, item, host, tenant, user and similar)
  before printing anything, and prints the reason, hint, error and failed steps
  of a failed result;
- mask the Fabric token, delete the result files, and sign out of Azure at the end.

Don't add `echo`, `--verbose` or `set -x` to these steps. If a value leaks, delete
the run's logs (**Actions > the run > ... > Delete all logs**).

## Hosting security headers

After a deployment, `scripts/check-security-headers.mjs` reports the headers the
hosted app returns. It is report-only: Fabric hosting controls these headers, not
this app. On the last deployment, HSTS passed; `X-Content-Type-Options` and
`Content-Security-Policy` were missing; framing, referrer and permissions policies
were warnings. Add `--strict` to the step to make it a gate once Fabric returns
every required header. See [OPERATIONS.md](OPERATIONS.md).

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `403` "Only AppBackend artifact owner can perform this operation" | The identity is deploying an app it didn't create | Use a new `FABRIC_ITEM_NAME`. The app can't be taken over (see the top of this page) |
| `400` "Operation not supported for requested item" when reassigning an identity | Fabric doesn't support identity reassignment for Rayfin apps | Same as above |
| `AADSTS700213: No matching federated identity record found` | The federated credential's subject doesn't match the token | Re-run the setup script; it reads the subject format from GitHub |
| `401` or `403` signing in to Fabric | Tenant setting off for the identity, or no workspace role | Ask a Fabric administrator about the tenant setting; re-run the setup script |
| Job rejected: "branch is not allowed to deploy to the environment" | The environment's branch policy has no rule for this ref | Run from `main`; for pull requests, re-run the setup script with `--allow-pull-requests` |
| Job waits for approval | The environment has required reviewers | A reviewer approves the run in GitHub |
| "Set the ... secret" or "Set the FABRIC_ITEM_NAME variable" | The environment is not configured | Re-run the setup script |
| Sign-in on the hosted app fails after a deployment | The hosted origin was dropped from the redirect list | Set the `APP_URL` secret and redeploy |
| Preview blocked by preflight checks | A Rayfin check failed, for example the connector check | Run `npx rayfin up -n` locally against the same workspace to see which check |
| `Rayfin result: ***` or other masked words in the log | A value under an identifying key was also a common word | Add the word to `PLAIN_VALUES` in `scripts/report-rayfin-result.mjs` |

## Deployment record

The workstation-deployed app is in a Fabric workspace the project team approved. Workspace,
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
