create table public.website_audits (
  workspace_id uuid not null,
  lead_id uuid not null,
  id uuid not null default gen_random_uuid(),
  request_id uuid not null,
  target_url text,
  state text not null check(state in ('missing_website','queued','running','completed','cancelled','failed')),
  step text not null default 'technical' check(step in ('technical','mobile','desktop','done')),
  attempts integer not null default 0,
  retry_at timestamptz,
  performance boolean not null default false,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  primary key(workspace_id,id),
  unique(workspace_id,request_id),
  foreign key(workspace_id,lead_id) references public.leads on delete cascade
);
create index website_audit_history on public.website_audits(workspace_id,lead_id,created_at desc);
create unique index website_audit_inflight on public.website_audits(workspace_id,lead_id) where state in ('queued','running');

create table private.website_audit_leases (
  workspace_id uuid not null, audit_id uuid not null, token uuid not null,
  until_at timestamptz not null, primary key(workspace_id,audit_id),
  foreign key(workspace_id,audit_id) references public.website_audits on delete cascade
);
alter table private.website_audit_leases enable row level security;
revoke all on private.website_audit_leases from public,anon,authenticated,service_role;

create table public.website_audit_evidence (
  workspace_id uuid not null,audit_id uuid not null,
  step text not null check(step in ('technical','mobile','desktop')),
  state text not null check(state in ('observed','partial','inconclusive','unavailable')),
  summary text not null, facts jsonb not null, tool_version text not null,
  observed_at timestamptz not null default now(),
  expires_at timestamptz not null default now()+interval '90 days',
  primary key(workspace_id,audit_id,step),
  foreign key(workspace_id,audit_id) references public.website_audits on delete cascade
);
create table public.website_audit_findings (
  workspace_id uuid not null,audit_id uuid not null,step text not null,
  code text not null, severity text not null check(severity in ('info','low','medium','high')),
  confidence text not null check(confidence in ('observed','heuristic')),
  affected_url text not null, observed text not null, suggested_fix text not null, service text not null,
  primary key(workspace_id,audit_id,step,code),
  foreign key(workspace_id,audit_id,step) references public.website_audit_evidence on delete cascade
);
do $$
declare relation text;
begin
 foreach relation in array array['website_audits','website_audit_evidence','website_audit_findings'] loop
   execute format('alter table public.%I enable row level security',relation);
   execute format('revoke all on public.%I from public,anon,authenticated,service_role',relation);
   execute format('grant select on public.%I to authenticated',relation);
 end loop;
end $$;
create policy audit_workspace_read on public.website_audits for select to authenticated using(private.workspace_role(workspace_id) is not null);
create policy audit_current_evidence on public.website_audit_evidence for select to authenticated using(private.workspace_role(workspace_id) is not null and expires_at>now());
create policy audit_current_findings on public.website_audit_findings for select to authenticated using(private.workspace_role(workspace_id) is not null and exists(
  select from public.website_audit_evidence e where (e.workspace_id,e.audit_id,e.step)=(website_audit_findings.workspace_id,website_audit_findings.audit_id,website_audit_findings.step) and e.expires_at>now()
));

create function public.manage_website_audit(target uuid, lead uuid, operation text, item uuid, performance_enabled boolean default false)
returns uuid language plpgsql security definer set search_path='' as $$
declare website text; result uuid;
begin
 perform private.authorize(target,array['owner','admin','member']);
 perform 1 from public.workspaces where id=target for update;
 perform private.authorize(target,array['owner','admin','member']);
 if operation='cancel' then
   update public.website_audits set state='cancelled',finished_at=now()
   where workspace_id=target and lead_id=lead and id=item and state in ('queued','running') returning id into result;
   if not found then raise exception 'Audit unavailable'; end if;
   delete from private.website_audit_leases where workspace_id=target and audit_id=result;
 elsif operation='start' then
   select id into result from public.website_audits where workspace_id=target and request_id=item and lead_id=lead;
   if found then return result; end if;
   select coalesce(c.website,l.website) into website from public.leads l
     left join public.lead_website_corrections c on (c.workspace_id,c.lead_id)=(l.workspace_id,l.id)
     where l.workspace_id=target and l.id=lead and l.expires_at>now();
   if not found then raise exception 'Lead unavailable'; end if;
   if website is not null and private.scan_origin(target,lead) is null then raise exception 'Excluded or suppressed lead'; end if;
   if (select count(*) from public.website_audits where workspace_id=target and created_at>=now()-interval '1 hour')>=15 then raise exception 'Audit limit reached'; end if;
   if performance_enabled and (select count(*) from public.website_audits where workspace_id=target and performance and created_at>=now()-interval '1 day')>=5 then raise exception 'Performance quota reached'; end if;
   insert into public.website_audits(workspace_id,lead_id,request_id,target_url,state,performance,finished_at)
    values(target,lead,item,website,case when website is null then 'missing_website' else 'queued' end,performance_enabled,case when website is null then now() else null end)
    returning id into result;
 else raise exception 'Unknown audit operation'; end if;
 perform private.record_event(target,'website_audit.'||operation,jsonb_build_object('audit',result,'lead',lead));
 return result;
end $$;

