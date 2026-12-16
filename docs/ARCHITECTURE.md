# Architecture and decisions

## Selected stack
Next.js App Router with TypeScript and React, Tailwind CSS, npm lockfile, Node.js 24, and Vercel for the application and HTTP handlers. Phase 0 records the exact installed versions in package.json and package-lock.json. Recheck compatibility and security before future upgrades.

Supabase supplies managed Postgres, Auth, and private object storage starting in Phase 1. Use supabase-js and the current supported cookie-based SSR integration. Use SQL migrations and generated database types. Avoid adding a second ORM until a demonstrated requirement justifies it.

Inngest is the planned durable orchestration provider. Confirm the supported SDK, Vercel integration, signature verification, retry controls, and plan limits at Phase 3. A database job table is the application-visible record. An outbox connects transactional writes to job publication. Vercel Cron may trigger bounded dispatch or housekeeping. Long crawls and search pipelines do not run in a single page request.

OpenAI is the planned model provider behind a typed adapter with configurable model names, structured validation, evidence grounding, token/cost limits, and prompt versioning. Choose current supported API and models when that phase starts. No model API is called in Phase 0.

Email is abstracted behind sender adapters. Phase 9 starts with one officially supported business sender connection and adds another only through the same delivery contract. Select Google Workspace OAuth or Microsoft Graph OAuth based on the pilot account. Resend may serve verified-domain transactional notices or a pilot sender where product terms permit the intended traffic. It is not assumed to provide arbitrary Gmail impersonation. Never request mailbox passwords.

Stripe supplies subscriptions and entitlements in Phase 11. WhatsApp uses official Meta/provider APIs only when activated. Platform-owned API credentials start as deployment secrets; workspace-owned connections are encrypted with rotation support and never returned to browsers.

## Logical modules
src/app contains public pages, authenticated workspace pages, and route handlers. src/components contains reusable UI. src/features contains business configuration, discovery, leads, enrichment, audits, scoring, outreach, campaigns, billing, and administration as introduced. src/lib contains shared server/client utilities with explicit boundaries. src/server contains authorization, data services, provider adapters, jobs, and secrets. supabase/migrations contains reviewed SQL. tests cover unit, integration/RLS, provider contracts, and end-to-end workflows.

## Planned entities
Identity and tenancy — profiles, workspaces, memberships, invitations, workspace_preferences, audit_events.
Business configuration — business_profiles, service_offerings, target_markets, saved_searches, exclusions.
Discovery and evidence — discovery_runs, provider_references, provider_field_evidence, leads, lead_locations, contacts, contact_evidence, lead_lists, list_memberships, notes, tasks, status_history, import_runs, export_runs.
Audits and scoring — audit_runs, audit_findings, evidence_objects, score_configs, score_snapshots, recommendations.
Jobs and usage — jobs, job_attempts, outbox_events, schedules, usage_reservations, usage_ledger, provider_connections.
Outreach — templates, drafts, draft_versions, sender_connections, campaigns, campaign_recipients, sequence_steps, messages, send_attempts, provider_events, suppressions, conversation_threads, replies.
Billing and operations — customers, subscriptions, entitlements, billing_events, notification_preferences, notifications, retention_tasks.

Introduce only the entities required for the current phase. Every tenant-owned entity has workspace_id and suitable indexes. Use workspace-inclusive unique constraints and foreign keys to prevent cross-workspace references. Store immutable evidence snapshots and policy versions. Provider details with restrictive licenses may require transient display instead of records. Use dedicated platform tables for shared noncustomer metadata.

## Authentication and requests
Server-rendered private pages and mutations verify the user using the current Supabase recommended method. Do not trust a client user object or getSession alone as proof. Resolve membership and role per workspace action. RLS enforces the same boundary independently of route authorization. Service-secret clients bypass RLS and are limited to named, audited internal jobs that verify workspace context. Cookie-authenticated mutations also need origin/CSRF protection as appropriate. Do not cache personalized responses publicly.

## Job and side-effect model
Public action authorizes, validates, reserves usage, and inserts job plus outbox event in one transaction. Dispatcher publishes with stable event ID. Worker verifies message authenticity, resolves tenant entitlement, acquires lease, executes bounded steps, records attempt and evidence, settles usage, and releases the lease. Provider retry-after and jitter control retries. Retries of reads and retries of sends have different policies. Unknown send results require reconciliation. A cancelled run stops new work and settles usage already incurred.

## Environment separation
Local, staging/preview, and production use separate secrets and databases. Preview deployments must not send real campaigns or use production customer data. No real secret belongs in .env.example. The previous Sites HTML demo is separate and is not a migration source for customer data.

## Provider governance
Provider contract includes discovery, capabilities, pagination, pricing estimate, rate limits, normalized results, source/field permissions, retention, and attribution. Policy changes can disable a source without breaking other sources. CSV exports, audit inputs, AI inputs, and outreach recipients enforce these permissions. Search results are treated as untrusted data.
