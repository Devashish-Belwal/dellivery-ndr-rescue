# Pilot operations and security review

Reviewed on 24 December 2026 IST. This is a first-party review of the sandbox, application code, tests, deployment settings and observed runtime permissions. The scope excludes independent penetration testing and the AWS and Neon account control planes.

## Checks and controls

- The production app binds only to loopback ports 3000 and 3001. Caddy terminates TLS on separate desk and customer hosts. The observed public-facing listeners were SSH, HTTP and HTTPS. SSH password authentication was disabled. The host firewall was inactive. Confirm the EC2 security group restricts SSH to trusted administrative sources.
- The app runs as an unprivileged service with a read-only system filesystem, private temporary directory and no privilege escalation. Only root can read the environment file. Deployment builds run under a separate account. The release gate requires the GitHub Check workflow and reruns local tests before switching releases.
- The production database role has schema usage and SELECT, INSERT and UPDATE on rescue.sessions. It cannot delete rows or create objects in rescue. Use a separate owner connection for migrations. Keep DATA_KEY separate from database backups. The role spans all pilot tenants, so application authorization is essential.
- The operator and judge credentials differ. Only operators revoke links. The grader requires a separate sandbox key and cannot update the demo through a conversation ID. Customer passes expire in 24 hours and are checked against the current revocation epoch. Closing the desk does not invalidate customer passes.
- The two listeners accept proxy attribution only from local Caddy. See [Caddy forwarding headers](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy#headers) and [Fastify proxy trust](https://fastify.dev/docs/latest/Reference/Server/#trustproxy). Sign-in attempts share a six-per-minute limit per client IP. Users sharing a network may still share a budget.
- The model runs locally. The semantic fallback skips tested email, phone, long digit and URL patterns. This is a heuristic. Names and free-form addresses can still be present in local processing and encrypted transcripts. Use fictional data only. No request logging is enabled in the app. Retry events contain status and operation labels only.
- Run `npm run check` for authorization, proxy handling, suppression, booking and queue checks. Run `npm audit` against the current lockfile before release. A clean registry result covers known advisories only.

## Monitoring and recovery

Run `node scripts/monitor.mjs` from the release directory with the runtime environment. It checks HTTPS desk and chat pages, anonymous access denial and decryption of one demo row. It emits only labels and returns a nonzero exit status on failure. It never books a shipment. Inspect `systemctl status rescue-monitor.timer` and `journalctl -u rescue-monitor.service` on EC2. If checks fail, inspect Caddy and rescue service health, storage connectivity and the last deployment. Check the shipment timeline before resending any action.

The timer runs on the same EC2 instance. A separate [GitHub availability workflow](../.github/workflows/availability.yml) requests both public pages and verifies the 401 boundary from outside EC2 at minutes 17 and 47 each hour. It uses no app credentials. Failure creates a failed run in [Actions](https://github.com/Devashish-Belwal/dellivery-ndr-rescue/actions/workflows/availability.yml). Notification delivery depends on GitHub preferences. Neither a guaranteed schedule nor external paging was tested.

## Restore exercise

On 24 December IST the demo tenant was exported in one read-only query over SSH. A Windows user-protected archive kept the 2,000 encrypted session rows separate from the database key. The drill restored them to a new PostgreSQL 18 cluster listening only on loopback, restarted the cluster, compared all ten columns in UTC and authenticated the encrypted records with the application key. All 2,000 matched. The temporary clusters were stopped and removed. Production received no restore writes.

This was a point-in-time demo recovery check. It excluded evaluator data, other schemas, external TMS state and provider account settings. It does not establish a recurring backup policy. Before operating with real customers, configure independent on-call notification, enforce retention and deletion, move to individual operator accounts and review infrastructure access policies. Rotate credentials through a coordinated maintenance window. The two shared demo credentials should be retired after judging.

## Reset safeguards

1. Authenticate at POST /desk/login with the operator credential. Include the desk session cookie and the separate X-Reset-Token header on both calls below. Judges and anonymous users cannot run the workflow.
2. GET /desk/reset returns generation, preparing, demo, total, demo_pending and pending. Do not reuse a generation after a successful reset.
3. POST /desk/reset accepts JSON such as `{"scope":"demo","generation":"<UUID from preview>","confirm":"RESET DEMO"}`. All-session deletion requires scope `all` and the exact text `RESET ALL`. Wrong confirmations fail with 400. An active reset, stale generation or pending carrier write in scope yields 409. On timeouts or 502, check the generation again.
4. A fresh tenant is prepared before switching. The server requires 2,000 unique NDRs and AWBs, drains active work, freezes imports and recovery, then stages encrypted rows and swaps the active tenant in one transaction. The database checks pending writes again under lock. A failure may leave an unused external tenant. Never replay the provisioning POST blindly.
5. The runtime has no direct DELETE grant. An owner-installed function requires the reset token and matching generation for the scoped change. To disable resets, the database owner can set `rescue.demo_state.token_hash` to NULL. Removing RESET_TOKEN from a CLI does not revoke other copies.
6. The active tenant key is read from an encrypted anchor session on restart, by the monitor and by the shipment verifier. DEMO_KEY is the bootstrap key. Include rescue.demo_state alongside rescue.sessions in future snapshots and retain DATA_KEY separately. Use one application instance per database. This feature is for synthetic sandbox data only.

Run `npm run test:reset` with PostgreSQL utilities on PATH and loopback port 54911 free. It creates an isolated temporary PostgreSQL cluster and uses simulated carrier responses. It does not use the operator database. To include the desktop and mobile-width browser checks on Windows, set `$env:RESET_BROWSER="msedge"` in PowerShell before running the test. The browser exercise covers judge isolation, cancellation, scope changes, confirmation, loading, failed import and successful sign-out.
