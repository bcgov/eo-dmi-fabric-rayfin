# Natural Resource Project Registry

The Natural Resource Project Registry is a web app for the Government of British
Columbia. It uses React, Vite and Rayfin 2.1 on Microsoft Fabric. GitHub Actions
deploys the app with a managed identity. The repository stores no credentials.

## What the app does

| Feature | Description |
| --- | --- |
| Project registration | Users record a project with a reference ID, a name and one or more locations in B.C. The BC Address Geocoder checks each address. |
| Project map | A map shows the project locations on the Province of B.C. basemap. |
| Manager access | Project owners give manager access to other users by email. Owners can also remove this access. |
| Change history | The app keeps a record of each change. Users can see who made the change and when. |
| Administration | Administrators can see all projects. They also manage other administrators and the web-analytics retention period. |

For all features, access rules and limits, refer to
[docs/FEATURES.md](docs/FEATURES.md).

## Repository structure

```text
.
├── .agents/skills/          Rayfin template guidance for coding agents
├── .github/
│   ├── CODEOWNERS           Required reviewers for sensitive code
│   ├── ISSUE_TEMPLATE/      Vulnerability form and private report link
│   └── workflows/
│       ├── ci.yml           Checks for each pull request
│       ├── deploy.yml       Manual deployment to Fabric
│       └── deploy-preview.yml  Deployment preview for each pull request
├── docs/                    Guides (see the table below)
├── e2e/                     Browser and accessibility tests
│   └── support/             Test backend and test sign-in
├── packages/
│   ├── data/src/            Database tables (Rayfin entities)
│   ├── frontend/            React app
│   │   ├── public/          Static files and the OpenAPI specification
│   │   └── src/             Screens, hooks, client code and tests
│   ├── functions/           Server functions
│   │   ├── src/             Access checks, SQL, validation and limits
│   │   └── test/            Backend tests
│   └── shared/src/          Types for the app and the functions
├── rayfin/rayfin.yml        Fabric services and sign-in settings
└── scripts/                 App scripts and template self-tests
```

| Folder | Contents |
| --- | --- |
| `.agents/skills/` | Instructions for coding agents, from the Rayfin template. The app does not use them when it runs. |
| `.github/workflows/` | `ci.yml` does the checks for each pull request. Its `Results` job is the only required check. `deploy.yml` deploys the app to Fabric. You start it manually. `deploy-preview.yml` shows the result of a deployment for a pull request. It does not change Fabric. |
| `docs/` | The guides for users, operators and developers. |
| `e2e/` | Playwright tests for each screen. The tests use a test backend. They do not need a Fabric workspace. |
| `packages/data/` | One class for each database table. |
| `packages/frontend/` | The React app: the sign-in gate, the registry, the project form, the map and the administration page. Unit tests are adjacent to the code. |
| `packages/functions/` | The server functions. They do all changes to the data. They check the user, validate the data and record the history. |
| `packages/shared/` | Types and constants for the browser and the functions. |
| `rayfin/` | The configuration of the Fabric services. |
| `scripts/` | Scripts for the API specification, the security headers and the deployment, with their tests. The other scripts are self-tests of the Rayfin template. |

| Guide | Contents |
| --- | --- |
| [docs/FEATURES.md](docs/FEATURES.md) | Features, access rules and limits |
| [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) | Local development, tests and checks |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Deployment from a workstation or from GitHub Actions. **Read the app ownership warning before you deploy.** |
| [docs/OPERATIONS.md](docs/OPERATIONS.md) | Administrators, sample projects, limits, alerts, recovery and releases |
| [docs/OBSERVABILITY.md](docs/OBSERVABILITY.md) | Telemetry and the web analytics table |
| [docs/VIEWING_TELEMETRY_IN_FABRIC.md](docs/VIEWING_TELEMETRY_IN_FABRIC.md) | Telemetry queries in the Fabric portal |
| [docs/API.md](docs/API.md) | The API for other systems |

Other files at the root:

- `package.json`: the workspaces and the commands.
- `AGENTS.md`: instructions for coding agents.
- `SECURITY.md`: how to report a vulnerability, and the time limits to fix it.
- `MATURITY_REPORT.md`: the BC Gov repository maturity assessment.

Some files are not in Git. Rayfin and the build make them on your computer:
`rayfin/.deployments.json`, `packages/frontend/.env.local`, `node_modules/`,
`dist`, `dist-e2e` and `coverage`.

## License

The license is the [Apache License 2.0](LICENSE). The project started from the
Microsoft Rayfin template, which has the MIT license. For more information, refer
to [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
