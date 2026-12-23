create table public.score_configs (
  workspace_id uuid not null references public.workspaces on delete cascade,
  version integer not null check(version>0),
  preset text not null check(preset in ('software','marketing','custom')),
  weights integer[] not null check(cardinality(weights)=5 and array_ndims(weights)=1 and array_lower(weights,1)=1
    and array_position(weights,null) is null and 0<=all(weights) and 100>=all(weights)
    and weights[1]+weights[2]+weights[3]+weights[4]+weights[5]=100),
  threshold integer not null check(threshold between 1 and 100),
  minimum_confidence integer not null check(minimum_confidence between 1 and 100),
  created_at timestamptz not null default now(),
  primary key(workspace_id,version)
);

create table public.score_requests (
  workspace_id uuid not null, job_id uuid not null, lead_id uuid not null,
  config_version integer not null, actor_id uuid not null,
  primary key(workspace_id,job_id),
  foreign key(workspace_id,job_id) references public.jobs on delete cascade,
  foreign key(workspace_id,lead_id) references public.leads on delete cascade,
  foreign key(workspace_id,config_version) references public.score_configs
);
create index score_requests_lead on public.score_requests(workspace_id,lead_id);

create table public.score_snapshots (
  workspace_id uuid not null, lead_id uuid not null, job_id uuid not null,
  config_version integer not null, score integer check(score between 0 and 100),
  confidence integer not null check(confidence between 0 and 100),
  components jsonb not null, evidence jsonb not null,
  suggested_qualification text not null check(suggested_qualification in ('qualified','review','low_priority')),
  created_at timestamptz not null default now(), valid_until timestamptz not null,
  primary key(workspace_id,lead_id,job_id),
  foreign key(workspace_id,lead_id) references public.leads on delete cascade,
  foreign key(workspace_id,config_version) references public.score_configs
);
create index score_latest on public.score_snapshots(workspace_id,lead_id,created_at desc,job_id desc);

create table public.score_recommendations (
  workspace_id uuid not null, lead_id uuid not null, job_id uuid not null,
  recommendations jsonb not null, primary key(workspace_id,lead_id,job_id),
  foreign key(workspace_id,lead_id,job_id) references public.score_snapshots on delete cascade
);

create table public.qualification_decisions (
  workspace_id uuid not null, lead_id uuid not null, id uuid not null default gen_random_uuid(),
  actor_id uuid not null, decision text not null check(decision in ('qualified','review','disqualified')),
  reason text not null check(length(reason) between 1 and 500),
  reviewed_for_outreach boolean not null check(not reviewed_for_outreach or decision='qualified'),
  score_job_id uuid, created_at timestamptz not null default now(),
  primary key(workspace_id,lead_id,id),
  foreign key(workspace_id,lead_id) references public.leads on delete cascade
);
create index qualification_latest on public.qualification_decisions(workspace_id,lead_id,created_at desc,id desc);

