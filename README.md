# Dellivery NDR Rescue

Local FDE pilot. Filter sandbox shipments, simulate customer messages, check the timeline and take over a chat. Confirmations change real sandbox records.

## Setup

1. Node 24.18+ and npm ci --ignore-scripts.
2. Copy .env.example to .env. Set DATABASE_URL to a pooled Neon connection with sslmode=require and channel_binding=require. DATA_KEY must contain 32 random bytes as 64 hex characters. Back it up securely. Replacing it makes existing records unreadable.
3. Get a disposable tenant using POST /v1/sandbox/tenants with a name at the [sandbox](https://d2fx6o52qv8n2b.cloudfront.net/). Set DEMO_KEY to its API key. Set EVAL_ENABLED=true for evaluation routes.
4. Generate a random DESK_SECRET with at least 32 bytes of entropy and store it in .env. Run npm run model to install the pinned local model, then set LOCAL_MODEL=true. Run npm run migrate followed by npm start. Visit http://127.0.0.1:3000. Keep the process running for timers. On Windows, npm run desk:copy copies DESK_SECRET from .env to the clipboard. Clear the clipboard after pasting. Sign out when finished.
5. Select an unreachable shipment. Try “tomorrow morning” before a working day. Check the date and reply “yes” to confirm. Take over chat pauses automation and enables operator templates.

## Customer link and costs

Select a shipment and choose **Open customer chat**. The local chat runs separately on 127.0.0.1 port 3001. Open it from the desk because a direct visit lacks the encrypted 24-hour pass. Treat the link like a credential. No SMS, WhatsApp or outbound call is sent. In a second window, try a day and slot in separate messages, correct the slot before confirming, then take over the conversation from the desk.

The queue initially renders 50 rows. Search and filters apply to the complete imported cohort. Costs opens a whole-pilot calculator. Enter actual spend including unsuccessful contacts and a separately verified count of delivered rescues. No billing data or outcomes are inferred.

Optional BRAND_POLICIES is a trusted JSON map keyed by exact brand. For example, set this in the ignored .env file before starting the server.

    BRAND_POLICIES='{"Example":{"languages":["en","hi"],"actions":["reattempt","address","rto"],"greeting":"Example support"}}'

Allowed actions are reattempt, address, payment-mode and rto. Languages are en, hi, hinglish and ta. Unlisted brands use all options. Restricted proposals trigger human review. Opt-out is always available. Only use approved, neutral greeting text.

## Verification

POST /api/eval/conversations with {"awb":"YOUR_AWB","tms_api_key":"YOUR_KEY"}. Send {"text":"tomorrow morning"} to POST /api/eval/conversations/{conversation_id}/messages. Keep IDs and keys private.

- npm run check runs strict TypeScript, formatting and synthetic tests.
- npm run integration uses the migrated database and retains synthetic rows. It tests restart recovery and accelerated handoff with a simulated carrier.
- npm run replay needs .local/pilot/sample_conversations.jsonl from pack v1.1. It checks write timing, route and payload using a fixed Monday. The mock accepts all six-digit PINs. A separate test covers unserved PINs. The runner also checks replies, readbacks, confirmation, safety, timing and handoff. See [evaluation results](docs/evaluation.md).
- npm run challenge runs 36 additional scenarios and a semantic handoff check. npm run probe compares first-turn behavior with and without the local model. Both require npm run model.

Codex assisted with implementation, testing and UI design. The local runtime combines character trigrams, a multilingual MiniLM encoder when enabled, and deterministic policies for actions. No external model receives messages. See [architecture](ARCHITECTURE.md) and [discovery](docs/discovery.md).
