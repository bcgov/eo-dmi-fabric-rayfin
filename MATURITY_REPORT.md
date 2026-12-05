# Repository Compliance and Maturity Assessment

## Executive summary

- **Repository:** `bcgov/eo-dmi-fabric-rayfin` (the proof of concept of the Fabric Rayfin project registry)
- **Assessment date:** `2026-12-04`
- **Overall compliance score:** `62.5%` (5.0 of 8 scored dimensions; Dimension 9 is N/A)
- **Maturity level:** `Level 3 - Defined`
- **Report prepared by:** Claude Code, with the `github-repo-setup` skill | **Next review:** 2027-01-04

> **Maturity scale:** Level 1 (Initial: <25%) | Level 2 (Developing: 25-49%) | Level 3 (Defined: 50-74%) | Level 4 (Managed: 75-89%) | Level 5 (Optimizing: >=90%)

> **Dimension status:** Met | Partial | Not Met | **Unverified** (the API or the data was not available; this is not a failure)

### The state that this score describes

The score has two parts:

- **The GitHub repository settings and the ruleset at the time of the assessment.** They were applied and read again on 2026-12-04.
- **The application code in the working tree at the time of the assessment.** It was **not pushed** at that time.

On the date of this assessment, upstream `main` had only `.gitignore`, `LICENSE` and `README.md`.
The file-based controls apply upstream only after a pull request merges this tree.
These controls are the CI checks, coverage, Renovate, the vulnerability process and TypeScript strictness.

*Update 2026-12-05:* pull request #1 merged this tree into `main`.

