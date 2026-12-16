-- Phase 1. Run as database owner. All application writes use narrowly scoped RPCs.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create table public.profiles (
 id uuid primary key references auth.users(id) on delete cascade,
 display_name text not null default '' check(char_length(display_name)<=100),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.workspaces (
 id uuid primary key default gen_random_uuid(),
 name text not null check(char_length(btrim(name)) between 2 and 100),
 created_by uuid references auth.users(id), created_at timestamptz not null default now()
);
create table public.memberships (
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 user_id uuid not null references auth.users(id),
 role text not null check(role in ('owner','admin','member','viewer')),
 created_at timestamptz not null default now(), primary key(workspace_id,user_id)
);
create index memberships_user on public.memberships(user_id,workspace_id);
create unique index one_owner_per_workspace on public.memberships(workspace_id) where role='owner';
create table public.workspace_preferences (
 workspace_id uuid primary key references public.workspaces(id) on delete cascade,
 timezone text not null default 'UTC', updated_at timestamptz not null default now()
);
create table public.invitations (
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 email text not null check(email=lower(btrim(email)) and char_length(email)<=254 and position('@' in email)>1),
 role text not null check(role in ('admin','member','viewer')),
 token_hash text not null unique check(token_hash ~ '^[a-f0-9]{64}$'),
 invited_by uuid not null references auth.users(id),
 expires_at timestamptz not null default now()+interval '7 days',
 accepted_at timestamptz, revoked_at timestamptz, created_at timestamptz not null default now(),
 unique(workspace_id,id)
);
create index invitations_workspace on public.invitations(workspace_id,created_at desc);
create unique index one_pending_invitation on public.invitations(workspace_id,email) where accepted_at is null and revoked_at is null;
create table public.audit_events (
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 actor_id uuid references auth.users(id), action text not null,
 details jsonb not null default '{}', created_at timestamptz not null default now()
);
create index audit_events_workspace on public.audit_events(workspace_id,created_at desc);
create table private.auth_rate_limits (
 bucket text primary key check(char_length(bucket)=64),
 attempts integer not null default 0, expires_at timestamptz not null
);
create index auth_rate_limits_expiry on private.auth_rate_limits(expires_at);

create function private.actor() returns uuid language plpgsql stable security definer set search_path='' as $$
declare actor_id uuid;
begin
 select id into actor_id from auth.users where id=auth.uid() and email_confirmed_at is not null;
 if actor_id is null then raise exception 'Verified sign-in required' using errcode='42501'; end if;
 return actor_id;
end $$;
create function private.workspace_role(target uuid) returns text language sql stable security definer set search_path='' as $$
 select m.role from public.memberships m where m.workspace_id=target and m.user_id=auth.uid()
$$;
create function private.authorize(target uuid, allowed text[]) returns uuid language plpgsql security definer set search_path='' as $$
declare actor_id uuid:=private.actor();
begin
 if not coalesce(private.workspace_role(target)=any(allowed),false) then raise exception 'Workspace access denied' using errcode='42501';end if;
 return actor_id;
end $$;
create function private.record_event(target uuid,event_name text,event_details jsonb default '{}') returns void language sql security definer set search_path='' as $$
 insert into public.audit_events(workspace_id,actor_id,action,details) values(target,auth.uid(),event_name,event_details)
$$;

alter table public.profiles enable row level security;
alter table public.workspaces enable row level security;
alter table public.memberships enable row level security;
alter table public.workspace_preferences enable row level security;
alter table public.invitations enable row level security;
alter table public.audit_events enable row level security;

-- No authenticated direct INSERT/UPDATE/DELETE grants. RPCs enforce invariants atomically.
revoke all on public.profiles,public.workspaces,public.memberships,public.workspace_preferences,public.invitations,public.audit_events from anon,authenticated;
grant select on public.profiles,public.workspaces,public.memberships,public.workspace_preferences,public.audit_events to authenticated;
grant select(id,workspace_id,email,role,invited_by,expires_at,accepted_at,revoked_at,created_at) on public.invitations to authenticated;
create policy profiles_self on public.profiles for select to authenticated using(id=(select auth.uid()) or exists(select 1 from public.memberships own join public.memberships peer on peer.workspace_id=own.workspace_id where own.user_id=(select auth.uid()) and peer.user_id=profiles.id));
create policy workspaces_member on public.workspaces for select to authenticated using(private.workspace_role(id) is not null);
create policy memberships_member on public.memberships for select to authenticated using(private.workspace_role(workspace_id) is not null);
create policy preferences_member on public.workspace_preferences for select to authenticated using(private.workspace_role(workspace_id) is not null);
create policy invitations_manager on public.invitations for select to authenticated using(private.workspace_role(workspace_id) in ('owner','admin'));
create policy audit_manager on public.audit_events for select to authenticated using(private.workspace_role(workspace_id) in ('owner','admin'));

create function public.save_profile(new_name text) returns void language plpgsql security definer set search_path='' as $$
declare actor_id uuid:=private.actor();
begin
 if new_name is null or char_length(btrim(new_name))>100 then raise exception 'Invalid display name';end if;
 insert into public.profiles(id,display_name) values(actor_id,btrim(new_name)) on conflict(id) do update set display_name=excluded.display_name,updated_at=now();
end $$;
create function public.create_workspace(workspace_name text) returns uuid language plpgsql security definer set search_path='' as $$
declare actor_id uuid:=private.actor(); new_id uuid;
begin
 -- Per-user lock serializes concurrent creation and enforces the initial account cap.
 perform pg_advisory_xact_lock(hashtextextended(actor_id::text,0));
 if workspace_name is null or char_length(btrim(workspace_name)) not between 2 and 100 then raise exception 'Workspace name must be 2–100 characters';end if;
 if (select count(*) from public.memberships where user_id=actor_id and role='owner')>=10 then raise exception 'Workspace limit reached';end if;
 insert into public.profiles(id) values(actor_id) on conflict do nothing;
 insert into public.workspaces(name,created_by) values(btrim(workspace_name),actor_id) returning id into new_id;
 insert into public.memberships(workspace_id,user_id,role) values(new_id,actor_id,'owner');
 insert into public.workspace_preferences(workspace_id) values(new_id);
 perform private.record_event(new_id,'workspace.created');return new_id;
end $$;
create function public.update_workspace(target uuid,new_name text,new_timezone text) returns void language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.workspaces where id=target for update;
 perform private.authorize(target,array['owner','admin']);
 if new_name is null or char_length(btrim(new_name)) not between 2 and 100 then raise exception 'Invalid workspace name';end if;
 if not exists(select 1 from pg_catalog.pg_timezone_names where name=new_timezone) then raise exception 'Invalid timezone';end if;
 update public.workspaces set name=btrim(new_name) where id=target;
 update public.workspace_preferences set timezone=new_timezone,updated_at=now() where workspace_id=target;
 perform private.record_event(target,'workspace.updated');
end $$;
create function public.issue_invitation(target uuid,recipient text,invited_role text,secret_hash text) returns uuid language plpgsql security definer set search_path='' as $$
declare actor_id uuid;new_id uuid;actor_role text;
begin
 perform 1 from public.workspaces where id=target for update;
 actor_id:=private.authorize(target,array['owner','admin']);actor_role:=private.workspace_role(target);
 if invited_role not in ('admin','member','viewer') or invited_role is null or (invited_role='admin' and actor_role<>'owner') then raise exception 'Role change denied' using errcode='42501';end if;
 if recipient is null or char_length(btrim(recipient))>254 or btrim(recipient) !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then raise exception 'Invalid email';end if;
 recipient:=lower(btrim(recipient));
 if exists(select 1 from auth.users u join public.memberships m on m.user_id=u.id where m.workspace_id=target and lower(u.email)=recipient) then raise exception 'User is already a member';end if;
 update public.invitations set revoked_at=now() where workspace_id=target and email=recipient and accepted_at is null and revoked_at is null and expires_at<=now();
 if (select count(*) from public.invitations where workspace_id=target and created_at>now()-interval '1 hour')>=30 then raise exception 'Invitation rate limit reached';end if;
 insert into public.invitations(workspace_id,email,role,token_hash,invited_by) values(target,recipient,invited_role,secret_hash,actor_id) returning id into new_id;
 perform private.record_event(target,'invitation.created',jsonb_build_object('invitation_id',new_id,'role',invited_role));return new_id;
end $$;
create function public.accept_invitation(secret text) returns uuid language plpgsql security definer set search_path='' as $$
declare actor_id uuid:=private.actor();inv public.invitations;target_id uuid;actor_email text;
begin
 if secret is null or secret !~ '^[a-f0-9]{64}$' then raise exception 'Invitation unavailable';end if;
 -- Lock workspace first, matching all membership mutations, then lock invitation.
 select workspace_id into target_id from public.invitations where token_hash=encode(sha256(convert_to(secret,'UTF8')),'hex');
 if target_id is null then raise exception 'Invitation unavailable';end if;
 perform 1 from public.workspaces where id=target_id for update;
 select * into inv from public.invitations where token_hash=encode(sha256(convert_to(secret,'UTF8')),'hex') for update;
 select lower(email) into actor_email from auth.users where id=actor_id and email_confirmed_at is not null;
 if inv.accepted_at is not null or inv.revoked_at is not null or inv.expires_at<=now() or actor_email is distinct from inv.email then raise exception 'Invitation unavailable';end if;
 -- Do not accept privileges granted by a former manager who has lost that authority.
 if not exists(select 1 from public.memberships where workspace_id=inv.workspace_id and user_id=inv.invited_by and (role='owner' or (role='admin' and inv.role<>'admin'))) then raise exception 'Invitation unavailable';end if;
 if exists(select 1 from public.memberships where workspace_id=inv.workspace_id and user_id=actor_id) then raise exception 'Already a member';end if;
 insert into public.memberships(workspace_id,user_id,role) values(inv.workspace_id,actor_id,inv.role);
 update public.invitations set accepted_at=now() where id=inv.id;
 perform private.record_event(inv.workspace_id,'invitation.accepted',jsonb_build_object('invitation_id',inv.id));return inv.workspace_id;
end $$;
create function public.revoke_invitation(target uuid,invitation_id uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.workspaces where id=target for update;
 perform private.authorize(target,array['owner','admin']);
 if private.workspace_role(target)='admin' and exists(select 1 from public.invitations where workspace_id=target and id=invitation_id and role='admin') then raise exception 'Role change denied' using errcode='42501';end if;
 update public.invitations set revoked_at=now() where workspace_id=target and id=invitation_id and accepted_at is null and revoked_at is null;
 if not found then raise exception 'Invitation unavailable';end if;
 perform private.record_event(target,'invitation.revoked',jsonb_build_object('invitation_id',invitation_id));
end $$;
create function public.change_member_role(target uuid,member_id uuid,new_role text) returns void language plpgsql security definer set search_path='' as $$
declare target_member_role text;
begin
 perform 1 from public.workspaces where id=target for update;
 perform private.authorize(target,array['owner','admin']);
 select role into target_member_role from public.memberships where workspace_id=target and user_id=member_id;
 if new_role is null or new_role not in ('admin','member','viewer') or target_member_role is null or target_member_role='owner' or member_id=auth.uid() or (private.workspace_role(target)='admin' and (target_member_role='admin' or new_role='admin')) then raise exception 'Role change denied' using errcode='42501';end if;
 update public.memberships set role=new_role where workspace_id=target and user_id=member_id;
 perform private.record_event(target,'membership.role_changed',jsonb_build_object('member_id',member_id,'role',new_role));
end $$;
create function public.remove_member(target uuid,member_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare actor_id uuid:=private.actor();member_role text;
begin
 perform 1 from public.workspaces where id=target for update;
 select role into member_role from public.memberships where workspace_id=target and user_id=member_id;
 if private.workspace_role(target) is null or member_role is null or member_role='owner' then raise exception 'Member removal denied' using errcode='42501';end if;
 if member_id<>actor_id then
  perform private.authorize(target,array['owner','admin']);
  if private.workspace_role(target)='admin' and member_role='admin' then raise exception 'Member removal denied' using errcode='42501';end if;
 end if;
 delete from public.memberships where workspace_id=target and user_id=member_id;
 perform private.record_event(target,'membership.removed',jsonb_build_object('member_id',member_id));
end $$;
create function public.transfer_workspace(target uuid,new_owner uuid) returns void language plpgsql security definer set search_path='' as $$
declare actor_id uuid;
begin
 perform 1 from public.workspaces where id=target for update;
 actor_id:=private.authorize(target,array['owner']);
 if new_owner=actor_id or not exists(select 1 from public.memberships where workspace_id=target and user_id=new_owner) then raise exception 'New owner must be another workspace member';end if;
 update public.memberships set role='admin' where workspace_id=target and user_id=actor_id;
 update public.memberships set role='owner' where workspace_id=target and user_id=new_owner;
 perform private.record_event(target,'workspace.owner_transferred',jsonb_build_object('new_owner',new_owner));
end $$;
-- Only a server-held service secret can consume rate buckets. No anonymous bypass RPC.
create function public.consume_auth_limit(bucket_id text,max_attempts integer,window_seconds integer) returns boolean language plpgsql security definer set search_path='' as $$
declare current_attempts integer;
begin
 if bucket_id !~ '^[a-f0-9]{64}$' or max_attempts not between 1 and 100 or window_seconds not between 60 and 86400 then raise exception 'Invalid rate bucket';end if;
 delete from private.auth_rate_limits where bucket in(select bucket from private.auth_rate_limits where expires_at<=now() limit 1000);
 insert into private.auth_rate_limits(bucket,attempts,expires_at) values(bucket_id,1,now()+make_interval(secs=>window_seconds))
 on conflict(bucket) do update set attempts=case when private.auth_rate_limits.expires_at<=now() then 1 else private.auth_rate_limits.attempts+1 end, expires_at=case when private.auth_rate_limits.expires_at<=now() then excluded.expires_at else private.auth_rate_limits.expires_at end
 returning attempts into current_attempts;
 return current_attempts<=max_attempts;
end $$;

-- PostgreSQL grants EXECUTE to PUBLIC by default. Remove it explicitly.
revoke all on all functions in schema private from public,anon,authenticated;
grant execute on function private.workspace_role(uuid) to authenticated;
revoke all on function public.save_profile(text),public.create_workspace(text),public.update_workspace(uuid,text,text),public.issue_invitation(uuid,text,text,text),public.accept_invitation(text),public.revoke_invitation(uuid,uuid),public.change_member_role(uuid,uuid,text),public.remove_member(uuid,uuid),public.transfer_workspace(uuid,uuid),public.consume_auth_limit(text,integer,integer) from public,anon,authenticated;
grant execute on function public.save_profile(text),public.create_workspace(text),public.update_workspace(uuid,text,text),public.issue_invitation(uuid,text,text,text),public.accept_invitation(text),public.revoke_invitation(uuid,uuid),public.change_member_role(uuid,uuid,text),public.remove_member(uuid,uuid),public.transfer_workspace(uuid,uuid) to authenticated;
grant execute on function public.consume_auth_limit(text,integer,integer) to service_role;
