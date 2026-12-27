# Delivery recovery architecture

One EC2 instance runs Caddy, two Node.js processes and PostgreSQL 18. Caddy routes three HTTPS hosts to the application listeners. The desk and evaluation API share a Fastify listener. Customer chat uses a second listener in the same process and requires a shipment-specific pass. The independent analytics process serves a read-only report. The evaluator supplies a separate sandbox key and can access only evaluator conversations.

| Public host                        | Loopback port | Process and entry point                                                                                      |
| ---------------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------ |
| `rescue.dabelwal.online`           | 3000          | `rescue` · [main.ts](src/main.ts) and [app.ts](src/app.ts)                                                   |
| `rescue-chat.dabelwal.online`      | 3001          | `rescue` · [chat.ts](src/chat.ts)                                                                            |
| `rescue-analytics.dabelwal.online` | 3002          | `rescue-analytics` · [analytics-main.ts](src/analytics-main.ts) and [analytics-app.ts](src/analytics-app.ts) |

```mermaid
flowchart TB
  desk["Authenticated desk"] -->|Session cookie| api["Desk and evaluation API"]
  grader["Evaluator"] -->|Separate sandbox tenant| api
  buyer["Customer"] -->|Shipment pass| chat["Customer API"]
  api --> core["Conversation and policy checks"]
  chat --> core
  core <-->|Intent hint| model["Local multilingual model"]
  core <-->|Session and operation| db[("PostgreSQL 18 on EC2")]
  report["Analytics dashboard"] -->|Session cookie| analytics["Analytics API"]
  analytics <-->|One-time codes and session checks| api
  analytics -->|SELECT| views["Active demo views"]
  views --> db
  worker["Feed and recovery workers"] <--> db
  worker --> carrier["TMS client"]
  core -->|PIN lookup or authorized write| carrier
  carrier <-->|Per-key request budget| sandbox["Dellivery sandbox"]
```

## PostgreSQL on EC2

The `postgresql@18-main` systemd unit serves the `rescue` database on `127.0.0.1:5432`. Both application services start after PostgreSQL. Caddy handles HTTP traffic only. The [database client](src/db.ts) opens a pool of up to five connections per process, validates the server certificate and enables SCRAM channel binding. The service environments set `NODE_EXTRA_CA_CERTS` before Node.js starts so the client trusts the local certificate.

- `rescue_runtime` reads and writes session rows, reads the active demo state and can invoke the guarded reset function. The database owner runs migrations.
- `rescue_analytics` reads the current demo through the [analytics views](src/analytics.sql). Each service has its own database credentials.

### Migration and recovery

Production moved from Neon on 27 December 2026. The restore used the encrypted 24 December snapshot of 2,000 demo sessions. All ten stored columns matched the snapshot, and the application authenticated every encrypted payload. The snapshot excluded later conversation changes and separate grader history. The desk resumed synchronization with the live sandbox after the restore.

