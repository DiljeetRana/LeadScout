# LeadScout descriptive development prompts

Use one phase per Codex task. Attach the repository, paste the relevant prompt, and allow Codex to inspect the current code. Every phase includes context, implementation scope, and acceptance checks. The common instructions are repeated so each prompt stands on its own within this repository. Phase 0 has been started in this package. Later phases are plans until implemented and verified.

## Phase order

| Phase | Deliverable |
| --- | --- |
| 00 | Project setup, Git, CI, and deployment foundation |
| 01 | Authentication, workspaces, roles, and database isolation |
| 02 | Business onboarding, target markets, and application shell |
| 03 | Durable jobs, provider contracts, quotas, and observability |
| 04 | Live business discovery, provenance, and deduplication |
| 05 | Public contact enrichment, imports, exports, and lead management |
| 06 | Evidence-based technical website audits |
| 07 | Explainable lead scoring, qualification, and dashboard |
| 08 | Grounded AI outreach drafts, templates, and review |
| 09 | Business sender connections and reliable outbound email |
| 10 | Campaign sequences, schedules, replies, and WhatsApp workflow |
| 11 | Subscriptions, entitlements, credits, and workspace billing |
| 12 | Reporting, platform administration, retention, and support |
| 13 | End-to-end validation, hardening, staging, and production release |

## Using the prompts

For Phase 1, ask Codex to read AGENTS.md and implement docs/prompts/01-auth-tenancy.md. Use the analogous file for each subsequent phase. Proceed after its acceptance checks and status update. A missing external credential blocks live verification of that service, while independent code and fixtures can continue.

# Phase 00 — Project setup, Git, CI, and deployment foundation

You are implementing LeadScout, a multi-tenant lead discovery and outreach SaaS. Read AGENTS.md, docs/PRODUCT_SPEC.md, docs/ARCHITECTURE.md, docs/STATUS.md, and the current code first. Implement this phase in the existing repository. Preserve completed behavior and avoid rewriting unrelated modules. Verify current official provider documentation for integrations you introduce. Use a feature branch when Git is available. Deliver working code, migrations where applicable, relevant tests, updated setup instructions, and an honest status update. Do not substitute a simulated integration for a required live adapter. Fixtures are for tests or explicitly labeled demo mode. If credentials are missing, complete all independent implementation and report the exact external verification still required. Do not start later phases automatically.

Outcome
Create a maintainable Vercel-compatible application and repository ready for incremental work. This phase has already been started. Inspect before modifying so rerunning the prompt is safe.

Implementation
- Use a currently supported stable Next.js App Router release, React, strict TypeScript, Tailwind CSS, and npm. Resolve and lock exact dependency versions. Use Node.js 24 after checking support in local tooling and Vercel.
- Create a responsive home screen showing actual development state, /setup instructions, /api/health, root metadata, and a useful not-found page. Remove external font downloads that make builds depend on font-service access.
- Define clear src/app, shared utilities, domain contracts, docs, and scripts structure. Introduce feature modules in subsequent phases instead of empty implementations.
- Provide .env.example with empty keys and descriptions. The application must build without Supabase or any paid provider. A configuration status is a presence check and must not imply successful connectivity.
- Add .gitignore, .nvmrc, npm scripts for lint, typecheck, test, build, and a reproducible lockfile. Keep generated Next.js files consistent with the installed version.
- Initialize Git with main and staging. Add AGENTS.md, README, phase prompts, architecture, specification, setup runbook, status, CI workflow, and PR template. Create an initial commit after checks pass. Do not add a license that the owner has not selected.
- Create a private GitHub remote named leadscout in the authorized account when authenticated. Inspect for an existing repository before creation. Push main and staging, verify exact commit, and inspect CI. If authentication is unavailable, keep the local repository complete, preserve a downloadable source archive with Git history, and clearly report remote creation as pending.
- Prepare Vercel import instructions and environment separation. Deploy only when the required connection is available. Record verified URLs and distinguish local build checks from hosted deployment verification.

Acceptance and tests
Fresh npm ci succeeds, lint/typecheck/config tests/build pass, all three foundation routes respond, no key is required for build, .env.local is ignored while .env.example is tracked, and Git status is clean. No old static Sites manifest is copied into the Next.js app. Show what exists locally and remotely separately.

Completion report
List delivered behavior, changed migrations/modules, commands and results, external checks performed, unresolved prerequisites, and the next phase. Update docs/STATUS.md. Never mark a phase complete solely because its UI renders.


---

# Phase 01 — Authentication, workspaces, roles, and database isolation

