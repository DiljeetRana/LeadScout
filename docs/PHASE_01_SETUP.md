# Phase 1 — staging setup and verification

## Implemented code
Account registration, login, logout, confirmation/resend, password recovery and update, verified user checks, workspace creation and selection, account profile, team invitations, invitation acceptance/revocation, role changes, member removal/leaving, timezone/name settings, ownership transfer, and recent workspace activity. UI actions and database RPCs independently enforce permissions. The home and setup pages still build without credentials.

## Current staging project

The selected project is LeadScout, project reference hzojqjrcxvjzlerzhlkf, at https://hzojqjrcxvjzlerzhlkf.supabase.co. Migration 202612160001 is already applied and recorded in its migration history. Do not run the initial migration again against this project. Live SQL isolation tests passed and were rolled back completely. Application environment secrets, deployment redirects, and real email/session flows still need activation and verification. See docs/STAGING_VERIFICATION.md.

## Connect a dedicated staging Supabase project
Use a dedicated new project or an explicitly designated staging project. Do not apply the migration to an unrelated application's database. The migration introduces profiles, workspaces, memberships, invitations, workspace_preferences, audit_events, and private rate-limit state.

1. Connect Supabase in ChatGPT and select the intended staging project, or use that project's SQL editor/authorized CLI connection.
2. Apply supabase/migrations/202612160001_auth_tenancy.sql as a migration using the database owner. The public schema is exposed to the Data API. Keep the private schema out of exposed schemas. Functions have explicit grants, empty search paths, and narrow authorization checks.
3. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY from the staging project. Configure SUPABASE_SECRET_KEY only as a server environment secret. This client is used only by the shared authentication rate limiter. It is never used to bypass workspace RLS.
4. Set NEXT_PUBLIC_APP_URL to the exact application origin, for example http://localhost:3000 or the HTTPS staging hostname. Cookie mutations compare Origin to this value. Set it correctly for each deployment, including Vercel previews, or use a dedicated stable staging hostname. Do not derive the trusted origin from user-supplied headers.
5. Optionally set AUTH_RATE_LIMIT_SECRET to a separate high-entropy server secret. It hashes rate-limit identifiers. If absent, the Supabase server secret is used as the HMAC key. Never prefix either secret with NEXT_PUBLIC_. Restart/redeploy after changing environment values.
6. In Supabase Auth settings, enable email/password and email confirmation. Set minimum password length to at least 12, keep provider rate limits enabled, set Site URL to the staging origin, and allow the exact /auth/callback URL for local and staging environments. Configure an approved test SMTP sender for external staging email delivery if required by the project.

No server secret is needed for the application's basic build, public setup pages, or local database tests. Auth actions fail closed with an actionable setup message if shared rate limiting is unavailable. This is deliberate because per-instance in-memory limits do not protect a serverless application.

## Signup verification code

In Supabase Authentication → Emails → Confirm signup, include the numeric code in the confirmation template. Keep the existing confirmation link as a fallback for older clients.

```html
<h2>Verify your LeadScout email</h2>
<p>Enter this code on the LeadScout verification page:</p>
<p><strong>{{ .Token }}</strong></p>
<p>You can also <a href="{{ .ConfirmationURL }}">confirm your email using the link</a>.</p>
```

Keep Confirm email enabled. The code follows the project's email OTP length and expiry. Sign up with a password, then enter the email and code at /verify-email. Resend uses Supabase signup confirmation and the server limits verification attempts. Password recovery continues to use its separate email template.

Supabase's default mail service restricts delivery to project organization team addresses. Configure custom SMTP with a verified sender for signup tests with other recipients. Confirm the template and delivery with a fresh signup or a resend to an unverified account.

## Confirmation and recovery email templates
The default PKCE email flow uses /auth/callback to exchange the code in the browser where the flow began. For links that work across browsers, configure token-hash templates in the staging Supabase Auth email settings.

Confirmation target

```text
{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email&next=/app
```

Recovery target

```text
{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=/reset-password
```

Wrap each target in the email's confirmation button/link. The GET page displays a confirmation form. The token is consumed only after the user presses Confirm and continue, reducing accidental consumption by link scanners. Set Site URL separately in staging and production. Old links cannot be reused. If a user registered from an invitation and a custom template returns them to /app, they can reopen their original invitation link after confirming their account.

