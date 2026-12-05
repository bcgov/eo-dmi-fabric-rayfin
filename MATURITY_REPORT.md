# Repository Compliance & Maturity Assessment

## Executive Summary

- **Repository:** `bcgov/eo-dmi-fabric-rayfin` (the Fabric Rayfin project registry proof of concept)
- **Assessment Date:** `2026-12-04`
- **Overall Compliance Score:** `62.5%` (5.0 of 8 scored dimensions; Dimension 9 is N/A)
- **Maturity Level:** `Level 3 - Defined`
- **Report Prepared By:** Claude Code, using the `github-repo-setup` skill | **Next Review:** 2027-01-04

> **Maturity Scale:** Level 1 (Initial: <25%) | Level 2 (Developing: 25-49%) | Level 3 (Defined: 50-74%) | Level 4 (Managed: 75-89%) | Level 5 (Optimizing: >=90%)

> **Dimension Status:** Met | Partial | Not Met | **Unverified** (API/data unavailable; not a failure)

### Which state this score describes

The score combines two things:

- **The GitHub repository settings and ruleset as they are now.** They were applied and read back on 2026-12-04.
- **The application code as it is in this working tree.** It has **not been pushed**.

On the date of this assessment, upstream `main` held only `.gitignore`, `LICENSE` and `README.md`. The file-based controls only take effect upstream once this tree is merged through a pull request: CI gates, coverage, Renovate, the vulnerability process and TypeScript strictness.

