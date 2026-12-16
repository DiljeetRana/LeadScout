# Phase 07 — Explainable lead scoring, qualification, and dashboard

You are implementing LeadScout, a multi-tenant lead discovery and outreach SaaS. Read AGENTS.md, docs/PRODUCT_SPEC.md, docs/ARCHITECTURE.md, docs/STATUS.md, and the current code first. Implement this phase in the existing repository. Preserve completed behavior and avoid rewriting unrelated modules. Verify current official provider documentation for integrations you introduce. Use a feature branch when Git is available. Deliver working code, migrations where applicable, relevant tests, updated setup instructions, and an honest status update. Do not substitute a simulated integration for a required live adapter. Fixtures are for tests or explicitly labeled demo mode. If credentials are missing, complete all independent implementation and report the exact external verification still required. Do not start later phases automatically.

Outcome
A user understands why a lead is ranked and which services could help.

Implementation
- Migrate versioned workspace score configurations, score snapshots, qualification decisions, and recommendations. Score industry/geographic fit, observed service opportunities, contactability, evidence confidence, and data freshness with explicit weighted components.
- Normalize scores to a documented scale, cap overlapping findings to prevent double counting, and avoid punishing missing data as proven bad quality. Keep confidence separate from opportunity score. Treat exclusions and suppression as eligibility constraints.
- Provide defaults for software agencies and marketing agencies while allowing role-controlled weights and thresholds. Validate totals and ranges. Keep old snapshots tied to their original config/evidence and make recalculation an explicit job.
- Match findings to the workspace's actual services and case studies. Generate recommended next action with evidence references and no unsupported revenue promises. Prevent restricted-source data from entering scoring when its terms disallow derived uses.
- Build score explanation in explorer/detail, qualification filters, priority lists, owner task queue, and dashboard with actual counts for discovered, qualified, audited, contactable, and outreach-ready leads. Define time ranges and denominators.

Acceptance and tests
Deterministic fixtures verify score math, thresholds, confidence, missing/stale evidence, excluded businesses, weight updates, no double-counting, policy restrictions, and tenant-specific settings. Dashboard counts must match the underlying authorized queries.

Completion report
List delivered behavior, changed migrations/modules, commands and results, external checks performed, unresolved prerequisites, and the next phase. Update docs/STATUS.md. Never mark a phase complete solely because its UI renders.