The callback and confirmation endpoints accept only expected internal destinations, verify/exchange credentials server-side, and do not log tokens. Token-bearing pages use no-referrer and private/no-store headers. Password updates require a verified user session. The final live recovery session and token expiry behavior must be tested against the configured project.

## Invitations
An owner or administrator creates an invitation in the workspace UI. The application generates a random 256-bit token, stores only its SHA-256 hash, and returns the full link once. Share the link privately with the intended colleague. Automatic invitation email delivery is not included in this phase, and no email is sent merely by creating a link.

The recipient signs in with a confirmed account matching the invited email, then accepts. Invitations expire after seven days. Accepted or revoked links fail on reuse. A manager who loses the relevant role cannot leave an effective privileged invitation behind. Reissue expired invitations by creating a new one. Revoke a pending invitation before replacing it early.

## Permission matrix

| Capability | Owner | Admin | Member | Viewer |
| --- | --- | --- | --- | --- |
| Read workspace and membership directory | Yes | Yes | Yes | Yes |
| Change own display name | Yes | Yes | Yes | Yes |
| Update workspace name/timezone | Yes | Yes | No | No |
| Invite member/viewer | Yes | Yes | No | No |
| Invite or manage admin | Yes | No | No | No |
| Change/remove another member or viewer | Yes | Yes | No | No |
| Remove or demote owner | No | No | No | No |
| Transfer ownership to another member | Yes | No | No | No |
| Leave workspace | Transfer first | Yes | Yes | Yes |
| Read workspace audit events/invitation details | Yes | Yes | No | No |
| Platform administration | No | No | No | No |

Profile display names are visible to members sharing a workspace. Profile mutation is restricted to the current user, and unrelated tenants cannot read profile records.

Each workspace has exactly one owner through application RPC invariants plus a unique owner index. All membership mutations serialize through the workspace row lock. End-user direct membership writes are denied. Service/database administrators remain privileged operators and must not use unrestricted SQL to modify customer roles through the app. Auth user deletion with an existing membership is intentionally blocked by a restrictive foreign key. The later account-deletion workflow must transfer ownership/remove memberships first.

## Checks available now

```sh
npm ci
npm run db:types:check
npm run lint
npm run typecheck
npm test
npm run build
```

npm test runs credential/redirect and server-authorization tests plus the real SQL migration against embedded PostgreSQL through PGlite. The test fixture supplies Supabase-style auth users, roles, and auth.uid(). It tests policy execution and permission failures, rather than matching SQL strings. npm run db:types generates the checked-in public table/RPC types by introspecting that migrated PostgreSQL catalog. Do not claim this is a type export from a hosted project. Regenerate against hosted schema with the official Supabase type generator as an additional drift check after deployment.

## Live staging verification still required
Create two real accounts and two workspaces. Verify signup email, resend, cross-browser confirmation, login/logout, refresh after session expiry, password recovery, invitation email binding, acceptance replay, viewer restrictions, admin restrictions, transfer, former-member denial, and guessed-resource requests through the Data API. Confirm that invitation hashes cannot be selected and that direct membership writes fail. Exercise concurrent acceptance and ownership changes using independent database sessions. PGlite tests serialize through one embedded engine and do not prove multi-connection lock behavior, GoTrue authentication, PostgREST integration, network cookie behavior, or SMTP delivery.

Verify rate-limit denial after the configured thresholds, recovery after expiry, and secret redaction. Current thresholds are 30 attempts per IP/operation and 8 per identity/operation in 15 minutes, plus 30 issued invitations per workspace/hour and 10 owned workspaces per user. The Vercel deployment uses its trusted x-vercel-forwarded-for header. Local or other hosting uses a shared development IP bucket. Before non-Vercel production hosting, integrate its trusted ingress identity so rate limits remain appropriate. Provider limits remain in force independently of the app limiter.

## Release and rollback
The phase is submitted on feature/phase-01-auth-tenancy for review into staging. Keep main as the release branch. Apply migrations to the selected staging project and verify live behavior before production promotion. There is no automatic destructive down migration. For a failed staging rollout, return the application to the previous commit and leave the isolated new tables for diagnosis, or reset only a deliberately disposable local/staging database. Do not drop production user data to roll back.
