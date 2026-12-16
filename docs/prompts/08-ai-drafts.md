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
