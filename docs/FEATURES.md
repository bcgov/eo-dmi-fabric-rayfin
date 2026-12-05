# Features and access rules

This page describes what the registry does, who can do what, and the limits on project data.

## What the app does

- Register projects with a unique project reference ID, name, optional
  description, and multiple WGS84 point locations (label, latitude, longitude).
- Search projects by name, reference, description, or location.
- See projects you own or have been invited to manage.
- Let project owners add and remove managers by email. An email works once
  that person has opened the app; otherwise use their account ID from the
  signed-in user menu.
- Show people by email instead of account ID (owners, managers, history and
  administrators). Opening the app records the signed-in person's verified
  email against their account ID in `RegistryUsers`; anyone who hasn't opened
  the app yet is shown by account ID.
- Show the signed-in user in the top-right of the header: initials, email
  (from the verified token's `email` claim), and role (Administrator or
  Project user). Opening the menu shows the Microsoft account ID, for when
  an owner can't find someone by email; clicking outside the menu, moving focus away, or pressing Escape closes it.
- Update project records with optimistic concurrency checks.
- View revision snapshots, including who made each change and when. Access
  changes also create revisions.
- Give configured administrators an **All projects** view.
- Map the current authorized project scope as pins on an interactive Leaflet
  map over the Province of B.C. basemap, with pan/zoom, project focus,
  "Fit all", popups that open the project, and a location list that centres
  each point.
- Let administrators persist five clearly labeled fictional sample projects
  containing eight approximate British Columbia locations.
- Support responsive layouts, keyboard navigation, and light/dark themes.
- Show the official B.C. government logo in the header and on the sign-in
  screen, under the title "Natural Resource Project Registry". The header logo
  returns to the registry home page. The footer is
  the design system's standard B.C. government footer (land acknowledgement,
  B.C. logo, Service BC contact, gov.bc.ca links and the © copyright line), and
  the browser tab
  icon is the B.C. logo emblem (`packages/frontend/public/favicon.svg`).
  Because hosting is protected, signed-out visitors first see Fabric's own
  "Sign in required" page, whose title and branding the app cannot change.
- Use the official B.C. government React components, bundled BC Sans fonts,
  and design tokens, with aligned header/content/footer edges and responsive
  project and coordinate fields. Official components retain their supplied
  light surfaces when the surrounding app canvas uses dark mode.

Locations must be inside British Columbia: latitude 48.2 to 60 and longitude
-139.1 to -114 (WGS84 decimal degrees, west is negative). Both the form and the
server functions enforce this. It is a bounding-box check, not a provincial
border test, so points just across the Alberta, Yukon or U.S. border but inside
the box are accepted. Records saved before this rule existed still display, but
must be corrected before they can be saved again. Each location may also carry an optional civic address. **Find address**
looks it up in the [BC Address Geocoder](https://www2.gov.bc.ca/gov/content/data/geographic-data-services/location-services/geocoder)
(public, no API key). A match is clean only when it scores 90 or more at
civic-number or site precision; the geocoder's full address then replaces the
typed text and fills the latitude and longitude, which users may still adjust.
Unclean or missing matches block saving until the address is fixed or cleared.
The server functions re-verify new or changed addresses, so API callers cannot
bypass the check, and return `unavailable` if the geocoder cannot be reached.
Addresses appear in the overview, revision history and map popups. Remote sites
without a civic address can be saved with coordinates only. The map is drawn
with [Leaflet](https://leafletjs.com/) over the Province of British Columbia
basemap published by DataBC (`maps.gov.bc.ca`, © Government of British
Columbia), so the browser requests map tiles from that government service;
project data is never sent to it. No account or API key is needed. The
service covers B.C. and its surroundings only: areas further away show no
map, which suits the registry because every location must be inside B.C.
Tiles go to zoom 17, and the map enlarges them for one more zoom level. To
change the basemap, edit `BASEMAP` in `packages/frontend/src/queries/project-map.ts`
and the `tiles` source in `packages/frontend/src/lib/content-security-policy.ts`.
The basemap is a reference map, not a survey or legal
boundary. Registering a project is not a permit application or an approval.

## Access model

| User | Read project and history | Edit project | Change managers |
| --- | --- | --- | --- |
| Owner | Yes | Yes | Yes |
| Current manager | Yes | Yes | No |
| Administrator | All projects | Only if also owner/manager | Only if also owner |
| Other authenticated user | No | No | No |
| Signed-out user | No | No | No |

Authorization is enforced by trusted server functions, not by the visible tabs
or browser filters. Function calls derive the caller from the authenticated
context; the browser cannot nominate an owner or administrator.

Data API entities do not grant create/update/delete access. Mutations use
parameterized SQL and transactional project/audit writes with version checks.
History is append-only through the application; database operators remain
trusted and can change database content.

Administrators are either bootstrap emails in code or people an administrator
adds on the **Administration** page by email or user ID; each grant and removal is
audited. Administrators also apply the web-analytics retention period and
handle analytics deletion requests there. Each user is limited to 30 project
writes, 300 analytics events and 20 administrator changes a minute. See
[`docs/OPERATIONS.md`](OPERATIONS.md).

## Limits and interface

Current bounds: project ID 100 characters, name 200, optional description up to 4,000;
1-10 point locations inside the B.C. bounding box with labels of up to 500 characters each and a combined
serialized limit of 4,000 characters; up to 20 delegated managers. Server-side validation remains
authoritative.

The interface uses `@bcgov/design-system-react-components` 0.9.1 and
`@bcgov/bc-sans` 2.1.2. Layout wrappers, rather than component `className`
overrides, align the supplied Header, controls and Footer. Coordinates remain
text drafts until validation so blanks, negative signs and full numeric
precision are not silently converted or clamped by a numeric control.
