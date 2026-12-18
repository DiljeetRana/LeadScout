create table public.discovery_runs (
  workspace_id uuid not null,
  id uuid not null,
  search_id uuid not null,
  search_version integer not null,
  search_name text not null,
  criteria jsonb not null,
  result_limit integer not null check (result_limit between 1 and 30),
  result_count integer not null default 0,
  created_at timestamptz not null default now(),
  primary key (workspace_id,id),
  foreign key (workspace_id,id) references public.jobs on delete cascade,
  foreign key (workspace_id,search_id,search_version) references public.search_versions(workspace_id,search_id,version)
);
create index discovery_runs_recent on public.discovery_runs(workspace_id,created_at desc);

create table public.leads (
  workspace_id uuid not null references public.workspaces on delete cascade,
  id uuid not null default gen_random_uuid(),
  provider_id text not null check (provider_id ~ '^Q[1-9][0-9]*$'),
  name text,
  domain text,
  industry text,
  country text,
  city text,
  website text,
  details jsonb,
  provenance jsonb,
  observed_at timestamptz,
  expires_at timestamptz,
  saved boolean not null default false,
  primary key (workspace_id,id),
  unique (workspace_id,provider_id)
);
create index leads_explorer on public.leads(workspace_id,name,id);
create index leads_coverage on public.leads(workspace_id,country,city,industry);
create index leads_domain_location on public.leads(workspace_id,domain,country,city) where domain is not null;
create index leads_expiry on public.leads(expires_at) where expires_at is not null;
create table public.discovery_results (
  workspace_id uuid not null,
  run_id uuid not null,
  lead_id uuid not null,
  primary key (workspace_id,run_id,lead_id),
  foreign key (workspace_id,run_id) references public.discovery_runs on delete cascade,
  foreign key (workspace_id,lead_id) references public.leads on delete cascade
);
create table public.duplicate_reviews (
  workspace_id uuid not null,
  lead_id uuid not null,
  other_id uuid not null,
  resolved boolean not null default false,
  check (lead_id < other_id),
  primary key (workspace_id,lead_id,other_id),
  foreign key (workspace_id,lead_id) references public.leads on delete cascade,
  foreign key (workspace_id,other_id) references public.leads on delete cascade
);
create table public.lead_website_corrections (
  workspace_id uuid not null,
  lead_id uuid not null,
  website text not null,
  evidence_url text not null,
  actor_id uuid not null references auth.users(id),
  observed_at timestamptz not null default now(),
  primary key (workspace_id,lead_id),
  foreign key (workspace_id,lead_id) references public.leads on delete cascade
);

do $$
declare relation text;
begin
  foreach relation in array array['discovery_runs','leads','discovery_results','duplicate_reviews','lead_website_corrections'] loop
    execute format('alter table public.%I enable row level security',relation);
    execute format('revoke all on public.%I from public,anon,authenticated,service_role',relation);
    execute format('grant select on public.%I to authenticated',relation);
    execute format('create policy discovery_read on public.%I for select to authenticated using(private.workspace_role(workspace_id) is not null%s)',relation,
      case when relation='leads' then ' and expires_at>now()' else '' end);
  end loop;
end $$;

