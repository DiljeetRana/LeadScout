create table public.jobs (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  request_key uuid not null,
  kind text not null,
  provider text not null,
  state text not null default 'queued' check (state in ('queued','running','succeeded','cancelled','dead')),
  checkpoint integer not null default 0,
  attempts integer not null default 0,
  error_category text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz,
  primary key(workspace_id,id),
  unique(workspace_id,request_key)
);
create index jobs_recent on public.jobs(workspace_id,created_at desc);
create unique index jobs_workspace_provider_running on public.jobs(workspace_id,provider) where state='running';
create table public.job_attempts (
  workspace_id uuid not null,
  job_id uuid not null,
  number integer not null,
  status text not null check(status in ('running','checkpoint','succeeded','cancelled','lease_expired','retry','dead')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  primary key(workspace_id,job_id,number),
  foreign key(workspace_id,job_id) references public.jobs on delete cascade
);
create table private.job_outbox (
  workspace_id uuid not null,
  job_id uuid not null,
  available_at timestamptz not null default now(),
  checkpoint_data jsonb,
  lease_token uuid,
  lease_until timestamptz,
  primary key(workspace_id,job_id),
  foreign key(workspace_id,job_id) references public.jobs on delete cascade
);
create index job_outbox_ready on private.job_outbox(available_at);
alter table private.job_outbox enable row level security;
revoke all on private.job_outbox from public,anon,authenticated,service_role;

create table public.job_schedules (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  interval_minutes integer not null check(interval_minutes in (15,60,1440)),
  enabled boolean not null,
  next_run_at timestamptz not null
);
create index job_schedules_due on public.job_schedules(next_run_at) where enabled;
create table public.job_budgets (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  cost_limit integer not null check(cost_limit>=0),
  credit_limit integer not null check(credit_limit>=0),
  run_cost_limit integer not null check(run_cost_limit>=0),
  run_credit_limit integer not null check(run_credit_limit>=0)
);
create table public.usage_reservations (
  workspace_id uuid not null,
  job_id uuid not null,
  cost_micros integer not null check(cost_micros>=0),
  credits integer not null check(credits>=0),
  settled_at timestamptz,
  primary key(workspace_id,job_id),
  foreign key(workspace_id,job_id) references public.jobs on delete cascade
);
create table public.usage_ledger (
  workspace_id uuid not null,
  job_id uuid not null,
  event_key text not null,
  cost_micros integer not null check(cost_micros>=0),
  credits integer not null check(credits>=0),
  created_at timestamptz not null default now(),
  primary key(workspace_id,job_id,event_key),
  foreign key(workspace_id,job_id) references public.jobs on delete cascade
);
do $$
declare relation text;
begin
  foreach relation in array array['jobs','job_attempts','job_schedules','job_budgets','usage_reservations','usage_ledger'] loop
    execute format('alter table public.%I enable row level security',relation);
    execute format('revoke all on public.%I from public,anon,authenticated,service_role',relation);
    execute format('grant select on public.%I to authenticated',relation);
    execute format('create policy job_workspace_read on public.%I for select to authenticated using(private.workspace_role(workspace_id) is not null)',relation);
  end loop;
end $$;

-- All reservations and settlements serialize on the workspace row.
create function private.enqueue_job(target uuid, request_id uuid, job_kind text, job_provider text, estimate integer, estimated_credits integer)
returns uuid language plpgsql security definer set search_path='' as $$
declare job_id uuid; budget public.job_budgets; used_cost bigint; used_credits bigint;
begin
  perform 1 from public.workspaces where id=target for update;
  if not found then raise exception 'Unavailable'; end if;
  select id into job_id from public.jobs where workspace_id=target and request_key=request_id;
  if job_id is not null then return job_id; end if;
  if request_id is null or estimate is null or estimated_credits is null or estimate < 0 or estimated_credits < 0
  then raise exception 'Invalid estimate or request ID'; end if;
  if (select count(*) from public.jobs where workspace_id=target and state in ('queued','running'))>=20
  then raise exception 'Workspace queue is full'; end if;
  select * into budget from public.job_budgets where workspace_id=target;
  select coalesce(sum(cost_micros),0), coalesce(sum(credits),0) into used_cost,used_credits
    from (
      select r.cost_micros-coalesce(billed.cost,0) as cost_micros,r.credits-coalesce(billed.credits,0) as credits
      from public.usage_reservations r
      left join lateral (select sum(l.cost_micros) as cost,sum(l.credits) as credits from public.usage_ledger l
        where l.workspace_id=r.workspace_id and l.job_id=r.job_id) billed on true
      where r.workspace_id=target and r.settled_at is null
      union all
      select cost_micros,credits from public.usage_ledger where workspace_id=target
    ) totals;
  if estimate>coalesce(budget.run_cost_limit,0) or estimated_credits>coalesce(budget.run_credit_limit,0)
    or estimate+used_cost>coalesce(budget.cost_limit,0) or estimated_credits+used_credits>coalesce(budget.credit_limit,0)
  then raise exception 'Budget exceeded'; end if;
  insert into public.jobs(workspace_id,request_key,kind,provider) values(target,request_id,job_kind,job_provider) returning id into job_id;
  insert into public.usage_reservations(workspace_id,job_id,cost_micros,credits) values(target,job_id,estimate,estimated_credits);
  insert into private.job_outbox(workspace_id,job_id) values(target,job_id);
  return job_id;
end $$;

create function private.settle_job(target uuid, job uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  update public.usage_reservations set settled_at=now() where workspace_id=target and job_id=job and settled_at is null;
end $$;

-- Workers must meter a stable billable event before settling a paid job.
create function private.meter_job_event(target uuid, job uuid, token uuid, event text, cost integer, charge integer)
returns boolean language plpgsql security definer set search_path='' as $$
declare reservation public.usage_reservations; old_event public.usage_ledger; spent bigint; charged bigint;
begin
  perform 1 from public.workspaces where id=target for update;
  if not exists(select from private.job_outbox where workspace_id=target and job_id=job and lease_token=token and lease_until>now())
  then return false; end if;
  if event is null or length(event) not between 1 and 200 or cost is null or charge is null or cost<0 or charge<0
  then raise exception 'Invalid billable event'; end if;
  select * into old_event from public.usage_ledger where workspace_id=target and job_id=job and event_key=event;
  if found then
    if old_event.cost_micros<>cost or old_event.credits<>charge then raise exception 'Metering conflict'; end if;
    return true;
  end if;
  select * into reservation from public.usage_reservations where workspace_id=target and job_id=job and settled_at is null;
  if not found then return false; end if;
  select coalesce(sum(cost_micros),0),coalesce(sum(credits),0) into spent,charged
    from public.usage_ledger where workspace_id=target and job_id=job;
  if spent+cost>reservation.cost_micros or charged+charge>reservation.credits then raise exception 'Reservation exceeded'; end if;
  insert into public.usage_ledger(workspace_id,job_id,event_key,cost_micros,credits)
    values(target,job,event,cost,charge);
  return true;
end $$;
revoke all on function private.meter_job_event(uuid,uuid,uuid,text,integer,integer) from public,anon,authenticated,service_role;

create function public.manage_job(target uuid, operation text, request_id uuid default null, job uuid default null, minutes integer default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid; previous public.jobs;
begin
  perform private.authorize(target,array['owner','admin']);
  perform 1 from public.workspaces where id=target for update;
  perform private.authorize(target,array['owner','admin']);
  case operation
    when 'enqueue' then
      result:=private.enqueue_job(target,request_id,'diagnostic','internal',0,0);
    when 'replay' then
      select * into previous from public.jobs where workspace_id=target and id=job and state='dead' and kind='diagnostic';
      if not found then raise exception 'Unavailable'; end if;
      result:=private.enqueue_job(target,request_id,previous.kind,previous.provider,0,0);
    when 'cancel' then
      update public.jobs set state='cancelled',updated_at=now(),finished_at=now()
        where workspace_id=target and id=job and state in ('queued','running') and kind='diagnostic' returning id into result;
      if not found then raise exception 'Unavailable'; end if;
      update public.job_attempts set status='cancelled',finished_at=now()
        where workspace_id=target and job_id=job and status='running';
      delete from private.job_outbox where workspace_id=target and job_id=job;
      perform private.settle_job(target,job);
    when 'schedule' then
      insert into public.job_schedules values(target,minutes,true,now()+make_interval(mins=>minutes))
        on conflict(workspace_id) do update set interval_minutes=excluded.interval_minutes,enabled=true,next_run_at=excluded.next_run_at;
    when 'pause' then
      update public.job_schedules set enabled=false where workspace_id=target;
    else raise exception 'Unavailable';
  end case;
  perform private.record_event(target,'jobs.'||operation,jsonb_build_object('job_id',coalesce(result,job)));
  return result;
end $$;

-- Claim one eligible outbox record. An expired claim is recovered on the next poll.
-- Workers lock workspaces before state changes, with SKIP LOCKED for concurrent ticks.
create function public.claim_job() returns jsonb
language plpgsql security definer set search_path='' as $$
declare candidate private.job_outbox; claimed public.jobs; token uuid; tenant uuid;
begin
  select w.id into tenant from public.workspaces w
    where exists (
      select from private.job_outbox o join public.jobs j on (j.workspace_id,j.id)=(o.workspace_id,o.job_id)
      where o.workspace_id=w.id and o.available_at<=now() and (o.lease_until is null or o.lease_until<=now())
        and not exists (select from public.jobs peer where peer.workspace_id=j.workspace_id
          and peer.provider=j.provider and peer.state='running' and peer.id<>j.id)
    )
    order by (select min(o.available_at) from private.job_outbox o where o.workspace_id=w.id),w.id
    limit 1 for update of w skip locked;
  if not found then return null; end if;
  select o.* into candidate from private.job_outbox o join public.jobs j on (j.workspace_id,j.id)=(o.workspace_id,o.job_id)
    where o.workspace_id=tenant and o.available_at<=now() and (o.lease_until is null or o.lease_until<=now())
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

create function public.finish_job(target uuid, job uuid, token uuid, outcome text, delay_seconds integer default 0, progress jsonb default null)
returns boolean language plpgsql security definer set search_path='' as $$
declare current_job public.jobs; next_state text; attempt_status text; category text;
begin
  perform 1 from public.workspaces where id=target for update;
  if not exists(select from private.job_outbox where workspace_id=target and job_id=job and lease_token=token and lease_until>now()) then
    return false;
  end if;
  select * into current_job from public.jobs where workspace_id=target and id=job and state='running';
  if not found then return false; end if;
  if outcome='heartbeat' then
    update private.job_outbox set lease_until=now()+interval '60 seconds' where workspace_id=target and job_id=job;
    return true;
  end if;
  if outcome='checkpoint' and current_job.attempts<5 then
    if progress is not null and (jsonb_typeof(progress)<>'object' or octet_length(progress::text)>4096)
    then raise exception 'Invalid checkpoint'; end if;
    next_state:='queued'; attempt_status:='checkpoint';
  elsif outcome='success' then
    next_state:='succeeded'; attempt_status:='succeeded';
  elsif outcome in ('timeout','rate_limited','temporary') and current_job.attempts<5 then
    next_state:='queued'; attempt_status:='retry'; category:=outcome;
  elsif outcome in ('timeout','rate_limited','temporary','unsupported','checkpoint') then
    next_state:='dead'; attempt_status:='dead'; category:=outcome;
  else
    raise exception 'Invalid outcome';
  end if;
  update public.jobs set state=next_state,error_category=category,updated_at=now(),
    checkpoint=checkpoint+case when attempt_status='checkpoint' then 1 else 0 end,
    finished_at=case when next_state='queued' then null else now() end
    where workspace_id=target and id=job;
  update public.job_attempts set status=attempt_status,finished_at=now()
    where workspace_id=target and job_id=job and number=current_job.attempts;
  if next_state='queued' then
    update private.job_outbox set lease_token=null,lease_until=null,
      checkpoint_data=case when attempt_status='checkpoint' then progress else checkpoint_data end,
      available_at=now()+make_interval(secs=>case when attempt_status='retry' then greatest(1,least(coalesce(delay_seconds,1),86400)) else 0 end)
      where workspace_id=target and job_id=job;
  else
    delete from private.job_outbox where workspace_id=target and job_id=job;
    perform private.settle_job(target,job);
  end if;
  return true;
end $$;

create function public.dispatch_job_schedules() returns integer
language plpgsql security definer set search_path='' as $$
declare tenant uuid; scheduled public.job_schedules; total integer:=0;
begin
  for tenant in
    select w.id from public.workspaces w join public.job_schedules s on s.workspace_id=w.id
      where s.enabled and s.next_run_at<=now() order by s.next_run_at,w.id limit 8 for update of w skip locked
  loop
    select * into scheduled from public.job_schedules where workspace_id=tenant and enabled and next_run_at<=now();
    if found then
      if not exists(select from public.jobs where workspace_id=tenant and kind='diagnostic' and state in ('queued','running')) then
        perform private.enqueue_job(tenant,gen_random_uuid(),'diagnostic','internal',0,0);
        total:=total+1;
      end if;
      update public.job_schedules set next_run_at=now()+make_interval(mins=>scheduled.interval_minutes) where workspace_id=tenant;
    end if;
  end loop;
  return total;
end $$;

revoke all on function private.enqueue_job(uuid,uuid,text,text,integer,integer),private.settle_job(uuid,uuid) from public,anon,authenticated,service_role;
revoke all on function public.manage_job(uuid,text,uuid,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.manage_job(uuid,text,uuid,uuid,integer) to authenticated;
revoke all on function public.claim_job(),public.finish_job(uuid,uuid,uuid,text,integer,jsonb),public.dispatch_job_schedules() from public,anon,authenticated,service_role;
grant execute on function public.claim_job(),public.finish_job(uuid,uuid,uuid,text,integer,jsonb),public.dispatch_job_schedules() to service_role;