create function private.scoring_eligible(target uuid, lead uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(
   select from public.leads l
   left join public.lead_pipeline p on (p.workspace_id,p.lead_id)=(l.workspace_id,l.id)
   left join public.lead_website_corrections c on (c.workspace_id,c.lead_id)=(l.workspace_id,l.id)
   cross join lateral (select regexp_replace(lower(substring(coalesce(c.website,l.website) from '^https?://([^/:?#]+)')),'^www\.','') as host) h
   where l.workspace_id=target and l.id=lead and l.expires_at>now()
     and p.status is distinct from 'suppressed' and p.merged_into is null
     and not exists(select from public.exclusions e where e.workspace_id=target and
       ((e.kind='company' and lower(e.value)=lower(l.name)) or
        (e.kind='domain' and (h.host=lower(e.value) or right(h.host,length(e.value)+1)='.'||lower(e.value)))))
 )
$$;

do $$
declare relation text;
begin
  foreach relation in array array['score_configs','score_requests','score_snapshots','score_recommendations','qualification_decisions'] loop
    execute format('alter table public.%I enable row level security',relation);
    execute format('revoke all on public.%I from public,anon,authenticated,service_role',relation);
    execute format('grant select on public.%I to authenticated',relation);
  end loop;
end $$;
create policy config_read on public.score_configs for select to authenticated using(private.workspace_role(workspace_id) is not null);
create policy request_read on public.score_requests for select to authenticated using(private.workspace_role(workspace_id) is not null);
create function private.score_visible(target uuid, lead uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select private.workspace_role(target) is not null and private.scoring_eligible(target,lead)
$$;

create policy score_read on public.score_snapshots for select to authenticated using(valid_until>now()
  and private.score_visible(workspace_id,lead_id));
create policy recommendation_read on public.score_recommendations for select to authenticated using(exists(
  select from public.score_snapshots s where (s.workspace_id,s.lead_id,s.job_id)=(score_recommendations.workspace_id,score_recommendations.lead_id,score_recommendations.job_id)
));
create policy decision_read on public.qualification_decisions for select to authenticated using(private.workspace_role(workspace_id) is not null);

create function public.save_score_config(target uuid, expected_version integer, template text, amounts integer[], qualification_threshold integer, confidence_floor integer)
returns integer language plpgsql security definer set search_path='' as $$
declare current_version integer;
begin
  perform private.authorize(target,array['owner','admin']);
  perform 1 from public.workspaces where id=target for update;
  perform private.authorize(target,array['owner','admin']);
  select coalesce(max(version),0) into current_version from public.score_configs where workspace_id=target;
  if current_version is distinct from expected_version then raise exception 'Configuration changed'; end if;
  insert into public.score_configs(workspace_id,version,preset,weights,threshold,minimum_confidence)
   values(target,current_version+1,template,
     case template when 'software' then array[25,20,35,10,10] when 'marketing' then array[20,15,35,20,10] else amounts end,
     qualification_threshold,confidence_floor);
  perform private.record_event(target,'scoring.config',jsonb_build_object('version',current_version+1));
  return current_version+1;
end $$;

create function public.queue_lead_score(target uuid, lead uuid, request_id uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid; score_job uuid; config integer;
begin
  perform private.authorize(target,array['owner','admin','member']);
  perform 1 from public.workspaces where id=target for update;
  actor:=private.authorize(target,array['owner','admin','member']);
  if not private.scoring_eligible(target,lead) then raise exception 'Lead is ineligible'; end if;
  select r.job_id into score_job from public.score_requests r join public.jobs j on (j.workspace_id,j.id)=(r.workspace_id,r.job_id)
    where r.workspace_id=target and r.lead_id=lead and (j.request_key=request_id or j.state in ('queued','running'))
    order by j.created_at desc limit 1;
  if found then return score_job; end if;
  insert into public.score_configs(workspace_id,version,preset,weights,threshold,minimum_confidence)
   select target,1,'software',array[25,20,35,10,10],70,50
   where not exists(select from public.score_configs where workspace_id=target);
  select max(version) into config from public.score_configs where workspace_id=target;
  score_job:=private.enqueue_job(target,request_id,'lead_score','internal_scoring',0,0);
  if not exists(select from public.jobs j where j.workspace_id=target and j.id=score_job and j.kind='lead_score')
     or exists(select from public.score_requests r where r.workspace_id=target and r.job_id=score_job)
  then raise exception 'Request ID already used'; end if;
  insert into public.score_requests values(target,score_job,lead,config,actor);
  return score_job;
end $$;

create function public.qualify_lead(target uuid, lead uuid, outcome text, note text, outreach_reviewed boolean)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid; snapshot uuid;
begin
  perform private.authorize(target,array['owner','admin','member']);
  perform 1 from public.workspaces where id=target for update;
  actor:=private.authorize(target,array['owner','admin','member']);
  if not private.scoring_eligible(target,lead) then raise exception 'Lead is ineligible'; end if;
  select job_id into snapshot from public.score_snapshots where workspace_id=target and lead_id=lead and valid_until>now()
    order by created_at desc,job_id desc limit 1;
  insert into public.qualification_decisions(workspace_id,lead_id,actor_id,decision,reason,reviewed_for_outreach,score_job_id)
    values(target,lead,actor,outcome,btrim(note),outreach_reviewed,snapshot);
end $$;

-- First-party observations only. Do not infer use rights from store/display permissions.
create function private.score_calculation(target uuid, lead uuid, config integer, job uuid)
returns void language plpgsql security definer set search_path='' as $$
declare
  source public.leads;
  settings public.score_configs;
  technical record;
  scores integer[];
  model_score integer;
  coverage integer;
  observed_weight integer;
  weighted_points integer;
  industry_fit integer;
  geography_fit integer;
  opportunity integer;
  contactability integer;
  freshness integer;
  derived_csv boolean;
  has_markets boolean;
  service_evidence jsonb;
  recommendations jsonb;
  source_time timestamptz;
  expiry timestamptz;
begin
  if not private.scoring_eligible(target,lead) then return; end if;
  select * into strict source from public.leads where workspace_id=target and id=lead;
  select * into strict settings from public.score_configs where workspace_id=target and version=config;
  derived_csv:=source.origin='customer_csv' and coalesce(source.provenance->'allowedUses' ? 'derive',false);
  select exists(select from public.target_markets where workspace_id=target) into has_markets;
  if derived_csv and has_markets then
    if source.industry is not null and exists(select from public.target_markets m where m.workspace_id=target and jsonb_array_length(coalesce(m.criteria->'industries','[]'))>0) then
      industry_fit:=case when exists(
        select from public.target_markets m cross join lateral jsonb_array_elements_text(coalesce(m.criteria->'industries','[]')) i(value)
        where m.workspace_id=target and lower(i.value)=lower(source.industry)
      ) then 100 else 0 end;
    end if;
    if source.country is not null then
      select max(case
        when m.criteria->>'country'<>source.country then 0
        when nullif(m.criteria->>'city','') is null and nullif(m.criteria->>'region','') is null then 100
        when lower(m.criteria->>'city')=lower(source.city) and nullif(m.criteria->>'region','') is null then 100
        else 50 end)
      into geography_fit from public.target_markets m where m.workspace_id=target;
    end if;
  end if;
  select a.id,e.observed_at,e.expires_at,e.facts into technical
  from public.website_audits a join public.website_audit_evidence e on (e.workspace_id,e.audit_id)=(a.workspace_id,a.id)
  left join public.lead_website_corrections c on (c.workspace_id,c.lead_id)=(a.workspace_id,a.lead_id)
  where a.workspace_id=target and a.lead_id=lead and a.state in ('completed','partial')
    and a.target_url=coalesce(c.website,source.website) and e.step='technical' and e.expires_at>now()
    and e.observed_at>=now()-interval '60 days' and e.state in ('observed','partial')
  order by e.observed_at desc,a.id desc limit 1;
  if technical.id is not null then
    contactability:=case when technical.facts->'contactLinkObserved'='true'::jsonb then 100 end;
    with observed as (
      select f.*,case f.severity when 'high' then 70 when 'medium' then 45 when 'low' then 25 else 0 end as points
      from public.website_audit_findings f
      where f.workspace_id=target and f.audit_id=technical.id and f.step='technical' and f.confidence='observed'
    ), matching as (
      select distinct on (f.service) f.service as category,s.name as offering,f.code,f.points
      from observed f join public.service_offerings s on s.workspace_id=target and (
        lower(s.name)=lower(f.service) or
        (f.service='SEO' and s.name ~* '\m(seo|search engine optimi[sz]ation)\M') or
        (f.service='Web development' and s.name ~* '\m(web(site)? (development|design)|frontend development)\M') or
        (f.service='Accessibility' and s.name ~* '\maccessibility\M') or
        (f.service='Conversion' and s.name ~* '\m(conversion|cro)\M'))
      where f.points>0
      order by f.service,f.points desc,f.code,s.name
    )
    select case when count(*)>0 then least(100,sum(m.points))::integer end,coalesce(jsonb_agg(jsonb_build_object('audit',technical.id,'finding',m.code,
      'service',m.offering,'observedAt',technical.observed_at,'caseStudy',(
        select left(c.line,250)
        from public.business_profiles b cross join lateral regexp_split_to_table(b.details->>'caseStudies',E'\r?\n') as c(line)
        where b.workspace_id=target and lower(btrim(split_part(c.line,':',1)))=lower(m.offering)
          and position(':' in c.line)>0 and length(btrim(split_part(c.line,':',2)))>0
        limit 1
      )) order by m.category),'[]')
    into opportunity,service_evidence from matching m;
    if opportunity is null and technical.facts->'htmlComplete'='true'::jsonb and exists(select from public.service_offerings where workspace_id=target)
      then opportunity:=0; end if;
  end if;
  source_time:=greatest(case when derived_csv then source.observed_at end,technical.observed_at);
  if source_time>=now()-interval '60 days' then
    freshness:=case when source_time>=now()-interval '30 days' then 100 else 50 end;
  end if;
  scores:=array[industry_fit,geography_fit,opportunity,contactability,freshness];
  select coalesce(sum(w.weight),0),coalesce(sum(s.value*w.weight),0) into observed_weight,weighted_points
    from unnest(scores) with ordinality s(value,n) join unnest(settings.weights) with ordinality w(weight,n) using(n)
    where s.value is not null;
  model_score:=round(weighted_points::numeric/nullif(observed_weight,0));
  coverage:=observed_weight;
  expiry:=least(source.expires_at,technical.expires_at,now()+interval '30 days');
  recommendations:=jsonb_build_object('action',case
    when coalesce(jsonb_array_length(service_evidence),0)>0 then 'Review the cited audit finding and decide whether the listed service fits.'
    when technical.id is null then 'Collect an authorized website audit or confirm the website.'
    else 'Review targeting and confirm business fit before prioritizing.' end,
    'matches',coalesce(service_evidence,'[]'));
  insert into public.score_snapshots(workspace_id,lead_id,job_id,config_version,score,confidence,components,evidence,suggested_qualification,valid_until)
  values(target,lead,job,config,model_score,coverage,to_jsonb(scores),jsonb_build_object('modelVersion',1,'csvObservedAt',case when derived_csv then source.observed_at end,
    'audit',technical.id,'auditObservedAt',technical.observed_at,'latestObservation',source_time),
    case when coverage<settings.minimum_confidence or model_score is null then 'review'
         when model_score>=settings.threshold then 'qualified' else 'low_priority' end,expiry);
  insert into public.score_recommendations values(target,lead,job,recommendations);
end $$;

create function public.complete_lead_score(target uuid, job uuid, token uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare request public.score_requests;
begin
  perform 1 from public.workspaces where id=target for update;
  if not exists(select from private.job_outbox where workspace_id=target and job_id=job and lease_token=token and lease_until>now()) then return false; end if;
  select * into request from public.score_requests r where r.workspace_id=target and r.job_id=job;
  if found then
    if coalesce((select role in ('owner','admin','member') from public.memberships where workspace_id=target and user_id=request.actor_id),false)
      and private.scoring_eligible(target,request.lead_id) then
      perform private.score_calculation(target,request.lead_id,request.config_version,job);
      return public.finish_job(target,job,token,'success');
    end if;
    return public.finish_job(target,job,token,'unsupported');
  end if;
  if exists(select from public.jobs j where j.workspace_id=target and j.id=job and j.kind='lead_score') then
    return public.finish_job(target,job,token,'unsupported');
  end if;
  return false;
end $$;

create function public.set_score_data_permission(target uuid, lead uuid, permitted boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform private.authorize(target,array['owner','admin']);
  perform 1 from public.workspaces where id=target for update;
  perform private.authorize(target,array['owner','admin']);
  if permitted is null then raise exception 'Permission confirmation is required'; end if;
  update public.leads
  set provenance=jsonb_set(provenance,'{allowedUses}',
    case when permitted then '["display","store","export","derive"]'::jsonb else '["display","store","export"]'::jsonb end)
  where workspace_id=target and id=lead and origin='customer_csv' and provenance->>'policyVersion'='customer-csv-v1';
  if not found then raise exception 'Workspace import unavailable'; end if;
  if not permitted then
    delete from public.score_snapshots s where s.workspace_id=target and s.lead_id=lead
      and s.evidence->>'csvObservedAt' is not null;
  end if;
  perform private.record_event(target,'scoring.data_permission',jsonb_build_object('lead',lead,'permitted',permitted));
end $$;

-- Current, eligible leads are the denominator for every scoring dashboard segment except Discovery.
create function private.score_overview(target uuid, selected_leads uuid[] default null)
returns table(id uuid,name text,score integer,confidence integer,config_version integer,qualification text,
  reviewed boolean,contactable boolean,audited boolean,discovered boolean,owner_id uuid,confidence_floor integer)
language sql stable security definer set search_path='' as $$
  select l.id,l.name,s.score,s.confidence,s.config_version,coalesce(d.decision,'unreviewed'),
    coalesce(d.reviewed_for_outreach,false),exists(
      select from public.contacts c join public.contact_evidence e on (e.workspace_id,e.lead_id,e.contact_id)=(c.workspace_id,c.lead_id,c.id)
      where c.workspace_id=target and c.lead_id=l.id and c.expires_at>now() and e.expires_at>now()
    ),exists(
      select from public.website_audits a join public.website_audit_evidence e on (e.workspace_id,e.audit_id)=(a.workspace_id,a.id)
      left join public.lead_website_corrections c on (c.workspace_id,c.lead_id)=(a.workspace_id,a.lead_id)
      where a.workspace_id=target and a.lead_id=l.id and a.target_url=coalesce(c.website,l.website) and a.state in ('completed','partial')
        and e.step='technical' and e.expires_at>now() and e.state in ('observed','partial')
    ),l.origin='wikidata',p.owner_id,cfg.minimum_confidence
  from public.leads l
  left join public.lead_pipeline p on (p.workspace_id,p.lead_id)=(l.workspace_id,l.id)
  left join lateral (
    select x.score,x.confidence,x.config_version,x.valid_until from public.score_snapshots x
    where x.workspace_id=target and x.lead_id=l.id
    order by x.created_at desc,x.job_id desc limit 1
  ) s on s.valid_until>now()
  left join public.score_configs cfg on (cfg.workspace_id,cfg.version)=(target,s.config_version)
  left join lateral (
    select x.decision,x.reviewed_for_outreach from public.qualification_decisions x
    where x.workspace_id=target and x.lead_id=l.id order by x.created_at desc,x.id desc limit 1
  ) d on true
  where l.workspace_id=target and (selected_leads is null or l.id=any(selected_leads)) and private.scoring_eligible(target,l.id)
$$;

create function public.scoring_dashboard(target uuid, filter text default 'priority', page_number integer default 1)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=private.authorize(target,array['owner','admin','member','viewer']); counts jsonb; rows jsonb; tasks jsonb; total bigint;
begin
  with current_leads as materialized (select * from private.score_overview(target)),
  filtered as (
    select o.* from current_leads o where case coalesce(filter,'priority')
      when 'priority' then o.score is not null and o.confidence>=o.confidence_floor and o.qualification<>'disqualified'
      when 'ready' then o.qualification='qualified' and o.reviewed and o.contactable
      when 'audited' then o.audited
      when 'contactable' then o.contactable
      when 'discovered' then o.discovered
      when 'mine' then o.owner_id=actor
      when 'all' then true
      else o.qualification=filter end
  ), page as (
    select * from filtered order by score desc nulls last,confidence desc nulls last,name,id
    limit 20 offset (greatest(1,least(coalesce(page_number,1),1000))-1)*20
  )
  select (select jsonb_build_object('eligible',count(*),'discovered',count(*) filter(where discovered),
    'qualified',count(*) filter(where qualification='qualified'),'audited',count(*) filter(where audited),
    'contactable',count(*) filter(where contactable),'ready',count(*) filter(where qualification='qualified' and reviewed and contactable))
    from current_leads),
    (select coalesce(jsonb_agg(to_jsonb(p) order by p.score desc nulls last,p.confidence desc nulls last,p.name,p.id),'[]') from page p),
    (select count(*) from filtered)
    into counts,rows,total;
  select coalesce(jsonb_agg(to_jsonb(q) order by q.created_at,q.id),'[]') into tasks
  from (
    select i.id,i.lead_id,l.name,i.body,i.created_at
    from public.lead_items i join public.lead_pipeline p on (p.workspace_id,p.lead_id)=(i.workspace_id,i.lead_id)
    join public.leads l on (l.workspace_id,l.id)=(i.workspace_id,i.lead_id)
    where i.workspace_id=target and p.owner_id=actor and i.kind='task' and not i.done
      and private.scoring_eligible(target,i.lead_id)
    order by i.created_at,i.id limit 20
  ) q;
  return jsonb_build_object('counts',counts,'rows',rows,'tasks',tasks,'total',total);
end $$;

create function public.lead_score_detail(target uuid, lead uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare history jsonb; decisions jsonb; pending jsonb;
begin
  perform private.authorize(target,array['owner','admin','member','viewer']);
  if not private.scoring_eligible(target,lead) then return jsonb_build_object('eligible',false); end if;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.job_id desc),'[]') into history
  from (
    select s.*,c.weights,c.threshold,c.minimum_confidence,r.recommendations
    from public.score_snapshots s join public.score_configs c on (c.workspace_id,c.version)=(s.workspace_id,s.config_version)
    join public.score_recommendations r on (r.workspace_id,r.lead_id,r.job_id)=(s.workspace_id,s.lead_id,s.job_id)
    where s.workspace_id=target and s.lead_id=lead and s.valid_until>now()
    order by s.created_at desc,s.job_id desc limit 10
  ) x;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id desc),'[]') into decisions
  from (select d.* from public.qualification_decisions d where d.workspace_id=target and d.lead_id=lead order by d.created_at desc,d.id desc limit 10) x;
  select jsonb_build_object('id',j.id,'state',j.state) into pending
  from public.score_requests r join public.jobs j on (j.workspace_id,j.id)=(r.workspace_id,r.job_id)
  where r.workspace_id=target and r.lead_id=lead order by j.created_at desc,j.id desc limit 1;
  return jsonb_build_object('eligible',true,'history',history,'decisions',decisions,'job',pending,
    'activeVersion',(select max(version) from public.score_configs where workspace_id=target));
end $$;

revoke all on function private.scoring_eligible(uuid,uuid),private.score_calculation(uuid,uuid,integer,uuid),
  private.score_overview(uuid,uuid[]),public.save_score_config(uuid,integer,text,integer[],integer,integer),
  public.queue_lead_score(uuid,uuid,uuid),public.qualify_lead(uuid,uuid,text,text,boolean),public.complete_lead_score(uuid,uuid,uuid),
  public.set_score_data_permission(uuid,uuid,boolean),public.scoring_dashboard(uuid,text,integer),public.lead_score_detail(uuid,uuid)
  from public,anon,authenticated,service_role;
revoke all on function private.score_visible(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function private.score_visible(uuid,uuid) to authenticated;
grant execute on function public.save_score_config(uuid,integer,text,integer[],integer,integer),public.queue_lead_score(uuid,uuid,uuid),
  public.qualify_lead(uuid,uuid,text,text,boolean),public.set_score_data_permission(uuid,uuid,boolean),
  public.scoring_dashboard(uuid,text,integer),public.lead_score_detail(uuid,uuid) to authenticated;
grant execute on function public.complete_lead_score(uuid,uuid,uuid) to service_role;
create function private.claim_supported_job(scoring_enabled boolean, only_workspace uuid default null, only_job uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare candidate private.job_outbox; claimed public.jobs; token uuid; tenant uuid;
begin
  select w.id into tenant from public.workspaces w
    where (only_workspace is null or w.id=only_workspace) and exists (
      select from private.job_outbox o join public.jobs j on (j.workspace_id,j.id)=(o.workspace_id,o.job_id)
      where o.workspace_id=w.id and o.available_at<=now() and (o.lease_until is null or o.lease_until<=now())
        and (scoring_enabled or j.kind<>'lead_score')
        and (only_job is null or j.id=only_job)
        and not exists (select from public.jobs peer where peer.workspace_id=j.workspace_id
          and peer.provider=j.provider and peer.state='running' and peer.id<>j.id)
    )
    order by (select min(o.available_at) from private.job_outbox o where o.workspace_id=w.id),w.id
    limit 1 for update of w skip locked;
  if not found then return null; end if;
  select o.* into candidate from private.job_outbox o join public.jobs j on (j.workspace_id,j.id)=(o.workspace_id,o.job_id)
    where o.workspace_id=tenant and o.available_at<=now() and (o.lease_until is null or o.lease_until<=now())
      and (scoring_enabled or j.kind<>'lead_score')
        and (only_job is null or j.id=only_job)
        and not exists (select from public.jobs peer where peer.workspace_id=j.workspace_id
        and peer.provider=j.provider and peer.state='running' and peer.id<>j.id)
    order by o.available_at,o.job_id limit 1;
  if not found then return null; end if;

  update public.job_attempts set status='lease_expired',finished_at=now()
    where workspace_id=tenant and job_id=candidate.job_id and status='running';
  if exists(select from public.jobs where workspace_id=tenant and id=candidate.job_id and attempts>=5) then
    update public.jobs set state='dead',error_category='lease_expired',updated_at=now(),finished_at=now()
      where workspace_id=tenant and id=candidate.job_id;
    delete from private.job_outbox where workspace_id=tenant and job_id=candidate.job_id;
    perform private.settle_job(tenant,candidate.job_id);
    return jsonb_build_object('recovered',true);
  end if;
  token:=gen_random_uuid();
  update private.job_outbox set lease_token=token,lease_until=now()+interval '60 seconds'
    where workspace_id=tenant and job_id=candidate.job_id;
  update public.jobs set state='running',attempts=attempts+1,updated_at=now()
    where workspace_id=tenant and id=candidate.job_id returning * into claimed;
  insert into public.job_attempts(workspace_id,job_id,number,status) values(tenant,claimed.id,claimed.attempts,'running');
  return jsonb_build_object('workspace',tenant,'id',claimed.id,'token',token,'kind',claimed.kind,
    'checkpoint',claimed.checkpoint,'progress',candidate.checkpoint_data,'attempt',claimed.attempts);
end $$;


-- Old Preview workers continue handling their original job types.
create or replace function public.claim_job() returns jsonb
language sql security definer set search_path='' as $$
  select private.claim_supported_job(false)
$$;
create function public.claim_job_with_scoring() returns jsonb
language sql security definer set search_path='' as $$
  select private.claim_supported_job(true)
$$;

-- A member can run a specific pending score when their Preview has no scheduler.
create function public.run_queued_lead_score(target uuid, lead uuid, job uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare claimed jsonb;
begin
  perform private.authorize(target,array['owner','admin','member']);
  if not private.scoring_eligible(target,lead) or not exists(
    select from public.score_requests r where r.workspace_id=target and r.lead_id=lead and r.job_id=job
  ) then return false; end if;
  claimed:=private.claim_supported_job(true,target,job);
  if claimed->>'token' is null then return false; end if;
  perform private.authorize(target,array['owner','admin','member']);
  return public.complete_lead_score(target,job,(claimed->>'token')::uuid);
end $$;
revoke all on function private.claim_supported_job(boolean,uuid,uuid), public.claim_job_with_scoring(),
  public.run_queued_lead_score(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.claim_job_with_scoring() to service_role;
grant execute on function public.run_queued_lead_score(uuid,uuid,uuid) to authenticated;

create function public.lead_rank_summary(target uuid, leads uuid[]) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
  perform private.authorize(target,array['owner','admin','member','viewer']);
  if leads is null or cardinality(leads)>20 then raise exception 'Select up to 20 leads'; end if;
  select coalesce(jsonb_object_agg(s.id,jsonb_build_object('score',s.score,'confidence',s.confidence,
    'qualification',s.qualification)),'{}') into result
  from private.score_overview(target,leads) s;
  return result;
end $$;
revoke all on function public.lead_rank_summary(uuid,uuid[]) from public,anon,authenticated,service_role;
grant execute on function public.lead_rank_summary(uuid,uuid[]) to authenticated;
