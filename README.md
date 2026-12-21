# Dellivery NDR Rescue

Local prototype for the India AI Open FDE Build track. The first increment implements a deterministic conversation API for a failed delivery. There is no public UI yet.

## Run

Use Node 24.18+ and npm. Run npm ci --ignore-scripts, npm run check and npm start. GET http://127.0.0.1:3000/health should return {"ok":true}. Only loopback is bound. Copy .env.example to .env and set EVAL_ENABLED=true to enable sandbox evaluation routes. Restart after changes.

POST /api/eval/conversations with {"awb":"YOUR_SANDBOX_AWB","tms_api_key":"YOUR_SANDBOX_KEY"}. The API loads the open NDR directly from the competition sandbox. Pass the returned conversation_id to POST /api/eval/conversations/{id}/messages with {"text":"tomorrow morning"}. Check the proposed date before replying with {"text":"yes"}. Confirmation changes the sandbox. Use disposable test shipments only. Do not put credentials in Git or URL parameters.

## Verification

- npm run check validates TypeScript, formatting and synthetic API/client tests. CI uses these checks without private inputs.
- npm run replay reads the official v1.1 sample_conversations.jsonl from .local/pilot. The fixed clock is Monday 21 Dec 2026 at 10 am IST. The fixture supplies a shipment, language and city, accepts six-digit PINs and records writes. The scorer compares write timing, route and payload against the labelled outcome. A separate test covers unserviceable PINs.
- A no-write match does not establish correct wording, takeover, reminder timing or closure. This is a mutation regression check only. It cannot estimate real-world accuracy.
- npm run format applies Prettier.

## Status

Supports common English, Hinglish, Hindi and Tamil scheduling phrases, address correction with PIN lookup, prepaid conversion, returns and explicit STOP. Dates use IST and exclude Sunday. Only limited relative dates and address patterns are recognized. Sessions and API keys are process-local for at most about an hour. The server does not log request bodies. No external AI receives customer data.

Do not expose this prototype publicly. Missing work includes durable tenant isolation and suppression, reconciliation, rate limiting and feed polling, safe AI interpretation, reminder jobs, the operator and customer apps, analytics and release hardening. See ARCHITECTURE.md.

## AI usage log

Codex assisted with planning, TypeScript implementation, fixture replay and documentation. The current runtime uses deterministic rules. Review the changes and verify the sandbox flow before presenting the project.