create function public.manage_discovery(target uuid, operation text, item uuid, request_id uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare new_job uuid; search public.saved_searches; existing public.discovery_runs; snapshot jsonb; max_results integer;
begin
  perform private.authorize(target,array['owner','admin']);
  perform 1 from public.workspaces where id=target for update;
  perform private.authorize(target,array['owner','admin']);
  if operation='cancel' then
    update public.jobs set state='cancelled',updated_at=now(),finished_at=now()
      where workspace_id=target and id=item and kind='discovery' and state in ('queued','running')
      returning id into new_job;
    if not found then raise exception 'Unavailable'; end if;
    delete from private.job_outbox where workspace_id=target and job_id=item;
    update public.job_attempts set status='cancelled',finished_at=now() where workspace_id=target and job_id=item and status='running';
    perform private.settle_job(target,item);
    perform private.record_event(target,'discovery.cancel',jsonb_build_object('job_id',item));
    return item;
  end if;
  if operation='start' then
    select * into search from public.saved_searches where workspace_id=target and id=item and not archived;
    if not found then raise exception 'Search unavailable'; end if;
    select criteria into snapshot from public.search_versions where workspace_id=target and search_id=search.id and version=search.version;
  elsif operation='retry' then
    select r.* into existing from public.discovery_runs r join public.jobs j on (j.workspace_id,j.id)=(r.workspace_id,r.id)
      where r.workspace_id=target and r.id=item and j.state in ('dead','cancelled');
    if not found then raise exception 'Run unavailable'; end if;
    search.id:=existing.search_id;
    search.version:=existing.search_version;
    search.name:=existing.search_name;
    snapshot:=existing.criteria;
  else raise exception 'Unknown discovery operation';
  end if;
  if coalesce(nullif(trim(snapshot->>'query'),''),nullif(trim(snapshot#>>'{market,include,0}'),''),nullif(trim(snapshot#>>'{market,industries,0}'),'')) is null
    then raise exception 'A search term is required'; end if;
  max_results:=least(30,(snapshot#>>'{market,limit}')::integer);
  new_job:=private.enqueue_job(target,request_id,'discovery','wikidata',0,0);
  if not exists(select from public.jobs where workspace_id=target and id=new_job and kind='discovery') then raise exception 'Request unavailable'; end if;
  insert into public.discovery_runs(workspace_id,id,search_id,search_version,search_name,criteria,result_limit)
    values(target,new_job,search.id,search.version,search.name,snapshot,max_results) on conflict(workspace_id,id) do nothing;
  if found then perform private.record_event(target,'discovery.'||operation,jsonb_build_object('job_id',new_job)); end if;
  return new_job;
end $$;

create function public.discovery_context(target uuid, job uuid, token uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('criteria',r.criteria,'remaining',r.result_limit-r.result_count)
  from public.discovery_runs r join private.job_outbox o on (r.workspace_id,r.id)=(o.workspace_id,o.job_id)
  where r.workspace_id=target and r.id=job and o.lease_token=token and o.lease_until>now()
$$;

-- Use a fixed provider policy here so a stale or misconfigured worker cannot expand rights.
create function public.commit_discovery_page(target uuid, job uuid, token uuid, results jsonb, next_cursor integer default null)
returns boolean language plpgsql security definer set search_path='' as $$
declare run public.discovery_runs; row_data jsonb; field_evidence jsonb; lead uuid; added integer:=0; page integer;
begin
  perform 1 from public.workspaces where id=target for update;
  if not exists(select from private.job_outbox where workspace_id=target and job_id=job and lease_token=token and lease_until>now()) then return false; end if;
  select * into run from public.discovery_runs where workspace_id=target and id=job;
  if not found then return false; end if;
  select checkpoint into page from public.jobs where workspace_id=target and id=job;
  if jsonb_typeof(results) is distinct from 'array' or jsonb_array_length(results)>10 or octet_length(results::text)>30000 then raise exception 'Invalid discovery page'; end if;
  for row_data in select value from jsonb_array_elements(results) loop
    exit when run.result_count+added>=run.result_limit;
    if coalesce(row_data->>'sourceId','') !~ '^Q[1-9][0-9]*$' or coalesce(trim(row_data->>'name'),'')=''
      or row_data->>'country' is distinct from run.criteria#>>'{market,country}'
    then raise exception 'Invalid discovery result'; end if;
    select jsonb_object_agg(key,jsonb_build_object('property',value,'allowedUses',jsonb_build_array('display','store')))
      into field_evidence from jsonb_each_text('{"name":"label","website":"P856","country":"P17/P297","city":"P159","category":"P452","region":"P131","address":"P6375","phone":"P1329"}')
      where row_data->>key is not null;
    insert into public.leads(workspace_id,provider_id,name,domain,industry,country,city,website,details,provenance,observed_at,expires_at)
      values(target,row_data->>'sourceId',row_data->>'name',row_data->>'domain',row_data->>'category',row_data->>'country',row_data->>'city',
        row_data->>'website',jsonb_build_object('region',row_data->>'region','address',row_data->>'address','phone',row_data->>'phone'),
        jsonb_build_object('source','https://www.wikidata.org/wiki/'||(row_data->>'sourceId'),'attribution','Wikidata (CC0 structured data)',
          'policyVersion','wikidata-cc0-v1','fields',field_evidence),now(),now()+interval '365 days')
      on conflict(workspace_id,provider_id) do update set
        name=excluded.name,domain=excluded.domain,industry=excluded.industry,country=excluded.country,city=excluded.city,
        website=excluded.website,details=excluded.details,provenance=excluded.provenance,observed_at=excluded.observed_at,expires_at=excluded.expires_at
      returning id into lead;
    insert into public.discovery_results values(target,job,lead) on conflict do nothing;
    if found then added:=added+1; end if;
    insert into public.duplicate_reviews(workspace_id,lead_id,other_id)
      select target,least(l.id,lead),greatest(l.id,lead) from public.leads l
      where l.workspace_id=target and l.id<>lead and l.domain=row_data->>'domain'
        and l.country=row_data->>'country' and l.city=row_data->>'city' and l.expires_at>now()
      order by l.id limit 10 on conflict do nothing;
  end loop;
  update public.discovery_runs set result_count=result_count+added where workspace_id=target and id=job;
  if not public.finish_job(target,job,token,
    case when next_cursor is not null and page<3 and run.result_count+added<run.result_limit then 'checkpoint' else 'success' end,
    0,jsonb_build_object('cursor',next_cursor))
  then raise exception 'Lease lost'; end if;
  return true;
end $$;

create function public.purge_expired_discovery() returns integer
language plpgsql security definer set search_path='' as $$
declare changed integer;
begin
  with stale as (
    select workspace_id,id from public.leads where expires_at<=now() order by expires_at limit 100 for update skip locked
  )
  update public.leads l set name=null,domain=null,industry=null,country=null,city=null,website=null,
    details=null,provenance=null,observed_at=null,expires_at=null
  from stale s where (l.workspace_id,l.id)=(s.workspace_id,s.id);
  get diagnostics changed=row_count;
  return changed;
end $$;

create function public.manage_lead(target uuid, lead uuid, operation text, website_url text default null, evidence text default null, duplicate uuid default null)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid;
begin
  actor:=private.authorize(target,array['owner','admin','member']);
  perform 1 from public.workspaces where id=target for update;
  actor:=private.authorize(target,array['owner','admin','member']);
  if not exists(select from public.leads where workspace_id=target and id=lead and expires_at>now()) then raise exception 'Lead unavailable'; end if;
  if operation in ('save','unsave') then
    update public.leads set saved=(operation='save') where workspace_id=target and id=lead;
  elsif operation='keep_separate' then
    update public.duplicate_reviews set resolved=true where workspace_id=target and lead_id=least(lead,duplicate) and other_id=greatest(lead,duplicate);
    if not found then raise exception 'Review unavailable'; end if;
  elsif operation='correct_website' then
    if website_url is null or evidence is null or length(website_url)>500 or length(evidence)>500
      or website_url !~ '^https?://[^[:space:]@/]+[^[:space:]]*$' or evidence !~ '^https?://[^[:space:]@/]+[^[:space:]]*$'
      then raise exception 'Invalid website evidence'; end if;
    insert into public.lead_website_corrections(workspace_id,lead_id,website,evidence_url,actor_id)
      values(target,lead,website_url,evidence,actor)
      on conflict(workspace_id,lead_id) do update set website=excluded.website,evidence_url=excluded.evidence_url,actor_id=excluded.actor_id,observed_at=now();
  else raise exception 'Unknown lead operation'; end if;
  perform private.record_event(target,'lead.'||operation,jsonb_build_object('lead_id',lead));
end $$;

revoke all on function public.manage_discovery(uuid,text,uuid,uuid),public.manage_lead(uuid,uuid,text,text,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.manage_discovery(uuid,text,uuid,uuid),public.manage_lead(uuid,uuid,text,text,text,uuid) to authenticated;
revoke all on function public.discovery_context(uuid,uuid,uuid),public.commit_discovery_page(uuid,uuid,uuid,jsonb,integer),public.purge_expired_discovery() from public,anon,authenticated,service_role;
grant execute on function public.discovery_context(uuid,uuid,uuid),public.commit_discovery_page(uuid,uuid,uuid,jsonb,integer),public.purge_expired_discovery() to service_role;
