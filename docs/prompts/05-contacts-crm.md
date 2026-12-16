# Phase 05 — Public contact enrichment, imports, exports, and lead management

You are implementing LeadScout, a multi-tenant lead discovery and outreach SaaS. Read AGENTS.md, docs/PRODUCT_SPEC.md, docs/ARCHITECTURE.md, docs/STATUS.md, and the current code first. Implement this phase in the existing repository. Preserve completed behavior and avoid rewriting unrelated modules. Verify current official provider documentation for integrations you introduce. Use a feature branch when Git is available. Deliver working code, migrations where applicable, relevant tests, updated setup instructions, and an honest status update. Do not substitute a simulated integration for a required live adapter. Fixtures are for tests or explicitly labeled demo mode. If credentials are missing, complete all independent implementation and report the exact external verification still required. Do not start later phases automatically.

Outcome
Users can work a lead pipeline with sourced contact details and traceable updates.

Implementation
- Migrate contacts, contact evidence, lists, list membership, tags, assignments, notes, tasks, activity history, and import/export runs. Implement pipeline statuses new/qualified/contacted/replied/meeting/won/lost/suppressed with role permissions and history.
- Build lead detail with business facts, field sources, observation time, website, contacts, audit placeholders, notes, owner, lists, tasks, and outreach history. Support bulk assignment/tagging and saved views with server pagination.
- Enrich permitted public business pages and licensed contact APIs. Reuse a shared safe-fetch module that blocks local/private/link-local/metadata addresses, non-HTTP(S) schemes, credentials in URLs, and unsafe ports. Revalidate redirects and resolved addresses, including IPv6 and DNS rebinding defenses. Bound response bytes, timeouts, content types, page count, and fetch concurrency. Respect crawl rules and terms without bypassing access controls.
- Extract explicit business email/phone and contact-page URLs. Record exact page, extraction method, timestamp, and verification signals. Never generate a guessed email as verified. Normalize phone numbers with country context. Separate business role addresses from personal data. Distinguish syntax, DNS/MX, provider verification, and unknown status.
- Implement safe CSV import with preview, field mapping, size/row limits, validation, duplicate review, rollback/error report, and confirmation that uploaded data is permitted for this use. Export only authorized tenant records/fields with source permissions, audit logging, storage expiry, and formula-injection protection.
- Add merge review with provenance preservation, exclusion/suppression handling, contact deletion and retention hooks, and empty/error states.

Acceptance and tests
Test malformed CSV, Unicode, repeated imports, formula cells, private-IP redirects, IPv6 bypasses, oversized pages, missing email, multiple contacts, excluded domains, restricted-source exports, unauthorized bulk actions, and cross-tenant imports/exports. UI must communicate confidence without promising deliverability.

Completion report
List delivered behavior, changed migrations/modules, commands and results, external checks performed, unresolved prerequisites, and the next phase. Update docs/STATUS.md. Never mark a phase complete solely because its UI renders.