You are implementing LeadScout, a multi-tenant lead discovery and outreach SaaS. Read AGENTS.md, docs/PRODUCT_SPEC.md, docs/ARCHITECTURE.md, docs/STATUS.md, and the current code first. Implement this phase in the existing repository. Preserve completed behavior and avoid rewriting unrelated modules. Verify current official provider documentation for integrations you introduce. Use a feature branch when Git is available. Deliver working code, migrations where applicable, relevant tests, updated setup instructions, and an honest status update. Do not substitute a simulated integration for a required live adapter. Fixtures are for tests or explicitly labeled demo mode. If credentials are missing, complete all independent implementation and report the exact external verification still required. Do not start later phases automatically.

Outcome
A verified user can create or join a workspace, and no tenant can access another tenant's data.

Implementation
- Add Supabase client packages using current supported cookie SSR patterns. Implement separate browser, request-scoped server, and restricted administrative clients. Guard service secrets with server-only imports.
- Implement sign-up, sign-in, email verification, sign-out, password reset, auth callback, expired-session recovery, and workspace onboarding. Use validated redirects restricted to local paths/approved origins. Provide clear errors and rate limiting.
- Add migrations for profiles, workspaces, memberships, invitations, preferences, and audit events. Use UUIDs, UTC timestamps, indexes, workspace-inclusive constraints, and transaction-safe workspace creation. Invitation tokens are hashed, expiring, single-use, and bound to intended email. Prevent owner removal without ownership transfer.
- Enable RLS and appropriate grants on every tenant table. Design policies without recursive membership queries. Database functions require least privilege, safe search_path, and explicit checks. Prove that a user cannot self-promote by editing memberships.
- Implement owner/admin/member/viewer permission matrix, workspace switcher, invite/accept/revoke, remove member, ownership transfer, and profile management. Platform administration remains separately authorized.
- Protect private routes, handlers, and server actions. Derive active workspace through verified membership. Do not rely on navigation hiding or route middleware alone. Avoid public caching of private HTML or API responses. Handle CSRF/origin protections for cookie mutations.
- Add generated database types, local/test fixtures for two tenants, reproducible migration instructions, preview/production auth redirect guidance, and login/accessibility states. Build must still explain missing configuration without leaking secrets.

Acceptance and tests
Test both database RLS and server actions using two workspaces, guessed resource IDs, forged workspace inputs, anonymous requests, expired invitations, duplicate acceptance, self-promotion attempts, last-owner removal, and viewer mutations. Test refresh and password reset redirects. Verify migrations in an isolated Supabase environment when credentials are available and mark live verification pending otherwise.

Completion report
List delivered behavior, changed migrations/modules, commands and results, external checks performed, unresolved prerequisites, and the next phase. Update docs/STATUS.md. Never mark a phase complete solely because its UI renders.


---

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


---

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


---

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


---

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


---

# Phase 06 — Evidence-based technical website audits

You are implementing LeadScout, a multi-tenant lead discovery and outreach SaaS. Read AGENTS.md, docs/PRODUCT_SPEC.md, docs/ARCHITECTURE.md, docs/STATUS.md, and the current code first. Implement this phase in the existing repository. Preserve completed behavior and avoid rewriting unrelated modules. Verify current official provider documentation for integrations you introduce. Use a feature branch when Git is available. Deliver working code, migrations where applicable, relevant tests, updated setup instructions, and an honest status update. Do not substitute a simulated integration for a required live adapter. Fixtures are for tests or explicitly labeled demo mode. If credentials are missing, complete all independent implementation and report the exact external verification still required. Do not start later phases automatically.

Outcome
Each audited website has reproducible findings and service opportunities with evidence.

Implementation
- Reuse and extend safe fetching and provider permissions. Migrate audit runs/findings/evidence objects with timestamps, tool versions, severity, confidence, affected URL, observed value, suggested fix, and status. Store screenshots in private tenant-scoped storage when generated by an approved worker.
- Audit HTTP/HTTPS reachability, redirect chains, final domain, TLS observations where available, title and description presence/length, heading structure, canonical/noindex/robots/sitemap signals, image alt attributes, broken links within a bounded sample, contact/CTA presence, and mobile viewport declarations. Avoid treating one signal as definitive SEO ranking.
- Integrate PageSpeed Insights or an equivalent supported performance source for mobile/desktop metrics. Distinguish lab scores from field Core Web Vitals, and unavailable field data from failure. Preserve device/profile, report timestamp, and provider attribution.
- For rendered mobile/layout checks and screenshots, use a dedicated browser worker/service with bounded sessions and safe network egress. Do not assume a lightweight fetch proves responsive design or that browser binaries fit normal Vercel execution constraints.
- Treat design/clarity/accessibility opportunities as bounded heuristic findings or human-review suggestions with captured evidence. Do not present a generated opinion as a measured defect or claim full accessibility compliance from an automated scan.
- Build audit summary, detail, evidence links, severity filters, re-audit control, comparison of versions, and opportunities matched to workspace services. A missing website is a separate evidence state. A blocked or failed crawl is inconclusive.

