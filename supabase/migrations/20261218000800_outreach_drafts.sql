create table public.outreach_prompt_versions (
  version integer primary key, strategy text not null, created_at timestamptz not null default now()
);
insert into public.outreach_prompt_versions(version,strategy) values(1,'grounded_outreach_plan');

create table public.outreach_templates (
  workspace_id uuid not null references public.workspaces on delete cascade,
  id uuid not null default gen_random_uuid(),
  name text not null check(length(btrim(name)) between 1 and 80),
  language text not null check(language in ('en','es','fr')),
  content jsonb not null,
  created_at timestamptz not null default now(),
  primary key(workspace_id,id), unique(workspace_id,name)
);

create table public.outreach_drafts (
  workspace_id uuid not null, lead_id uuid not null,
  active_version integer not null default 0,
  approved_version integer, reviewer_id uuid, reviewed_at timestamptz,
  primary key(workspace_id,lead_id), foreign key(workspace_id,lead_id) references public.leads on delete cascade,
  check(approved_version is null or approved_version=active_version)
);

create table public.outreach_draft_versions (
  workspace_id uuid not null, lead_id uuid not null, version integer not null,
  origin text not null check(origin in ('manual','template','openai')),
  content jsonb not null, evidence jsonb not null, preferences jsonb not null,
  actor_id uuid not null,
  valid_until timestamptz not null,
  created_at timestamptz not null default now(),
  primary key(workspace_id,lead_id,version),
  foreign key(workspace_id,lead_id) references public.outreach_drafts on delete cascade
);

create table public.outreach_generations (
  workspace_id uuid not null, lead_id uuid not null, id uuid not null default gen_random_uuid(), request_id uuid not null,
  actor_id uuid not null, base_version integer not null,
  prompt_version integer not null references public.outreach_prompt_versions,
  requested_model text not null check(requested_model in ('gpt-6-luna','gpt-5.4-mini')),
  actual_model text, result_version integer, input_tokens integer, output_tokens integer, used_finding text,
  cost_micros integer not null default 0,
  state text not null default 'queued' check(state in ('queued','running','succeeded','failed','cancelled')),
  attempts integer not null default 0,
  reason text,
  available_at timestamptz not null default now(), created_at timestamptz not null default now(),
  primary key(workspace_id,id), unique(workspace_id,request_id),
  foreign key(workspace_id,lead_id) references public.outreach_drafts on delete cascade
);
create index outreach_generation_recent on public.outreach_generations(workspace_id,lead_id,created_at desc);
create unique index outreach_generation_open on public.outreach_generations(workspace_id,lead_id) where state in ('queued','running');

create table private.outreach_generation_inputs (
  workspace_id uuid not null, job_id uuid not null, preferences jsonb not null, evidence jsonb not null,
  lease uuid, leased_until timestamptz,
  primary key(workspace_id,job_id),
  foreign key(workspace_id,job_id) references public.outreach_generations on delete cascade
);
create table private.outreach_attempts (
  workspace_id uuid not null references public.workspaces on delete cascade,
  job_id uuid not null, number integer not null, reserved_at timestamptz not null default now(),
  billed_micros integer check(billed_micros between 0 and 5000),
  primary key(workspace_id,job_id,number)
);
create index outreach_attempts_recent on private.outreach_attempts(workspace_id,reserved_at);

do $$
declare relation text;
begin
  foreach relation in array array['outreach_prompt_versions','outreach_templates','outreach_drafts','outreach_draft_versions','outreach_generations'] loop
    execute format('alter table public.%I enable row level security',relation);
    execute format('revoke all on public.%I from public,anon,authenticated,service_role',relation);
    execute format('grant select on public.%I to authenticated',relation);
  end loop;
end $$;
alter table private.outreach_generation_inputs enable row level security;
alter table private.outreach_attempts enable row level security;
revoke all on private.outreach_generation_inputs,private.outreach_attempts from public,anon,authenticated,service_role;
create policy outreach_prompt_read on public.outreach_prompt_versions for select to authenticated using(true);
create policy outreach_template_read on public.outreach_templates for select to authenticated using(private.workspace_role(workspace_id) is not null);
create policy outreach_draft_read on public.outreach_drafts for select to authenticated using(private.score_visible(workspace_id,lead_id));
create policy outreach_version_read on public.outreach_draft_versions for select to authenticated using(valid_until>now() and private.score_visible(workspace_id,lead_id));
create policy outreach_generation_read on public.outreach_generations for select to authenticated using(private.score_visible(workspace_id,lead_id));

