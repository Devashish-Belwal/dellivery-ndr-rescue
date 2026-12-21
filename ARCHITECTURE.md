# Delivery recovery architecture

    Demo feed or grader lookup → encrypted session ← desk / evaluator
                                     ↓
                      local intent and policy checks
                                     ↓
                    proposal → confirmation → TMS
                                     ↓
                      reconciliation and timeline

The rescue.sessions table has one row per tenant fingerprint and NDR ID. A keyed contact fingerprint supports suppression across shipments. The encrypted payload includes credentials, shipment data, history, proposals and the pending operation. AES-256-GCM binds each payload to its conversation ID. Retain the key outside Postgres. Growing transcripts increase write costs.

A per-session queue serializes turns. A conditional version update persists the operation UUID and payload before sending. Retries reuse this UUID. After a lost response, the next turn or background worker checks shipment state. Matching effects finish locally. A conflicting slot blocks retry. Otherwise the provider deduplicates the replay. Recovery scans every 30 seconds for writes older than one minute. Ordinary messages during recovery may need repeating. STOP overrides a pending action and flags it for manual investigation.

Unanswered chats get one reminder after 30 minutes and transfer after 90 minutes. Replies, suppression or manual takeover cancel timers. The pilot acknowledges STOP once and suppresses future outreach.

## Feed and customer boundaries

The poller reads closed and open pages to the end, revisiting the feed every three minutes when the previous sweep has finished. Batches are inserted under the unique tenant and NDR constraint. A restart rescans the feed and skips committed rows. Closed historical events produce no greeting. The rolling budget restricts feed requests to 22 per minute within 30 total per key. The desk uses revision tags and renders a limited window over the filtered dataset.

Only the local desk issues encrypted passes. The separate customer listener accepts a pass scoped to a session with a 24-hour expiry and returns customer-visible messages, brand and the last four AWB characters. Browser fragments keep passes out of the initial HTTP request. The client moves the pass to session storage and strips the fragment. Neither listener should be public until authentication, HTTPS and abuse controls are ready.

## Before public rollout

- Add authenticated roles, link revocation, managed secrets, retention limits and inbound request quotas.
- Replace the single-process rolling limiter with a distributed budget.
- Add persistent review queues for permanent errors and interrupted actions, worker leases, stronger date and address handling, native-speaker review and an automated reconciliation feed for billing.
- The console measures time from chat opening. Verified interventions are a proxy for recovery. Final carrier delivery and billing outcomes are unavailable.
