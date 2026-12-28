# Implementation status

## Phase 0 implemented
- Next.js App Router, React, strict TypeScript, Tailwind, Node.js 24, and npm lockfile.
- Home, setup, health, and not-found routes. No external API calls or secrets required.
- Environment template, Git ignore rules, configuration checks, CI workflow, and PR template.
- Product specification, architecture, setup runbook, source references, and 14 descriptive phase prompts.
- Local Git main and staging branches with an initial commit when packaging completes.

## Verified locally
- Dependency installation and clean npm ci --ignore-scripts completed.
- ESLint and TypeScript checks passed.
- Three configuration tests passed.
- Optimized production build passed.
- Production HTTP smoke checks returned 200 for /, /setup, and /api/health and 404 for /missing. Setup reports missing Supabase configuration correctly.

## Toolchain note
The scaffold selected ESLint 10, which generated peer-range warnings for its bundled plugins. The foundation uses ESLint 9.39.5 for compatible declared peer ranges and passes lint. npm reports that ESLint 9 is out of support. Upgrade the lint stack when the framework plugin peer ranges support a maintained major, or validate and document ESLint 10 compatibility before adoption. This does not affect the deployed runtime. Tests also emit a harmless Node module-detection warning.

## Pending external setup
The user selected https://github.com/DiljeetRana/LeadScout as the repository. It is public. GitHub app access has now been granted, and a successful initialization write verified repository write access. The foundation and phase prompts are published through the GitHub connector. main is the release branch and staging is the integration branch. Hosted CI results are recorded in GitHub Actions separately from the earlier local checks.

Vercel has not been connected or deployed for this new Next.js app. The selected Supabase project is LeadScout (hzojqjrcxvjzlerzhlkf), accessed through an authenticated dashboard session. The Phase 1 migration and live SQL isolation checks are verified. Application environment secrets, discovery, queue, model, sender, and billing connections are still pending. No customer data or outbound messages were used.

## Next implementation phase
Verify Phase 1 against a dedicated staging Supabase project before production activation. Phase 2 introduces business onboarding, target markets, saved searches, and the full application shell.

## Existing demo
The previously published private LeadScout ChatGPT Sites prototype is separate and unchanged. This package starts the Vercel application foundation. The scaffold and prompt pack do not make the full product complete.


## Phase 1 implemented
- Cookie SSR clients, session-refresh proxy, verified user checks in protected pages/actions, and validated internal auth redirects.
- Signup/login/logout, confirmation and resend, recovery and password update, with origin validation and shared database-backed authentication rate limits.
- Workspace onboarding/switching, own profile, workspace name/timezone, team invitations, accept/revoke, role changes, removal/leaving, ownership transfer, and recent audit activity.
- SQL migration for six tenant/identity tables, RLS, column grants that conceal invitation hashes, narrowly scoped RPCs, and private rate-limit state.
- Public table/RPC TypeScript types generated from the migration's actual embedded PostgreSQL catalog, used by server/browser clients.
- Behavioral credential/authorization tests and SQL policy tests with multiple tenants. Phase-specific setup and permission matrix are documented.

## Phase 1 verification limits
Local checks are recorded with the phase pull request. Embedded PostgreSQL tests exercise migration syntax, grants, RLS, token lifecycle, role boundaries, and rate limits. They use a Supabase-shaped auth fixture and do not replace a hosted Supabase/GoTrue/PostgREST or email-delivery test. Independent-session concurrency, live cookies, redirects, and SMTP require staging verification.

The Phase 1 migration is applied to the selected Supabase project and recorded as version 202612160001 in supabase_migrations.schema_migrations. Application runtime secrets are not configured. No real account signup, confirmation email, or password reset has been performed. Invitation delivery currently uses a one-time private share link rather than automatic email. Vercel deployment is still pending. Phase 1 is implemented for review and staging verification; production activation is pending these external checks.


## Phase 1 local check results
- Database type drift check, ESLint, strict TypeScript, and optimized Next.js build passed.
- 21 tests passed, including database policy/RPC cases for two tenants, shared profile visibility, invitation lifecycle, owner protection, admin peer restrictions, and shared rate limits.
- Production HTTP checks returned 200 for public account/setup pages and health, and safe setup redirects for private pages and callback when unconfigured. Private account responses include no-store/no-referrer headers.
- A PostgreSQL keyword collision in a role-check variable was caught by adversarial tests, fixed before publication, and covered by explicit peer-admin/owner-demotion regression checks.
- Live SQL grants/RLS and transaction-level role/invitation checks are verified. GoTrue authentication, PostgREST behavior, SMTP, multi-session concurrency, and configured cookie flows have not been verified.


