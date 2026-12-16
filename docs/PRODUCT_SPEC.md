# LeadScout product specification

## Objective and users
Build a multi-tenant SaaS where a software agency, digital marketing business, consultant, or other service business describes its offering, chooses target industries and regions, discovers relevant businesses, identifies evidence of service opportunities, manages leads, and prepares and sends authorized outreach from its business identity.

Clients need separate workspaces, users, provider settings, sender identities, budgets, templates, campaign data, and subscription entitlements. Platform administration is distinct from workspace administration.

## Core journey
1. Sign up, verify identity, create a workspace, and invite colleagues.
2. Record company name, website, services, differentiators, case studies, pitch tone, language, timezone, and sender details.
3. Configure target industries, inclusion and exclusion keywords, countries, regions, cities, radius where supported, preferred business size where reliable, and exclusion lists.
4. Save searches and choose manual or scheduled discovery with result and spending limits.
5. Discover businesses using permitted APIs or licensed datasets. Show provenance, coverage gaps, observation time, and attribution. Store or export only fields the source license permits.
6. Normalize and deduplicate businesses without losing branch locations. Show name, industry, region, website, publicly sourced contacts, audit state, score, owner, and pipeline status when those fields are available and permitted.
7. Inspect an authorized public website for technical SEO, speed, mobile behavior, broken links, HTTPS, obvious contact or conversion issues, and missing website information. Label unknown and failed checks accurately. Design quality is subjective and requires evidence and human review.
8. Explain why a business matches the workspace services and propose fixes linked to observed issues. Rank with explainable, versioned scores.
9. Draft personalized email, call suggestions, and WhatsApp copy in the user's language. Review and edit before sending. Never invent names, emails, phone numbers, audit claims, or company facts.
10. Connect an authorized sending identity, approve campaigns, and track delivery, replies, meetings, and outcomes. Enforce suppression and sending limits at dispatch time.
11. Follow up through resumable schedules, stop on reply or unsubscribe, and review cost and conversion reporting.

## Modules and screens
Public landing, sign-in/sign-up, password recovery, auth callback, onboarding, dashboard, workspace switcher, business settings, target market settings, saved searches, discovery runs, lead explorer, lead detail, saved lists, pipeline, audit report, draft editor, templates, campaigns, sender connections, activity timeline, job monitor, team and roles, usage and billing, integrations, notifications, platform administration, account and data export/deletion, help, privacy, terms, and unsubscribe/preferences pages.

Explorer supports pagination, industry/location/score/status/owner/issue filters, saved views, sorting, bulk tagging and assignment, duplicate review, rights-aware CSV export, and safe CSV import. Lead detail includes field-level provenance, source links, timestamps, contact confidence, evidence, prior outreach, tasks, notes, and status history. Record manual corrections separately from provider payloads.

## Roles
Owner manages workspace ownership, billing, integrations, and deletion. Admin manages team, business settings, searches, and campaigns. Member manages assigned or permitted leads and drafts. Viewer has read access without export or sending by default. Implement a clear permission matrix and test it. Platform support does not gain unrestricted customer access through a workspace role.

## Nonfunctional requirements
Responsive accessible UI, keyboard operation, semantic labels, useful empty/loading/error states, timezone-correct schedules, UTC storage, rate limiting, secure cookies, encrypted secrets, structured redacted logs, traceable jobs, audit trail, bounded provider usage, usage accounting, backups, restoration guidance, staged releases, migration safety, and rollback procedures.

Private workspace data must not enter public caches. Authentication and RLS protect database records and storage. Verify webhook signatures and prevent replays. A user-provided URL is untrusted and must pass SSRF protections on every fetch and redirect. Website text and model output are untrusted inputs. External side effects must be idempotent.

## Data-source constraints
A missing website field means no website was supplied by that source. It is insufficient proof that no website exists. Unavailable contact data remains unknown. Email discovery uses authorized public business pages or licensed sources and records evidence. An MX record is a signal, not proof that a mailbox exists or is deliverable. Contact availability does not establish permission to message.

Google Places is an optional source subject to its current terms, including storage, caching, attribution, export, and use restrictions. It is not the default persistent CRM data feed. Each provider adapter declares allowed uses and retention for each field. Unknown permissions default to no durable storage/export/outreach use until verified. A licensed source or customer-owned import is required for the durable lead dataset when Google terms do not permit that use. Independently obtained data retains its own source evidence.

## Release scenarios
- Two workspaces cannot access each other's records, storage, jobs, exports, or integrations, even with guessed IDs and modified requests.
- A company can define services and several regions and execute a bounded discovery run with visible costs and duplicate handling.
- An interrupted run resumes without double imports, double charges, or duplicate outreach.
- Each opportunity and generated pitch links to observed evidence with a timestamp. Missing or stale evidence changes the pitch appropriately.
- Approved email sends from a connected business identity and handles uncertain provider responses without blind duplicate sends.
- Replies, hard bounces, complaints, unsubscribes, and consent changes stop the relevant follow-up steps.
- Billing retries and duplicate webhooks do not multiply credits or override cancellation with older events.
- An unconfigured deployment displays clear setup states and performs no paid provider calls.

## Scope boundaries
Phase 0 implements the framework foundation only. All other features are delivered through the phase prompts. WhatsApp begins with drafts and click-to-chat where permitted. Automated WhatsApp requires an official business provider and supported consent/templates. Call suggestions are scripts and tasks. Automated calling, scraping protected sites, fabricated contacts, and personal social-profile harvesting are outside the initial scope.
