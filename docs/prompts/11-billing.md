# Phase 11 — Subscriptions, entitlements, credits, and workspace billing

You are implementing LeadScout, a multi-tenant lead discovery and outreach SaaS. Read AGENTS.md, docs/PRODUCT_SPEC.md, docs/ARCHITECTURE.md, docs/STATUS.md, and the current code first. Implement this phase in the existing repository. Preserve completed behavior and avoid rewriting unrelated modules. Verify current official provider documentation for integrations you introduce. Use a feature branch when Git is available. Deliver working code, migrations where applicable, relevant tests, updated setup instructions, and an honest status update. Do not substitute a simulated integration for a required live adapter. Fixtures are for tests or explicitly labeled demo mode. If credentials are missing, complete all independent implementation and report the exact external verification still required. Do not start later phases automatically.

Outcome
Subscription state reliably controls workspace capabilities and metered usage.

Implementation
- Implement Stripe checkout, customer portal, product/price mapping, subscriptions, renewals, cancel-at-period-end, plan changes, failed payment recovery, and billing history using current official guidance. Keep prices/limits configurable and display the actual configured currency and tax treatment.
- Migrate customer/subscription/entitlement snapshots and billing event deduplication. Verify webhook signatures on raw request body. Handle out-of-order and repeated events, reconcile from Stripe where needed, and bind each customer to the correct workspace through trusted server mapping.
- Integrate entitlements into seat limits, discovery results, audit runs, AI generations, sender limits, and job concurrency. Enforce server-side and worker-side. Reserve then settle credits atomically under concurrent requests. Keep usage units distinct from provider monetary cost.
- Build owner billing UI with plan, limits, usage, renewal/cancellation dates, portal access, receipts where supported, and insufficient-credit states. Admin/member/viewer cannot silently alter billing. Define grace periods and what queued work does after downgrade or lapse.
- Provide manual/internal pilot entitlement configuration with audit history, never an unprotected client toggle. Use Stripe test mode outside production. No card details are stored by the app.

Acceptance and tests
Test forged/repeated/out-of-order webhooks, duplicate checkout clicks, cross-workspace customer IDs, upgrade/downgrade, cancellation and reactivation, payment failure, concurrent last-credit jobs, refunds/credit reversals where supported, and grace-period expiry. Verify with Stripe test events and a test checkout when connected.

Completion report
List delivered behavior, changed migrations/modules, commands and results, external checks performed, unresolved prerequisites, and the next phase. Update docs/STATUS.md. Never mark a phase complete solely because its UI renders.