create function public.claim_website_audit(target uuid, item uuid, actor uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare run public.website_audits; lease_token uuid; effective_url text;
begin
 perform 1 from public.workspaces where id=target for update;
 if not exists(select from auth.users where id=actor and email_confirmed_at is not null) or
 not exists(select from public.memberships where workspace_id=target and user_id=actor and role in ('owner','admin','member')) then return null; end if;
 select * into run from public.website_audits where workspace_id=target and id=item and state in ('queued','running') and (retry_at is null or retry_at<=now());
 if not found then return null; end if;
 if exists(select from private.website_audit_leases where workspace_id=target and audit_id=item and until_at>now()) then return null; end if;
 if run.attempts>=3 or private.scan_origin(target,run.lead_id) is distinct from lower(substring(run.target_url from '^(https?://[^/?#]+)')) then
  update public.website_audits set state='failed',finished_at=now() where workspace_id=target and id=item;
  delete from private.website_audit_leases where workspace_id=target and audit_id=item;
  return null;
 end if;
 if run.step='technical' then effective_url:=run.target_url;
 else
   select facts->>'finalUrl' into effective_url from public.website_audit_evidence where workspace_id=target and audit_id=item and step='technical' and state in ('observed','partial') and expires_at>now();
   if effective_url is null then return null; end if;
 end if;
 lease_token:=gen_random_uuid();
 insert into private.website_audit_leases values(target,item,lease_token,now()+interval '45 seconds')
 on conflict(workspace_id,audit_id) do update set token=excluded.token,until_at=excluded.until_at;
 update public.website_audits set state='running',attempts=attempts+1,retry_at=null where workspace_id=target and id=item;
 return jsonb_build_object('token',lease_token,'step',run.step,'url',effective_url);
end $$;

create function public.finish_website_audit(target uuid,item uuid,lease_token uuid,observation jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare run public.website_audits; finding jsonb; next_step text; outcome text:=observation->>'state';
begin
 perform 1 from public.workspaces where id=target for update;
 if not exists(select from private.website_audit_leases where workspace_id=target and audit_id=item and token=lease_token and until_at>now()) then return false; end if;
 select * into run from public.website_audits where workspace_id=target and id=item and state='running';
 if not found or private.scan_origin(target,run.lead_id) is distinct from lower(substring(run.target_url from '^(https?://[^/?#]+)')) then return false; end if;
 if outcome='retry' and run.attempts<3 then
   update public.website_audits set state='queued',retry_at=now()+make_interval(secs=>15*run.attempts) where workspace_id=target and id=item;
 else
   if outcome='retry' then outcome:='unavailable';
    observation:=jsonb_build_object('state',outcome,'summary','Retry limit reached. Provider measurements were unavailable.','facts','{}'::jsonb,'findings','[]'::jsonb); end if;
   if jsonb_typeof(observation->'facts') is distinct from 'object' or jsonb_typeof(observation->'findings') is distinct from 'array' or
      jsonb_array_length(observation->'findings')>35 or octet_length(observation::text)>38000 then raise exception 'Invalid audit observation'; end if;
   insert into public.website_audit_evidence(workspace_id,audit_id,step,state,summary,facts,tool_version)
    values(target,item,run.step,outcome,left(observation->>'summary',500),observation->'facts','website-audit-v1');
   if run.step='technical' and outcome in ('observed','partial') then
     for finding in select value from jsonb_array_elements(observation->'findings') loop
       insert into public.website_audit_findings values(target,item,run.step,left(finding->>'code',100),finding->>'severity',finding->>'confidence',
         left(finding->>'url',500),left(finding->>'observed',600),left(finding->>'fix',600),left(finding->>'service',120));
     end loop;
   end if;
   next_step:=case when run.step='technical' and run.performance and outcome in ('observed','partial') then 'mobile'
     when run.step='mobile' then 'desktop' else 'done' end;
   update public.website_audits set step=next_step,state=case when next_step='done' then 'completed' else 'queued' end,
     finished_at=case when next_step='done' then now() else null end,attempts=0,retry_at=null where workspace_id=target and id=item;
 end if;
 delete from private.website_audit_leases where workspace_id=target and audit_id=item;
 return true;
end $$;

create function public.purge_expired_website_audit_evidence() returns integer
language plpgsql security definer set search_path='' as $$
declare removed integer;
begin
 with expired as (
   select workspace_id,audit_id,step from public.website_audit_evidence where expires_at<=now() limit 200 for update skip locked
 )
 delete from public.website_audit_evidence e using expired x where (e.workspace_id,e.audit_id,e.step)=(x.workspace_id,x.audit_id,x.step);
 get diagnostics removed=row_count;
 return removed;
end $$;

revoke all on function public.manage_website_audit(uuid,uuid,text,uuid,boolean),public.claim_website_audit(uuid,uuid,uuid),public.finish_website_audit(uuid,uuid,uuid,jsonb),public.purge_expired_website_audit_evidence() from public,anon,authenticated,service_role;
grant execute on function public.manage_website_audit(uuid,uuid,text,uuid,boolean) to authenticated;
grant execute on function public.claim_website_audit(uuid,uuid,uuid),public.finish_website_audit(uuid,uuid,uuid,jsonb),public.purge_expired_website_audit_evidence() to service_role;