## Phase 1 hosted database verification
- Confirmed the user's selected LeadScout project was empty before migration.
- Verified six public application tables and private.auth_rate_limits, all with RLS enabled in the hosted project.
- Confirmed six application policies and ten public RPCs. Authenticated users cannot directly update memberships, read invitation hashes, read private rate state, or execute the service-only rate limiter.
- Recorded the exact reviewed migration source in the protected Supabase migration history under version 202612160001.
- Passed transaction-only live tests for tenant isolation across workspaces/memberships/preferences/audit events, cross-tenant mutation rejection, direct-write rejection, owner protection, invitation email binding and replay rejection, self-promotion denial, profile isolation, viewer restrictions, ownership transfer, admin-to-owner restrictions, and rate-limit exhaustion.
- Rolled back the entire test transaction and verified zero remaining users, workspaces, invitations, and audit events.
- Confirmed email signup and email confirmation are enabled, and anonymous sign-in is disabled.
- After user approval, Supabase successfully saved the 12-character minimum password length. The provider and application minimum now match.

See docs/STAGING_VERIFICATION.md for the database checks and remaining application activation requirements.

## Phase 2 business and targeting
- Adds business profiles, services, multi-region targeting, exclusions, saved searches, and immutable search versions on top of the Phase 1 staging schema.
- The settings migration and two-tenant tests run in embedded PostgreSQL. Live settings verification requires applying the Phase 2 migration to staging and testing through the Vercel Preview.
- Keep feature work on Preview. Use staging for integration and promote to the production branch after hosted acceptance. Phase 3 introduces durable jobs and schedules.

## Phase 3 durable jobs
- Adds a transactional PostgreSQL outbox, worker leases and recovery, resumable checkpoints, bounded attempts and dispatch, schedules, job monitoring, cancellation and replay for diagnostics.
- Reserves provider cost and customer credits separately, checks run and workspace limits, and stores usage events by stable key. Future paid adapters must define metering and reconciliation before activation.
- Uses PostgreSQL as the durable queue with a bearer-authenticated Vercel worker tick. This keeps enqueue and dispatch state in one transaction and avoids a second message broker. The shipped runnable diagnostic costs zero and uses no external provider.
- Local tests cover duplicate enqueue, stale leases, checkpoint resume, retry delays, cancellation, dead-letter replay, budget exhaustion, idempotent metering, and cross-tenant access. Hosted worker round-trip awaits staging migrations, CRON_SECRET, and an authenticated scheduler. Independent-connection and paid-provider verification remain pending.
- Phase 4 introduces discovery adapters and lead records.

## Phase 4 business discovery
- Adds the Wikidata adapter, saved-search runs, job progress, cancellation and retry, an attributed lead explorer, a saved leads view, separate website evidence corrections, and duplicate review. Results retain provenance and expire under a versioned display and storage policy.
- Verified the public Wikidata adapter against a narrow Infosys search in India. Fixtures and PostgreSQL tests cover paging, rate-limit response handling, source identity, tenant isolation, stale claims, separate branches, distinct manual evidence and expiry.
- Staging still requires applying pending migrations and configuring a worker tick before an authenticated end-to-end run. Independent hosting and production promotion remain pending.
- Coverage does not include complete branch listings or radius search. Outreach and export are disabled for imported fields. Phase 5 introduces contact evidence.

## Phase 5 contact evidence and lead pipeline
- Adds tenant-scoped pipeline state, notes, tasks, tags, activity, lists, assignment, saved filters, and provenance-preserving duplicate links. The public-page adapter stores explicit contact evidence, expiry, and syntax-only checks. Unknown and personal email addresses are not collected.
- Added CSV preview, mapping, repeat detection, transaction rollback, audit metadata, formula-safe exports, and SQL permission checks. Imports support company fields. Exports contain rights-confirmed workspace CSV fields only.
- Verified locally with database and adapter tests for role boundaries, two-tenant isolation, private-IP and rebinding rejection, crawl limits, evidence expiry, malformed Unicode CSV, repeated imports, and restricted exports.
- Hosted Preview needs the Phase 5 staging migration and an authenticated smoke test before promotion. Physical retention cleanup is a service-only RPC awaiting scheduled rollout. Licensed providers, DNS/MX and delivery checks remain unconfigured. Phase 6 introduces website audits.