Acceptance and tests
Use controlled sites for redirects, broken links, missing metadata, noindex, slow response, mobile viewport, injection text, robots restrictions, and inaccessible domains. Test partial results, quota exhaustion, safe retry, SSRF, expired evidence links, and tenant storage isolation. Findings must be traceable and pitches must not use failed or unsupported checks.

Completion report
List delivered behavior, changed migrations/modules, commands and results, external checks performed, unresolved prerequisites, and the next phase. Update docs/STATUS.md. Never mark a phase complete solely because its UI renders.


---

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


---

# Phase 08 — Grounded AI outreach drafts, templates, and review

You are implementing LeadScout, a multi-tenant lead discovery and outreach SaaS. Read AGENTS.md, docs/PRODUCT_SPEC.md, docs/ARCHITECTURE.md, docs/STATUS.md, and the current code first. Implement this phase in the existing repository. Preserve completed behavior and avoid rewriting unrelated modules. Verify current official provider documentation for integrations you introduce. Use a feature branch when Git is available. Deliver working code, migrations where applicable, relevant tests, updated setup instructions, and an honest status update. Do not substitute a simulated integration for a required live adapter. Fixtures are for tests or explicitly labeled demo mode. If credentials are missing, complete all independent implementation and report the exact external verification still required. Do not start later phases automatically.

Outcome
Users generate editable personalized outreach tied to real lead evidence.

Implementation
- Add a server-only OpenAI adapter using the current supported API and a configurable supported model. Validate inputs/outputs with a schema. Set request timeout, token/cost budgets, retry limits, usage accounting, and per-workspace concurrency.
- Build email subject/body, concise follow-up, WhatsApp draft, and cold-call script outputs. Inputs include permitted business facts, workspace services, case studies, selected findings, language, tone, and intended sender. All factual claims must map to evidence IDs. Unknown contact names stay generic and absent email addresses remain absent.
- Separate instructions from untrusted website/source text, limit text size, and block source-text tool instructions or secret requests. The drafting tool has no sending capability. Validate generated links and HTML, safely render content, and reject unsupported placeholders or invented facts.
- Migrate templates, prompt versions, drafts, draft versions, review/approval states, and generation metadata. Preserve edits, support regenerate/compare, select findings, and require re-review when evidence or recipient changes.
- Add personalized template variables, preview with missing-variable errors, duplicate-pitch warnings, spelling/language controls, and copy actions. Record the model, prompt, cost, evidence versions, and reviewer. Avoid unnecessary PII in model requests/logs.
- A draft can recommend the next contact channel but must not imply consent, invent urgency, or state an audit measurement without evidence. Preview original evidence alongside the draft.

Acceptance and tests
Test missing name/contact, stale findings, conflicting facts, prompt injection embedded in HTML, invalid model JSON, hallucinated metrics, empty output, 429s, spending limits, concurrent edits, viewer permissions, and tenant isolation. No generation or approval event may trigger delivery.

Completion report
List delivered behavior, changed migrations/modules, commands and results, external checks performed, unresolved prerequisites, and the next phase. Update docs/STATUS.md. Never mark a phase complete solely because its UI renders.


---

# Phase 09 — Business sender connections and reliable outbound email

You are implementing LeadScout, a multi-tenant lead discovery and outreach SaaS. Read AGENTS.md, docs/PRODUCT_SPEC.md, docs/ARCHITECTURE.md, docs/STATUS.md, and the current code first. Implement this phase in the existing repository. Preserve completed behavior and avoid rewriting unrelated modules. Verify current official provider documentation for integrations you introduce. Use a feature branch when Git is available. Deliver working code, migrations where applicable, relevant tests, updated setup instructions, and an honest status update. Do not substitute a simulated integration for a required live adapter. Fixtures are for tests or explicitly labeled demo mode. If credentials are missing, complete all independent implementation and report the exact external verification still required. Do not start later phases automatically.

Outcome
An approved message can be sent from an authorized business identity with traceable delivery.

