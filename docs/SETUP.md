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

## Phase 7 scoring and qualification

- Apply `supabase/migrations/20261218000700_lead_scoring.sql` after website audits. On a lead, open **Score and qualification**, choose **Queue score recalculation**, and use **Run queued score** if the environment has no active scheduler. The authenticated jobs endpoint on this release also processes scoring jobs. Older workers skip this job type.
- The Qualification dashboard displays current eligible leads, score explanations, human qualification decisions, and the first 20 open tasks on leads assigned to the signed-in user. Owners and admins can save a version of the software, marketing, or custom weights. Existing scores keep their original weights and thresholds.
- The five weights total 100. The opportunity score is the rounded weighted average of known component values on a 0–100 scale. Confidence is the percentage of configured weight supported by observations. An unknown component is omitted. Profiles below the confidence threshold go to review. An observed industry mismatch is 0. Geography gives full credit for a confirmed market, partial credit for a country match with more local criteria, and 0 for a country mismatch. Geographic scoring does not use radius.
- Technical observations up to 60 days old can support the opportunity and contactability components. Overlapping technical findings are capped at one strongest observed finding per matched service category, with a maximum of 100 opportunity points. Freshness is 100 through 30 days, then 50 through 60 days. Scoring never interprets a missing contact link as proof that a business is unreachable. Snapshots are visible for up to 30 days and may expire earlier with their source evidence.
- Workspace-import data enters scoring only after an owner or admin confirms derived-use permission on that lead. Revocation removes dependent scores. Provider records marked for storage and display only do not supply scoring inputs. Contact evidence is counted as a coverage measure on the dashboard, while scoring uses an independent technical observation of a public contact link.
- Match recommendations against service names in Business settings. Associate a case study by starting its own line with the service name and a colon, for example `SEO consulting: Product catalog metadata cleanup`. Recommendations link to their originating audit. Dashboard outreach review readiness requires an affirmative human decision, a review confirmation, and current contact evidence. It describes an internal review stage and authorizes no message.

## Phase 8 outreach drafts

