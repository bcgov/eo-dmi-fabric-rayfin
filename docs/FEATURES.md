# Features and access rules

This page gives the features of the registry, the access rules and the limits on project data.

## What the app does

### Projects

- A user registers a project with a unique reference ID, a name, an optional description and one or more point locations.
  Each location has a label, a latitude and a longitude (WGS84).
- A user searches projects by name, reference, description or location.
- A user sees the projects that they own or manage.
- A user updates a project. The app uses optimistic concurrency checks to prevent lost changes.
- The app keeps a revision snapshot after each change. A revision shows who made the change and when.
  A change to access also makes a revision.

### People and access

- A project owner adds and removes managers by email.
  The email works after that person opens the app one time.
  If the email does not work, use the account ID of the person. The person finds it in the menu under their name.
- The app shows people by email, not by account ID, for owners, managers, history and administrators.
  When a person opens the app, the app records their verified email with their account ID in `RegistryUsers`.
  The app shows a person who did not open the app by account ID.
- The header shows the signed-in user at the top right: initials, email and role (Administrator or Project user).
  The email comes from the `email` claim of the verified token.
  The menu also shows the Microsoft account ID.
  To close the menu, click outside it, move the focus away or push Escape.
- Configured administrators have an **All projects** view.
- Administrators can add five fictional sample projects with eight approximate locations in British Columbia.
  Each sample project has a clear label.

### Map

- A Leaflet map shows the projects in the current view as pins on the Province of B.C. basemap.
- The map has pan and zoom, project focus, **Fit all**, popups that open the project, and a list of locations.
  When you select a location in the list, the map moves to it.

### Interface

- The layout changes for small screens. You can use the keyboard for all controls. The app has light and dark themes.
- The header and the sign-in screen show the official B.C. government logo and the title "Natural Resource Project Registry".
  The header logo opens the registry home page.
- The footer is the standard B.C. government footer of the design system.
  It has the land acknowledgement, the B.C. logo, the Service BC contact, links to gov.bc.ca and the copyright line.
- The browser tab icon is the B.C. logo emblem (`packages/frontend/public/favicon.svg`).
- Hosting is protected. Thus, a signed-out visitor first sees the Fabric "Sign in required" page.
  The app cannot change the title or the branding of that page.
- The app uses the official B.C. government React components, the BC Sans fonts and the design tokens.
  The header, content and footer have aligned edges.
  The official components keep their light surfaces when the app uses the dark theme.

## Location rules

Each location must be inside British Columbia: latitude 48.2 to 60 and longitude -139.1 to -114.
The values are WGS84 decimal degrees. West is negative.
The form and the server functions both apply this rule.

The rule is a bounding-box check, not a check of the provincial border.
Thus, the app accepts a point near the border with Alberta, Yukon or the U.S. if the point is in the box.
The app shows a record that was saved before this rule. To save that record again, correct its locations first.

## Address lookup

Each location can also have an optional civic address.
**Find address** finds the address in the
[BC Address Geocoder](https://www2.gov.bc.ca/gov/content/data/geographic-data-services/location-services/geocoder).
The geocoder is public and needs no API key.

- A match is clean only if its score is 90 or more, at civic-number or site precision.
- For a clean match, the full address from the geocoder replaces the typed text.
  The geocoder also sets the latitude and the longitude. The user can change them.
- If the match is not clean, or if there is no match, the user cannot save.
  Correct the address or remove it.
- The server functions check each new or changed address again. Thus, API callers cannot avoid the check.
  If the server cannot connect to the geocoder, it returns `unavailable`.
- The overview, the revision history and the map popups show the addresses.
- A remote site without a civic address can have coordinates only.

## Basemap

The map uses [Leaflet](https://leafletjs.com/) and the Province of British Columbia basemap from DataBC
(`maps.gov.bc.ca`, © Government of British Columbia).

- The browser gets map tiles from this government service. The app does not send project data to it.
- The service needs no account and no API key.
- The service covers B.C. and the areas near it only. All locations must be in B.C., so this limit is not a problem.
- The tiles go to zoom 17. The map makes them larger for one more zoom level.
- To change the basemap, edit `BASEMAP` in `packages/frontend/src/queries/project-map.ts`.
  Then edit the `tiles` source in `packages/frontend/src/lib/content-security-policy.ts`.

The basemap is a reference map. It is not a survey or a legal boundary.
A project in the registry is not a permit application or an approval.

## Access model

| User | Read project and history | Edit project | Change managers |
| --- | --- | --- | --- |
| Owner | Yes | Yes | Yes |
| Current manager | Yes | Yes | No |
| Administrator | All projects | Only if also owner or manager | Only if also owner |
| Other authenticated user | No | No | No |
| Signed-out user | No | No | No |

The trusted server functions apply these rules. The tabs and the browser filters do not.
Each function gets the caller from the authenticated context.
The browser cannot set an owner or an administrator.

The Data API entities do not give create, update or delete access.
Changes use parameterized SQL. The app writes the project and its audit record in one transaction, with version checks.
The app only adds to the history. It does not change it.
Database operators are trusted, and they can change the database content.

There are two kinds of administrator:

- Bootstrap administrators, by email in the code.
- Administrators that an administrator adds on the **Administration** page, by email or user ID.

The app records each grant and each removal.
Administrators also set the web-analytics retention period and do analytics deletion requests on the **Administration** page.
Each user can make no more than 30 project writes, 300 analytics events and 20 administrator changes each minute.
For more information, refer to [OPERATIONS.md](OPERATIONS.md).

## Limits

| Item | Limit |
| --- | --- |
| Project ID | 100 characters |
| Name | 200 characters |
| Description (optional) | 4,000 characters |
| Locations | 1 to 10, inside the B.C. bounding box |
| Location label | 500 characters |
| All locations together, serialized | 4,000 characters |
| Managers | 20 |

The server validation is the authority for these limits.

## Interface components

The interface uses `@bcgov/design-system-react-components` 0.9.1 and `@bcgov/bc-sans` 2.1.2.
Layout wrappers align the Header, the controls and the Footer. The app does not override the `className` of the components.
Coordinates stay as text until validation.
Thus, a numeric control does not change blanks, negative signs or full precision.