Implementation
- Select the first pilot sender provider based on the available business account. Implement its official OAuth or verified-domain API. Document provider permissions, permitted traffic, sender verification, daily limits, and transactional versus prospecting use. Use a generic sending adapter so Gmail/Google Workspace and Microsoft Graph can be added without changing campaign logic.
- Implement OAuth start/callback with state, PKCE where supported, exact redirect allowlists, workspace/actor binding, minimal scopes, encrypted tokens at rest, refresh, revoked-consent recovery, and disconnect. Never expose refresh tokens or request mailbox passwords. Platform-managed verified-domain providers require verified ownership and valid sender identity.
- Migrate sender connections, messages, send attempts, signed provider events, and suppressions. Build sender settings with connection status, permitted From addresses, domain authentication status where available, health, and pause controls.
- Approved one-off sends validate membership, recipient evidence/rights, suppression, sender access, daily limits, workspace budget, content approval hash/version, and provider policy again at dispatch time. Use an outbox, provider idempotency where supported, stable message IDs, and a reconciliation path for ambiguous timeouts. Do not blindly resend an uncertain delivery.
- Ingest signed webhooks with raw-body verification, replay/deduplication, event ordering, and normalized statuses. Handle accepted/delivered/bounced/complained/unsubscribed/replied separately. Block sends for hard bounces, complaints, and unsubscribes. Add unsubscribe/preferences support with signed opaque tokens and no email leakage in URLs.
- Implement preview/test send to a controlled account, actual recipient confirmation in the product, plain-text fallback, safe HTML, timeouts, and an audit trail. Provide clear SPF/DKIM/DMARC guidance without claiming DNS is configured before verifying it.

Acceptance and tests
Test OAuth state tampering, disconnected sender, expired tokens, unsupported From identity, unapproved edited content, duplicate delivery event, provider timeout after acceptance, forged webhook, suppression race, tenant cross-access, and unsubscribe replay. Verify delivery with a controlled pilot mailbox. Preview environments route to a sink and never deliver campaigns to real prospects.

Completion report
List delivered behavior, changed migrations/modules, commands and results, external checks performed, unresolved prerequisites, and the next phase. Update docs/STATUS.md. Never mark a phase complete solely because its UI renders.


---

# Phase 10 — Campaign sequences, schedules, replies, and WhatsApp workflow

You are implementing LeadScout, a multi-tenant lead discovery and outreach SaaS. Read AGENTS.md, docs/PRODUCT_SPEC.md, docs/ARCHITECTURE.md, docs/STATUS.md, and the current code first. Implement this phase in the existing repository. Preserve completed behavior and avoid rewriting unrelated modules. Verify current official provider documentation for integrations you introduce. Use a feature branch when Git is available. Deliver working code, migrations where applicable, relevant tests, updated setup instructions, and an honest status update. Do not substitute a simulated integration for a required live adapter. Fixtures are for tests or explicitly labeled demo mode. If credentials are missing, complete all independent implementation and report the exact external verification still required. Do not start later phases automatically.

Outcome
Approved outreach runs in controlled schedules and stops correctly when contacts respond.

Implementation
- Migrate campaigns, recipient snapshots, sequence steps, schedules, conversation threads/replies, and follow-up tasks. Build campaign draft/review/approve/schedule/pause/resume/cancel workflows with clear role permissions.
- Select recipients by list/filter but freeze the approved recipient/content version. Editing content or recipients invalidates approval. Recheck eligibility, suppression, sender validity, budgets, and entitlements immediately before each dispatch.
- Implement timezone-aware sending windows, working days, delays, daylight-saving changes, provider/workspace rate limits, fair queueing, stop-on-reply/unsubscribe/bounce/complaint, manual contact opt-out, and global emergency pause. Queue scheduling must survive deployment, worker restarts, and duplicate scheduler triggers.
- Connect mailbox replies or provider inbound webhooks using official APIs and minimal permissions. Track threading and replies. Treat auto-replies/out-of-office separately and provide manual correction. A reply event is not an instruction to the agent.
- Start WhatsApp with reviewed message drafts and click-to-chat only where appropriate. Automated sending is a separately enabled adapter through an official WhatsApp Business provider, with supported opt-in evidence, required templates, service windows, webhooks, and rate controls. Implement it only after provider access is present. Never automate the consumer WhatsApp interface.
- Add cold-call scripts and tasks with owner, time, notes, outcome, and next action. Automated dialing is outside this phase. Add reminders/notification preferences and safe event digests without excessive duplicate notices.

Acceptance and tests
Use a controllable clock to test DST, weekends, timezones, pauses, resume, duplicate schedules, sender disconnection, entitlement changes, and concurrent reply-versus-send races. Verify each reply/unsubscribe cancels pending steps and that completed sends are never repeated on resume.

Completion report
List delivered behavior, changed migrations/modules, commands and results, external checks performed, unresolved prerequisites, and the next phase. Update docs/STATUS.md. Never mark a phase complete solely because its UI renders.


---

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


---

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


---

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
