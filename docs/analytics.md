# Rescue analytics

Sign in to [Rescue analytics](https://rescue-analytics.dabelwal.online) using **Continue as Judge** or an operator password. Both roles get the same read-only report. The **Analytics** button on the delivery desk opens a new tab. A single-use code expires in 30 seconds and is removed from the URL before redemption. The analytics session expires no later than the original desk session’s scheduled expiry. Signing out of the desk revokes linked sessions immediately and also requests sign-out for direct analytics logins in that browser. Open reports check their session every three seconds and when the tab regains focus. Signing out of analytics also signs out the desk in the same browser. Open desk tabs check their session every three seconds and on focus.

## How to read the report

The snapshot covers all non-delivery reports (NDRs) currently stored for the demo tenant, including archived imports. Check the snapshot time and refresh after a desk change. Aggregates can be reused for ten seconds. There is no tenant selector, transcript, customer lookup or shipment drill-down.

| Measure                | Unit and denominator                                                                                                                                                                       |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Intervention rate      | NDRs with a recorded reattempt, address update or prepaid switch divided by all demo NDRs. A successful write confirms the requested action only.                                          |
| Distinct interventions | Unique shipment numbers (AWBs) among those NDRs. Several NDRs can refer to one shipment.                                                                                                   |
| Reason and language    | Each group's intervention rate uses the NDRs in that group. Its share of volume uses all demo NDRs. Language is the current conversation language.                                         |
| Resolutions            | Interventions plus confirmed return-to-origin (RTO) instructions. Imported archives and generic chat closures do not qualify.                                                              |
| Activity               | NDRs with an agent message, a customer message or a reminder are each counted against all NDRs. The measures overlap and include simulations. An agent message does not establish receipt. |
| Current workload       | Each NDR contributes to one current status. Historical outcomes answer a separate question about which action was recorded.                                                                |
| Resolution time        | Median elapsed minutes from local session creation to recorded resolution among valid completed durations. Missing durations are excluded.                                                 |

The [client targets](discovery.md) require additional evidence. Verifying outreach within 30 minutes needs an attempt timestamp and channel receipt. Comparing resolution against two hours needs the failed-attempt time and a verified disposition. To compare returns against 31% or the target below 24%, count distinct returned shipments among completed shipments in a comparable cohort. To test reattempt success above 70%, divide successful deliveries by completed reattempts. Keep pending cases separate. The demo alone cannot establish these results.

## AI evidence

These are published offline runs with a simulated carrier. Refreshing the dashboard queries aggregate records without running a model evaluation.

- [Replay](evaluation.md) passed 300 of 300 supplied conversations across 130 distinct customer-turn sequences. The counts by language describe this sample.
- [Independent internal cases](final-evaluation.md) passed 34 of 40 on the first run and 10 of 12 on the first follow-up. After reviewing failures and changing the code, all 52 passed on rerun. The rerun reuses those same cases. Keep it separate from first-run results and any estimate of unseen performance.

## Financial scenario

For example, suppose two distinct intervened shipments were delivered and both would otherwise have been returned. At ₹175 per return, gross freight avoided would be ₹350. If total spend were ₹100, net impact would be ₹250 and spend per rescue would be ₹50, above the ₹10 review threshold. Include channel, model, hosting and human effort across every attempt. Spend per rescue is undefined when there are no rescues.

The client estimates ₹150–₹200 per return. The delivery count cannot exceed distinct shipments with recorded interventions. Scenario inputs stay in the browser. Confirm deliveries with carrier receipts and estimate incremental avoided returns using a comparable control cohort before claiming savings. The report cannot infer incremental deliveries from a booking or payment-mode change.

## Browser verification

Run `npm run test:analytics` after `npm ci`. The script uses Microsoft Edge on Windows and Playwright Chromium elsewhere. Install Chromium with `npx playwright install chromium` if needed. Set `BROWSER_CHANNEL` to override the default browser channel.

The test starts a temporary loopback analytics server with random passwords and an in-memory store. It seeds 2,000 fictional demo NDRs plus an excluded grader record. Fresh desktop and mobile browser contexts check access denial, both logins, aggregate counts, sensitive field exclusion, responsive layout, a cost scenario, a refresh against an empty demo generation and session revocation. Set `ANALYTICS_SCREENSHOTS=1` for synthetic screenshots in `.local/`. This test does not contact Neon, EC2 or a carrier.

## Service configuration

Create a dedicated PostgreSQL login named `rescue_analytics` without role memberships. Apply [analytics.sql](../src/analytics.sql) as the database owner after the demo migration. The login can read the active tenant and its encrypted session projections through two views. The server decrypts records in memory and retains only summary fields for refreshes. Keep its environment file private. Supply the dedicated `DATABASE_URL` with channel binding required, the existing `DATA_KEY`, `DESK_SECRET` and `JUDGE_HASH`, and `ANALYTICS_ORIGIN=https://rescue-analytics.dabelwal.online`. Leave reset and carrier credentials out.

Set `DESK_ORIGIN=https://rescue.dabelwal.online` on the analytics service to permit the desk’s sign-out request. Set `ANALYTICS_ORIGIN` on the desk too to enable the button. The analytics process exchanges codes directly with the desk at `127.0.0.1:3000`. Keep both services on loopback behind Caddy.

Run `npm run analytics` with those variables or an ignored `.env.analytics` file. Reverse proxy the analytics hostname to `127.0.0.1:3002` using Caddy. Production uses the `rescue-analytics` systemd service with a 256 MiB limit. Its working directory follows the same release symlink as the desk and its lifecycle follows future desk restarts. Check `/health` for liveness, then sign in and refresh the report to verify database access.
