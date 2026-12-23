# Delivery recovery architecture

    Demo feed or grader lookup → encrypted session ← desk / evaluator
                                     ↓
                      local intent and policy checks
                                     ↓
                    proposal → confirmation → TMS
                                     ↓
                      reconciliation and timeline

The rescue.sessions table has one row per tenant fingerprint and NDR ID. A keyed contact fingerprint supports suppression across shipments. The encrypted payload includes credentials, shipment data, history, proposals and the pending operation. AES-256-GCM binds each payload to its conversation ID. Retain the key outside Postgres. Growing transcripts increase write costs.

A per-session queue serializes turns. A conditional version update persists the operation UUID and payload before sending. Retries reuse this UUID. After a lost response, the next turn or background worker checks shipment state. Matching effects finish locally. A conflicting booking, expired date or permanent rejection transfers the case to human review. Transient failures keep the pending operation and record status codes or network failures on the timeline. Repeated outage entries are coalesced. Otherwise the provider deduplicates the replay. Recovery scans every 30 seconds for writes older than one minute. Ordinary messages during recovery may need repeating. STOP overrides a pending action and flags it for manual investigation.

Unanswered chats get one reminder after 30 minutes and transfer after 90 minutes. Replies, suppression or manual takeover cancel timers. The pilot acknowledges STOP once and suppresses future outreach.

## Feed and customer boundaries

The poller reads closed and open pages to the end, revisiting the feed every three minutes when the previous sweep has finished. Batches are inserted under the unique tenant and NDR constraint. A restart rescans the feed and skips committed rows. Closed historical events produce no greeting. The rolling budget restricts feed requests to 22 per minute within 30 total per key. The browser fetches /desk?view=queue and loads one selected transcript through /desk?id=<uuid>. A conditional GET checks the tenant revision before reading the queue. The server compares cached row versions in PostgreSQL and decrypts only changed payloads on warm refresh. The older /desk endpoint still returns the full sandbox for authenticated clients.

Only the authenticated desk issues encrypted passes. The separate customer listener accepts a pass scoped to a session with a 24-hour expiry and returns customer-visible messages, brand and the last four AWB characters. Browser fragments keep passes out of the initial HTTP request. The client moves the pass to session storage and strips the fragment. Desk operators can invalidate previous passes for a shipment. The desk requires a high-entropy shared password and issues eight-hour server-side sessions using HttpOnly, SameSite=Strict cookies scoped to /desk. Logout invalidates the session. Restart invalidates all operator sessions. Separate production HTTPS origins enable Secure cookies. Requests have per-process IP limits, including six sign-in requests per minute. The grader endpoints intentionally accept requests without a desk login. Protect conversation identifiers as bearer credentials.

## Semantic routing

The multilingual encoder runs locally via ONNX Runtime. Mean-pooled normalized embeddings are compared with intent examples. A minimum similarity and margin reject uncertain predictions. Only one inferred candidate can be proposed, and the model has no capability to call the TMS. Guard clauses for withdrawal, ownership, negation and ambiguity precede the semantic fallback. On inference errors the agent falls back to clarification. No raw message is sent to an external AI service.

## Single-instance deployment requirements

Keep loopback binding behind an HTTPS reverse proxy. Set NODE_ENV=production and separate DESK_ORIGIN and CHAT_ORIGIN values, including https:// and no trailing slash. Verify secure cookies, allowed origins and rate limits with the actual proxy. With HTTPS origins configured, the listeners trust forwarding information from 127.0.0.1 only. Use a single local Caddy proxy with default incoming forwarding-header handling. Keep the listeners off public interfaces. Enable evaluator routes only for evaluation. Rotate credentials outside Git. Protect DATA_KEY backups and plan re-encryption before changing that key.

## Before public rollout

- Add individual operator identities and roles, managed secrets, retention limits and an audit trail for operator access.
- Replace the single-process rolling limiter with a distributed budget.
- Add per-operator assignment for review cases, worker leases, stronger date and address handling, native-speaker review and an automated reconciliation feed for billing.
- The console measures time from chat opening. Verified interventions are a proxy for recovery. Final carrier delivery and billing outcomes are unavailable.