## Phase 6 website audits
- Added versioned, tenant-scoped website audit runs, private step leases, cancellation and bounded retries, metadata-only evidence expiry, severity filters, comparison and workspace service hints. A missing site and a failed or blocked scan have separate states.
- Technical checks reuse public safe-fetch policies and distinguish observed HTML or HTTP facts from human-review suggestions. The optional PageSpeed Insights adapter distinguishes mobile and desktop, Lighthouse lab metrics, CrUX field data, quota failures and unavailable data.
- Fixtures cover redirect restrictions, robots, unsafe destinations, failed fetches, metadata, broken links, viewport, unsupported or expired evidence, quota handling, and workspace isolation. Static audit actions require no new provider key.
- Preview uses manual continuation for persisted audit steps. Hosted PageSpeed verification needs a restricted staging API key. A rendered browser worker, private screenshot storage and scheduled evidence purging remain unconfigured. Phase 7 builds on retained evidence for scoring.

## Phase 7 implemented
- Adds versioned score weights and thresholds, immutable recalculation snapshots, source-linked recommendations, explicit qualification decisions, and a workspace dashboard with priority, qualification, assignment, and coverage filters.
- Uses the leased job outbox for requested recalculations, with an authorized manual runner for Preview. Old workers leave this job type for a compatible worker.
- Records data-use permission for eligible workspace imports. Display-only provider fields do not enter scoring. Suppression, exclusion and merged records are excluded from ranking and qualification counts.

## Phase 7 verification
- Embedded PostgreSQL fixtures verify score arithmetic, coverage and thresholds, unknown/expired evidence, overlap caps, derived-use permission and revocation, configuration staleness, tenant isolation, dashboard counts, explicit jobs and lease fencing.
- ESLint, strict TypeScript, database type drift check, 38 tests, and the optimized Next.js build passed locally.

## Phase 7 external checks and remaining work
- Hosted migration, Preview smoke and GitHub CI are tracked by the Phase 7 release.
- Scoring requires no additional provider key. Phase 8 introduces evidence-grounded outreach drafts and is a separate release.

## Phase 8 implemented
- Adds a plain-text editor for email, follow-up, WhatsApp, and call scripts, with workspace templates, missing-variable previews, comparable immutable versions, copy controls, and explicit approval.
- Adds a server-scoped OpenAI Responses adapter for structured draft planning, bounded durable runs, cost accounting, and source rechecks. Generated audit claims use validated finding codes. Recipient names, website text, contact details, and inserted workspace copy are kept out of model requests.
- Supports English, Spanish, and French for generated drafts. Manual drafting, templates, and approval can be verified without an API key. Generation is an explicit queued action in Preview.
- Phase 9 covers sender connections and delivery.

## Phase 8 local verification
- ESLint, strict TypeScript, database type drift check, 41 tests, and the optimized Next.js build passed.
- Fixtures cover tenant isolation, review invalidation, concurrent editing, unsupported model output, source-text isolation, spending limits, and rate-limit retry.

## Phase 8 external verification
- Live generation requires an OpenAI project API key in Vercel Preview. No sender or delivery credentials are required.

## Phase 8 Gemini Preview option
- Gemini 3.5 Flash-Lite uses the same source checks, bounded job runner, local personalization, and review as the existing outreach flow. Jobs must match the active provider and never fall back to a different provider.
- Adapter fixtures cover the restricted request payload, structured validation, token and cost bounds, and HTTP 429 handling. Database fixtures cover job model fencing, historic version preservation, and Gemini attribution.
- Live verification uses a Gemini API key from a Google AI Studio project eligible for the free tier. Compute a conservative budget estimate from token usage and published rates independently of external billing.

## Phase 9 implemented
- Adds a domain-scoped Resend pilot connection, owner/admin enable, pause and disconnect, controlled Preview test mailbox, durable queue and dispatch, signed provider events, suppression, and opaque one-click preferences.
- Binds an opt-in send to the approved draft version, exact recipient confirmation and consent evidence. Rechecks both the approval and suppression at dispatch. Uses plain text and a stable delivery key. Ambiguous requests await reconciliation through provider events or the Resend logs. Replies are recorded manually.
- Phase 9 provides the verified-domain API path. OAuth and outbound campaigns are outside the pilot. Phase 10 adds campaign scheduling.

## Phase 9 external verification
- A verified Resend sender domain, Sending access key, webhook signing secret, and authorized controlled mailbox are needed for live Provider and inbox verification.

## Phase 9 local verification
- Lint, strict TypeScript, database type drift check, 45 tests, and optimized Next.js build passed.
- Fixtures verify the Preview sink, stale approval and revoked consent blocking, idempotent queue requests, unknown-state reconciliation, recipient suppression, forged webhooks, replay rejection, and workspace isolation.

## Phase 9 SMTP Preview alternative
- Adds an implicit-TLS SMTP adapter for the controlled Preview sink. SMTP acceptance is recorded without a Resend receipt. End-to-end verification requires a Preview password and an authorized test mailbox.
