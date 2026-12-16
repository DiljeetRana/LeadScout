# LeadScout staging database verification

## Project and migration

The user selected Supabase project LeadScout, reference hzojqjrcxvjzlerzhlkf. Dashboard URL is https://supabase.com/dashboard/project/hzojqjrcxvjzlerzhlkf. API origin is https://hzojqjrcxvjzlerzhlkf.supabase.co. The dashboard labels its primary branch Production. It is being used as the dedicated development/staging project requested by the user. No separate Supabase branching environment was created.

The user ran the Phase 1 migration prepared from reviewed commit 186e8e98d35a2f193da1a4c209168c02144299ae. Its Git blob is 6f5473f7a2ea143dea2a996d67e2c7f85f9a67ef. The applied source is recorded in supabase_migrations.schema_migrations with version 202612160001 and name auth_tenancy. The migration history schema/table is restricted from public, anon, and authenticated roles, and its table has RLS enabled.

## Observed structure and permissions

The live database contains profiles, workspaces, memberships, workspace_preferences, invitations, audit_events, and private.auth_rate_limits. All seven tables have RLS enabled. The six public tables have their expected read policies. Ten public RPCs exist. Checks returned false for each of the following privileges.

- Authenticated direct UPDATE on memberships.
- Authenticated SELECT on invitations.token_hash.
- Anonymous EXECUTE on consume_auth_limit.
- Authenticated EXECUTE on consume_auth_limit.
- Authenticated SELECT on private.auth_rate_limits.

Email/password signup and email confirmation are enabled. Anonymous sign-in is disabled. Changing the provider's minimum password length to 12 was blocked by automatic approval review, and the unsaved edit was cancelled. The application itself requires 12 characters for signup/password updates. The provider policy change is still pending approval.

## Live SQL behavior checks

A single explicit transaction inserted four synthetic confirmed auth rows at example.invalid addresses. No SMTP call or external message was made. Calls then ran under the actual authenticated/service_role roles, with each test identity set through request-local claims. Assertions covered cross-tenant reads and writes, blocked direct membership updates, owner removal, invitation email binding, invitation replay, self-promotion, unrelated profile visibility, viewer mutation, ownership transfer, former-owner restrictions, and shared rate-limit exhaustion.

Every assertion passed. The transaction ended with ROLLBACK. A subsequent query returned users_remaining=0, workspaces_remaining=0, invitations_remaining=0, and audit_events_remaining=0. These were direct SQL/RLS tests on the hosted database. They do not validate GoTrue login, JWT issuance, PostgREST integration, browser cookies, SMTP delivery, or independent-connection concurrency.

## Remaining activation

Configure the application's staging runtime with the project URL, public key, server-only rate-limit key, and exact application origin. Keep all secret keys out of GitHub. Deploy the Phase 1 branch to the intended Vercel staging environment, configure exact auth callback allowlists and the confirmation/recovery email templates, then exercise signup, email verification, login, refresh, recovery, invitations, and role changes through the deployed application. Test concurrent acceptance/ownership changes with independent sessions before production promotion. The Phase 1 pull request remains in draft pending these checks.