The database and application share a failure domain. Keep encrypted backups off the instance, including both tables listed under [Demo reset and restart](#demo-reset-and-restart). Retain the encryption key separately. After a restore, check the active demo, decrypt a sample record and compare the desk and analytics counts. Run `rescue-monitor.service` to verify the desk, customer site, login gate and database access.

## Dashboard access and tab switching

[Security middleware](src/security.ts) keeps sessions in memory in each process. Both dashboards accept the operator password or a separate judge password. With `PUBLIC_JUDGE_ACCESS=true`, **Continue as Judge** creates a judge-only session through the same rate-limited login endpoint. Each site issues its own host-only, HttpOnly cookie scoped to `/desk`, with SameSite=Strict and Secure on HTTPS. Sessions last up to eight hours. Restarting a process clears its sessions. Sign-in requests are limited to six per IP per minute per process.

When a user opens a new dashboard tab through the other site, the source generates a random, single-use code valid for 30 seconds. The destination removes it from the URL fragment and redeems it over loopback. The grant carries the role and expiry. Analytics checks the originating desk session on protected requests. Returning from linked analytics reuses that desk session. A direct analytics login can also establish a desk session.

[Dashboard navigation](web/dashboard-tabs.js) uses named windows and origin-checked messages to focus a linked tab without reloading it. A hidden frame on the destination origin checks the Web Locks API for an open dashboard. If a tab was opened independently, the UI can prompt the user to select it. Both sign-out buttons request logout on both hosts. Open dashboards check their session every three seconds and when focused. Browsers may throttle background tabs.

## Analytics data

The dedicated database role can select from two [views](src/analytics.sql) scoped to the current demo in `rescue.demo_state`. The service decrypts session payloads in memory, retains compact projections and reuses unchanged row versions. Concurrent requests share a refresh. The [aggregate cache](src/analytics.ts) lasts ten seconds. The API checks the active tenant again before returning a report and rejects a read spanning a tenant change.

`GET /desk/analytics` returns counts for each group and its recorded interventions, median resolution time and a fixed offline evaluation summary. The browser computes rates and financial scenarios. A recorded reattempt, address change or prepaid switch counts as an intervention. The report also counts distinct shipment numbers among those interventions. Confirmed return instructions count toward resolutions. Delivery verification needs separate carrier evidence. See [metric definitions](docs/analytics.md).

## What happens when a booking response is lost

```mermaid
sequenceDiagram
  participant A as Conversation
  participant D as PostgreSQL
  participant T as TMS
  participant W as Recovery worker
  A->>D: Save confirmed action and operation ID
  A->>T: Submit booking with that idempotency key
  T--xA: Response lost
  Note over A,T: Bounded retries reuse the original key
  A->>D: Keep pending if still uncertain
  W->>D: Read pending operation
  W->>T: Read current shipment state
  alt Matching booking
    W->>D: Record verified result and close
  else Conflict or expired request
    W->>D: Flag for human review
  else No booking and still eligible
    W->>T: Retry with original payload and key
    T-->>W: Success
    W->>D: Record result and close
  end
```

The transport makes up to four attempts per request, each with a five-second timeout. Network failures, HTTP 408, 429 and server errors trigger backoff. The write and its idempotency key survive a process restart. The carrier must honor that key to deduplicate retries. Idempotency cannot repair a wrong date, so the assistant asks for confirmation before booking.

## State and ownership

The `rescue.sessions` table has one row per tenant fingerprint and NDR ID. A keyed contact fingerprint supports suppression across shipments. The encrypted payload includes credentials, shipment data, history, proposals and the pending operation. AES-256-GCM binds each payload to its conversation ID. Retain the key outside Postgres. Growing transcripts increase write costs.

A per-session queue serializes turns. A conditional version update persists the operation UUID and payload before sending. Retries reuse this UUID. After a lost response, the next turn or background worker checks shipment state. Matching effects finish locally. A conflicting booking, expired date or permanent rejection transfers the case to human review. Transient failures keep the pending operation and record status codes or network failures on the timeline. Repeated outage entries are coalesced. Recovery scans every 30 seconds for writes older than one minute. Ordinary messages during recovery may need repeating. STOP overrides a pending action and flags it for manual investigation.

Unanswered chats get one reminder after 30 minutes and transfer after 90 minutes. Replies, suppression or manual takeover cancel timers. The pilot acknowledges STOP once and suppresses future outreach.

## Demo reset and restart

[Migration](src/migrate.ts) provisions the demo metadata and reset function. `DEMO_KEY` bootstraps the first demo. After a reset, [startup](src/demo.ts) recovers the active key from an encrypted anchor session and verifies its tenant fingerprint. Backups need both `rescue.sessions` and `rescue.demo_state`, with `DATA_KEY` retained separately.

The [reset handler](src/reset.ts) requires an operator session, a separate token, the previewed generation and an exact scope confirmation. It prepares a new sandbox tenant with 2,000 unique NDRs and shipment numbers, drains active work and stages the replacement in a database transaction. The [database function](src/reset.sql) rechecks the generation, token and pending writes under lock. Demo-only reset preserves evaluator history. All-data reset also removes other Rescue sessions. On commit, the desk clears its sessions and customer passes for the retired tenant stop working. Direct analytics sessions read the new tenant on refresh.

## Feed and customer boundaries

The poller reads closed and open pages to the end, revisiting the feed every three minutes when the previous sweep has finished. Batches are inserted under the unique tenant and NDR constraint. A restart rescans the feed and skips committed rows. Closed historical events produce no greeting. The rolling budget restricts feed requests to 22 per minute within 30 total per key. The browser fetches `/desk?view=queue` and loads one selected transcript through `/desk?id=<uuid>`. A conditional GET checks the tenant revision before reading the queue. The server compares cached row versions in PostgreSQL and decrypts only changed payloads on warm refresh. The older /desk endpoint still returns the full sandbox for authenticated clients.

Only the authenticated desk issues encrypted passes. The separate customer listener accepts a pass scoped to a session with a 24-hour expiry and returns customer-visible messages, brand and the last four AWB characters. Browser fragments keep passes out of the initial HTTP request. The client moves the pass to session storage and strips the fragment. Desk operators can invalidate previous passes for a shipment. Judges can issue customer passes and take over conversations. Only operators can revoke passes or access reset controls. Dashboard sign-out leaves customer passes valid until expiry or revocation. The grader endpoints intentionally accept requests without a desk login. Protect conversation identifiers as bearer credentials.

## Semantic routing

The multilingual encoder runs locally via ONNX Runtime. Mean-pooled normalized embeddings are compared with intent examples. A minimum similarity and margin reject uncertain predictions. Only one inferred candidate can be proposed, and the model has no capability to call the TMS. Guard clauses for withdrawal, ownership, negation and ambiguity precede the semantic fallback. On inference errors the agent falls back to clarification. No raw message is sent to an external AI service.

## Single-instance deployment requirements

Run one instance of each process behind Caddy. Set `NODE_ENV=production` and configure `DESK_ORIGIN`, `CHAT_ORIGIN` and `ANALYTICS_ORIGIN` on the main service. Configure both dashboard origins on the analytics service. Use distinct HTTPS origins on the same site with no trailing slash. The dashboard exchange uses fixed loopback ports 3000 and 3002. Both processes need matching `DATA_KEY`, `DESK_SECRET` and judge configuration. Give analytics its own read-only database URL. See [service configuration](docs/analytics.md#service-configuration). Verify secure cookies, allowed origins and rate limits with the actual proxy. With HTTPS origins configured, the listeners trust forwarding information from 127.0.0.1 only. Use a single local Caddy proxy with default incoming forwarding-header handling. Keep the listeners off public interfaces. Enable evaluator routes only for evaluation. Rotate credentials outside Git. Protect DATA_KEY backups and plan re-encryption before changing that key.

## Before public rollout

- Add individual operator identities and roles, managed secrets, retention limits and an audit trail for operator access.
- Replace the single-process rolling limiter with a distributed budget.
- Add per-operator assignment for review cases, worker leases, stronger date and address handling, native-speaker review and an automated reconciliation feed for billing.
- Measure elapsed time from the failed delivery attempt and reconcile outcomes with carrier receipts. The current timer starts at local session creation.
