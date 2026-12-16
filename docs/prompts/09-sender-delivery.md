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
