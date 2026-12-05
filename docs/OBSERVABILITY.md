# Observability

Rayfin telemetry is on (`services.telemetry.enabled: true` in `rayfin/rayfin.yml`).
A deployment makes an Application Insights resource and serves its connection string in `/rayfin.config.json`.
The bundle does not contain the connection string. Thus, a promoted build sends telemetry to the resource of its own stage.

> [!CAUTION]
> If you turn off telemetry, Rayfin deletes the Application Insights resource and all of its history.
> Turn it off only if you want to delete this data.

## Signals

| Signal | Source | Application Insights table |
| --- | --- | --- |
| Page views | Browser SDK default | `pageViews` |
| Time on page (`browser.page_visit`) and clicks (`browser.user_action.click`) | Browser SDK, `pageView.autoTrackPageVisitTime` and `userAction` instrumentation | `customEvents` |
| Spans (tracing) `registry.<operation>`, `geocoder.lookup` | `withSpan` in `packages/frontend/src/lib/telemetry.ts` | `dependencies` |
| Events `app.started`, `registry.project_created`, `registry.project_updated`, `registry.manager_granted`, `registry.manager_revoked`, `registry.samples_seeded`, `geocoder.lookup_completed`, `app.operation_failed`, `app.unhandled_error` | `trackEvent` (OpenTelemetry logs API) | `customEvents` |
| One structured line for each function call (`registry.function`: operation, outcome, duration) | `logged` in `packages/functions/src/registry.ts` | `traces` |

## How telemetry works

- The browser SDK starts one time in `main.tsx`, after the auth bootstrap.
  It uses the runtime configuration of the Rayfin client. It does not stop the app.
- On your computer there is no connection string. The SDK shows a warning, and each helper does nothing.
- The app collects only the data that it selects.
  There is no automatic Fetch, XHR, console or error instrumentation. Thus, spans occur only for registry and geocoder calls.
- Sampling is 100%, because the volume is low.
  Before the use increases, compare the sampling with the telemetry budget.
- **Privacy:** attributes are fixed names, outcome codes, counts and durations.
  The app does not record user IDs, emails, addresses, project text, tokens or raw error messages.

## Web analytics table (`WebAnalyticsEvents`)

The app also keeps each page view, time on page and click in its own database, in the `WebAnalyticsEvents` table.
Thus, you can join this data with the registry data in Fabric and make reports.

The design has three parts:

1. **Rayfin standard telemetry.** `@microsoft/rayfin-telemetry` starts the Microsoft OpenTelemetry browser distribution.
   This distribution collects all three signals:
   - page views (`browser.page_view`, with load time);
   - time on page (`pageView.autoTrackPageVisitTime`);
   - clicks (the `userAction` instrumentation from `@microsoft/opentelemetry-browser/instrumentations`).

   Rayfin has no analytics table. Thus, the only custom part is the sink.
2. **Navigation as page views.** The app puts its view in the URL (`?view=map`, `?view=create`; refer to `src/lib/url-view.ts`).
   The SDK records each view change as a soft navigation. Back and forward work.
   `routeResolver` gives the page name (`/browse`, `/map`, `/create`, `/edit`, `/admin`).
3. **One wrapper for all events.** `AnalyticsTableProcessor` (`src/lib/web-analytics.ts`) is an OpenTelemetry `LogRecordProcessor`.
   `startTelemetry` registers it one time.
   It changes the SDK records into rows and sends them to the `analyticsRecord` function in batches.
   A batch has no more than 50 rows. The processor sends a batch each 10 seconds and when the page is hidden.
   No component calls the processor. The export to Application Insights does not change.

| Column | Meaning |
| --- | --- |
| `eventType` | `page_view`, `page_visit` (time on page) or `click` |
| `occurredAt`, `receivedAt` | Browser time of the event; server time of storage |
| `owner_id` | ID of the signed-in user. The server sets it. The server does not trust a value from the browser. |
| `userEmail`, `userName` | Email (from the verified token) and display name of the signed-in user. The server sets them. The name comes from the `name` claim of the token. If there is no claim, the server makes the name from the email (`jeff.card@gov.bc.ca` → `Jeff Card`). Rows from before these columns existed have `NULL`. |
| `sessionId`, `pageViewId`, `pageIndex` | Browser session, page view and its position in the session |
| `pageName`, `path`, `referrer`, `navigationType` | Route name, path (only `?view=` is kept), previous page, and `navigate`, `push`, `replace`, `reload` or `traverse` |
| `durationMs` | Time on page for `page_visit`; load duration for `page_view` |
| `loadNetworkMs`, `loadServerMs`, `loadDomMs` | Parts of the time for the initial load |
| `elementTag`, `elementSelector`, `elementTags`, `mouseButton`, `pageX`, `pageY` | The clicked element (CSS selector and `data-otel-*` attributes, never its text) and its position |
| `viewportWidth`, `viewportHeight` | Window size |

The function only adds rows. It does not change or delete them.
Through the Data API, each user can read only their own rows.
Administrators query the full table in Fabric, for example in the SQL analytics endpoint:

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

The delivery is best effort:

- If a batch fails, the app shows a warning in the console and discards the batch. The user does not see an effect.
- The app does not record the last time on page of a closed tab. This is a limit of the SDK.

## Query telemetry from the CLI

You must have Write permission on the app item. Then run:

```powershell
npx rayfin telemetry query "customEvents | where timestamp > ago(1h) | summarize count() by name" --timespan PT1H --json
npx rayfin telemetry query "dependencies | where timestamp > ago(1h) | summarize count(), avg(duration) by name, success" --timespan PT1H --json
npx rayfin telemetry query "traces | where message has 'registry.function' | order by timestamp desc | take 20" --timespan PT1H --json
```

To see telemetry in the Fabric portal (KQL Queryset or Real-Time Dashboard), refer to
[Viewing app telemetry in Microsoft Fabric](VIEWING_TELEMETRY_IN_FABRIC.md).
