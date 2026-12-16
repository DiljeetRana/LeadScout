# LeadScout
Vercel-compatible SaaS foundation for business discovery, website audits, and outreach.

## Current state
Phase 0 contains a Next.js application, setup page, health route, configuration checks, CI definition, and phase prompts. Accounts, database persistence, discovery, audits, sending, and billing are planned. The previous ChatGPT Sites prototype is a separate demo and is unchanged.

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

## Deployment
Import the GitHub repository into Vercel using the Next.js preset. Use the repository root, npm ci, npm run build, and automatic output detection. Configure production and preview secrets separately. Connect main to production. Phase 0 builds without Supabase or other API keys. Do not apply the old static Sites hosting manifest to this application.
