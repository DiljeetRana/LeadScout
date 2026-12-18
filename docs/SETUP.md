# Setup and repository runbook

## Phase 0 local workflow
Use Node.js 24. Run npm ci, copy .env.example to .env.local, and run npm run dev. Check /, /setup, and /api/health. Do not paste real secrets into chat or commit them. npm run lint, npm run typecheck, npm test, and npm run build are required foundation checks.

## Git repository
The local repository has main and staging branches. The user selected the existing public repository https://github.com/DiljeetRana/LeadScout and origin points there. Preserve its visibility unless the owner requests a change. No secrets or customer data are included in the source package.

GitHub app access is granted. The project foundation is published through the GitHub connector, with main and staging branches. For terminal development, authenticate an authorized Git transport and clone the repository.

```sh
git clone https://github.com/DiljeetRana/LeadScout.git
cd LeadScout
npm ci
```

Inspect current remote branches before changing them. Use normal fast-forward updates or pull requests and never force-push over the owner's work. The CI workflow checks lint, typecheck, tests, and production build on pushes to main/staging and on pull requests.

Create feature branches such as feature/phase-01-auth-tenancy from staging. Open pull requests into staging and promote tested releases to main. Protect branches with required CI when the account plan supports it. Do not claim branch protection exists before inspecting its settings. A GitHub Actions YAML file does not prove a remote run passed.

## Vercel
Import the GitHub repository with framework preset Next.js and project root at the repository root. Install command npm ci, build command npm run build, output directory automatic. Select Node.js 24 or update .nvmrc/engines together if the platform requires a supported alternative. Production branch is main. Staging and pull requests use preview deployments. Use a dedicated staging domain when desired.

Start with Phase 0 without provider credentials. Add NEXT_PUBLIC_APP_URL to each environment with its corresponding URL. Add Supabase public URL and publishable key when implementing Phase 1. Supabase secret key is server-only and restricted to narrowly scoped jobs. Use Supabase's currently recommended key names or an explicitly documented legacy-key migration.

Create separate Supabase projects for staging and production, preferably close to the Vercel function region. Configure authentication redirect allowlists precisely for localhost, the staging domain, and the production domain. Apply migrations to staging first. Set an appropriate connection method for HTTP clients or poolers when SQL connections are introduced. Configure managed backups and verify a restore in an isolated project.

Add OpenAI, discovery providers, audit services, queue signing secrets, sender OAuth credentials, and Stripe secrets only as their phases are implemented. Keep development fixtures free of paid network calls. Verify webhook endpoints and callback URLs per environment. Use test-mode Stripe and a controlled email sink in preview.

## Phase 1 configuration

Follow docs/PHASE_01_SETUP.md for the database migration, shared rate limiter, email confirmation and recovery templates, and exact environment variables. A public-key-only deployment can read configuration but cannot complete auth actions until the server-side rate limiter is configured.

## First release checks
Confirm production/preview isolation, successful health response, expected app version, no secret leakage in browser bundles, verified auth redirects after Phase 1, and visible error handling when an integration is absent. Record the deployment URL and commit. Set provider budgets before pilot runs. The existing private Sites demo is independent of Vercel.

## Phase 2 business and targeting
Apply supabase/migrations/20261218000200_business_settings.sql after the staged Phase 1 migration, using the staging database first. Open a workspace and follow the Business, targeting, and saved searches link. Check create and edit access with an owner and read-only access with a viewer. Save a search, edit its target market, and verify its saved version stays unchanged until a new version is saved.

