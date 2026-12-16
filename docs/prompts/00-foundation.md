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