- Apply `supabase/migrations/20261218000800_outreach_drafts.sql` after lead scoring. Open **Outreach drafts** from a lead. The editor handles an email subject/body, follow-up, WhatsApp draft, and cold-call script. Workspace owners and admins can add templates. In the editor choose English, Spanish, or French. Draft content uses browser spell-check.
- Set a server-only `OPENAI_API_KEY` in Vercel Preview and optionally `OPENAI_MODEL` to `gpt-6-luna` (default) or `gpt-5.4-mini`. Redeploy after changing environment values. See [OpenAI Responses](https://developers.openai.com/api/reference/resources/responses/methods/create) and [Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs?api-mode=responses).
- To run the provider, queue a generation and click **Run queued generation**. The Responses API receives only eligible finding codes, output language and tone, and service/case-study availability. Names, URLs, free-form source text, and contact data are kept out of the provider request. The app renders the validated selection into localized plain text, records the model and usage, and preserves manual edits as new versions. Cited facts come from the latest eligible audit, and users can open the original report.
- The model timeout is 12 seconds. Generation uses a per-workspace lease, a maximum of 20 attempts and 100,000 reserved or billed microdollars over a rolling 24 hours, and one reserve of 5,000 microdollars per attempt. An explicit rate limit can be retried once after the provider delay. Ambiguous failures are conservatively accounted at the per-attempt cap and require a new request.
- Imported company names require separate permission from the workspace owner or admin for draft use. Source checks continue to apply when restoring or approving a version. Approving is a review action. Drafts can be copied manually, and there is no connection to delivery.

### Gemini on the outreach Preview branch

- Apply `supabase/migrations/20261218000810_gemini_outreach_preview.sql` after outreach drafts. In the LeadScout Vercel project set `OUTREACH_PROVIDER=gemini` and save `GEMINI_API_KEY` as a secret for Preview on `feature/phase-08-outreach-drafts`. Redeploy the branch.
- Use a [Google AI Studio API key](https://aistudio.google.com/app/apikey) from an eligible project that stays on the free tier without billing. Gemini 3.5 Flash-Lite uses the same evidence codes, local personalization, draft history and human review. The worker calls only the model selected when the job is queued and does not fall back to OpenAI if Gemini is unavailable. Cancel any pending OpenAI test request before queuing a Gemini test.
- The app uses [Gemini structured output](https://ai.google.dev/gemini-api/docs/generate-content/structured-output) without tools. To enforce the existing workspace budget, recorded costs are estimates at [published paid-tier rates](https://ai.google.dev/gemini-api/docs/pricing#gemini-3.5-flash-lite). These estimates are distinct from Google billing. Free-tier eligibility and actual billing are controlled by the Google project.

## Phase 9 sender delivery

### SMTP Preview alternative

Apply `20261218000910_smtp_preview.sql` after the Phase 9 migration. On the Phase 9 Vercel Preview branch set `EMAIL_DELIVERY_PROVIDER=smtp`, `SMTP_HOST` to the bare server hostname, `SMTP_PORT=465`, `SMTP_USER` to the authenticated mailbox, and `SMTP_FROM` to the permitted address or `Display Name <address>`. Save `SMTP_PASS` as a Vercel Secret. The SMTP server must grant the authenticated mailbox permission to use the From address when those addresses differ.

Keep `EMAIL_DELIVERY_MODE=preview` and set the pilot workspace and controlled `EMAIL_PREVIEW_SINK`. Redeploy, enable the sender, queue the fixed test email, and confirm the single send. SMTP acceptance means the relay took the message. Confirm delivery in the controlled inbox. SMTP Preview has no Resend credential or webhook requirement. An uncertain result is never retried automatically.

- Apply `supabase/migrations/20261218000900_sender_delivery.sql` after the Phase 8 Gemini migration. The pilot uses a single, exact Resend From address on a domain you own. In Resend verify the SPF and DKIM records provided for the sending domain. Confirm the domain status in Resend and review DMARC separately. LeadScout reports provider acceptance independently of delivery.
- Set the following variables on the Phase 9 Git branch in Vercel Preview. `RESEND_API_KEY` must be a [Sending access key scoped to the sending domain](https://resend.com/docs/dashboard/api-keys/permissions). Store it and `RESEND_WEBHOOK_SECRET` as Preview secrets. Set `RESEND_FROM_EMAIL` to the authorized From address, `EMAIL_PREVIEW_SINK` to the controlled mailbox, `EMAIL_PILOT_WORKSPACE_ID` to the test workspace ID, and `EMAIL_DELIVERY_MODE` to `preview`. Redeploy the branch after configuration.
- Create a Resend webhook for the Preview branch URL with the path `/api/webhooks/resend`. Subscribe to `email.sent`, `email.delivered`, `email.failed`, `email.bounced`, `email.complained`, and `email.suppressed`. Use its signing secret for `RESEND_WEBHOOK_SECRET`. If Vercel Preview requires authentication, configure supported provider access to the webhook. [Resend webhook verification](https://resend.com/docs/webhooks/verify-webhooks-requests)
- An owner or admin enables the sender, confirms the exact sink address to queue the fixed test, and separately confirms dispatch. Preview can only send to the configured sink. Its budget is five attempts per rolling 24 hours per workspace. A successful API response means accepted. A signed webhook records delivery, and the pilot can confirm inbox receipt. Replies are recorded manually from the controlled mailbox.
- The production code path requires a Vercel Production deployment, `EMAIL_DELIVERY_MODE=opt_in`, an explicit workspace and verified sender, and a random server-only `EMAIL_PREFERENCE_SECRET` of at least 32 characters. The Phase 9 Preview setup does not activate this path. It only queues approved one-off email for recipients with recorded explicit opt-in for this sender and purpose. [Resend policy](https://resend.com/legal/acceptable-use) prohibits unsolicited outreach or sending to scraped or purchased lists.
- Pending messages can be cancelled. If the network fails after the request starts, LeadScout records an unknown state, never automatically resends it, and accepts a matching signed event for reconciliation. Inspect Resend logs for events that are missing. Accepted messages use a stable idempotency key. Verified hard bounces, complaints, provider suppressions, unsubscribe, and consent revocation block later sends. In-flight requests cannot be recalled.
