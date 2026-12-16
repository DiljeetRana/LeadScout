# Phase 12 — Reporting, platform administration, retention, and support

You are implementing LeadScout, a multi-tenant lead discovery and outreach SaaS. Read AGENTS.md, docs/PRODUCT_SPEC.md, docs/ARCHITECTURE.md, docs/STATUS.md, and the current code first. Implement this phase in the existing repository. Preserve completed behavior and avoid rewriting unrelated modules. Verify current official provider documentation for integrations you introduce. Use a feature branch when Git is available. Deliver working code, migrations where applicable, relevant tests, updated setup instructions, and an honest status update. Do not substitute a simulated integration for a required live adapter. Fixtures are for tests or explicitly labeled demo mode. If credentials are missing, complete all independent implementation and report the exact external verification still required. Do not start later phases automatically.

Outcome
Workspace owners and authorized platform operators can monitor outcomes and operate the service.

Implementation
- Build reporting for discovery-to-qualified-to-contacted-to-replied-to-meeting/won stages, campaigns, sender health, audit trends, provider cost, credits, and job failure rates. Define date ranges, cohorts, denominators, and status semantics. Do not infer revenue without recorded deal values or treat tracking pixels as dependable opens.
- Add exports with rights enforcement, async generation for large reports, signed expiring links, tenant-scoped storage, and CSV formula protection. Index common filters and avoid unbounded dashboard queries. Use aggregate tables/views only with tested tenant isolation.
- Implement separately authorized platform administration with provider configuration status, usage anomalies, job retry controls, emergency disable switches, support actions, and audit logs. Access to customer content is explicit, scoped, recorded, and limited to the support purpose.
- Implement retention jobs for expired provider fields, audit artifacts, logs, export objects, deleted contacts, and workspace/account deletion. Preserve required suppression/audit information under the configured retention policy while minimizing stored identifiers. Make destructive deletion explicit in the UI with recovery or a documented irreversible boundary.
- Add notification preferences, integration health notices, quota alerts, job failure digests, and onboarding/help. Document backups, isolated restore drill, incident response, key rotation, billing reconciliation, sender pause, and provider outages.
- Add error monitoring with redaction, correlation IDs, environment tags, alerts, and operational metrics. Prevent personal data or tokens from appearing in error reports.

Acceptance and tests
Reconcile report counts against fixtures, test timezone boundaries, source-restricted exports, admin privilege escalation, signed-link expiry, retention idempotency, deletion across related tables/storage/jobs, recovery/restore procedure, and emergency shutdown behavior.

Completion report
List delivered behavior, changed migrations/modules, commands and results, external checks performed, unresolved prerequisites, and the next phase. Update docs/STATUS.md. Never mark a phase complete solely because its UI renders.
