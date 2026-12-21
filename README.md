# Dellivery NDR Rescue

Local FDE pilot. Filter sandbox shipments, simulate customer messages, check the timeline and take over a chat. Confirmations change real sandbox records.

## Setup

1. Node 24.18+ and npm ci --ignore-scripts.
2. Copy .env.example to .env. Set DATABASE_URL to a pooled Neon connection with sslmode=require and channel_binding=require. DATA_KEY must contain 32 random bytes as 64 hex characters. Back it up securely. Replacing it makes existing records unreadable.
3. Get a disposable tenant using POST /v1/sandbox/tenants with a name at the [sandbox](https://d2fx6o52qv8n2b.cloudfront.net/). Set DEMO_KEY to its API key. Set EVAL_ENABLED=true for evaluation routes.
4. Run npm run migrate followed by npm start. Visit http://127.0.0.1:3000. Keep the process running for timers. The local desk has no authentication. Never expose it publicly.
5. Select an unreachable shipment. Try “tomorrow morning” before a working day. Check the date and reply “yes” to confirm. Take over chat pauses automation and enables operator templates.

## Verification

POST /api/eval/conversations with {"awb":"YOUR_AWB","tms_api_key":"YOUR_KEY"}. Send {"text":"tomorrow morning"} to POST /api/eval/conversations/{conversation_id}/messages. Keep IDs and keys private.

- npm run check runs strict TypeScript, formatting and synthetic tests.
- npm run integration uses the migrated database and retains synthetic rows. It tests restart recovery and accelerated handoff with a simulated carrier.
- npm run replay needs .local/pilot/sample_conversations.jsonl from pack v1.1. It checks write timing, route and payload using a fixed Monday. The mock accepts all six-digit PINs. A separate test covers unserved PINs. No-write matches cannot prove conversation quality.

Codex assisted with implementation, testing and UI design. The runtime uses a local character trigram nearest-neighbor classifier for support intents and deterministic rules for actions. No external model receives messages. See [architecture](ARCHITECTURE.md) and [discovery](docs/discovery.md).
