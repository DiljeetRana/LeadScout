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
