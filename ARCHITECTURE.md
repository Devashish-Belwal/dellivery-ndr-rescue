# Initial architecture

    Local HTTP → Fastify + Zod → per-session turn queue → language and address parsing
                                         ↓
                               confirmed proposal → TMS client → competition sandbox

The public interface is the same one used by replay. The injected clock and HTTP transport allow offline tests without changing decision logic. src/tms.ts owns bearer authorization, request timeout, retries and PIN checks. A retry reuses the same operation key derived from the NDR, action and payload. The provider must honor that key. This only deduplicates identical actions. Session serialization cannot resolve conflicting changes from separate sessions.

## Next increments

1. Store tenant, shipment, NDR, conversation, turns, proposal revision, operation, suppression and audit events in PostgreSQL. Encrypt credentials and personal details. Enforce one active conversation per tenant and NDR, apply contact-level STOP across channels and persist opt-out retries.
2. Lock a proposal version and persist its operation before sending. Reconcile against the shipment timeline on timeout or crash. Block new changes while the last result is ambiguous. Add a shared 30 requests/minute per-key budget, paginated polling and an age-based outreach queue.
3. Add multilingual intent classification with local redaction and constrained outputs. Enforce allowed actions in application code. Cover negation, mixed intents, hostile input, native script replies and incomplete fields. Add one reminder followed by desk ownership.
4. Build authenticated operator queue and chat views, takeover, per-shipment audit history, brand policies and cost per rescue. Separate attempted intervention from confirmed delivery.
5. Exercise the deployed grader endpoints using a fresh sandbox tenant. Verify accessibility, privacy, deployment rollback and monitoring before submission.
