# View app telemetry in Microsoft Fabric

The Natural Resource Project Registry sends its telemetry to its own Azure **Application Insights** resource.
Fabric created that resource when telemetry was turned on (`services.telemetry.enabled: true` in `rayfin/rayfin.yml`).
The resource keeps its data in Canada East.

| Signal | Application Insights table |
| --- | --- |
| Browser page views | `pageViews` |
| Spans: `registry.<operation>`, `geocoder.lookup` | `dependencies` |
| App events: `app.started`, `registry.project_created`, `app.operation_failed` and others | `customEvents` |
| Log lines of the server functions (`registry.function`) | `traces` |

## Summary

- **The Fabric app item has no telemetry view.**
  In the Fabric portal, the app item shows its SQL database, authentication and static content. It has no logs or monitoring tab.
- **Fabric can show the data** in a **KQL Queryset** or a **Real-Time Dashboard**.
  Both can connect to an Azure Monitor Application Insights resource. To connect, you must have:
  1. The Azure **subscription ID**, **resource group** and **Application Insights name** of the resource.
  2. **Azure read access** to that resource, for example the *Reader* or *Monitoring Reader* role.

  Fabric manages this resource. Thus, the Rayfin CLI does not show those IDs.
  Your Fabric account also does not get Azure access to the resource automatically.
  Before you start, ask your Fabric administrator or Microsoft support for the IDs and the access.
- **You can use `npx rayfin telemetry query` from this repository now, with no more access.** Option A gives the procedure.

---

## Option A: query from the CLI

You must have **Edit (Write)** permission on the `permit-rayfin-app` item in the Fabric workspace of the app.

```powershell
npx rayfin login
npx rayfin telemetry query "customEvents | where timestamp > ago(24h) | summarize count() by name" --timespan P1D --json
npx rayfin telemetry query "dependencies | where timestamp > ago(24h) | summarize calls=count(), avgMs=avg(duration), failures=countif(success == false) by name" --timespan P1D --json
npx rayfin telemetry query "traces | where message has 'registry.function' | order by timestamp desc | take 50" --timespan P1D --json
```

Ingestion usually takes 2 to 5 minutes. Thus, new activity can take that time to show.

---

## Option B: KQL Queryset in Fabric

Use this option for ad hoc queries in the Fabric portal.

### Before you start

Make sure that you have these items:

- [ ] A Fabric workspace on a Fabric capacity. The workspace of the app is satisfactory.
- [ ] The Application Insights **subscription ID**, **resource group** and **resource name**. Get them from your Fabric administrator or Microsoft support.
- [ ] Azure **Reader** or **Monitoring Reader** on that resource, for the account that you use in Fabric.

### Procedure

1. Open <https://app.fabric.microsoft.com>. Go to the workspace of the app.
2. Select **+ New item**. Find **KQL Queryset**, and make one with the name `nr-project-registry-telemetry`.
3. On the get-started page, or in the **Explorer** pane, open the database list.
   Select **Add data source** > **Azure Monitor** > **Application Insights**.
4. Connect with one of these methods:
   - **Connection parameters:** enter the subscription ID. Select the resource group. Then select the Application Insights resource.
   - **Connection URI:** enter this URI:

     ```text
     https://ade.applicationinsights.io/subscriptions/<subscription-id>/resourcegroups/<resource-group>/providers/microsoft.insights/components/<app-insights-name>
     ```

5. Select the **Database** (the Application Insights resource). Then select **Connect**.
   The Explorer shows the tables `pageViews`, `customEvents`, `dependencies` and `traces`.
6. Paste one of the [queries](#queries) and push **Shift+Enter**.
7. Select **Save**. You can share the queryset as you share other Fabric items.
   Each viewer must also have Azure read access to the Application Insights resource.

---

## Option C: Real-Time Dashboard in Fabric

Use this option for a monitoring view that is always available.

1. In the workspace of the app, select **+ New item** > **Real-Time Dashboard**. Give it the name `NR Project Registry – Health`.
2. Select **New data source** > **Azure Monitor** > **Application Insights**.
   Enter the same subscription, resource group and resource name, or the connection URI from Option B.
3. Select **Add tile** and select that data source.
4. Paste a query from the [queries](#queries). Select a visual: time chart, column chart, table or stat.
5. Do steps 3 and 4 again for each tile.
6. Set **Auto refresh**, for example to each 5 minutes. Then select **Save**.

Recommended tiles:

| Tile | Query | Visual |
| --- | --- | --- |
| Page views each hour | Page views | Time chart |
| Registry call latency | Registry call latency and failures | Table |
| Failures by operation | Failed operations | Column chart |
| Project activity | Project activity | Column chart |
| Server function errors | Log lines of the server functions | Table |

---

## Queries

The KQL Queryset and the Real-Time Dashboard use the Application Insights schema. Thus, these queries run in both.
They also work with `npx rayfin telemetry query`.

**Page views**

```kusto
pageViews
| where timestamp > ago(7d)
| summarize views = count() by bin(timestamp, 1h)
| render timechart
```

**Registry call latency and failures (traces and spans)**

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

**Geocoder results**

```kusto
customEvents
| where timestamp > ago(7d) and name == "geocoder.lookup_completed"
| summarize count() by status = tostring(customDimensions["geocoder.status"])
```

**Log lines of the server functions**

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

| Symptom | Cause and repair |
| --- | --- |
| The list does not show your resource group or Application Insights resource | Your account has no Azure read access to the resource that Fabric manages. Ask your Fabric administrator or Microsoft support. Fabric workspace roles do not give this access. |
| `Forbidden` or `403` when you connect | The same cause. Ask for **Monitoring Reader** on the Application Insights resource. |
| The connection works but the tables are empty | Select a longer time range. Ingestion takes some minutes. There is no data until a person uses the app. |
| `rayfin telemetry query` returns permission denied | You must have **Edit (Write)** on the app item. Run `npx rayfin login` again. |
| A query from Log Analytics fails | Use the Application Insights table names (`pageViews`, `customEvents`, `dependencies`, `traces`) and `timestamp`. Do not use workspace names such as `AppEvents` or `TimeGenerated`. |

## Notes

- Application Insights receives no personal data: no user IDs, emails, addresses, project text or raw error messages.
  For more information, refer to [Observability](OBSERVABILITY.md).

> [!CAUTION]
> If you turn off telemetry (`rayfin telemetry disable` and then `rayfin up`), Rayfin deletes the Application Insights resource and its history.
> All querysets and dashboards that use the resource then stop.

- The retention period and the price of the resource that Fabric manages are not documented.
  Before you use long-term history, confirm them with your Fabric administrator.