| Where | What changed in this assessment |
| --- | --- |
| **Applied on GitHub** | The squash-only merge method, the automatic deletion of branches, "always suggest updating", and the squash-commit title and body from the pull request. Workflows cannot approve pull requests. The `main` ruleset (id `28790135`, with required signed commits). The CodeQL default setup with the `extended` query suite. The `security` label. |
| **Local only, not pushed at that time** (*update 2026-12-04: then in pull request #1*) | CI changes that agree with the bcgov `github-actions` patterns:<br>• the fork gate, the coverage checks, production `npm audit` and the `Results` aggregator;<br>• `bash` with `pipefail` for each step, and actions on their current major versions without persisted credentials;<br>• in the deploy workflow (an inactive example at that time, now `.github/workflows/deploy.yml`), `azure/login` pinned to the v3.1.0 commit and variables given through `env:`. Also: `renovate.json`; the vulnerability time limits in `SECURITY.md`; `.github/ISSUE_TEMPLATE/`; `noUncheckedIndexedAccess` with the necessary code corrections; lint that fails on warnings; the `@vitest/coverage-v8` dev dependency; the README update. |

## Dimension breakdown

| Dimension | Status | Findings and notes |
| :--- | :---: | :--- |
| **1. GitHub repository settings** | `Met` | Squash only, branches deleted after merge, update suggestions on. No packages are published. |
| **2. Branch protection rules** | `Met` | An active `main` ruleset requires:<br>• a pull request with 1 approval and resolved conversations;<br>• linear history, with no force pushes and no deletion;<br>• a passing `Results` check and CodeQL;<br>• admin bypass only, through a pull request. |
| **3. Language code hygiene** | `Partial` | Full strictness, lint with zero warnings, no escapes, coverage more than 80% and enforced. Fails the zero-dependency check (`clsx`) and the no-exceptions check (a documented High advisory exception for development tools). |
| **4. OpenShift and secrets** | `Partial` | No stored secrets or passwords: Entra ID sign-in, password authentication off, OIDC in the deploy example, and secret scanning with push protection on. But there is only one environment, and no identity for each environment is in use yet. |
| **5. Dependency update automation** | `Partial` | Renovate uses the bcgov preset (7-day age, automerge, dashboard). The inheritance is traced below. The required approval stops effective automerge. The installation of the Renovate app is unverified. |
| **6. Vulnerability time limits and triage** | `Partial` | A documented process: CISA KEV, EPSS, the 24h, 1w, 2w and next-release time limits, and an issue template. The KEV check is manual. One risk acceptance is open, and the No-Exemption policy does not allow it. |
| **7. CI/CD and deployments** | `Not Met` | The deployment is a manual Rayfin CLI push to one Fabric workspace. There are no preview environments, no build-once promotion, no immutable artifact references and no health check after deployment. |
| **8. Quality checks in CI** | `Met` | All of these stop a merge through `Results`: typecheck, lint with zero warnings, unit tests with an 80% coverage limit, browser and accessibility tests, and `npm audit --omit=dev --audit-level=high`. CodeQL stops a merge through the ruleset. |
| **9. OpenShift security contexts** | `N/A` | No container workloads. Microsoft Fabric hosts the app. There are no OpenShift or Kubernetes manifests. |

## Detailed checklist

### 1. GitHub repository configuration — Met

Evidence: `gh api repos/bcgov/eo-dmi-fabric-rayfin` and GraphQL `repository { mergeCommitAllowed rebaseMergeAllowed squashMergeAllowed deleteBranchOnMerge }`, read after the change.

- [x] **Squash merge enforced.**
  - Merge commits and rebase merges were on. Both are now off.
  - Squash commits use the title and the body of the pull request.
- [x] **Automatic branch deletion.** `delete_branch_on_merge` was `false` and is now `true`.
- [x] **Update suggestions.** `allow_update_branch` was `false` and is now `true`.
- [-] **Package visibility.** N/A: the repository publishes no packages.

Related changes that were applied at the same time:

- `can_approve_pull_request_reviews` was `true` and is now `false`. Thus, a workflow token cannot satisfy the approval rule.
- The default permission of the workflow token is `read`.

### 2. Branch protection rulesets — Met

Evidence: `gh api graphql` `repository.rulesets`, read after the creation of the ruleset.
The ruleset is `main` (id `28790135`). It targets `~DEFAULT_BRANCH`, and its enforcement is `ACTIVE`.
Its model is `bcgov/quickstart-openshift` and `bcgov/renovate-config`.

- [x] **Protection of the target branch is active.** Before this change, there were no rulesets and no classic branch protection.
- [x] **Pull request required** (`PULL_REQUEST`).
- [x] **Approval required.** One approving review.
  Code-owner review is *not* required. CODEOWNERS names one person, and that person could then never merge their own pull requests.
- [x] **Conversation resolution required.**
- [x] **Linear history.** `REQUIRED_LINEAR_HISTORY` is set. Squash is the only merge method.
- [x] **Status checks.** One aggregated check is required:
  - `Results`, pinned to GitHub Actions (integration 15368);
  - branches must be current with `main`.
- [x] **No force pushes** (`NON_FAST_FORWARD`); **no deletion** (`DELETION`).
- [x] **Signed commits required** (`REQUIRED_SIGNATURES`). GitHub signs squash merges. The existing commit on `main` is verified.
- [x] **Only repository admins can bypass, in `PULL_REQUEST` mode.** Admins can override a stopped merge in a pull request. They cannot push directly to `main`.

Additional rule: `CODE_SCANNING` stops merges for CodeQL error-level alerts and for High or more severe security alerts.
CodeQL runs through the default setup that the bcgov organization turns on. It now uses the `extended` query suite.
A workflow-based CodeQL job was not added, because the default setup refuses uploads from workflows. The job would fail each pull request.

Notes:

- **At the time of the assessment, the `Results` check did not exist upstream.** The first pull request had to contain `.github/workflows/ci.yml` with the `Results` job. Otherwise, only an admin bypass could merge it. Nobody can push directly to `main` now.
- **Eight accounts have the admin role.** Thus, each of them can bypass the ruleset in a pull request. Examine whether they all need this role.
- **Renovate automerge conflicts with the approval rule** (refer to Dimension 5).

### 3. Language and code hygiene — Partial

- [x] **Strict TypeScript compilation.**
  - `tsconfig.base.json` sets `strict`, `noImplicitAny`, `strictNullChecks`, `noImplicitThis` and now `noUncheckedIndexedAccess`. All workspace packages extend it.
  - `noUncheckedIndexedAccess` found 43 unchecked index reads (3 in the functions, 6 in the frontend code, 34 in specs). All are corrected without assertions.
- [x] **Lint configured and enforced.**
  - ESLint 10 with `typescript-eslint`, the React hooks rules and the React refresh rules.
  - The `lint` script now runs `eslint . --max-warnings 0`. Thus, CI also fails on warnings.
- [x] **No diagnostic escapes.**
  - There are no instances of `@ts-ignore`, `@ts-nocheck`, `eslint-disable` or `any` in `packages/` and `e2e/`.
  - The only `@ts-expect-error` strings are fixtures in the template self-test script `scripts/kit-typecheck.test.mjs`. That script tests them.
- [x] **Test coverage of 80% or more, enforced.**

  | Package | Statements | Branches | Functions | Lines |
  | --- | --- | --- | --- | --- |
  | Frontend (Vitest, v8) | 90.7% | 84.4% | 89.0% | 93.6% |
  | Functions (`node:test`) | — | 94.0% | 100% | 99.6% |

  - `packages/frontend/vitest.config.ts` and the `test:functions:coverage` flags set limits of 80%.
  - CI runs both. For each package, a limit above the actual coverage was tested, and the run failed as necessary.
- [ ] **Zero-dependency policy.**
  - `clsx` is a utility of approximately 20 lines. It is a runtime dependency, and only the `cn()` helper of the template uses it (`packages/frontend/src/lib/utils.ts`).
  - The other runtime dependencies are large: React, Leaflet, the BC Gov design system, Tailwind, OpenTelemetry and Rayfin.
- [ ] **No central dependency exceptions.**
  - `npm audit` shows 7 High and 4 Moderate advisories. All are in development tools, from the template-pinned `@microsoft/rayfin-cli` and `@microsoft/rayfin-local-dev`.
  - `SECURITY.md` records them as an accepted risk.
  - Production dependencies: 0.

### 4. OpenShift and environment secrets — Partial

The app runs in Microsoft Fabric, not OpenShift. The score for this dimension examines how the app keeps secrets on that platform.

- [ ] **Service tokens separated for each environment.**
  - There is one deployed environment, a single Fabric workspace. A person deployed it from a workstation with interactive sign-in.
  - At the time of the assessment, identities for each environment existed only in the inactive `docs/examples/deploy-workflow.yml`.
    That example used a user-assigned managed identity for each GitHub environment (`test`, `production`), with OIDC sign-in and no stored secret.
    The example masked the deployment identifiers in the public workflow log.
  - *Update 2026-12-04, not rescored:* the workflow is now active as `.github/workflows/deploy.yml`.
    The `test` environment has its own managed identity, made by `scripts/setup-deploy-identity.sh`, and a successful end-to-end deployment.
    Its identifiers are environment secrets. `production` has no identity yet. Thus, the item stays open.
    Only the identity that creates a Rayfin app can deploy to it. Thus, the identity of each environment deploys its own app (`docs/DEPLOYMENT.md`).
- [x] **No passwords shared or used again between environments.**
  - The app has no passwords: `rayfin/rayfin.yml` sets `auth.password.enabled: false`. Users sign in with Microsoft Entra ID.
  - The functions connect to the database through the Fabric user data functions connection. The repository has no connection strings or credentials.
- [x] **Password strength.** There are no passwords to examine, for the same reason.

Controls that support this dimension upstream: secret scanning, push protection, validity checks and non-provider patterns are all on.

### 5. Dependency update automation — Partial

- [x] **Renovate configured.** `renovate.json` was added locally.
- [x] **The BC Gov preset is extended:** `github>bcgov/renovate-config#v1.1.0`.
- [x] **Minimum release age of 7 days.** This value comes from the preset. Security fixes use 3 days.
- [~] **Automerge on.**
  - The preset automerges all update types. Local rules stop the automerge of major versions and of the Rayfin and Fabric packages.
  - In practice, the required approval of the ruleset stops all Renovate pull requests until a reviewer approves them. Renovate cannot approve its own pull requests. `bcgov/quickstart-openshift` has the same conflict.
- [?] **Dependency Dashboard active.**
  - `config:recommended` turns it on.
  - The installation of the Renovate GitHub App for this repository is unverified. This check needs organization-admin access to the app installations. The dashboard shows after the configuration is on `main`.
- [x] **Preset inheritance traced** (below).

#### Analysis of the Renovate configuration inheritance

| Layer | Setting | Value |
| --- | --- | --- |
| Local `renovate.json` | `extends` | `github>bcgov/renovate-config#v1.1.0`. The custom manager of the preset keeps this pin current. |
| Local `renovate.json` | `packageRules[0]` | `matchUpdateTypes: [major]`, then `automerge: false` |
| Local `renovate.json` | `packageRules[1]` | `@microsoft/rayfin*`, `@microsoft/fabric-user-data-functions` and `@microsoft/opentelemetry-browser`, then `dependencyDashboardApproval: true`, `automerge: false`. AGENTS.md tells that the template pins these packages. Thus, nobody changes them without a review. |
| Preset `default.json` | `extends` | `config:recommended`, `group:definitelyTyped`, `group:linters`, `group:react`, `:enableVulnerabilityAlerts`, `:maintainLockFilesWeekly`, `:preserveSemverRanges`, `:semanticCommits` |
| Preset | `automerge` | `true`, for all update types. Major versions of database images are the exception. |
| Preset | `minimumReleaseAge` | `7 days`, and `3 days` for vulnerability alerts. None for lock-file maintenance or for the preset. |
| Preset | `schedule` | Monday to Thursday at all times, and Friday 00:00–16:59, America/Vancouver |
| Preset | `prConcurrentLimit` | 5, and 3 for vulnerability alerts |
| Preset | npm | One pull request for the Node.js ecosystem. Pins by version and digest are set. |
| Preset | `overrides` and `resolutions` | Off, but on for security advisories |

**Effective configuration:**

- Lock-file maintenance each week, and a waiting period of 7 days.
- Minor and patch updates are in groups and set to automerge. In practice, each group needs one approval because of the ruleset.
- Major versions are manual.
- Renovate proposes the Rayfin and Fabric runtime packages only after approval on the dashboard.

**Conflicts:** only the conflict between automerge and approval, given above.

### 6. Vulnerability time limits and triage — Partial

- [x] **Documented triage workflow.**
  - `SECURITY.md` gives the intake channels and an acknowledgement in one business day.
  - A vulnerability that is not public goes to a private advisory. A public one gets a tracking issue from `.github/ISSUE_TEMPLATE/vulnerability-remediation.yml`.
  - `config.yml` sends private reports to GitHub private vulnerability reporting, which is on.
- [~] **CISA KEV monitoring.**
  - The process makes a vulnerability in the KEV catalog Critical automatically. The issue template asks about it.
  - The check is manual. Nothing subscribes to or compares with the KEV feed automatically.
- [x] **FIRST EPSS integration.**
  - The severity is the higher of the CVSS and EPSS bands.
  - The issue template records the EPSS score.
- [~] **Time limits enforced.**
  - The time limits are documented: Critical 24h, High 1 week, Medium 2 weeks and Low the next scheduled release.
    `npm audit` (production, High and Critical) and the CodeQL ruleset rule stop merges.
  - One accepted risk is open: 7 High advisories for development only, in the template-pinned Rayfin toolchain, with a review by 2027-01-04. The No-Exemption policy of the skill counts each open exception as a gap.

### 7. CI/CD and deployments — Not Met

At the time of the assessment, `rayfin up` (Rayfin CLI) built and deployed the app into one Fabric workspace, from a workstation, after manual approval. There is no container image.

- [ ] **Preview or sandbox deployments for pull requests.** None. Each pull request runs the full browser test suite against a production build with an in-memory backend, but nothing is deployed.
  *Update 2026-12-04, not rescored:* `.github/workflows/deploy-preview.yml` now runs a Rayfin dry run against the `test` environment for pull requests. It deploys nothing. Thus, the item stays open.
- [ ] **Artifact promotion (build once).** None. The deploy workflow (`.github/workflows/deploy.yml`) builds again for each GitHub environment.
- [ ] **Immutable artifact references.** None. Deployments do not use a commit SHA or a stored build artifact.
- [ ] **Health check after deployment.** None. There is no automated check after a deployment. A person runs `npm run security:headers` manually.
  *Update 2026-12-04, not rescored:* the deploy workflow now runs the header check after each deployment. The check only gives a report. It does not stop a deployment.

### 8. Quality checks in CI — Met

Each check below runs in `.github/workflows/ci.yml` and sends its result to the required `Results` job:

- [x] **TypeScript and lint failures stop a merge.**
  - `npm run typecheck` (with `noUncheckedIndexedAccess`) and `typecheck:e2e`.
  - `npm run lint` with `--max-warnings 0`.
- [x] **Test failures stop a merge.**
  - Unit tests: 164 frontend (Vitest) and 45 functions (`node:test`).
  - 31 Playwright browser tests, with axe accessibility checks.
  - The API contract check and the script tests.
- [x] **Coverage limit enforced.** An 80% limit on statements, branches, functions and lines in the two packages.
- [x] **Transitive dependency budget.** `npm audit --omit=dev --audit-level=high`. Production has 0 advisories now.
- [x] **Security scans stop a merge.** The CodeQL default setup (extended suite) scans each pull request. The `CODE_SCANNING` rule of the ruleset stops a merge for High or more severe alerts. Secret scanning with push protection is also on.

On 2026-12-04, all the checks below passed locally:

- typecheck and `typecheck:e2e`;
- lint;
- build;
- `test:coverage`;
- 31 Playwright browser tests;
- `openapi:check`;
- the script tests;
- `npm audit --omit=dev`.

At the time of the assessment, the `Results` aggregator and CodeQL had not run upstream. Both run on the first pull request. CodeQL can raise alerts that stop it.

### 9. OpenShift security contexts — N/A

- [-] Not applicable. The repository has no OpenShift or Kubernetes workloads. Microsoft Fabric hosts the frontend and the user data functions. If the app moves to the BC Gov Private Cloud, do the assessment again.

## Scoring formula

**Compliance score (%)** = (Sum of weighted dimension scores / Total scored dimensions) × 100

- **Met** (`[x]`): 1.0 points
- **Partial** (`[~]`): 0.5 points
- **Not Met** (`[ ]`): 0.0 points
- **Unverified** (`[?]`): not in the numerator or the denominator
- **N/A** (`[-]`): not in the numerator or the denominator

All dimensions have the same weight, because no organization policy asks for a double weight.

| Dimensions | Status | Points |
| --- | --- | --- |
| 1, 2, 8 | Met | 1.0 each |
| 3, 4, 5, 6 | Partial | 0.5 each |
| 7 | Not Met | 0.0 |
| 9 | N/A | not counted |

(1 + 1 + 1 + 0.5 + 0.5 + 0.5 + 0.5 + 0) / 8 = 5.0 / 8 = **62.5%**. This is **Level 3 (Defined)**.

## Necessary actions

**Tier 1 (blocking — complete before the merge or the release):**
1. **Merge the local tree through a pull request, not a push.** The ruleset refuses direct pushes to `main`. Commit the working tree to a branch, open a pull request, and let `Results` and CodeQL run. Until that pull request merges, only Dimensions 1 and 2 apply upstream.
   *Update 2026-12-05: done. Pull request #1 merged.*
2. **Confirm that the Renovate GitHub App covers this repository.** After the merge, make sure that the onboarding issue or the Dependency Dashboard issue shows.
3. **Decide how Renovate pull requests get approval.** A maintainer approves each Renovate group, or the repository uses the Renovate auto-approval method of the organization, if bcgov has one. Record the decision in `docs/DEVELOPMENT.md`.

**Tier 2 (recommended — complete in 1 sprint):**
1. **Remove the advisories in the Rayfin development toolchain.** When a release fixes `tar`, `zod` and `@azure/msal-node`, upgrade `@microsoft/rayfin-cli` and `@microsoft/rayfin-local-dev`. Then remove the accepted risk from `SECURITY.md` (review by 2027-01-04).
2. **Add a deployment identity for each environment.**
   *Partly done (2026-12-04):* the `test` environment has its own managed identity and a successful end-to-end deployment.
   To do: run `scripts/setup-deploy-identity.sh` for `production` with required reviewers. Then do a preview and a deployment.
   Its first deployment creates a new app. The identity cannot take over the existing app that a user created (`docs/DEPLOYMENT.md`).
3. **Add a health check after deployment** to that workflow.
   *Partly done:* the header check runs after each deployment and gives a report. When Fabric hosting returns all the necessary headers, make the check stop the job (`--strict`).
4. **Examine the eight accounts with the admin role.** Each account can bypass the ruleset in a pull request.

**Tier 3 (optional — backlog and future improvements):**
1. **Automate the CISA KEV comparison.** For example, use a scheduled workflow that compares the `npm audit` advisories with the KEV feed and opens a `security` issue.
2. **Remove the `clsx` dependency.** Put the class-joining helper directly in `cn()`.
3. **Build one time and promote.** Record the built `dist` artifact by commit SHA. Deploy that artifact to each environment.
4. **Think about a test Fabric workspace for pull requests**, to get a preview environment where the platform allows it.
