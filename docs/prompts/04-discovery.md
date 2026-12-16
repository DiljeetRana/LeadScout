# Phase 04 — Live business discovery, provenance, and deduplication

You are implementing LeadScout, a multi-tenant lead discovery and outreach SaaS. Read AGENTS.md, docs/PRODUCT_SPEC.md, docs/ARCHITECTURE.md, docs/STATUS.md, and the current code first. Implement this phase in the existing repository. Preserve completed behavior and avoid rewriting unrelated modules. Verify current official provider documentation for integrations you introduce. Use a feature branch when Git is available. Deliver working code, migrations where applicable, relevant tests, updated setup instructions, and an honest status update. Do not substitute a simulated integration for a required live adapter. Fixtures are for tests or explicitly labeled demo mode. If credentials are missing, complete all independent implementation and report the exact external verification still required. Do not start later phases automatically.

Outcome
A saved search produces source-attributed business results through a permitted provider.

Implementation
- Implement one real provider adapter and its test fixtures. Verify its terms and capabilities for the actual search/storage/export/outreach use case. Google Places is optional and must not silently become an unrestricted lead database. If Google restrictions prevent persistent CRM use, deliver transient attributed discovery and support a licensed source or customer-owned CSV for persistent records.
- Add discovery run/start/status/cancel/retry APIs, UI launch dialog, estimated usage, immutable search snapshot, pagination, deduplicated results, and progress. Apply geography, keywords, exclusions, and provider result caps as supported.
- Normalize business identity, domain, international phone, country, address, category, and branch locations while preserving raw source references where allowed. Use provider identifiers plus conservative domain/location matching. Avoid merging distinct franchises or branches based only on a shared domain.
- Store field-level provenance, observation times, allowed uses, retention expiry, and policy version. Distinguish provider-restricted display data from independently sourced CRM fields. Expiry removes restricted payloads and fetches fresh data only when allowed. Include required attribution in all displays.
- Add leads, locations, source references, discovery association, and duplicate-review migrations. Create lead explorer with pagination, industry/location filters, searching, sorting, source view, save/list actions, and run history. Use deterministic tests for ranking and merges.
- Never equate a missing website field with confirmed absence. Mark website status unknown or not supplied by source until corroborated. Support manual website correction with separate evidence.

Acceptance and tests
Run a small bounded live search in one region when credentials permit. Test pagination, duplicates across runs, branches, permission expiry, missing fields, policy-restricted storage/export, rate limiting, result cancellation, source attribution, and tenant boundaries. No contacts or results may be fabricated to fill gaps.

Completion report
List delivered behavior, changed migrations/modules, commands and results, external checks performed, unresolved prerequisites, and the next phase. Update docs/STATUS.md. Never mark a phase complete solely because its UI renders.
