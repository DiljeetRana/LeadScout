# Phase 02 — Business onboarding, target markets, and application shell

You are implementing LeadScout, a multi-tenant lead discovery and outreach SaaS. Read AGENTS.md, docs/PRODUCT_SPEC.md, docs/ARCHITECTURE.md, docs/STATUS.md, and the current code first. Implement this phase in the existing repository. Preserve completed behavior and avoid rewriting unrelated modules. Verify current official provider documentation for integrations you introduce. Use a feature branch when Git is available. Deliver working code, migrations where applicable, relevant tests, updated setup instructions, and an honest status update. Do not substitute a simulated integration for a required live adapter. Fixtures are for tests or explicitly labeled demo mode. If credentials are missing, complete all independent implementation and report the exact external verification still required. Do not start later phases automatically.

Outcome
A workspace can describe its business, target several regions, and save reusable searches.

Implementation
- Build the authenticated app shell, responsive navigation, accessible forms, account/workspace menus, page titles, skeletons, empty states, and recoverable error states. Introduce reusable components with consistent navy/emerald visual styling.
- Migrate business profiles, service offerings, target markets, saved searches, exclusions, and search versions. Fields cover company name/site, services, ideal customer description, case studies, differentiators, pitch tone, language, timezone, business contact identity, and working hours.
- Target markets support countries, state/region, city, radius where a provider supports it, industries, positive/negative keywords, result limits, and exclusion domains/companies. Do not assume one country or timezone. Validate geographic combinations and show unsupported provider filters.
- Create settings sections for business, targeting, integrations status, team, notifications, and usage. Unimplemented integrations show their real setup state. Persist workspace configuration through authorized server actions and RLS.
- Add search creation/edit/duplicate/archive and filters. Persist immutable search criteria for each future run so edits do not change past evidence. Track actor and changes in audit events.
- Build a first-run checklist and validation with field-level errors, unsaved-change protection, and meaningful defaults. No fake global activity metrics.

Acceptance and tests
Create a business with several services and target markets, reopen and edit it, duplicate a saved search, enforce role permissions, reject invalid URLs/radii, and test two-tenant isolation. Ensure search snapshots remain unchanged after later edits.

Completion report
List delivered behavior, changed migrations/modules, commands and results, external checks performed, unresolved prerequisites, and the next phase. Update docs/STATUS.md. Never mark a phase complete solely because its UI renders.
