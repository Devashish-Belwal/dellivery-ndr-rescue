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

## Before public rollout

- Add authenticated roles, standalone signed customer links, managed secrets, retention limits and inbound request quotas.
- The local cohort is capped at 50 first-page records. Extend the tested pagination client into a checkpointed poller. Replace the single-process rolling limiter with a distributed budget.
- Add persistent review queues for permanent errors and interrupted actions, worker leases, stronger date and address handling, language review, brand policies and cost reporting.
- The console measures time from chat opening. Verified interventions are a proxy for recovery. Final carrier delivery and billing outcomes are unavailable.
