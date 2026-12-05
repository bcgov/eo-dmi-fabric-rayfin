# Security policy

This is a proof of concept for the Government of British Columbia, deployed to a
Microsoft Fabric workspace for evaluation. It is not a production service.

## Reporting a vulnerability

**Please do not report security vulnerabilities through public GitHub issues,
discussions or pull requests.**

Report them privately through GitHub instead: open the repository's
**Security** tab and select **Report a vulnerability**
(<https://github.com/bcgov/eo-dmi-fabric-rayfin/security/advisories/new>).
Only the repository maintainers can see the report.

Please include:

- what the issue is and where it is (file, function or page);
- steps to reproduce it, or a proof of concept;
- what an attacker could do with it.

Do not access, change or delete data that isn't yours while investigating.

## Supported versions

Only the latest commit on `main` is supported.

## How we triage and fix vulnerabilities

Vulnerabilities reach us through private reports, GitHub Dependabot alerts,
CodeQL code scanning, `npm audit` in CI and Renovate security pull requests.
A maintainer listed in [`CODEOWNERS`](.github/CODEOWNERS) acknowledges each one
within one business day and opens a tracking issue with the
**Vulnerability remediation** template. If the vulnerability is not public yet,
it is tracked in a private security advisory instead.

### Severity

1. **Actively exploited.** If the CVE is in the
   [CISA Known Exploited Vulnerabilities catalogue](https://www.cisa.gov/known-exploited-vulnerabilities-catalog),
   treat it as Critical whatever its CVSS score.
2. **Otherwise, take the higher of CVSS and EPSS.** Use the CVSS base score and,
   where one is published, the
   [FIRST EPSS](https://www.first.org/epss/) probability of exploitation:

| Severity | CVSS | or EPSS | Fix within |
| --- | --- | --- | --- |
| Critical | 9.0–10.0, or on CISA KEV | above 0.8 | 24 hours |
| High | 7.0–8.9 | 0.5–0.8 | 1 week |
| Medium | 4.0–6.9 | 0.1–0.5 | 2 weeks |
| Low | 0.1–3.9 | below 0.1 | The next scheduled release |

"Fix" means one of these:

- upgrading to a patched version;
- removing the vulnerable dependency;
- a mitigation that a second maintainer has reviewed.

If a fix isn't possible in time, a maintainer records the risk acceptance in
writing in the tracking issue, with the reason, the mitigation and a review
date. It is reviewed at least every 30 days until it is fixed.

### Gates that enforce this

These pull-request checks must pass before anything merges into `main`:

- **`npm audit`.** The build fails on any High or Critical advisory in a production dependency.
- **CodeQL default setup** (extended queries). The `main` ruleset blocks merges on High or Critical code-scanning alerts.
- **Renovate.** Security updates wait 3 days instead of the normal 7 before they are raised.

### Accepted risks currently open

| Advisory | Where | Why it is accepted | Review by |
| --- | --- | --- | --- |
| High: `tar`, `zod`, `@azure/msal-node` (7 High, 4 Moderate in total, from `npm audit`) | Development only. They come through the pinned `@microsoft/rayfin-cli` and `@microsoft/rayfin-local-dev` toolchain, which runs on developer machines and in CI. | Not in the deployed app: `npm audit --omit=dev` reports 0. The versions are pinned by the Rayfin template, and the fix needs a Rayfin release. Mitigations: the CI gates get a read-only token and no secrets, and workflow runs from external contributors' pull requests need a maintainer's approval. The deployment jobs (`deploy.yml`, run by hand, and `deploy-preview.yml` on pull requests from branches in this repository) do run the toolchain with a Fabric token, limited to the deploy identity's role in its own workspace. Forks and bot pull requests get no such run. Until the `test` environment has required reviewers, its workspace must hold nothing that matters (`docs/DEPLOYMENT.md`). | 2027-01-04, or on the next Rayfin release |
