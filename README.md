# LeadScout
Vercel-compatible SaaS foundation for business discovery, website audits, and outreach.

## Current state
Phase 1 adds Supabase account flows, workspaces, team invitations and roles, row-level security, and embedded PostgreSQL tests. The hosted Supabase project must be configured before live authentication works. See docs/PHASE_01_SETUP.md for the migration, keys, email templates, permissions, and live verification checklist. The previous ChatGPT Sites prototype remains a separate demo.

## Local development
Use Node.js 24 and npm.

```sh
npm ci
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000. No external services are required for the foundation.

## Verification
```sh
npm run lint
npm run typecheck
npm test
npm run build
```

## Documentation
- docs/PRODUCT_SPEC.md defines scope and acceptance scenarios.
- docs/ARCHITECTURE.md records stack, boundaries, and data model.
- docs/SETUP.md covers GitHub, Vercel, and environment setup.
- docs/PHASE_PROMPTS.md contains every implementation prompt in order.
- docs/prompts/ contains the same prompts as separate files.
- docs/STATUS.md records actual implementation and blockers.
- docs/PHASE_01_SETUP.md configures authentication and database isolation.

## Deployment
Import the GitHub repository into Vercel using the Next.js preset. Use the repository root, npm ci, npm run build, and automatic output detection. Configure production and preview secrets separately. Connect main to production. Phase 0 builds without Supabase or other API keys. Do not apply the old static Sites hosting manifest to this application.
