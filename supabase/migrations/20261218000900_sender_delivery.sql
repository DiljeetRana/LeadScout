create table public.email_sender_connections (
  workspace_id uuid primary key references public.workspaces on delete cascade,
  from_email text not null, mode text not null check(mode in ('preview','opt_in')),
  state text not null default 'active' check(state in ('active','paused','disconnected')),
  daily_limit integer not null check(daily_limit between 1 and 25),
  connected_by uuid not null, connected_at timestamptz not null default now(),
  last_accepted_at timestamptz
);

create table public.email_recipient_permissions (
  workspace_id uuid not null, lead_id uuid not null, address text not null,
  status text not null check(status in ('opted_in','revoked')),
  evidence text not null check(length(btrim(evidence)) between 1 and 400),
  confirmed_by uuid not null, confirmed_at timestamptz not null default now(),
  primary key(workspace_id,lead_id,address),
  foreign key(workspace_id,lead_id) references public.leads on delete cascade
);

create table public.email_suppressions (
  workspace_id uuid not null references public.workspaces on delete cascade,
  address text not null, reason text not null check(reason in ('bounced','complained','unsubscribed','provider_suppressed','revoked')),
  created_at timestamptz not null default now(), primary key(workspace_id,address)
);

create table public.outbound_emails (
  workspace_id uuid not null references public.workspaces on delete cascade,
  id uuid not null default gen_random_uuid() unique, request_id uuid not null,
  lead_id uuid, draft_version integer, kind text not null check(kind in ('test','approved')),
  recipient text not null, from_email text not null, subject text not null, body text not null,
  content_hash text not null, actor_id uuid not null,
  state text not null default 'queued' check(state in ('queued','sending','unknown','accepted','delivered','failed','bounced','complained','suppressed','cancelled')),
  provider_id uuid unique, unsubscribe_id uuid not null default gen_random_uuid() unique,
  replied_at timestamptz, unsubscribed_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  primary key(workspace_id,id), unique(workspace_id,request_id),
  foreign key (workspace_id,lead_id,draft_version) references public.outreach_draft_versions on delete cascade,
  check((kind='test' and lead_id is null and draft_version is null) or
        (kind='approved' and lead_id is not null and draft_version is not null))
);
create unique index email_one_send_per_version on public.outbound_emails(workspace_id,lead_id,draft_version)
  where kind='approved' and state not in ('cancelled','failed');
create index email_recent on public.outbound_emails(workspace_id,created_at desc);

create table public.email_send_attempts (
  workspace_id uuid not null, message_id uuid not null,
  state text not null check(state in ('sending','unknown','accepted','failed')),
  started_at timestamptz not null default now(), finished_at timestamptz,
  primary key(workspace_id,message_id),
  foreign key(workspace_id,message_id) references public.outbound_emails on delete cascade
);
create index email_attempt_budget on public.email_send_attempts(workspace_id,started_at desc);

create table private.email_outbox (
  workspace_id uuid not null, message_id uuid not null, lease uuid, lease_until timestamptz,
  primary key(workspace_id,message_id),
  foreign key(workspace_id,message_id) references public.outbound_emails on delete cascade
);
create unique index email_one_in_flight on private.email_outbox(workspace_id) where lease is not null;

create table public.email_provider_events (
  workspace_id uuid not null, message_id uuid not null, event_id text not null unique,
  event_type text not null, occurred_at timestamptz not null,
  primary key(workspace_id,message_id,event_id),
  foreign key(workspace_id,message_id) references public.outbound_emails on delete cascade
);

do $$
declare rel text;
begin
  foreach rel in array array['email_sender_connections','email_recipient_permissions','email_suppressions','outbound_emails','email_send_attempts','email_provider_events'] loop
    execute format('alter table public.%I enable row level security',rel);
    execute format('revoke all on public.%I from public,anon,authenticated,service_role',rel);
    execute format('grant select on public.%I to authenticated',rel);
    execute format('create policy email_workspace_read on public.%I for select to authenticated using (private.workspace_role(workspace_id) in (''owner'',''admin'',''member''))',rel);
  end loop;
