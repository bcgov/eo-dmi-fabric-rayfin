# Security policy

This app is a proof of concept for the Government of British Columbia.
It is deployed to a Microsoft Fabric workspace for evaluation. It is not a production service.

## Report a vulnerability

**Do not report a security vulnerability in a public GitHub issue, discussion or pull request.**

Report it privately through GitHub:

1. Open the **Security** tab of the repository.
2. Select **Report a vulnerability**
   (<https://github.com/bcgov/eo-dmi-fabric-rayfin/security/advisories/new>).

Only the maintainers of the repository can see the report.

Include this information in the report:

- The problem and its location (file, function or page).
- The steps to reproduce the problem, or a proof of concept.
- What an attacker can do with the problem.

During your investigation, do not access, change or delete data that is not yours.

## Supported versions

The maintainers support only the latest commit on `main`.

## How the maintainers triage and fix vulnerabilities

The maintainers get vulnerabilities from these sources:

- private reports;
- GitHub Dependabot alerts;
- CodeQL code scanning;
- `npm audit` in CI;
- Renovate security pull requests.

A maintainer in [`CODEOWNERS`](.github/CODEOWNERS) acknowledges each vulnerability in one business day or less.
The maintainer then opens a tracking issue with the **Vulnerability remediation** template.
If the vulnerability is not public yet, the maintainer uses a private security advisory in place of the issue.

### Severity

1. **Actively exploited:** if the CVE is in the
   [CISA Known Exploited Vulnerabilities catalog](https://www.cisa.gov/known-exploited-vulnerabilities-catalog),
   the severity is Critical. The CVSS score has no effect.
2. **All other vulnerabilities:** use the higher severity of the CVSS base score and the
   [FIRST EPSS](https://www.first.org/epss/) probability of exploitation, if EPSS gives one.

| Severity | CVSS | or EPSS | Fix in |
| --- | --- | --- | --- |
| Critical | 9.0–10.0, or on CISA KEV | more than 0.8 | 24 hours |
| High | 7.0–8.9 | 0.5–0.8 | 1 week |
| Medium | 4.0–6.9 | 0.1–0.5 | 2 weeks |
| Low | 0.1–3.9 | less than 0.1 | The next scheduled release |

A fix is one of these actions:

- An upgrade to a patched version.
- The removal of the vulnerable dependency.
- A mitigation that a second maintainer approved.

If a fix is not possible in the time limit, a maintainer accepts the risk in writing in the tracking issue.
The maintainer gives the reason, the mitigation and a review date.
The maintainers examine the risk again one time each 30 days, or more frequently, until it is fixed.

### Checks that apply these rules

These pull request checks must pass before a change merges into `main`:

- **`npm audit`:** the build fails for a High or Critical advisory in a production dependency.
- **CodeQL default setup** (extended queries): the `main` ruleset stops a merge for a High or Critical code-scanning alert.
- **Renovate:** Renovate raises a security update after 3 days. Other updates wait 7 days.

### Open accepted risks

| Advisory | Where | Why the risk is accepted | Review by |
| --- | --- | --- | --- |
| High: `tar`, `zod`, `@azure/msal-node` (7 High and 4 Moderate in total, from `npm audit`) | Development only. They come from the pinned `@microsoft/rayfin-cli` and `@microsoft/rayfin-local-dev` toolchain. This toolchain runs on developer computers and in CI. | They are not in the deployed app: `npm audit --omit=dev` shows 0. The Rayfin template pins the versions, and the fix needs a Rayfin release. Mitigations: the CI checks get a read-only token and no secrets. A maintainer must approve workflow runs for pull requests from external contributors. The deployment jobs (`deploy.yml`, started manually, and `deploy-preview.yml`, for pull requests from branches in this repository) run the toolchain with a Fabric token. The role of the deploy identity in its workspace limits this token. Forks and pull requests from bots do not get these runs. Until the `test` environment has required reviewers, its workspace must not contain important data (`docs/DEPLOYMENT.md`). | 2027-01-04, or at the next Rayfin release |
