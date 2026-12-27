# Dellivery NDR Rescue

Rescue helps a delivery team handle failed deliveries in English, Hindi, Hinglish and Tamil. The shared demo uses 2,000 sandbox events. Confirmations update the sandbox and other judges can see the conversation. Use fictional details only.

[Two-page discovery brief](docs/discovery.pdf) · [Rubric and evidence](docs/submission.md) · [Architecture](ARCHITECTURE.md) · [20-minute demo](docs/walkthrough.md)

**Judge access** — Open the [delivery desk](https://rescue.dabelwal.online/) or [analytics dashboard](https://rescue-analytics.dabelwal.online/) and select **Continue as Judge**. No credentials are required. Anyone with the link can use the shared demo. Operator access requires a password.

## Dashboards

- [Delivery desk](https://rescue.dabelwal.online/) lets judges and operators review shipments, open customer chats, take over conversations and inspect recorded actions.
- [Rescue analytics](https://rescue-analytics.dabelwal.online/) shows aggregate demo activity, recorded interventions, offline AI evaluation results and a cost calculator. The calculator uses hypothetical deliveries and spend. Verified deliveries and realized savings require carrier and billing evidence. See [metric definitions](docs/analytics.md).

Sign in on either site. **Analytics** and **Delivery desk** open the other dashboard with your current role. Subsequent clicks switch between linked tabs and preserve your view. If you opened the two sites independently, the browser may require you to select the existing tab yourself. Signing out from either dashboard requests sign-out on both sites in that browser. Open tabs check their sessions every three seconds and on focus.

## Demo

1. Open the [live delivery desk](https://rescue.dabelwal.online/) in a private window. Click **Continue as Judge**. Look for **Judge** in the header.
2. Filter by **Unreachable**. Select an **Active** shipment, or select a **Human** shipment and click **Resume assistant**. Clear the status filter so the shipment stays visible when its status changes.
3. Click **Open customer chat** and allow the new tab. The [customer site](https://rescue-chat.dabelwal.online/) requires a shipment pass from the desk. Opening the bare URL shows a private-link prompt.
4. Try “tomorrow morning” or “कल सुबह”. If tomorrow is Sunday, request Monday instead. Check the proposed date in IST. Change the slot to “afternoon” and check the revised proposal before replying “yes”. Watch the desk timeline for the TMS outcome. If it says **Verifying**, wait for reconciliation before trying anything else.
5. On a second open shipment, click **Take over chat**. Send a message from the customer tab and check that the assistant stays silent. Send an approved operator reply from the desk, check the customer tab, then **Resume assistant**.
6. Review the queue metrics and **Costs**. A scheduled retry still needs delivery verification. Sign out of either dashboard and close the customer tab. Customer passes expire separately after 24 hours.

Judges can interact with the shared sandbox. Only operators can revoke links or access the reset controls. Reset also requires a separate token. Sessions last up to eight hours and end on server restart. For a public sandbox, set `PUBLIC_JUDGE_ACCESS=true` on both services and restart them. The default is false. For password-only judge access, leave public access off and set `JUDGE_HASH` on both services to the lowercase SHA-256 hex digest of a separate random judge password. Keep credentials out of Git.

## Production database

The live pilot migrated from Neon to PostgreSQL 18 on the same EC2 instance as the application. PostgreSQL listens on `127.0.0.1:5432`. The desk and analytics services use separate database roles and verified TLS connections. See [database deployment and recovery](ARCHITECTURE.md#postgresql-on-ec2) for the restore scope and backup requirements.

## Setup

### Local desk and customer chat

1. Install Node.js 24.18 or newer and run `npm ci --ignore-scripts`.
2. Copy `.env.example` to `.env`. For local HTTP, **remove the lines** for `DESK_ORIGIN`, `CHAT_ORIGIN` and `ANALYTICS_ORIGIN` so the server uses its local defaults. Remove `RESET_TOKEN` unless you supply a valid token before migration. Empty strings override defaults and can cause login or migration failures.
3. Create an isolated PostgreSQL database with TLS and SCRAM authentication. Production uses PostgreSQL 18. Use a database owner for migrations. Set `DATABASE_URL` to a connection string such as `postgresql://USER:PASSWORD@127.0.0.1:5432/rescue?sslmode=require&channel_binding=require`. The server certificate must cover the host in the URL. For a private certificate, set `NODE_EXTRA_CA_CERTS` in your shell to the trusted PEM file before starting Node.js. Generate 32 random bytes as 64 hex characters for `DATA_KEY`. Back it up securely. Replacing it makes existing records unreadable.
4. Create a disposable tenant at the [sandbox](https://d2fx6o52qv8n2b.cloudfront.net/) with `POST /v1/sandbox/tenants` and a JSON body such as `{"name":"rescue-local"}`. Set `DEMO_KEY` to the returned `api_key`. Set `EVAL_ENABLED=true` for evaluation routes.
5. Generate a random `DESK_SECRET` with at least 32 bytes of entropy and store it in `.env`. Run `npm run model` to install the pinned local model, then set `LOCAL_MODEL=true`. Run `npm run migrate` followed by `npm start`. Visit [the local desk](http://127.0.0.1:3000). Keep the process running for timers. On Windows, `npm run desk:copy` copies `DESK_SECRET` from `.env` to the clipboard. Clear the clipboard after pasting. Sign out when finished.
6. Select an unreachable shipment. Try “tomorrow morning” before a working day. Check the date and reply “yes” to confirm. Take over chat pauses automation and enables operator templates.

### Analytics and HTTPS deployment

The local steps above start the desk on port 3000 and customer chat on 3001. Analytics runs separately on 3002. For the full three-site setup, use three HTTPS origins on the same site behind Caddy. Set `DESK_ORIGIN` and `ANALYTICS_ORIGIN` on both processes, and `CHAT_ORIGIN` on the desk. Use the default ports for dashboard sign-in transfers.

After the main migration, create the dedicated `rescue_analytics` database login and apply [analytics.sql](src/analytics.sql) as the owner. Configure the read-only connection and shared authentication settings in `.env.analytics`, then run `npm run analytics`. See [service configuration](docs/analytics.md#service-configuration) and the [deployment layout](ARCHITECTURE.md#single-instance-deployment-requirements).

## Reset the sandbox

After signing in as an operator, choose **Reset** beside **Refresh**. Judges cannot access the control or reset API. Use `npm run reset:copy` on the configured Windows workstation to copy your separate reset token. Paste it into the private field, clear the clipboard, and choose **Review reset**.

Review the record count and scope. **Demo only** preserves grader history. **All Rescue data** includes it. Type `RESET DEMO` or `RESET ALL` exactly as shown and press the confirmation button. Switching scope clears the confirmation. Keep the tab open while the spinner runs. Success invalidates desk sessions, linked analytics access and old customer passes. Direct analytics logins can refresh to see the new demo. If the result is uncertain, check the generation before trying again.

### Command line

Run `npm run reset` for a **read-only preview** of the live desk. It prints the active generation, row counts and unresolved operations. The CLI reads the operator password and a separate RESET_TOKEN from your private .env. Keep these credentials out of browser code, chat, command arguments and screenshots.

| Command                                   | Effect                                                                                                          |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `npm run reset -- --confirm "RESET DEMO"` | Replace the demo with 2,000 fresh sandbox events. Preserve all separate evaluator conversations.                |
| `npm run reset -- --confirm "RESET ALL"`  | Also erase every other Rescue session, including grader and integration-test history. Never run during grading. |

Both operations permanently discard the selected local conversations, historical writes, handoffs, timers and opt-outs for the retired synthetic dataset. Both invalidate desk sessions and old customer passes. Keep a backup if those records matter. After completion, sign in again and select new shipments. The external TMS has no documented rewind operation. Each reset creates a new synthetic tenant. Old carrier records, previous backups, unrelated database tables and login credentials are unaffected.

Allow several minutes for pagination and rate limits. If interrupted, run the preview and compare generations before retrying. A new generation means the swap committed. Use `--local` only with an isolated localhost installation on port 3000. That flag selects a server, not a database. Do not run two instances against the same database during reset.

For a new installation generate RESET_TOKEN from 32 random bytes encoded as base64url and run `npm run migrate` with the database owner. Rotate by replacing RESET_TOKEN and rerunning migration. The server only needs the database hash. See [reset safeguards](docs/operations.md#reset-safeguards) for the API contract.

## Customer link and costs

Select a shipment and choose **Open customer chat**. The local chat runs separately on 127.0.0.1 port 3001. Open it from the desk because a direct visit lacks the encrypted 24-hour pass. Treat the link like a credential. No SMS, WhatsApp or outbound call is sent. In a second window, try a day and slot in separate messages, correct the slot before confirming, then take over the conversation from the desk.

The queue initially renders 50 rows. Search and filters apply to the complete imported cohort. Costs opens a whole-pilot calculator. Enter actual spend including unsuccessful contacts and a separately verified count of delivered rescues. No billing data or outcomes are inferred.

Optional BRAND_POLICIES is a trusted JSON map keyed by exact brand. For example, set this in the ignored .env file before starting the server.

    BRAND_POLICIES='{"Example":{"languages":["en","hi"],"actions":["reattempt","address","rto"],"greeting":"Example support"}}'

Allowed actions are reattempt, address, payment-mode and rto. Languages are en, hi, hinglish and ta. Unlisted brands use all options. Restricted proposals trigger human review. Opt-out is always available. Only use approved, neutral greeting text.

## Verification

Use a **fresh sandbox tenant** for evaluation. The evaluation API rejects the active demo key and demo conversation IDs. After a reset, the active key can differ from the original `DEMO_KEY`. Keep the credentials private.

Send `{"awb":"YOUR_AWB","tms_api_key":"YOUR_KEY"}` to `POST /api/eval/conversations`. Use the returned `conversation_id` to send `{"text":"tomorrow morning"}` to `POST /api/eval/conversations/{conversation_id}/messages`. Keep IDs and keys private.

- npm run check runs strict TypeScript, formatting and synthetic tests.
- `npm run test:analytics` checks desktop and mobile dashboard behavior using synthetic records. See [browser prerequisites](docs/analytics.md#browser-verification).
- `npm run test:reset` exercises resets against a temporary local PostgreSQL cluster. See [reset test prerequisites](docs/operations.md#reset-safeguards).
- npm run integration uses the migrated database and retains synthetic rows. It tests restart recovery and accelerated handoff with a simulated carrier.
- npm run replay needs .local/pilot/sample_conversations.jsonl from pack v1.1. It checks write timing, route and payload using a fixed Monday. The mock accepts all six-digit PINs. A separate test covers unserved PINs. The runner also checks replies, readbacks, confirmation, safety, timing and handoff. See [evaluation results](docs/evaluation.md).
- npm run challenge runs 153 checks, including [64 multilingual scenarios](docs/multilingual.md) and [52 additional cases](docs/final-evaluation.md). npm run probe compares first-turn behavior with and without the local model. Both require npm run model.

See the [deployment and security review](docs/operations.md) for monitoring, database privileges and known limitations.

## Scope and AI use

The pilot supports decision-making and sandbox write-back. It has no outbound messaging provider, payment collection or access to final delivery receipts. Shared judge access is intended for fictional sandbox data. Human review is still needed for ambiguous requests, native phrasing and disputed bookings.

### AI usage log

I used OpenAI Codex throughout the build. I set the priorities, chose the hosting and database setup, specified access rules for judges and operators, and requested changes to the demo workflow. Codex wrote substantial portions of the application and tests, ran checks, deployed releases and drafted documentation. The entries below summarize the work by phase.

- **Discovery and scope.** Codex analyzed the client brief, kickoff transcript and pilot data to identify failure reasons, operating constraints and success measures. The [discovery note](docs/discovery.md) explains which outcomes need carrier evidence.
- **Conversation and TMS integration.** Codex implemented the multilingual chat, confirmation steps, evaluator routes and PostgreSQL recovery logic. To check what happens when a booking succeeds but its response is lost, the [recovery tests](test/recovery.ts) simulate carrier failures and check for duplicate writes.
- **Evaluation and corrections.** Codex built the [300-conversation replay](docs/evaluation.md). A separate Codex evaluator prepared fresh synthetic prompts and expected outcomes before running them. First attempts passed 34/40 and 10/12. Codex then revised handling of prepaid requests, Tamil refusals, addresses and time slots. The subsequent 52/52 result measures regression performance on those same cases. See the [failure analysis](docs/final-evaluation.md).
- **Dashboards and access.** Codex agents worked on the analytics API, interface and browser checks. Codex implemented one-click judge access, dashboard switching and synchronized sign-out. Private browser sessions verified both entry points and tested that judges could view the demo while the server denied reset access. See the [access tests](test/access.test.ts) and [analytics checks](test/analytics-ui.mjs).
- **Deployment and review.** Codex configured EC2 services, HTTPS and automated deployment, checked the live endpoints and reviewed Git history for credentials. It also drafted the [architecture](ARCHITECTURE.md), [operations guide](docs/operations.md) and [walkthrough](docs/walkthrough.md).

### AI in the running application

The agent uses character trigrams and an optional local multilingual MiniLM encoder to recognize intent. Application code checks the conversation state, validates proposed changes and requires confirmation before booking a new slot. Customer messages stay out of external model APIs. See [semantic routing](ARCHITECTURE.md#semantic-routing).
