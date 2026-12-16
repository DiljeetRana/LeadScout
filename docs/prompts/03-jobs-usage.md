# Phase 03 — Durable jobs, provider contracts, quotas, and observability

You are implementing LeadScout, a multi-tenant lead discovery and outreach SaaS. Read AGENTS.md, docs/PRODUCT_SPEC.md, docs/ARCHITECTURE.md, docs/STATUS.md, and the current code first. Implement this phase in the existing repository. Preserve completed behavior and avoid rewriting unrelated modules. Verify current official provider documentation for integrations you introduce. Use a feature branch when Git is available. Deliver working code, migrations where applicable, relevant tests, updated setup instructions, and an honest status update. Do not substitute a simulated integration for a required live adapter. Fixtures are for tests or explicitly labeled demo mode. If credentials are missing, complete all independent implementation and report the exact external verification still required. Do not start later phases automatically.

Outcome
Long-running work can resume safely with visible state and bounded cost.

Implementation
- Add typed provider interfaces for discovery, contact enrichment, website audits, AI generation, and sending. Capabilities declare supported fields/filters, source rights, attribution, retention, rate limits, and cost units. Unknown capabilities are explicit.
- Integrate Inngest or a justified equivalent durable workflow service after verifying current official SDK and Vercel deployment guidance. Add signed ingress verification. Use jobs, attempts, outbox events, schedules, usage reservations, and append-only usage ledger migrations with RLS and internal-worker authorization.
- A transaction inserts a job, reserves budget, and writes an outbox event. Dispatch and recovery tolerate crashes between database commit and event publication. Stable IDs and uniqueness prevent duplicate reservations and logical jobs.
- Implement leases, bounded step work, heartbeat/recovery, pagination checkpoints, timeout, retry-after with exponential backoff and jitter, concurrency per workspace/provider, cancellation, dead-letter state, and authorized replay.
- Record correlation IDs and redact PII/secrets from logs. Expose a job monitor with stage, counts, timestamps, error category, attempts, and retry/cancel controls according to role.
- Provide estimated cost before paid work, per-run and per-workspace budget limits, reservation settlement/refund, and metering once per billable event. Distinguish provider cost from customer credits.
- Add bounded scheduled dispatch/housekeeping. Authenticate Cron endpoints. Avoid in-memory queues, background promises without persistence, or multi-minute processing in a single page request.

Acceptance and tests
Simulate duplicate events, crash after outbox insert, worker crash after provider success, lost lease, 429s, cancellation, exhausted budget, stale job recovery, and cross-tenant event payloads. Demonstrate no duplicated side effects or negative balances. Verify a live service round-trip when connected.

Completion report
List delivered behavior, changed migrations/modules, commands and results, external checks performed, unresolved prerequisites, and the next phase. Update docs/STATUS.md. Never mark a phase complete solely because its UI renders.