create function private.outreach_text(value text, max_length integer, allow_variables boolean default false) returns boolean
language sql immutable set search_path='' as $$
 select value is not null and length(btrim(value))<=max_length
  and value !~* '(<|>|https?://|www\.|(javascript|data|mailto|tel):|[[:alnum:]_.+-]+@[[:alnum:].-]+\.[a-z]{2,})'
  and (allow_variables or (strpos(value,'{{')=0 and strpos(value,'}}')=0))
$$;

create function private.outreach_content(value jsonb, allow_variables boolean default false) returns boolean
language sql immutable set search_path='' as $$
 select coalesce(jsonb_typeof(value)='object',false)
  and value - array['subject','email','followup','whatsapp','call']='{}'::jsonb
  and not exists(select from unnest(array['subject','email','followup','whatsapp','call']) x(key)
    where jsonb_typeof(value->x.key) is distinct from 'string' or length(btrim(value->>x.key))=0
    or not private.outreach_text(value->>x.key,case when x.key='subject' then 160 else 3000 end,allow_variables))
  and coalesce(value->>'subject' !~ E'[\r\n]',false)
$$;

create function private.outreach_options(value jsonb) returns boolean
language sql immutable set search_path='' as $$
 select coalesce(jsonb_typeof(value)='object' and value-array['language','tone','service','recipient','findings']='{}'::jsonb
  and value->>'language' in ('en','es','fr') and value->>'tone' in ('direct','warm','formal')
  and jsonb_typeof(value->'service')='string' and private.outreach_text(value->>'service',160)
  and jsonb_typeof(value->'recipient')='string' and private.outreach_text(value->>'recipient',80)
  and jsonb_typeof(value->'findings')='array' and jsonb_array_length(value->'findings')<=3
  and not exists(select from jsonb_array_elements_text(value->'findings') a(code)
    where a.code is null or a.code not in ('title_missing','description_missing','alt_missing','viewport_missing','unencrypted_transport'))
  and (select count(distinct code) from jsonb_array_elements_text(value->'findings') a(code))=jsonb_array_length(value->'findings'),false)
$$;