| Where | What changed in this assessment |
| --- | --- |
| **Applied on GitHub now** | The squash-only merge method, branch auto-delete, "always suggest updating" and squash-commit title and body from the PR. Workflows can no longer approve pull requests. The `main` ruleset (id `28790135`, including required signed commits), CodeQL default setup switched to the `extended` query suite, and the `security` label. |
| **Local only, not pushed** (*update 2026-12-04: now in pull request #1*) | CI changes, aligned with the bcgov `github-actions` patterns:<br>• the fork gate, coverage gates, production `npm audit` and the `Results` aggregator;<br>• `bash` with `pipefail` for every step, and actions on their current majors with credentials not persisted;<br>• in the deploy workflow (then an inactive example, now `.github/workflows/deploy.yml`), `azure/login` re-pinned to the v3.1.0 commit and variables passed through `env:`. Also: `renovate.json`; the vulnerability SLAs in `SECURITY.md`; `.github/ISSUE_TEMPLATE/`; `noUncheckedIndexedAccess` with the code fixes it needed; lint failing on warnings; the `@vitest/coverage-v8` dev dependency; the README update. |

## Dimension Breakdown

| Dimension | Status | Findings & Notes |
| :--- | :---: | :--- |
| **1. GitHub Repo Settings** | `Met` | Squash only, branches deleted on merge, update suggestions on. No packages published. |
| **2. Branch Protection Rules** | `Met` | Active `main` ruleset requiring:<br>• a PR with 1 approval and conversations resolved;<br>• linear history, with force pushes and deletion blocked;<br>• a passing `Results` check and CodeQL;<br>• admin bypass only, through a pull request. |
| **3. Language Code Hygiene** | `Partial` | Full strictness, zero-warning lint, no escapes, coverage above 80% and enforced. Fails the zero-dependency check (`clsx`) and the no-exceptions check (a documented dev-only High advisory exception). |
| **4. OpenShift & Secrets** | `Partial` | No stored secrets or passwords: Entra ID sign-in, password auth disabled, OIDC in the deploy example, and secret scanning with push protection is on. But there is only one environment, and no per-environment identity is in use yet. |
| **5. Dependency Update Automation** | `Partial` | Renovate extends the bcgov preset (7-day age, automerge, dashboard), traced below. Effective automerge is blocked by the required approval. Whether the Renovate app is installed is unverified. |
| **6. Vulnerability SLAs & Triage** | `Partial` | A documented process: CISA KEV, EPSS, 24h/1w/2w/next-release SLAs and an issue template. KEV checking is manual, and one risk acceptance is open, which the No-Exemption policy disallows. |
| **7. CI/CD & Deployments** | `Not Met` | Deployment is a manual Rayfin CLI push to one Fabric workspace. There are no preview environments, no build-once promotion, no immutable artifact references and no post-deploy health gate. |
| **8. CI-Enforced Quality Gates** | `Met` | These all block merge through `Results`: typecheck, zero-warning lint, unit tests with an 80% coverage gate, browser and accessibility tests, and `npm audit --omit=dev --audit-level=high`. CodeQL blocks merge through the ruleset. |
| **9. OpenShift Security Contexts** | `N/A` | No container workloads. The app is hosted by Microsoft Fabric, with no OpenShift or Kubernetes manifests. |

## Detailed Checklist

### 1. GitHub Repository Configuration — Met

Evidence: `gh api repos/bcgov/eo-dmi-fabric-rayfin` and GraphQL `repository { mergeCommitAllowed rebaseMergeAllowed squashMergeAllowed deleteBranchOnMerge }`, read after the change.

- [x] **Squash merging enforced.**
  - Merge commits and rebase merging were on; both are now off.
  - Squash commits take the PR title and body.
- [x] **Branch auto-cleanup.** `delete_branch_on_merge` was `false` and is now `true`.
- [x] **Suggest updates.** `allow_update_branch` was `false` and is now `true`.
- [-] **Package visibility.** N/A: the repository publishes no packages.

Related hardening applied at the same time:

- `can_approve_pull_request_reviews` was `true` and is now `false`, so a workflow token can't satisfy the approval rule.
- Default workflow token permissions are `read`.

### 2. Branch Protection Rulesets — Met

Evidence: `gh api graphql` `repository.rulesets`, read after creation. The ruleset is `main` (id `28790135`), targets `~DEFAULT_BRANCH`, and its enforcement is `ACTIVE`. It is modelled on `bcgov/quickstart-openshift` and `bcgov/renovate-config`.

- [x] **Target branch protection active.** Before this there were no rulesets and no classic branch protection.
- [x] **Pull request required** (`PULL_REQUEST`).
- [x] **Approval required.** One approving review. Code-owner review is *not* required: CODEOWNERS names one person, who could then never merge their own pull requests.
- [x] **Conversation resolution required.**
- [x] **Linear history.** `REQUIRED_LINEAR_HISTORY` is set, and squash is the only merge method allowed.
- [x] **Status checks.** One aggregated check is required:
  - `Results`, pinned to GitHub Actions (integration 15368);
  - branches must be up to date with `main`.
- [x] **Force pushes blocked** (`NON_FAST_FORWARD`); **deletion blocked** (`DELETION`).
- [x] **Signed commits required** (`REQUIRED_SIGNATURES`). GitHub signs squash merges, and the existing commit on `main` is verified.
- [x] **Bypass restricted to repository admins**, in `PULL_REQUEST` mode. Admins can override a blocked merge in a pull request, but can't push directly to `main`.

Additional rule: `CODE_SCANNING` blocks merges on CodeQL error-level alerts and High or worse security alerts. CodeQL itself runs through the default setup that the bcgov organization enables; it is now set to the `extended` query suite. A workflow-based CodeQL job was deliberately not added, because default setup rejects uploads from workflows and the job would fail every pull request.

Notes:

- **The `Results` check doesn't exist upstream yet.** The first pull request must carry `.github/workflows/ci.yml` with the `Results` job, or it can be merged only by an admin bypass. Direct pushes to `main` are now refused for everyone.
- **Eight accounts hold the admin role**, so each of them can bypass in a pull request. Review whether they all need it.
- **Renovate automerge clashes with the approval rule** (see Dimension 5).

### 3. Language & Code Hygiene — Partial

- [x] **TypeScript strict compilation.**
  - `tsconfig.base.json` sets `strict`, `noImplicitAny`, `strictNullChecks` and `noImplicitThis`, and now `noUncheckedIndexedAccess`. All workspace packages extend it.
  - Turning on `noUncheckedIndexedAccess` exposed 43 unchecked index reads (3 in functions, 6 in frontend code, 34 in specs). All are fixed without assertions.
- [x] **Linting configured and enforced.**
  - ESLint 10 with `typescript-eslint`, the React hooks rules and the React refresh rules.
  - The `lint` script now runs `eslint . --max-warnings 0`, so CI fails on warnings too.
- [x] **No diagnostic escapes.**
  - Zero instances of `@ts-ignore`, `@ts-nocheck`, `eslint-disable` or `any` in `packages/` and `e2e/`.
  - The only `@ts-expect-error` strings are fixtures inside the template self-test script `scripts/kit-typecheck.test.mjs`, where they are the thing being tested.
- [x] **Test coverage of 80% or more, enforced.**

  | Package | Statements | Branches | Functions | Lines |
  | --- | --- | --- | --- | --- |
  | Frontend (Vitest, v8) | 90.7% | 84.4% | 89.0% | 93.6% |
  | Functions (`node:test`) | — | 94.0% | 100% | 99.6% |

  - Thresholds of 80% are set in `packages/frontend/vitest.config.ts` and in the `test:functions:coverage` flags.
  - CI runs both. For each package, setting a threshold above actual coverage was checked to make the run exit non-zero.
- [ ] **Zero-dependency policy.**
  - `clsx`, a utility of about 20 lines, is a runtime dependency used only by the template's `cn()` helper in `packages/frontend/src/lib/utils.ts`.
  - The other runtime dependencies are substantial: React, Leaflet, the BC Gov design system, Tailwind, OpenTelemetry and Rayfin.
- [ ] **No centralized dependency exceptions.**
  - `npm audit` reports 7 High and 4 Moderate advisories, all in development tooling, pulled in by the template-pinned `@microsoft/rayfin-cli` and `@microsoft/rayfin-local-dev`.
  - They are recorded as an accepted risk in `SECURITY.md`.
  - Production dependencies: 0.

### 4. OpenShift & Environment Secrets — Partial

The app runs in Microsoft Fabric, not OpenShift. This dimension is scored on how the app handles secrets in that platform.

- [ ] **Service tokens separated per environment.**
  - There is one deployed environment, a single Fabric workspace, deployed from a workstation with interactive sign-in.
  - At assessment, per-environment identities existed only in the inactive `docs/examples/deploy-workflow.yml`: a user-assigned managed identity for each GitHub Environment (`test`, `production`), signed in through OIDC with no stored secret. The deployment identifiers were masked in the public workflow log.
  - *Update 2026-12-04, not rescored:* the workflow is now active as `.github/workflows/deploy.yml`. The `test` environment has its own managed identity, set up by `scripts/setup-deploy-identity.sh`, and deployed end to end. Its identifiers are environment secrets. `production` has no identity yet, so the item stays open. Only the identity that creates a Rayfin app can deploy to it, so each environment's identity deploys its own app (`docs/DEPLOYMENT.md`).
- [x] **No passwords shared or reused across environments.**
  - The app holds no passwords: `rayfin/rayfin.yml` sets `auth.password.enabled: false`, and users sign in with Microsoft Entra ID.
  - The functions reach the database through the Fabric user data functions connection. No connection strings or credentials are stored in the repository.
- [x] **Password strength.** No passwords to assess, for the same reason.

Supporting controls applied upstream: secret scanning, push protection, validity checks and non-provider patterns are all enabled.

### 5. Dependency Update Automation — Partial

- [x] **Renovate configured.** `renovate.json` was added locally.
- [x] **BC Gov preset extended:** `github>bcgov/renovate-config#v1.1.0`.
- [x] **Minimum release age of 7 days.** Inherited; security fixes use 3 days.
- [~] **Automerge enabled.**
  - The preset automerges every update type, and local rules stop majors and the Rayfin and Fabric packages from merging automatically.
  - In practice, the ruleset's required approval means no Renovate PR merges without a reviewer, because Renovate can't approve its own PRs. `bcgov/quickstart-openshift` has the same tension.
- [?] **Dependency Dashboard active.**
  - It is enabled through `config:recommended`.
  - Whether the Renovate GitHub App is installed for this repository is unverified: that needs organization-admin access to the app installations. It shows once the config lands on `main`.
- [x] **Preset inheritance traced** (below).

#### Renovate Configuration Inheritance Analysis

| Layer | Setting | Value |
| --- | --- | --- |
| Local `renovate.json` | `extends` | `github>bcgov/renovate-config#v1.1.0`. The preset's custom manager keeps this pin current. |
| Local `renovate.json` | `packageRules[0]` | `matchUpdateTypes: [major]`, then `automerge: false` |
| Local `renovate.json` | `packageRules[1]` | `@microsoft/rayfin*`, `@microsoft/fabric-user-data-functions` and `@microsoft/opentelemetry-browser`, then `dependencyDashboardApproval: true`, `automerge: false`. AGENTS.md says the template pins these, so they are never changed without review. |
| Preset `default.json` | `extends` | `config:recommended`, `group:definitelyTyped`, `group:linters`, `group:react`, `:enableVulnerabilityAlerts`, `:maintainLockFilesWeekly`, `:preserveSemverRanges`, `:semanticCommits` |
| Preset | `automerge` | `true`, for every update type. Database image majors are the exception. |
| Preset | `minimumReleaseAge` | `7 days`, and `3 days` for vulnerability alerts. None for lock-file maintenance or the preset itself. |
| Preset | `schedule` | Monday to Thursday at any time, and Friday 00:00–16:59, America/Vancouver |
| Preset | `prConcurrentLimit` | 5, and 3 for vulnerability alerts |
| Preset | npm | Grouped into one Node.js-ecosystem PR. Pinning by version and digest is set. |
| Preset | `overrides` and `resolutions` | Disabled, except for security advisories |

**Effective configuration:**

- Weekly lock-file maintenance and a 7-day waiting period.
- Minor and patch updates are grouped and set to automerge, but in practice each still needs one approval because of the ruleset.
- Majors are manual.
- Rayfin and Fabric runtime packages are proposed only once approved on the dashboard.

**Conflicts:** only the automerge-versus-approval tension noted above.

### 6. Vulnerability SLAs & Triage — Partial

- [x] **Documented triage workflow.**
  - `SECURITY.md` names the intake channels and acknowledgement within one business day.
  - Undisclosed vulnerabilities go to a private advisory; public ones get a tracking issue from `.github/ISSUE_TEMPLATE/vulnerability-remediation.yml`.
  - `config.yml` routes private reports to GitHub private vulnerability reporting, which is enabled.
- [~] **CISA KEV monitoring.**
  - Being in the KEV catalogue is documented as automatically Critical, and the issue template asks about it.
  - The check is manual: nothing automatically subscribes to or matches the KEV feed.
- [x] **FIRST EPSS integration.**
  - Severity is the higher of the CVSS and EPSS bands.
  - The issue template records the EPSS score.
- [~] **SLAs enforced.**
  - Critical 24h, High 1 week, Medium 2 weeks and Low next scheduled release are documented. `npm audit` (production, High and Critical) and the CodeQL ruleset rule block merges.
  - One accepted risk is open: 7 High dev-only advisories in the template-pinned Rayfin toolchain, reviewed by 2027-01-04. The skill's No-Exemption policy treats any open exception as a gap.

### 7. CI/CD & Deployments — Not Met

The app is built and deployed by `rayfin up` (Rayfin CLI) into one Fabric workspace, from a workstation, after manual approval. There is no container image.

- [ ] **PR preview or sandbox deployments.** None. Each pull request runs the full browser suite against a production build with an in-memory backend, but nothing is deployed. *Update 2026-12-04, not rescored:* `.github/workflows/deploy-preview.yml` now runs a Rayfin dry run against the `test` environment on pull requests. It deploys nothing, so the item stays open.
- [ ] **Artifact promotion (build once).** None. The deploy workflow (`.github/workflows/deploy.yml`) rebuilds for each GitHub Environment.
- [ ] **Immutable artifact references.** None. Deployments aren't tied to a commit SHA or a stored build artifact.
- [ ] **Deployment health gating.** None. There's no automated check after a deploy; `npm run security:headers` exists but is run by hand. *Update 2026-12-04, not rescored:* the deploy workflow now runs the header check after each deployment, but as a report, not a gate.

### 8. CI-Enforced Quality Gates — Met

Each gate below runs in `.github/workflows/ci.yml` and feeds the required `Results` job:

- [x] **TypeScript and lint failures block merge.**
  - `npm run typecheck` (with `noUncheckedIndexedAccess`) and `typecheck:e2e`.
  - `npm run lint` with `--max-warnings 0`.
- [x] **Test failures block merge.**
  - Unit tests: 164 frontend (Vitest) and 45 functions (`node:test`).
  - 31 Playwright browser tests, with axe accessibility checks.
  - The API contract check and the script tests.
- [x] **Coverage gate enforced.** An 80% threshold on statements, branches, functions and lines in both packages.
- [x] **Transitive dependency budget.** `npm audit --omit=dev --audit-level=high`; production currently has 0 advisories.
- [x] **Security scans block merge.** CodeQL default setup (extended suite) scans each pull request, and the ruleset's `CODE_SCANNING` rule blocks on High or worse alerts. Secret scanning with push protection is also enabled.

Verified locally on 2026-12-04. Every gate above passed:

- typecheck and `typecheck:e2e`;
- lint;
- build;
- `test:coverage`;
- 31 Playwright browser tests;
- `openapi:check`;
- the script tests;
- `npm audit --omit=dev`.

The `Results` aggregator and CodeQL have not run upstream yet: both run on the first pull request, and CodeQL may raise alerts that block it.

### 9. OpenShift Security Contexts — N/A

- [-] Not applicable. The repository has no OpenShift or Kubernetes workloads: the frontend and user data functions are hosted by Microsoft Fabric. Re-assess if the app ever moves to the BC Gov Private Cloud.

## Scoring Formula

**Compliance Score (%)** = (Sum of Weighted Dimension Scores / Total Scored Dimensions) × 100

- **Met** (`[x]`): 1.0 points
- **Partial** (`[~]`): 0.5 points
- **Not Met** (`[ ]`): 0.0 points
- **Unverified** (`[?]`): Excluded from both numerator and denominator
- **N/A** (`[-]`): Excluded from both numerator and denominator

The equal weighting applies, since no organization policy asks for double weighting.

| Dimensions | Status | Points |
| --- | --- | --- |
| 1, 2, 8 | Met | 1.0 each |
| 3, 4, 5, 6 | Partial | 0.5 each |
| 7 | Not Met | 0.0 |
| 9 | N/A | excluded |

(1 + 1 + 1 + 0.5 + 0.5 + 0.5 + 0.5 + 0) / 8 = 5.0 / 8 = **62.5%**, which is **Level 3 (Defined)**.

## Key Actions Required

**Tier 1 (Blocking — Complete Before Merge/Release):**
1. **Land the local tree through a pull request, not a push.** The ruleset now refuses direct pushes to `main`. Commit the working tree to a branch, open a PR, and let `Results` and CodeQL run. Until that PR merges, the upstream score falls to Dimensions 1 and 2 only.
2. **Confirm the Renovate GitHub App covers this repository.** After the merge, check that the onboarding or Dependency Dashboard issue appears.
3. **Decide how Renovate PRs get approved.** Either accept that a maintainer approves each grouped Renovate PR, or adopt the organisation's Renovate auto-approval approach, if bcgov offers one. Record the decision in the README.

**Tier 2 (Recommended — Complete Within 1 Sprint):**
1. **Make the dev-only Rayfin toolchain advisories go away.** Upgrade `@microsoft/rayfin-cli` and `@microsoft/rayfin-local-dev` when a release fixes `tar`, `zod` and `@azure/msal-node`, then remove the accepted risk from `SECURITY.md` (review by 2027-01-04).
2. **Introduce per-environment deployment identities.** *Partly done (2026-12-04):* the `test` environment has its own managed identity and has deployed end to end. Still to do: run `scripts/setup-deploy-identity.sh` for `production` with required reviewers, then preview and deploy. Its first deployment creates a new app; the identity can't take over the existing, user-created app (`docs/DEPLOYMENT.md`).
3. **Add a post-deploy health gate** to that workflow. *Partly done:* the header check runs after each deployment as a report. Make it fail the job (`--strict`) once Fabric hosting returns every required header.
4. **Review the eight admin-role accounts.** Each can bypass the ruleset in a pull request.

**Tier 3 (Optional — Backlog/Future Improvements):**
1. **Automate CISA KEV matching**, for example a scheduled workflow that checks `npm audit` advisories against the KEV feed and opens a `security` issue.
2. **Drop the `clsx` dependency** by inlining the class-joining helper in `cn()`.
3. **Build once and promote:** record the built `dist` artifact by commit SHA and deploy that same artifact to each environment.
4. **Consider a test Fabric workspace for pull requests**, to give a preview environment where the platform allows it.
