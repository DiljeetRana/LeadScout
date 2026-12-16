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