create function private.outreach_context(target uuid, lead uuid, service_name text, findings jsonb default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare source public.leads; sender text; service text; study text; company text; facts jsonb;
begin
  if not private.scoring_eligible(target,lead) then return null; end if;
  select * into source from public.leads where workspace_id=target and id=lead;
  select left(btrim(details->>'name'),120) into sender from public.business_profiles where workspace_id=target;
  if not private.outreach_text(sender,120) then sender:=''; end if;
  select s.name into service from public.service_offerings s where s.workspace_id=target and s.name=service_name;
  if not private.outreach_text(service,160) then service:=''; end if;
  if length(service)>0 then
    select left(btrim(substr(c.line,strpos(c.line,':')+1)),250) into study
      from public.business_profiles b cross join lateral regexp_split_to_table(b.details->>'caseStudies',E'\r?\n') with ordinality c(line,n)
      where b.workspace_id=target and lower(btrim(split_part(c.line,':',1)))=lower(service)
        and strpos(c.line,':')>0 and btrim(substr(c.line,strpos(c.line,':')+1))<>''
      order by c.n limit 1;
  end if;
  if not private.outreach_text(study,250) then study:=''; end if;
  if source.origin='customer_csv' and coalesce(source.provenance->'allowedUses' ? 'outreach_draft',false)
    and private.outreach_text(source.name,160) then company:=source.name; end if;
  with report as (
    select a.id,e.observed_at,e.expires_at,e.facts,e.tool_version
      from public.website_audits a join public.website_audit_evidence e on (e.workspace_id,e.audit_id)=(a.workspace_id,a.id)
      left join public.lead_website_corrections c on (c.workspace_id,c.lead_id)=(a.workspace_id,a.lead_id)
      where a.workspace_id=target and a.lead_id=lead and a.target_url=coalesce(c.website,source.website)
        and a.state in ('completed','partial') and e.step='technical' and e.state in ('observed','partial') and e.expires_at>now()
        and e.observed_at>now()-interval '60 days'
      order by e.observed_at desc,a.id desc limit 1
  )
  select coalesce(jsonb_agg(jsonb_build_object('audit',r.id,'code',f.code,'observedAt',r.observed_at,'toolVersion',r.tool_version,
    'expires',least(r.expires_at,r.observed_at+interval '60 days')) order by f.code),'[]') into facts
    from report r join public.website_audit_findings f on f.workspace_id=target and f.audit_id=r.id and f.step='technical'
    where f.confidence='observed' and case f.code
      when 'title_missing' then r.facts->'titleLength'='0'::jsonb
      when 'description_missing' then r.facts->'descriptionLength'='0'::jsonb
      when 'alt_missing' then jsonb_typeof(r.facts->'missingAlt')='number' and r.facts->'missingAlt'>'0'::jsonb
      when 'viewport_missing' then r.facts->'viewportDeclared'='false'::jsonb
      when 'unencrypted_transport' then r.facts->>'finalUrl' like 'http://%'
      else false end
      and (findings is null or findings ? f.code);
  return jsonb_build_object('sender',coalesce(sender,''),'company',coalesce(company,''),'service',coalesce(service,''),
    'caseStudy',coalesce(study,''),'facts',facts);
end $$;

create function public.outreach_page_context(target uuid, lead uuid, service_name text default '') returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  perform private.authorize(target,array['owner','admin','member','viewer']);
  return private.outreach_context(target,lead,service_name);
end $$;

create function public.set_outreach_data_permission(target uuid, lead uuid, permitted boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
  perform private.authorize(target,array['owner','admin']);
  perform 1 from public.workspaces where id=target for update;
  perform private.authorize(target,array['owner','admin']);
  if permitted is null then raise exception 'Permission confirmation required'; end if;
  update public.leads set provenance=jsonb_set(provenance,'{allowedUses}',
    case when permitted then (coalesce(provenance->'allowedUses','[]')-'outreach_draft')||'["outreach_draft"]'::jsonb
    else coalesce(provenance->'allowedUses','[]')-'outreach_draft' end)
  where workspace_id=target and id=lead and origin='customer_csv' and provenance->>'policyVersion'='customer-csv-v1';
  if not found then raise exception 'Workspace import unavailable'; end if;
  if not permitted then
    update public.outreach_drafts d set approved_version=null,reviewer_id=null,reviewed_at=null
      where d.workspace_id=target and d.lead_id=lead and exists(select from public.outreach_draft_versions v
        where (v.workspace_id,v.lead_id,v.version)=(d.workspace_id,d.lead_id,d.active_version) and v.evidence->>'company'<>'');
    update public.outreach_draft_versions set valid_until=least(now(),valid_until)
      where workspace_id=target and lead_id=lead and evidence->>'company'<>'';
  end if;
  perform private.record_event(target,'outreach.data_permission',jsonb_build_object('lead',lead,'permitted',permitted));
end $$;

create function public.save_outreach_template(target uuid, template_name text, template_language text, template_content jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare item uuid;
begin
  perform private.authorize(target,array['owner','admin']);
  if not private.outreach_content(template_content,true) then raise exception 'Invalid template'; end if;
  insert into public.outreach_templates(workspace_id,name,language,content) values(target,btrim(template_name),template_language,template_content)
    returning id into item;
  return item;
end $$;

create function private.append_outreach_version(target uuid, lead uuid, actor uuid, expected integer,
  origin_type text, body jsonb, options jsonb, evidence jsonb, allow_alternative boolean default false) returns integer
language plpgsql security definer set search_path='' as $$
declare active integer; next_version integer; expiry timestamptz;
begin
  select active_version into strict active from public.outreach_drafts where workspace_id=target and lead_id=lead;
  if active is distinct from expected and not allow_alternative then raise exception 'Draft changed'; end if;
  if not private.outreach_content(body) or evidence is null then raise exception 'Draft unavailable'; end if;
  select least(now()+interval '90 days', min((f.value->>'expires')::timestamptz),
    (select expires_at from public.leads where workspace_id=target and id=lead))
    into expiry from jsonb_array_elements(evidence->'facts') f;
  select coalesce(max(version),0)+1 into next_version from public.outreach_draft_versions where workspace_id=target and lead_id=lead;
  insert into public.outreach_draft_versions(workspace_id,lead_id,version,origin,content,evidence,preferences,actor_id,valid_until)
    values(target,lead,next_version,origin_type,body,evidence,options,actor,expiry);
  if active=expected and (not allow_alternative or active=0) then
    update public.outreach_drafts set active_version=next_version,approved_version=null,reviewer_id=null,reviewed_at=null
      where workspace_id=target and lead_id=lead;
  end if;
  return next_version;
end $$;

create function private.checked_outreach_context(target uuid, lead uuid, options jsonb) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare received jsonb;
begin
  if not private.outreach_options(options) then raise exception 'Invalid draft settings'; end if;
  received:=private.outreach_context(target,lead,options->>'service',options->'findings');
  if received is null or (received->>'service' is distinct from options->>'service')
    or jsonb_array_length(received->'facts')<>jsonb_array_length(options->'findings')
  then raise exception 'Selected source or service is unavailable'; end if;
  return received;
end $$;

create function public.write_outreach_draft(target uuid, lead uuid, expected integer, operation text, body jsonb, options jsonb, candidate integer default null)
returns integer language plpgsql security definer set search_path='' as $$
declare actor uuid; draft public.outreach_drafts; old_version public.outreach_draft_versions; evidence jsonb;
begin
  perform private.authorize(target,array['owner','admin','member']);
  perform 1 from public.workspaces where id=target for update;
  actor:=private.authorize(target,array['owner','admin','member']);
  if not private.scoring_eligible(target,lead) then raise exception 'Lead is ineligible'; end if;
  insert into public.outreach_drafts(workspace_id,lead_id) values(target,lead) on conflict do nothing;
  select * into draft from public.outreach_drafts where workspace_id=target and lead_id=lead;
  if draft.active_version is distinct from expected then raise exception 'Draft changed'; end if;
  if operation in ('approve','restore') then
    select * into old_version from public.outreach_draft_versions
      where workspace_id=target and lead_id=lead and version=coalesce(candidate,expected) and valid_until>now();
    if not found then raise exception 'Version unavailable'; end if;
    evidence:=private.checked_outreach_context(target,lead,old_version.preferences);
    if evidence is distinct from old_version.evidence then raise exception 'Source evidence changed'; end if;
    if operation='approve' then
      if old_version.version<>expected then raise exception 'Version changed'; end if;
      update public.outreach_drafts set approved_version=active_version,reviewer_id=actor,reviewed_at=now()
        where workspace_id=target and lead_id=lead;
      perform private.record_event(target,'outreach.approved',jsonb_build_object('lead',lead,'version',expected));
      return expected;
    end if;
    return private.append_outreach_version(target,lead,actor,expected,old_version.origin,old_version.content,old_version.preferences,evidence);
  end if;
  if operation not in ('manual','template') then raise exception 'Invalid operation'; end if;
  evidence:=private.checked_outreach_context(target,lead,options);
  return private.append_outreach_version(target,lead,actor,expected,operation,body,options,evidence);
end $$;

create function public.queue_outreach_generation(target uuid, lead uuid, expected integer, request_id uuid, model text, options jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare actor uuid; item uuid; evidence jsonb;
begin
  perform private.authorize(target,array['owner','admin','member']);
  perform 1 from public.workspaces where id=target for update;
  actor:=private.authorize(target,array['owner','admin','member']);
  evidence:=private.checked_outreach_context(target,lead,options);
  select g.id into item from public.outreach_generations g where workspace_id=target and lead_id=lead
    and (g.request_id=queue_outreach_generation.request_id or state in ('queued','running')) order by created_at desc limit 1;
  if found then return item; end if;
  if (select count(*) from public.outreach_generations where workspace_id=target and state in ('queued','running'))>=10
    then raise exception 'Draft queue is full'; end if;
  insert into public.outreach_drafts(workspace_id,lead_id) values(target,lead) on conflict do nothing;
  if (select active_version from public.outreach_drafts where workspace_id=target and lead_id=lead) is distinct from expected
    then raise exception 'Draft changed'; end if;
  insert into public.outreach_generations(workspace_id,lead_id,request_id,actor_id,base_version,prompt_version,requested_model)
    values(target,lead,request_id,actor,expected,1,model) returning id into item;
  insert into private.outreach_generation_inputs(workspace_id,job_id,preferences,evidence) values(target,item,options,evidence);
  return item;
end $$;

create function public.cancel_outreach_generation(target uuid, lead uuid, job uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  perform private.authorize(target,array['owner','admin','member']);
  perform 1 from public.workspaces where id=target for update;
  perform private.authorize(target,array['owner','admin','member']);
  update public.outreach_generations set state='cancelled',reason='cancelled'
    where workspace_id=target and lead_id=lead and id=job and state in ('queued','running');
  return found;
end $$;

create function public.claim_outreach_generation(target uuid, lead uuid, job uuid, actor uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare g public.outreach_generations; input private.outreach_generation_inputs; lease_token uuid; reserved bigint;
begin
  perform 1 from public.workspaces where id=target for update;
  if not exists(select from public.memberships where workspace_id=target and user_id=actor and role in ('owner','admin','member')) then return null; end if;
  select * into g from public.outreach_generations where workspace_id=target and lead_id=lead and id=job and state in ('queued','running');
  if not found or g.available_at>now() then return null; end if;
  select * into strict input from private.outreach_generation_inputs where workspace_id=target and job_id=job;
  if exists(select from private.outreach_generation_inputs where workspace_id=target and leased_until>now()) then return null; end if;
  if g.state='running' then
    update public.outreach_generations set state='failed',reason='unconfirmed_request',cost_micros=cost_micros+5000 where workspace_id=target and id=job;
    return null;
  end if;
  if not private.scoring_eligible(target,lead) or input.evidence is distinct from private.outreach_context(target,lead,input.preferences->>'service',input.preferences->'findings')
    or not exists(select from public.memberships where workspace_id=target and user_id=g.actor_id and role in ('owner','admin','member')) then
    update public.outreach_generations set state='failed',reason='source_changed' where workspace_id=target and id=job;
    return null;
  end if;
  select coalesce(sum(coalesce(billed_micros,5000)),0) into reserved from private.outreach_attempts
    where workspace_id=target and reserved_at>now()-interval '24 hours';
  if reserved+5000>100000 or (select count(*) from private.outreach_attempts where workspace_id=target and reserved_at>now()-interval '24 hours')>=20 then return null; end if;
  lease_token:=gen_random_uuid();
  update private.outreach_generation_inputs set lease=lease_token,leased_until=now()+interval '45 seconds' where workspace_id=target and job_id=job;
  update public.outreach_generations set state='running',attempts=attempts+1 where workspace_id=target and id=job;
  insert into private.outreach_attempts(workspace_id,job_id,number) values(target,job,g.attempts+1);
  return jsonb_build_object('token',lease_token,'context',input.evidence,'options',input.preferences,'model',g.requested_model,'attempt',g.attempts+1);
end $$;

create function public.finish_outreach_generation(target uuid, job uuid, token uuid, result jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare g public.outreach_generations; input private.outreach_generation_inputs; next_version integer; usage integer; outcome text; charged integer;
begin
  perform 1 from public.workspaces where id=target for update;
  select * into input from private.outreach_generation_inputs where workspace_id=target and job_id=job and lease=token and leased_until>now();
  if not found then return false; end if;
  select * into strict g from public.outreach_generations where workspace_id=target and id=job;
  outcome:=result->>'outcome';
  usage:=coalesce((result->>'micros')::integer,5000);
  if outcome is null or outcome not in ('success','failed','rate_limited') or usage not between 0 and 5000 then raise exception 'Invalid provider result'; end if;
  charged:=case when outcome='rate_limited' then 0 else usage end;
  update private.outreach_attempts set billed_micros=charged where workspace_id=target and job_id=job and number=g.attempts;
  update private.outreach_generation_inputs set lease=null,leased_until=null where workspace_id=target and job_id=job;
  if g.state='cancelled' then
    update public.outreach_generations set cost_micros=cost_micros+charged where workspace_id=target and id=job;
    return true;
  end if;
  if outcome='rate_limited' and g.attempts<2 then
    update public.outreach_generations set state='queued',reason='rate_limited',
      available_at=now()+make_interval(secs=>greatest(5,least(86400,coalesce((result->>'retryAfter')::integer,5))))
      where workspace_id=target and id=job;
    return true;
  end if;
  if outcome='success' and input.evidence=private.outreach_context(target,g.lead_id,input.preferences->>'service',input.preferences->'findings')
    and exists(select from public.memberships where workspace_id=target and user_id=g.actor_id and role in ('owner','admin','member')) then
    next_version:=private.append_outreach_version(target,g.lead_id,g.actor_id,g.base_version,'openai',result->'content',input.preferences,input.evidence,true);
  end if;
  update public.outreach_generations set state=case when next_version is null then 'failed' else 'succeeded' end,
    reason=case when next_version is not null then null when outcome='success' then 'source_changed' else outcome end,
    result_version=next_version,actual_model=left(result->>'model',100), input_tokens=(result->>'inputTokens')::integer,
    output_tokens=(result->>'outputTokens')::integer,used_finding=left(result->>'finding',40),cost_micros=cost_micros+charged
    where workspace_id=target and id=job;
  delete from private.outreach_generation_inputs where workspace_id=target and job_id=job;
  return true;
end $$;

create function public.outreach_review_current(target uuid, lead uuid) returns boolean
language plpgsql stable security definer set search_path='' as $$
begin
  perform private.authorize(target,array['owner','admin','member','viewer']);
  return exists(select from public.outreach_drafts d join public.outreach_draft_versions v
    on (v.workspace_id,v.lead_id,v.version)=(d.workspace_id,d.lead_id,d.approved_version)
    where d.workspace_id=target and d.lead_id=lead and v.valid_until>now()
      and v.evidence=private.outreach_context(target,lead,v.preferences->>'service',v.preferences->'findings'));
end $$;

revoke all on function private.outreach_text(text,integer,boolean),private.outreach_content(jsonb,boolean),private.outreach_options(jsonb),
  private.outreach_context(uuid,uuid,text,jsonb),private.append_outreach_version(uuid,uuid,uuid,integer,text,jsonb,jsonb,jsonb,boolean),
  private.checked_outreach_context(uuid,uuid,jsonb),public.outreach_page_context(uuid,uuid,text),public.set_outreach_data_permission(uuid,uuid,boolean),
  public.save_outreach_template(uuid,text,text,jsonb),public.write_outreach_draft(uuid,uuid,integer,text,jsonb,jsonb,integer),
  public.queue_outreach_generation(uuid,uuid,integer,uuid,text,jsonb),public.cancel_outreach_generation(uuid,uuid,uuid),
  public.claim_outreach_generation(uuid,uuid,uuid,uuid),public.finish_outreach_generation(uuid,uuid,uuid,jsonb),public.outreach_review_current(uuid,uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.outreach_page_context(uuid,uuid,text),public.set_outreach_data_permission(uuid,uuid,boolean),
  public.save_outreach_template(uuid,text,text,jsonb),public.write_outreach_draft(uuid,uuid,integer,text,jsonb,jsonb,integer),
  public.queue_outreach_generation(uuid,uuid,integer,uuid,text,jsonb),public.cancel_outreach_generation(uuid,uuid,uuid),
  public.outreach_review_current(uuid,uuid) to authenticated;
grant execute on function public.claim_outreach_generation(uuid,uuid,uuid,uuid),public.finish_outreach_generation(uuid,uuid,uuid,jsonb) to service_role;
create or replace function public.set_score_data_permission(target uuid, lead uuid, permitted boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform private.authorize(target,array['owner','admin']);
  perform 1 from public.workspaces where id=target for update;
  perform private.authorize(target,array['owner','admin']);
  if permitted is null then raise exception 'Permission confirmation is required'; end if;
  update public.leads
  set provenance=jsonb_set(provenance,'{allowedUses}',
    case when permitted then (coalesce(provenance->'allowedUses','[]')-'derive')||'["derive"]'::jsonb
    else coalesce(provenance->'allowedUses','[]')-'derive' end)
  where workspace_id=target and id=lead and origin='customer_csv' and provenance->>'policyVersion'='customer-csv-v1';
  if not found then raise exception 'Workspace import unavailable'; end if;
  if not permitted then
    delete from public.score_snapshots s where s.workspace_id=target and s.lead_id=lead
      and s.evidence->>'csvObservedAt' is not null;
  end if;
  perform private.record_event(target,'scoring.data_permission',jsonb_build_object('lead',lead,'permitted',permitted));
end $$;
