create table public.business_profiles (
  workspace_id uuid primary key references public.workspaces on delete cascade,
  details jsonb not null check (jsonb_typeof(details) = 'object')
);
create table public.service_offerings (
  workspace_id uuid references public.workspaces on delete cascade,
  name text check (length(trim(name)) between 1 and 160),
  primary key (workspace_id, name)
);
create table public.target_markets (
  workspace_id uuid references public.workspaces on delete cascade,
  id uuid default gen_random_uuid(),
  criteria jsonb not null check (jsonb_typeof(criteria) = 'object'),
  primary key (workspace_id, id)
);
create table public.exclusions (
  workspace_id uuid references public.workspaces on delete cascade,
  kind text check (kind in ('domain', 'company')),
  value text check (length(trim(value)) between 1 and 253),
  primary key (workspace_id, kind, value)
);
create table public.saved_searches (
  workspace_id uuid references public.workspaces on delete cascade,
  id uuid default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120),
  archived boolean not null default false,
  version integer not null default 1,
  primary key (workspace_id, id)
);
create table public.search_versions (
  workspace_id uuid,
  search_id uuid,
  version integer,
  criteria jsonb not null,
  created_at timestamptz not null default now(),
  primary key (workspace_id, search_id, version),
  foreign key (workspace_id, search_id) references public.saved_searches on delete cascade
);

do $$
declare table_name text;
begin
  foreach table_name in array array['business_profiles', 'service_offerings', 'target_markets', 'exclusions', 'saved_searches', 'search_versions']
  loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('revoke all on public.%I from public, anon, authenticated', table_name);
    execute format('grant select on public.%I to authenticated', table_name);
    execute format('create policy tenant_read on public.%I for select to authenticated using (private.workspace_role(workspace_id) is not null)', table_name);
  end loop;
end $$;

create function public.save_workspace_settings(
  workspace uuid, operation text, payload jsonb default '{}', item uuid default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  search_version integer;
  search_name text := trim(payload->>'name');
  criteria jsonb;
begin
  perform 1 from public.workspaces where id = workspace for update;
  if not found or coalesce(private.workspace_role(workspace), '') not in ('owner', 'admin')
    or not exists (select from auth.users where id = auth.uid() and email_confirmed_at is not null)
  then raise exception 'Unavailable'; end if;
  if payload is null or jsonb_typeof(payload) <> 'object' or octet_length(payload::text) > 20000
  then raise exception 'Invalid settings'; end if;

  case operation
  when 'business' then
    if coalesce(length(search_name), 0) not between 1 and 120
      or (coalesce(payload->>'website', '') <> '' and payload->>'website' !~ '^https?://[^[:space:]]+$')
      or not exists (select from pg_catalog.pg_timezone_names where name = payload->>'timezone')
    then raise exception 'Invalid business'; end if;
    insert into public.business_profiles values (workspace, payload - 'services')
      on conflict (workspace_id) do update set details = excluded.details;
    delete from public.service_offerings where workspace_id = workspace;
    insert into public.service_offerings
      select distinct workspace, trim(service) from jsonb_array_elements_text(payload->'services') as service;
  when 'market' then
    if coalesce(payload->>'country', '') !~ '^[A-Z]{2}$'
      or coalesce((payload->>'limit')::integer, 0) not between 1 and 500
      or ((payload->>'radius') is not null and
          (coalesce(trim(payload->>'city'), '') = '' or (payload->>'radius')::numeric not between 1 and 200))
    then raise exception 'Invalid market'; end if;
    if item is null then
      insert into public.target_markets (workspace_id, criteria) values (workspace, payload) returning id into item;
    else
      update public.target_markets set criteria = payload where workspace_id = workspace and id = item;
      if not found then raise exception 'Unavailable'; end if;
    end if;
  when 'exclusions' then
    delete from public.exclusions where workspace_id = workspace;
    insert into public.exclusions
      select distinct workspace, 'domain', value from jsonb_array_elements_text(payload->'domains') as value
      union
      select distinct workspace, 'company', value from jsonb_array_elements_text(payload->'companies') as value;
  when 'search', 'duplicate', 'archive' then
    if operation = 'archive' then
      update public.saved_searches set archived = true where workspace_id = workspace and id = item and not archived;
      if not found then raise exception 'Unavailable'; end if;
    else
      if operation = 'duplicate' then
        select left(s.name, 113) || ' (copy)', v.criteria into search_name, criteria
        from public.saved_searches s join public.search_versions v
          on (s.workspace_id, s.id, s.version) = (v.workspace_id, v.search_id, v.version)
        where s.workspace_id = workspace and s.id = item;
        if not found then raise exception 'Unavailable'; end if;
        item := null;
      else
        select jsonb_build_object('market', m.criteria, 'query', coalesce(payload->>'query',''),
          'exclusions', coalesce((select jsonb_agg(jsonb_build_object('kind', e.kind, 'value', e.value) order by e.kind, e.value)
            from public.exclusions e where e.workspace_id = workspace), '[]'::jsonb))
        into criteria from public.target_markets m
        where m.workspace_id = workspace and m.id = (payload->>'marketId')::uuid;
        if not found then raise exception 'Unavailable'; end if;
        criteria := criteria || jsonb_build_object('marketId', payload->>'marketId');
      end if;
      if item is null then
        insert into public.saved_searches (workspace_id, name) values (workspace, search_name) returning id, version into item, search_version;
      else
        update public.saved_searches set name = search_name, version = version + 1
          where workspace_id = workspace and id = item and not archived returning version into search_version;
        if not found then raise exception 'Unavailable'; end if;
      end if;
      insert into public.search_versions (workspace_id, search_id, version, criteria)
        values (workspace, item, search_version, criteria);
    end if;
  else raise exception 'Unknown operation';
  end case;

  perform private.record_event(workspace, 'settings.' || operation, jsonb_build_object('item', item, 'version', search_version));
  return item;
end $$;
revoke all on function public.save_workspace_settings(uuid, text, jsonb, uuid) from public, anon;
grant execute on function public.save_workspace_settings(uuid, text, jsonb, uuid) to authenticated;
