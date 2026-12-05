# Observability

Rayfin telemetry is enabled (`services.telemetry.enabled: true` in
`rayfin/rayfin.yml`). Deployment allocates an Application Insights resource and
serves its connection string in `/rayfin.config.json`. Nothing is baked into
the bundle, so a promoted build reports to its own stage.

| Signal | Source | Application Insights table |
| --- | --- | --- |
| Page views | Browser SDK default | `pageViews` |
| Time on page (`browser.page_visit`) and clicks (`browser.user_action.click`) | Browser SDK, `pageView.autoTrackPageVisitTime` and `userAction` instrumentation | `customEvents` |
| Spans (tracing) `registry.<operation>`, `geocoder.lookup` | `withSpan` in `packages/frontend/src/lib/telemetry.ts` | `dependencies` |
| Events `app.started`, `registry.project_created`, `registry.project_updated`, `registry.manager_granted`, `registry.manager_revoked`, `registry.samples_seeded`, `geocoder.lookup_completed`, `app.operation_failed`, `app.unhandled_error` | `trackEvent` (OpenTelemetry logs API) | `customEvents` |
| One structured line per function call (`registry.function`: operation, outcome, duration) | `logged` in `packages/functions/src/registry.ts` | `traces` |

How it works:

- The browser SDK starts once in `main.tsx`, after the auth bootstrap, from the
  existing Rayfin client's runtime configuration. It never blocks the app.
  Locally there is no connection string, so it warns and every helper becomes a
  no-op.
- Collection is deliberate. There is no automatic Fetch/XHR, console or error
  instrumentation, so spans exist only around registry and geocoder calls.
  Sampling is 100% because the volume is low. Review it against the telemetry
  budget before heavier use.
- **Privacy:** attributes are fixed names, outcome codes, counts and
  durations. User IDs, emails, addresses, project text, tokens and raw error
  messages are never recorded.

## Web analytics table (`WebAnalyticsEvents`)

Every page view, time on page and click is also stored in the app's own
database, in the `WebAnalyticsEvents` table, so it can be joined and reported
on in Fabric alongside the registry data.

How it is built, in the order the request asked for:

1. **Rayfin out of the box.** `@microsoft/rayfin-telemetry` initializes the
   Microsoft OpenTelemetry browser distribution, which collects all three
   signals itself: page views (`browser.page_view`, including load timing),
   time on page (`pageView.autoTrackPageVisitTime`) and clicks (the
   `userAction` instrumentation from `@microsoft/opentelemetry-browser/instrumentations`).
   Rayfin has no built-in analytics table, so the only custom piece is the sink.
2. **Navigation as page views.** The app's views are mirrored into the URL
   (`?view=map`, `?view=create`; see `src/lib/url-view.ts`). The SDK sees each
   switch as a soft navigation, back/forward work, and `routeResolver` names
   the page (`/browse`, `/map`, `/create`, `/edit`, `/admin`).
3. **One cross-cutting wrapper.** `AnalyticsTableProcessor`
   (`src/lib/web-analytics.ts`) is an OpenTelemetry `LogRecordProcessor`
   registered once in `startTelemetry`. It maps the SDK's records to rows,
   batches them (50 per call, every 10 seconds and when the page is hidden) and
   sends them to the `analyticsRecord` function. No component calls it.
   Application Insights export is unchanged.

| Column | Meaning |
| --- | --- |
| `eventType` | `page_view`, `page_visit` (time on page) or `click` |
| `occurredAt`, `receivedAt` | Browser time of the event; server time of storage |
| `owner_id` | Signed-in user id, set by the server (never trusted from the browser) |
| `userEmail`, `userName` | Signed-in user's email (from the verified token) and display name, set by the server. The name comes from the token's `name` claim when present, otherwise it is derived from the email (`jeff.card@gov.bc.ca` → `Jeff Card`). Rows recorded before these columns were added are `NULL`. |
| `sessionId`, `pageViewId`, `pageIndex` | Browser session, page view and its order within the session |
| `pageName`, `path`, `referrer`, `navigationType` | Route name, path (only `?view=` kept), previous page, and `navigate`/`push`/`replace`/`reload`/`traverse` |
| `durationMs` | Time on page for `page_visit`; load duration for `page_view` |
| `loadNetworkMs`, `loadServerMs`, `loadDomMs` | Initial-load timing breakdown |
| `elementTag`, `elementSelector`, `elementTags`, `mouseButton`, `pageX`, `pageY` | Clicked element (CSS selector and `data-otel-*` attributes, never its text) and position |
| `viewportWidth`, `viewportHeight` | Window size |

Rows are append-only through the function. Through the data API each user can
read only their own rows; administrators query the full table in Fabric, for
example in the SQL analytics endpoint:

```sql
SELECT pageName, COUNT(*) AS views, AVG(CAST(durationMs AS bigint)) AS avgMs
FROM dbo.WebAnalyticsEvents WHERE eventType = 'page_visit'
GROUP BY pageName ORDER BY views DESC;

-- Activity per person
SELECT userEmail, userName, COUNT(*) AS events, MAX(occurredAt) AS lastSeen
FROM dbo.WebAnalyticsEvents
GROUP BY userEmail, userName ORDER BY events DESC;

-- One person's journey
SELECT occurredAt, eventType, pageName, elementSelector, durationMs
FROM dbo.WebAnalyticsEvents WHERE userEmail = 'jeff.card@gov.bc.ca'
ORDER BY occurredAt;
```

Delivery is best effort. A batch that fails is dropped with a console warning
and never affects the user, and the final time-on-page of a closed tab is not
recorded (an SDK limitation).

Query with Write permission on the app item:

```powershell
npx rayfin telemetry query "customEvents | where timestamp > ago(1h) | summarize count() by name" --timespan PT1H --json
npx rayfin telemetry query "dependencies | where timestamp > ago(1h) | summarize count(), avg(duration) by name, success" --timespan PT1H --json
npx rayfin telemetry query "traces | where message has 'registry.function' | order by timestamp desc | take 20" --timespan PT1H --json
```

To view telemetry in the Fabric portal (KQL Queryset or Real-Time Dashboard), see
[Viewing app telemetry in Microsoft Fabric](VIEWING_TELEMETRY_IN_FABRIC.md).

Disabling telemetry deletes the Application Insights resource and its history.
Do it only on purpose.