## Phase 3 job worker and scheduling
- Apply supabase/migrations/20261218000300_durable_jobs.sql after the Phase 1 and Phase 2 migrations. Use staging first.
- Configure a server-only CRON_SECRET for the Preview branch and use the staging SUPABASE_SECRET_KEY already assigned to the worker environment. Keep both values in Vercel and the scheduler's secret storage.
- Call GET /api/jobs/tick with Authorization set to Bearer followed by CRON_SECRET. Vercel Cron supplies this header automatically when configured. Use an authenticated external scheduler for Preview, or for shorter intervals than your Vercel plan supports. Set the tick interval to match the desired cadence. This branch does not install an automated schedule on Vercel.
- Open Job monitor in a staging workspace, queue a diagnostic, and invoke the tick. Verify its checkpoint and successful completion, then try a schedule and confirm that subsequent calls cannot duplicate the same due occurrence.
- Jobs use a durable PostgreSQL outbox polled directly by the worker. The diagnostic does not call external providers or incur usage. Paid adapters must supply an estimate, reconcile ambiguous responses, and meter each stable billable event before settling a reservation.

## Phase 4 discovery
- Apply supabase/migrations/20261218000400_business_discovery.sql after the first three migrations. Keep Preview pointed at staging.
- Open Business discovery from a workspace. Save a search with a country and search term, then queue it. Use the Phase 3 authenticated worker tick until the run completes. For a narrow staging check use India and the name Infosys with a small result limit. Wikidata needs no API key.
- Wikimedia's public structured-data API uses CC0. The adapter uses descriptive identification, bounded pages and timeouts, and honors rate-limit responses. LeadScout permits display and storage for imported fields, expires payloads after 365 days, and does not enable export or outreach from them in this phase.
- The search checks English names, literal industry and keyword matches, recorded country and available city or region labels. Radius is ignored as shown before launch. Coverage is limited to indexed Wikidata items with supported organization classifications. Each record uses its Wikidata identity. Shared domain and city flags a possible duplicate without merging records.
- Verify run start, cancellation and retry, lead save, website evidence correction, and viewer isolation after staging activation. Phase 4 adds no production provider charge, automatic outreach, or platform scheduler.

## Phase 5 contact evidence and lead pipeline
- Apply supabase/migrations/20261218000500_contact_evidence.sql after the discovery migration. From a staging workspace open Lead pipeline, or open a result from Business discovery.
- Members can record evidence, edit statuses, and add notes, tasks and tags. Owners and admins can also assign leads, link reviewed duplicates, and run CSV transfers. The duplicate link keeps both records and source evidence.
- The public adapter needs no contact-provider key. It checks robots.txt and one selected page on the recorded business origin, rejects nonpublic network destinations and off-origin redirects, and collects explicit role email addresses, published telephone links and contact-page links. Only scan sites where the workspace has permission. A syntax check provides no DNS/MX, mailbox or delivery verification.
- The server uses the existing staging SUPABASE_SECRET_KEY for the narrow evidence-write RPC. Contacts expire from views after 90 days. Wire purge_expired_contacts into scheduled housekeeping when rolling out the Phase 5 migration. Unsolicited export and outreach from these observations are disabled.
- Import maps business columns only and requires a rights confirmation. CSV exports are generated on request, record metadata in the transfer audit, and exclude Wikidata and public-contact fields. The app does not persist the downloaded file.

## Phase 6 website audits
- Apply supabase/migrations/20261218000600_website_audits.sql after contact evidence. Open a lead and choose Website audits. Queue an authorized site, then use Run next check for each persisted step. The staging discovery scheduler continues to handle discovery. Audit steps have their own short-lived, tenant-scoped lease and require a user action in this release.
- Public technical checks use the existing pinned-DNS HTTP transport and the recorded business website. Redirects outside the allowed origin are recorded without visiting their destinations. HTML results are evidence from a bounded sample. Nonpublic endpoints, credentialed URLs, excluded leads and explicit crawler restrictions are blocked.
- Add PAGESPEED_API_KEY to the staging Preview environment to allow optional Google PageSpeed Insights requests, then redeploy. Enable the PageSpeed Insights API and restrict the key to that API in Google Cloud. Keep the key server-only. The app requests at most one report per device per completed run and limits the number of opted-in audits per workspace.
- The report separates Lighthouse lab measurements from CrUX page-level field metrics and shows missing data explicitly. Rendered layout and screenshots require a separate approved browser worker. Report evidence is visible for 90 days. A service-only purge function is available for scheduled retention cleanup.
