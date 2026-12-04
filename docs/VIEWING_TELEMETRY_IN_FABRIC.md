# Viewing app telemetry in Microsoft Fabric

The Natural Resource Project Registry sends its telemetry to a dedicated
Azure **Application Insights** resource. Fabric created that resource when
telemetry was enabled (`services.telemetry.enabled: true` in
`rayfin/rayfin.yml`). Its data is stored in Canada East.

| Signal | Application Insights table |
| --- | --- |
| Browser page views | `pageViews` |
| Spans: `registry.<operation>`, `geocoder.lookup` | `dependencies` |
| App events: `app.started`, `registry.project_created`, `app.operation_failed`, and others | `customEvents` |
| Server function log lines (`registry.function`) | `traces` |

## Short answer

- **The Fabric app item has no telemetry view.** Opening the app item in the
  Fabric portal shows its SQL database, authentication, and static content.
  It has no logs or monitoring tab.
- **Fabric can still show the data** through a **KQL Queryset** or a
  **Real-Time Dashboard**. Both can connect to an Azure Monitor Application
  Insights resource. To connect you need:
  1. the resource's Azure **subscription ID**, **resource group** and
     **Application Insights name**, and
  2. **Azure read access** to that resource, for example the *Reader* or
     *Monitoring Reader* role.

  Fabric manages this resource, so the Rayfin CLI doesn't show those IDs. Your
  Fabric account doesn't automatically get Azure access to it either. Ask your
  Fabric administrator or Microsoft support for both before you start.
- **Works today with no extra access:** `npx rayfin telemetry query` from
  this repository. Option A below covers it.

---

## Option A: query from the CLI

Requirement: **Edit (Write)** permission on the `permit-rayfin-app` item in the
Fabric workspace the app is deployed to.

```powershell
npx rayfin login
npx rayfin telemetry query "customEvents | where timestamp > ago(24h) | summarize count() by name" --timespan P1D --json
npx rayfin telemetry query "dependencies | where timestamp > ago(24h) | summarize calls=count(), avgMs=avg(duration), failures=countif(success == false) by name" --timespan P1D --json
npx rayfin telemetry query "traces | where message has 'registry.function' | order by timestamp desc | take 50" --timespan P1D --json
```

Ingestion normally takes 2–5 minutes, so new activity can take that long to
appear.

---

## Option B: KQL Queryset in Fabric

Use this for ad-hoc queries in the Fabric portal.

### Before you start

- [ ] A Fabric workspace on a Fabric capacity. The app's own workspace qualifies.
- [ ] The Application Insights **subscription ID**, **resource group** and
      **resource name**, from your Fabric administrator or Microsoft support.
- [ ] Azure **Reader** or **Monitoring Reader** on that resource, for the
      account you use in Fabric.

### Steps

1. Open <https://app.fabric.microsoft.com> and go to the app's
   workspace.
2. Select **+ New item**, search for **KQL Queryset**, and create one named
   `nr-project-registry-telemetry`.
3. On the get-started page, or in the **Explorer** pane, open the database
   switcher and choose **Add data source** > **Azure Monitor** >
   **Application Insights**.
4. Connect using one of these:
   - **Connection parameters:** enter the subscription ID, select the
     resource group, then select the Application Insights resource.
   - **Connection URI:** enter

     ```text
     https://ade.applicationinsights.io/subscriptions/<subscription-id>/resourcegroups/<resource-group>/providers/microsoft.insights/components/<app-insights-name>
     ```

5. Select the **Database** (the Application Insights resource), then select
   **Connect**. The tables `pageViews`, `customEvents`, `dependencies` and
   `traces` appear in the Explorer.
6. Paste one of the queries below and press **Shift+Enter**.
7. Select **Save**. Share the queryset like any other Fabric item.
   Each viewer still needs Azure read access to the Application Insights
   resource.

---

## Option C: Real-Time Dashboard in Fabric

Use this for an always-on monitoring view.

1. In the app's workspace, select **+ New item** > **Real-Time Dashboard** and
   name it `NR Project Registry – Health`.
2. Select **New data source** > **Azure Monitor** > **Application Insights**.
   Enter the same subscription, resource group and resource name, or the
   connection URI from Option B.
3. Select **Add tile**, choose that data source, paste a query from below, and
   pick a visual: time chart, column chart, table, or stat.
4. Repeat for each tile, set **Auto refresh** (for example, every 5 minutes),
   then select **Save**.

Suggested tiles:

| Tile | Query | Visual |
| --- | --- | --- |
| Page views per hour | Page views | Time chart |
| Registry call latency | Registry call latency and failures | Table |
| Failures by operation | Failed operations | Column chart |
| Project activity | Project activity | Column chart |
| Server function errors | Server function log lines | Table |

---

## Queries

The KQL Queryset and the Real-Time Dashboard use the Application Insights
schema, so these queries run in both. They also work with
`npx rayfin telemetry query`.

**Page views**

```kusto
pageViews
| where timestamp > ago(7d)
| summarize views = count() by bin(timestamp, 1h)
| render timechart
```

**Registry call latency and failures (traces/spans)**

```kusto
dependencies
| where timestamp > ago(24h)
| summarize calls = count(), avgMs = round(avg(duration), 0),
            p95Ms = round(percentile(duration, 95), 0),
            failures = countif(success == false) by name
| order by calls desc
```

**Failed operations, error code only**

```kusto
customEvents
| where timestamp > ago(7d) and name == "app.operation_failed"
| extend operation = tostring(customDimensions["app.operation"]),
         code = tostring(customDimensions["app.error.code"])
| summarize failures = count() by operation, code
| order by failures desc
```

**Project activity**

```kusto
customEvents
| where timestamp > ago(30d)
| where name in ("registry.project_created", "registry.project_updated",
                 "registry.manager_granted", "registry.manager_revoked")
| summarize count() by name, bin(timestamp, 1d)
```

**Geocoder outcomes**

```kusto
customEvents
| where timestamp > ago(7d) and name == "geocoder.lookup_completed"
| summarize count() by status = tostring(customDimensions["geocoder.status"])
```

**Server function log lines**

```kusto
traces
| where timestamp > ago(24h) and message has "registry.function"
| extend log = parse_json(message)
| project timestamp, severityLevel, operation = tostring(log.operation),
          outcome = tostring(log.outcome), durationMs = toint(log.durationMs)
| order by timestamp desc
```

---

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| Your resource group or Application Insights resource isn't in the drop-down | Your account has no Azure read access to the Fabric-managed resource. Ask your Fabric administrator or Microsoft support. Fabric workspace roles don't grant it. |
| `Forbidden` / `403` when connecting | Same as above. Ask for **Monitoring Reader** on the Application Insights resource. |
| Connected but tables are empty | Choose a wider time range. Ingestion takes a few minutes, and nothing appears until someone uses the app. |
| `rayfin telemetry query` returns permission denied | You need **Edit (Write)** on the app item. Run `npx rayfin login` again. |
| A query copied from Log Analytics fails | Use Application Insights table names (`pageViews`, `customEvents`, `dependencies`, `traces`) and `timestamp`, not workspace names like `AppEvents` or `TimeGenerated`. |

## Notes

- Telemetry records no personal data: no user IDs, emails, addresses, project
  text, or raw error messages. See the **Observability** section of the
  [README](../README.md).
- Turning telemetry off (`rayfin telemetry disable` followed by `rayfin up`)
  deletes the Application Insights resource and its history. Any queryset or
  dashboard built on it then stops working.
- Retention and pricing for the Fabric-managed resource are not documented.
  Confirm them with your Fabric administrator before relying on long-term
  history.
