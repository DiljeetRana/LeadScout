# Phase 13 — End-to-end validation, hardening, staging, and production release

You are implementing LeadScout, a multi-tenant lead discovery and outreach SaaS. Read AGENTS.md, docs/PRODUCT_SPEC.md, docs/ARCHITECTURE.md, docs/STATUS.md, and the current code first. Implement this phase in the existing repository. Preserve completed behavior and avoid rewriting unrelated modules. Verify current official provider documentation for integrations you introduce. Use a feature branch when Git is available. Deliver working code, migrations where applicable, relevant tests, updated setup instructions, and an honest status update. Do not substitute a simulated integration for a required live adapter. Fixtures are for tests or explicitly labeled demo mode. If credentials are missing, complete all independent implementation and report the exact external verification still required. Do not start later phases automatically.

Outcome
A verified staging pilot can be promoted to a monitored production deployment with rollback.

Implementation
- Review the specification line by line and produce a traceability matrix mapping each requirement to route/module, migration, test, actual status, and any approved scope deferral. Fix unmet requirements in the agreed release scope.
- Add end-to-end tests for account creation, invitation, two-tenant isolation, business setup, saved search, bounded discovery, enrichment, evidence-based audit, score, draft review, controlled send, follow-up stop, billing entitlement, report, export, and deletion. Use fixtures for deterministic CI and separate explicitly configured live smoke tests.
- Perform targeted security checks for RLS/storage, auth redirects, CSRF/origin, XSS/HTML, SSRF including redirects/DNS/IPv6, SQL injection, secret exposure, provider webhooks, OAuth, replay, rate limits, exports, and platform admin access. Test injection content against AI paths.
- Test realistic concurrent searches/jobs/sends, database query plans and indexes, pool/connection behavior, durable recovery, provider outages, 429s, ambiguous sends, and budget enforcement. Document measured performance and actual environment limits. Fix bottlenecks before increasing quotas.
- Verify responsive and keyboard workflows, labels/focus/contrast, mobile lead tables and editors, useful errors, no misleading demo data, and all integration setup states. Publish privacy/terms based on the actual service and source requirements with appropriate owner review.
- Configure production and staging Vercel projects/environments, database projects, regions, domains, auth/OAuth callbacks, queue endpoints, sender settings, Stripe endpoints, monitoring, and provider limits. Use migrations with expand/contract compatibility and an explicit rollback/forward-fix plan. Never copy production secrets or customer data into public previews.
- Verify backup restoration in isolation. Run a small controlled pilot, confirm real provider costs and delivery, reconcile jobs and billing, then deploy the tested main commit through CI. Record URL, commit, migration version, check results, remaining limitations, ownership, and runbooks.

Acceptance and tests
All required CI and staging checks pass. No unresolved release-blocking tenant leakage, duplicate sends, unbounded spend, critical security issue, or fabricated evidence remains. External verification gaps are listed explicitly. Production health, auth, queue, and controlled delivery smoke tests succeed, with rollback artifacts and emergency pause controls available.

Completion report
List delivered behavior, changed migrations/modules, commands and results, external checks performed, unresolved prerequisites, and the next phase. Update docs/STATUS.md. Never mark a phase complete solely because its UI renders.