end $$;
alter table private.email_outbox enable row level security;
revoke all on private.email_outbox from public,anon,authenticated,service_role;

create function private.valid_delivery_address(value text) returns boolean
language sql immutable set search_path='' as $$
 select coalesce(length(value)<=254 and value=lower(value) and value ~ '^[a-z0-9][a-z0-9.!_+%~-]*@[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$',false)
$$;

create function public.configure_email_sender(target uuid, actor uuid, address text, delivery_mode text, cap integer) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.workspaces where id=target for update;
  if not exists(select from public.memberships where workspace_id=target and user_id=actor and role in ('owner','admin'))
    or not private.valid_delivery_address(address) then return false; end if;
  insert into public.email_sender_connections(workspace_id,from_email,mode,daily_limit,connected_by)
  values(target,address,delivery_mode,cap,actor)
  on conflict(workspace_id) do update set from_email=excluded.from_email,mode=excluded.mode,
    daily_limit=excluded.daily_limit,connected_by=excluded.connected_by,connected_at=now(),state='active',
    last_accepted_at=case when email_sender_connections.from_email=excluded.from_email and email_sender_connections.mode=excluded.mode
      then email_sender_connections.last_accepted_at end;
  return true;
end $$;

create function public.manage_email_sender(target uuid, action text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  perform private.authorize(target,array['owner','admin']);
  perform 1 from public.workspaces where id=target for update;
  perform private.authorize(target,array['owner','admin']);
  if action not in ('paused','disconnected') then raise exception 'Invalid sender state'; end if;
  update public.email_sender_connections set state=action where workspace_id=target;
  if not found then return false; end if;
  perform private.record_event(target,'email.sender_'||action);
  return true;
end $$;

create function public.record_email_permission(target uuid, lead uuid, recipient text, proof text, opted_in boolean) returns void
language plpgsql security definer set search_path='' as $$
declare actor uuid;
begin
  perform private.authorize(target,array['owner','admin']);
  perform 1 from public.workspaces where id=target for update;
  actor:=private.authorize(target,array['owner','admin']);
  if opted_in is null or not private.valid_delivery_address(recipient) or not private.scoring_eligible(target,lead)
  then raise exception 'Invalid permission'; end if;
  insert into public.email_recipient_permissions(workspace_id,lead_id,address,status,evidence,confirmed_by)
  values(target,lead,recipient,case when opted_in then 'opted_in' else 'revoked' end,btrim(proof),actor)
  on conflict(workspace_id,lead_id,address) do update set status=excluded.status,evidence=excluded.evidence,confirmed_by=actor,confirmed_at=now();
  if not opted_in then
    insert into public.email_suppressions(workspace_id,address,reason) values(target,recipient,'revoked') on conflict do nothing;
  end if;
  perform private.record_event(target,'email.recipient_permission',jsonb_build_object('lead',lead,'opted_in',opted_in));
end $$;

create function private.approved_email_snapshot(target uuid, lead uuid, revision integer, recipient text) returns jsonb
language sql stable security definer set search_path='' as $$
 select v.content
 from public.outreach_drafts d join public.outreach_draft_versions v on (v.workspace_id,v.lead_id,v.version)=(d.workspace_id,d.lead_id,d.active_version)
 join public.email_recipient_permissions p on (p.workspace_id,p.lead_id)=(d.workspace_id,d.lead_id)
 where d.workspace_id=target and d.lead_id=lead and d.approved_version=revision and d.active_version=revision
   and p.address=recipient and p.status='opted_in' and v.valid_until>now()
   and v.evidence=private.outreach_context(target,lead,v.preferences->>'service',v.preferences->'findings')
   and not exists(select from public.email_suppressions s where s.workspace_id=target and s.address=recipient)
$$;

create function public.queue_outbound_email(target uuid, actor uuid, request_id uuid, from_address text, allowed_mode text,
  recipient text, sink text, lead uuid default null, revision integer default null) returns uuid
language plpgsql security definer set search_path='' as $$
declare s public.email_sender_connections; queued uuid; contents jsonb; title text; message_body text; kind text;
begin
  perform 1 from public.workspaces where id=target for update;
  if not exists(select from public.memberships where workspace_id=target and user_id=actor and role in ('owner','admin'))
    or not private.valid_delivery_address(recipient) then raise exception 'Sending not available'; end if;
  select m.id into queued from public.outbound_emails m where m.workspace_id=target and m.request_id=queue_outbound_email.request_id
    and m.actor_id=actor and m.recipient=queue_outbound_email.recipient and m.lead_id is not distinct from lead and m.draft_version is not distinct from revision;
  if found then return queued; end if;
  select * into s from public.email_sender_connections where workspace_id=target and state='active';
  if not found or s.from_email<>from_address or s.mode<>allowed_mode then raise exception 'Sender unavailable'; end if;
  if exists(select from public.email_suppressions e where e.workspace_id=target and e.address=recipient)
    then raise exception 'Recipient suppressed'; end if;
  if allowed_mode='preview' and recipient=sink and lead is null and revision is null then
    kind:='test'; title:='LeadScout Preview delivery test';
    message_body:='This controlled email checks delivery from the LeadScout Preview environment.';
  elsif allowed_mode='opt_in' and lead is not null and revision is not null then
    kind:='approved';
    contents:=private.approved_email_snapshot(target,lead,revision,recipient);
    if contents is null then raise exception 'Current approved draft and consent required'; end if;
    title:=contents->>'subject';message_body:=contents->>'email';
  else raise exception 'Recipient or delivery mode unavailable'; end if;
  if (select count(*) from private.email_outbox where workspace_id=target)>=10 then raise exception 'Queue full'; end if;
  insert into public.outbound_emails(workspace_id,request_id,lead_id,draft_version,kind,recipient,from_email,subject,body,content_hash,actor_id)
  values(target,request_id,lead,revision,kind,recipient,from_address,title,message_body,
    encode(sha256(convert_to(jsonb_build_array(title,message_body,recipient,from_address,lead,revision)::text,'UTF8')),'hex'),actor)
  returning id into queued;
  insert into private.email_outbox(workspace_id,message_id) values(target,queued);
  return queued;
end $$;

create function public.cancel_outbound_email(target uuid, item uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  perform private.authorize(target,array['owner','admin']);
  perform 1 from public.workspaces where id=target for update;
  perform private.authorize(target,array['owner','admin']);
  update public.outbound_emails set state='cancelled',updated_at=now() where workspace_id=target and id=item and state='queued';
  if not found then return false; end if;
  delete from private.email_outbox where workspace_id=target and message_id=item;
  return true;
end $$;

create function private.expire_email_leases(target uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  with expired as (delete from private.email_outbox where workspace_id=target and lease_until<=now() returning message_id)
  update public.outbound_emails set state='unknown',updated_at=now()
    where workspace_id=target and state='sending' and id in(select message_id from expired);
  update public.email_send_attempts a set state='unknown',finished_at=now()
    where a.workspace_id=target and a.state='sending' and exists(select from public.outbound_emails past
      where past.workspace_id=target and past.id=a.message_id and past.state='unknown');
end $$;

create function public.check_outbound_email_status(target uuid, item uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  perform private.authorize(target,array['owner','admin']);
  perform 1 from public.workspaces where id=target for update;
  perform private.authorize(target,array['owner','admin']);
  perform private.expire_email_leases(target);
  return exists(select from public.outbound_emails where workspace_id=target and id=item);
end $$;

create function public.claim_outbound_email(target uuid, item uuid, actor uuid, from_address text, allowed_mode text, sink text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare m public.outbound_emails;s public.email_sender_connections; token uuid; original_content jsonb;
begin
  perform 1 from public.workspaces where id=target for update;
  if not exists(select from public.memberships where workspace_id=target and user_id=actor and role in ('owner','admin'))
    then return null; end if;
  perform private.expire_email_leases(target);
  if exists(select from private.email_outbox where workspace_id=target and lease is not null) then return null; end if;
  select * into m from public.outbound_emails where workspace_id=target and id=item and state='queued';
  if not found then return null; end if;
  select * into s from public.email_sender_connections where workspace_id=target and state='active' and from_email=from_address and mode=allowed_mode;
  if not found or m.from_email<>from_address then return null; end if;
  if not exists(select from public.memberships where workspace_id=target and user_id=m.actor_id and role in ('owner','admin'))
    then return null; end if;
  if m.kind='test' and (allowed_mode<>'preview' or m.recipient is distinct from sink) then return null; end if;
  if m.kind='approved' then
    if allowed_mode<>'opt_in' then return null; end if;
    original_content:=private.approved_email_snapshot(target,m.lead_id,m.draft_version,m.recipient);
    if original_content is null or m.content_hash is distinct from
      encode(sha256(convert_to(jsonb_build_array(original_content->>'subject',original_content->>'email',m.recipient,m.from_email,m.lead_id,m.draft_version)::text,'UTF8')),'hex')
      then return null; end if;
  end if;
  if exists(select from public.email_suppressions e where e.workspace_id=target and e.address=m.recipient)
    or (select count(*) from public.email_send_attempts where workspace_id=target and started_at>now()-interval '24 hours')>=s.daily_limit then return null; end if;
  token:=gen_random_uuid();
  update private.email_outbox set lease=token,lease_until=now()+interval '45 seconds' where workspace_id=target and message_id=item and lease is null;
  if not found then return null; end if;
  update public.outbound_emails set state='sending',updated_at=now() where workspace_id=target and id=item;
  insert into public.email_send_attempts(workspace_id,message_id,state) values(target,item,'sending');
  return jsonb_build_object('token',token,'id',item,'kind',m.kind,'recipient',m.recipient,'from',m.from_email,
    'subject',m.subject,'body',m.body,'unsubscribe',m.unsubscribe_id);
end $$;

create function public.finish_outbound_email(target uuid, item uuid, fence uuid, outcome text, receipt uuid default null) returns boolean
language plpgsql security definer set search_path='' as $$
declare actual text; existing uuid; from_address text;
begin
  perform 1 from public.workspaces where id=target for update;
  if outcome not in ('accepted','failed','unknown') or ((outcome='accepted') is distinct from (receipt is not null)) then raise exception 'Invalid result'; end if;
  if not exists(select from private.email_outbox where workspace_id=target and message_id=item and lease=fence) then return false; end if;
  select state,provider_id,from_email into actual,existing,from_address from public.outbound_emails where workspace_id=target and id=item;
  if existing is not null and receipt is not null and existing<>receipt then raise exception 'Provider receipt mismatch'; end if;
  update public.outbound_emails set state=case when actual='sending' then outcome else actual end,provider_id=coalesce(provider_id,receipt),updated_at=now()
    where workspace_id=target and id=item;
  update public.email_send_attempts set state=case when existing is not null then 'accepted' else outcome end,finished_at=now()
    where workspace_id=target and message_id=item and state='sending';
  if receipt is not null then
    update public.email_sender_connections set last_accepted_at=now() where workspace_id=target and from_email=from_address;
  end if;
  delete from private.email_outbox where workspace_id=target and message_id=item;
  return true;
end $$;

create function public.record_outbound_provider_event(event_key text, receipt uuid, delivered_to text,
  sent_from text, outcome text, event_time timestamptz, message uuid default null) returns boolean
language plpgsql security definer set search_path='' as $$
declare item public.outbound_emails; tenant uuid; ranks text[]:=array['queued','sending','unknown','accepted','failed','delivered','bounced','suppressed','complained'];
begin
  if event_key is null or length(event_key)>100 or receipt is null or event_time is null
    or outcome not in ('accepted','delivered','failed','bounced','complained','suppressed') then return false; end if;
  select workspace_id into tenant from public.outbound_emails where id=message or (message is null and provider_id=receipt);
  if not found then return false; end if;
  perform 1 from public.workspaces where id=tenant for update;
  select * into item from public.outbound_emails where workspace_id=tenant and (id=message or (message is null and provider_id=receipt));
  if item.recipient is distinct from delivered_to or item.from_email is distinct from sent_from
    or item.state in ('queued','cancelled') or (item.provider_id is not null and item.provider_id<>receipt) then return false; end if;
  insert into public.email_provider_events(workspace_id,message_id,event_id,event_type,occurred_at)
    values(tenant,item.id,event_key,outcome,event_time) on conflict do nothing;
  if not found then return true; end if;
  update public.outbound_emails set provider_id=receipt,updated_at=now(),
    state=case when array_position(ranks,outcome)>array_position(ranks,item.state) then outcome else item.state end
    where workspace_id=tenant and id=item.id;
  update public.email_send_attempts set state='accepted',finished_at=now() where workspace_id=tenant and message_id=item.id and state in ('sending','unknown');
  if outcome in ('bounced','complained','suppressed') then
    insert into public.email_suppressions(workspace_id,address,reason)
      values(tenant,item.recipient,case when outcome='suppressed' then 'provider_suppressed' else outcome end) on conflict do nothing;
  end if;
  return true;
end $$;

create function public.unsubscribe_outbound_email(preference uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare m public.outbound_emails;
begin
  select * into m from public.outbound_emails where unsubscribe_id=preference and kind='approved' and state not in ('queued','cancelled');
  if not found then return false; end if;
  perform 1 from public.workspaces where id=m.workspace_id for update;
  insert into public.email_suppressions(workspace_id,address,reason) values(m.workspace_id,m.recipient,'unsubscribed') on conflict do nothing;
  update public.outbound_emails set unsubscribed_at=coalesce(unsubscribed_at,now()) where workspace_id=m.workspace_id and id=m.id;
  return true;
end $$;

create function public.record_outbound_reply(target uuid, item uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  perform private.authorize(target,array['owner','admin']);
  update public.outbound_emails set replied_at=coalesce(replied_at,now()) where workspace_id=target and id=item and state in ('accepted','delivered');
  if not found then return false; end if;
  perform private.record_event(target,'email.reply_recorded',jsonb_build_object('message',item));
  return true;
end $$;

revoke all on function private.valid_delivery_address(text),private.approved_email_snapshot(uuid,uuid,integer,text),
  private.expire_email_leases(uuid),public.check_outbound_email_status(uuid,uuid),
  public.configure_email_sender(uuid,uuid,text,text,integer),public.manage_email_sender(uuid,text),
  public.record_email_permission(uuid,uuid,text,text,boolean),public.queue_outbound_email(uuid,uuid,uuid,text,text,text,text,uuid,integer),
  public.cancel_outbound_email(uuid,uuid),public.claim_outbound_email(uuid,uuid,uuid,text,text,text),
  public.finish_outbound_email(uuid,uuid,uuid,text,uuid),public.record_outbound_provider_event(text,uuid,text,text,text,timestamptz,uuid),
  public.unsubscribe_outbound_email(uuid),public.record_outbound_reply(uuid,uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.manage_email_sender(uuid,text),public.record_email_permission(uuid,uuid,text,text,boolean),
  public.cancel_outbound_email(uuid,uuid),public.check_outbound_email_status(uuid,uuid),public.record_outbound_reply(uuid,uuid) to authenticated;
grant execute on function public.configure_email_sender(uuid,uuid,text,text,integer),
  public.queue_outbound_email(uuid,uuid,uuid,text,text,text,text,uuid,integer),public.claim_outbound_email(uuid,uuid,uuid,text,text,text),
  public.finish_outbound_email(uuid,uuid,uuid,text,uuid),public.record_outbound_provider_event(text,uuid,text,text,text,timestamptz,uuid),
  public.unsubscribe_outbound_email(uuid) to service_role;
