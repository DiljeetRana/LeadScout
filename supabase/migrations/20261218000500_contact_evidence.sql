alter table public.leads alter column provider_id drop not null;
alter table public.leads add column origin text not null default 'wikidata' check(origin in ('wikidata','customer_csv'));
alter table public.leads add column import_key text;
alter table public.leads add constraint leads_origin_identity check(
  (origin='wikidata' and provider_id is not null and import_key is null) or
  (origin='customer_csv' and provider_id is null and import_key is not null)
);
create unique index lead_import_identity on public.leads(workspace_id,import_key);

create table public.lead_pipeline (
 workspace_id uuid not null, lead_id uuid not null,
 status text not null default 'new' check(status in ('new','qualified','contacted','replied','meeting','won','lost','suppressed')),
 owner_id uuid, merged_into uuid, updated_at timestamptz not null default now(),
 primary key(workspace_id,lead_id),
 foreign key(workspace_id,lead_id) references public.leads on delete cascade,
 foreign key(workspace_id,owner_id) references public.memberships on delete set null(owner_id),
 foreign key(workspace_id,merged_into) references public.leads on delete set null(merged_into),
 check(merged_into is distinct from lead_id)
);
create index pipeline_filters on public.lead_pipeline(workspace_id,status,owner_id,lead_id);
create table public.lead_items (
 workspace_id uuid not null, lead_id uuid not null, id uuid not null default gen_random_uuid(),
 kind text not null check(kind in ('note','task','tag','activity')), body text not null,
 done boolean not null default false, actor_id uuid, created_at timestamptz not null default now(),
 primary key(workspace_id,lead_id,id),
 foreign key(workspace_id,lead_id) references public.leads on delete cascade
);
create unique index lead_tag_identity on public.lead_items(workspace_id,lead_id,lower(body)) where kind='tag';
create table public.lead_lists (
 workspace_id uuid not null references public.workspaces on delete cascade,
 id uuid not null default gen_random_uuid(), name text not null,
 filters jsonb, primary key(workspace_id,id), unique(workspace_id,name)
);
create table public.lead_list_items (
 workspace_id uuid not null,list_id uuid not null,lead_id uuid not null,
 primary key(workspace_id,list_id,lead_id),
 foreign key(workspace_id,list_id) references public.lead_lists on delete cascade,
 foreign key(workspace_id,lead_id) references public.leads on delete cascade
);

create table public.contacts (
 workspace_id uuid not null,lead_id uuid not null,id uuid not null default gen_random_uuid(),
 kind text not null check(kind in ('email','phone','contact_page')), value text not null,
 classification text not null check(classification in ('business_role','public_business_phone','public_contact_page')),
 checked text not null check(checked in ('syntax_only','not_checked')),
 expires_at timestamptz not null,
 primary key(workspace_id,lead_id,id), unique(workspace_id,lead_id,kind,value),
 foreign key(workspace_id,lead_id) references public.leads on delete cascade
);
create index contacts_expiry on public.contacts(workspace_id,expires_at);
create table public.contact_evidence (
 workspace_id uuid not null,lead_id uuid not null,contact_id uuid not null,source_url text not null,
 method text not null check(method in ('mailto','tel','published_text','contact_link')),
 observed_at timestamptz not null default now(), expires_at timestamptz not null,
 allowed_uses jsonb not null default '["display","store"]' check(allowed_uses='["display","store"]'),
 primary key(workspace_id,lead_id,contact_id,source_url),
 foreign key(workspace_id,lead_id,contact_id) references public.contacts on delete cascade
);
create table public.lead_transfers (
 workspace_id uuid not null references public.workspaces on delete cascade,
 id uuid not null default gen_random_uuid(),
 direction text not null check(direction in ('import','export')), fingerprint text not null,
 actor_id uuid not null, inserted integer not null default 0, skipped integer not null default 0,
 created_at timestamptz not null default now(), primary key(workspace_id,id),
 unique(workspace_id,direction,fingerprint)
);
create table private.contact_scan_limits (
 workspace_id uuid not null references public.workspaces on delete cascade,
 origin text not null, next_scan timestamptz not null,
 primary key(workspace_id,origin)
);
alter table private.contact_scan_limits enable row level security;
revoke all on private.contact_scan_limits from public,anon,authenticated,service_role;

do $$
declare relation text;
begin
 foreach relation in array array['lead_pipeline','lead_items','lead_lists','lead_list_items','contacts','contact_evidence','lead_transfers'] loop
   execute format('alter table public.%I enable row level security',relation);
   execute format('revoke all on public.%I from public,anon,authenticated,service_role',relation);
   execute format('grant select on public.%I to authenticated',relation);
   execute format('create policy lead_workspace_read on public.%I for select to authenticated using(private.workspace_role(workspace_id) is not null%s)',relation,
     case when relation in ('contacts','contact_evidence') then ' and expires_at>now() and not exists(select from public.lead_pipeline p where p.workspace_id='||relation||'.workspace_id and p.lead_id='||relation||'.lead_id and p.status=''suppressed'')' else '' end);
 end loop;
end $$;

create function public.change_pipeline(target uuid, operation text, payload jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid; lead uuid; other uuid; ids uuid[]; selected uuid; value text;
begin
 actor:=private.authorize(target,array['owner','admin','member']);
 perform 1 from public.workspaces where id=target for update;
 actor:=private.authorize(target,array['owner','admin','member']);
 if jsonb_typeof(payload) is distinct from 'object' or octet_length(payload::text)>16000 then raise exception 'Invalid change'; end if;
 if operation in ('list','view') then
   value:=trim(payload->>'name');
   if coalesce(length(value),0) not between 1 and 80 then raise exception 'Invalid list name'; end if;
   insert into public.lead_lists(workspace_id,name,filters) values(target,value,
     case when operation='view' then jsonb_build_object('status',payload->>'status','query',left(payload->>'query',120)) else null end);
   return;
 end if;
 ids:=array(select distinct x::uuid from jsonb_array_elements_text(payload->'ids') as x);
 if cardinality(ids) not between 1 and 50 then raise exception 'Choose 1–50 leads'; end if;
 if operation in ('assign','merge') then perform private.authorize(target,array['owner','admin']); end if;
 if operation not in ('status','assign','tag') and cardinality(ids)<>1 then raise exception 'Choose one lead'; end if;
 foreach lead in array ids loop
   if not exists(select from public.leads where workspace_id=target and id=lead and expires_at>now()) then raise exception 'Lead unavailable'; end if;
   insert into public.lead_pipeline(workspace_id,lead_id) values(target,lead) on conflict do nothing;
   case operation
     when 'status' then
       value:=payload->>'value';
       update public.lead_pipeline set status=value,updated_at=now() where workspace_id=target and lead_id=lead;
       insert into public.lead_items(workspace_id,lead_id,kind,body,actor_id) values(target,lead,'activity','Status: '||value,actor);
     when 'assign' then
       other:=nullif(payload->>'value','')::uuid;
       if other is not null and not exists(select from public.memberships where workspace_id=target and user_id=other) then raise exception 'Assignee unavailable'; end if;
       update public.lead_pipeline set owner_id=other,updated_at=now() where workspace_id=target and lead_id=lead;
       insert into public.lead_items(workspace_id,lead_id,kind,body,actor_id) values(target,lead,'activity','Assignment updated',actor);
     when 'tag','note','task' then
       value:=trim(payload->>'value');
       if coalesce(length(value),0) not between 1 and (case when operation='tag' then 40 else 2000 end) then raise exception 'Invalid entry'; end if;
       insert into public.lead_items(workspace_id,lead_id,kind,body,actor_id) values(target,lead,operation,value,actor) on conflict do nothing;
     when 'complete' then
       update public.lead_items set done=true where workspace_id=target and lead_id=lead and id=(payload->>'value')::uuid and kind='task';
       if not found then raise exception 'Task unavailable'; end if;
     when 'list_add','list_remove' then
       selected:=(payload->>'value')::uuid;
       if not exists(select from public.lead_lists where workspace_id=target and id=selected and filters is null) then raise exception 'List unavailable'; end if;
       if operation='list_add' then insert into public.lead_list_items values(target,selected,lead) on conflict do nothing;
       else delete from public.lead_list_items where workspace_id=target and list_id=selected and lead_id=lead; end if;
     when 'merge' then
       selected:=(payload->>'value')::uuid;
       if not exists(select from public.duplicate_reviews where workspace_id=target and lead_id=least(lead,selected) and other_id=greatest(lead,selected) and not resolved)
         or exists(select from public.lead_pipeline where workspace_id=target and ((lead_id=selected and merged_into is not null) or merged_into=lead or (lead_id=lead and merged_into is not null)))
         or not exists(select from public.leads where workspace_id=target and id=selected and expires_at>now())
       then raise exception 'Duplicate unavailable'; end if;
       update public.lead_pipeline set merged_into=selected,updated_at=now() where workspace_id=target and lead_id=lead;
       insert into public.lead_items(workspace_id,lead_id,kind,body,actor_id) values(target,lead,'activity','Linked as a duplicate; evidence was retained',actor);
       update public.duplicate_reviews set resolved=true where workspace_id=target and lead_id=least(lead,selected) and other_id=greatest(lead,selected);
     when 'contact_delete' then
       delete from public.contacts where workspace_id=target and lead_id=lead and id=(payload->>'value')::uuid;
       if not found then raise exception 'Contact unavailable'; end if;
     else raise exception 'Unknown operation';
   end case;
 end loop;
 perform private.record_event(target,'pipeline.'||operation,jsonb_build_object('count',cardinality(ids)));
end $$;

create function private.scan_origin(target uuid, lead uuid) returns text
language sql stable security definer set search_path='' as $$
 select lower(substring(coalesce(c.website,l.website) from '^(https?://[^/?#]+)'))
 from public.leads l left join public.lead_website_corrections c on (c.workspace_id,c.lead_id)=(l.workspace_id,l.id)
 where l.workspace_id=target and l.id=lead and l.expires_at>now()
 and not exists(select from public.lead_pipeline p where p.workspace_id=target and p.lead_id=lead and p.status='suppressed')
 and not exists(select from public.exclusions e where e.workspace_id=target and
   ((e.kind='company' and lower(e.value)=lower(l.name)) or (e.kind='domain' and
   (regexp_replace(lower(substring(coalesce(c.website,l.website) from '^https?://([^/?#]+)')),'^www\.','')=lower(e.value)
   or right(lower(substring(coalesce(c.website,l.website) from '^https?://([^/?#]+)')),length(e.value)+1)='.'||lower(e.value)))))
$$;
create function public.reserve_contact_scan(target uuid, lead uuid, page_origin text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 perform private.authorize(target,array['owner','admin','member']);
 perform 1 from public.workspaces where id=target for update;
 perform private.authorize(target,array['owner','admin','member']);
 if page_origin is null or private.scan_origin(target,lead) is distinct from page_origin then return false; end if;
 if (select count(*) from private.contact_scan_limits where workspace_id=target and next_scan>now())>=10 then return false; end if;
 insert into private.contact_scan_limits values(target,page_origin,now()+interval '1 minute') on conflict(workspace_id,origin)
 do update set next_scan=excluded.next_scan where contact_scan_limits.next_scan<=now();
 return found;
end $$;

create function public.record_contact_scan(target uuid, lead uuid, actor uuid, source text, observations jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare observation jsonb; item uuid; kind_value text; contact_value text; method_value text; total integer:=0;
begin
 perform 1 from public.workspaces where id=target for update;
 if not exists(select from auth.users where id=actor and email_confirmed_at is not null)
   or not exists(select from public.memberships where workspace_id=target and user_id=actor and role in ('owner','admin','member'))
   or source is null or length(source)>500 or source !~ '^https?://[^[:space:]@/]+'
   or private.scan_origin(target,lead) is distinct from lower(substring(source from '^(https?://[^/?#]+)'))
 then raise exception 'Contact scan unavailable'; end if;
 if jsonb_typeof(observations) is distinct from 'array' or jsonb_array_length(observations)>20 or octet_length(observations::text)>15000 then raise exception 'Invalid observations'; end if;
 for observation in select value from jsonb_array_elements(observations) loop
   kind_value:=observation->>'kind';contact_value:=observation->>'value';method_value:=observation->>'method';
   if coalesce(length(contact_value),0) not between 1 and 500 or not coalesce(
      (kind_value='email' and method_value in ('mailto','published_text') and contact_value ~* '^(info|hello|contact|sales|support|office|admin|enquiries|inquiries|reception|bookings|service|customerservice|help|team)([._+-][^@]*)?@[^@[:space:]]+\.[a-z]+$') or
      (kind_value='phone' and method_value='tel' and contact_value ~ '^\+[1-9][0-9]{6,14}$') or
      (kind_value='contact_page' and method_value='contact_link' and lower(substring(contact_value from '^(https?://[^/?#]+)'))=private.scan_origin(target,lead)),false)
   then continue; end if;
   insert into public.contacts(workspace_id,lead_id,kind,value,classification,checked,expires_at)
   values(target,lead,kind_value,contact_value,case kind_value when 'email' then 'business_role' when 'phone' then 'public_business_phone' else 'public_contact_page' end,
     case when kind_value='contact_page' then 'not_checked' else 'syntax_only' end,now()+interval '90 days')
   on conflict(workspace_id,lead_id,kind,value) do update set expires_at=excluded.expires_at returning id into item;
   insert into public.contact_evidence(workspace_id,lead_id,contact_id,source_url,method,expires_at)
   values(target,lead,item,source,method_value,now()+interval '90 days')
   on conflict(workspace_id,lead_id,contact_id,source_url) do update set method=excluded.method,observed_at=now(),expires_at=excluded.expires_at;
   total:=total+1;
 end loop;
 return total;
end $$;

create function public.purge_expired_contacts() returns integer
language plpgsql security definer set search_path='' as $$
declare removed integer;
begin
 with stale as (select workspace_id,lead_id,id from public.contacts where expires_at<=now() limit 200 for update skip locked)
 delete from public.contacts c using stale s where (c.workspace_id,c.lead_id,c.id)=(s.workspace_id,s.lead_id,s.id);
 get diagnostics removed=row_count;
 return removed;
end $$;

create function public.import_leads(target uuid, entries jsonb, permitted boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid; item jsonb; checksum text; identity_key text; existing public.lead_transfers; inserted_count integer:=0; ignored integer:=0; domain_name text; new_id uuid;
begin
 actor:=private.authorize(target,array['owner','admin']);
 perform 1 from public.workspaces where id=target for update;
 actor:=private.authorize(target,array['owner','admin']);
 if permitted is not true or jsonb_typeof(entries) is distinct from 'array' or jsonb_array_length(entries) not between 1 and 100 or octet_length(entries::text)>110000
 then raise exception 'Import unavailable'; end if;
 checksum:=encode(sha256(convert_to(entries::text,'UTF8')),'hex');
 select * into existing from public.lead_transfers where workspace_id=target and direction='import' and fingerprint=checksum;
 if found then return jsonb_build_object('inserted',existing.inserted,'skipped',existing.skipped,'repeated',true); end if;
 for item in select value from jsonb_array_elements(entries) loop
   if coalesce(length(trim(item->>'name')),0) not between 1 and 160 or coalesce(item->>'country','') !~ '^([A-Z]{2})?$'
     or length(coalesce(item->>'city',''))>120 or length(coalesce(item->>'industry',''))>120
     or (coalesce(item->>'website','')<>'' and (length(item->>'website')>500 or item->>'website' !~ '^https?://[^[:space:]@/?#]+([/?#][^[:space:]]*)?$'))
   then raise exception 'Invalid CSV row'; end if;
   domain_name:=regexp_replace(lower(substring(item->>'website' from '^https?://([^:/?#]+)')),'^www\.','');
   if exists(select from public.exclusions e where e.workspace_id=target and ((e.kind='company' and lower(e.value)=lower(trim(item->>'name'))) or (e.kind='domain' and (domain_name=lower(e.value) or right(domain_name,length(e.value)+1)='.'||lower(e.value))))) then ignored:=ignored+1; continue; end if;
   identity_key:=md5(jsonb_build_array(lower(trim(item->>'name')),domain_name,item->>'country',lower(trim(item->>'city')))::text);
   insert into public.leads(workspace_id,origin,import_key,name,website,domain,country,city,industry,provenance,observed_at,expires_at)
   values(target,'customer_csv',identity_key,trim(item->>'name'),nullif(item->>'website',''),domain_name,nullif(item->>'country',''),
     nullif(item->>'city',''),nullif(item->>'industry',''),jsonb_build_object('attribution','Workspace CSV (permission confirmed on import)','policyVersion','customer-csv-v1','allowedUses',jsonb_build_array('display','store','export')),now(),now()+interval '365 days')
   on conflict(workspace_id,import_key) do nothing returning id into new_id;
   if not found then ignored:=ignored+1; continue; end if;
   inserted_count:=inserted_count+1;
   insert into public.duplicate_reviews(workspace_id,lead_id,other_id)
   select target,least(l.id,new_id),greatest(l.id,new_id) from public.leads l where l.workspace_id=target and l.id<>new_id and l.expires_at>now()
   and l.domain=domain_name and l.city=nullif(item->>'city','') and l.country=nullif(item->>'country','') order by l.id limit 10 on conflict do nothing;
 end loop;
 insert into public.lead_transfers(workspace_id,direction,fingerprint,actor_id,inserted,skipped) values(target,'import',checksum,actor,inserted_count,ignored);
 perform private.record_event(target,'leads.import',jsonb_build_object('inserted',inserted_count,'skipped',ignored));
 return jsonb_build_object('inserted',inserted_count,'skipped',ignored,'repeated',false);
end $$;

create function public.export_leads(target uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=private.authorize(target,array['owner','admin']); exported jsonb;
begin
 select coalesce(jsonb_agg(jsonb_build_array(x.name,x.website,x.country,x.city,x.industry)),'[]') into exported
 from (select l.name,l.website,l.country,l.city,l.industry from public.leads l left join public.lead_pipeline p on (p.workspace_id,p.lead_id)=(l.workspace_id,l.id)
   where l.workspace_id=target and l.origin='customer_csv' and l.expires_at>now() and p.status is distinct from 'suppressed' and p.merged_into is null
   and not exists(select from public.exclusions e where e.workspace_id=target and ((e.kind='company' and lower(e.value)=lower(l.name)) or (e.kind='domain' and (l.domain=lower(e.value) or right(l.domain,length(e.value)+1)='.'||lower(e.value)))))
   order by l.name,l.id limit 500) x;
 insert into public.lead_transfers(workspace_id,direction,fingerprint,actor_id,inserted) values(target,'export',gen_random_uuid()::text,actor,jsonb_array_length(exported));
 perform private.record_event(target,'leads.export',jsonb_build_object('count',jsonb_array_length(exported)));
 return exported;
end $$;

revoke all on function private.scan_origin(uuid,uuid),public.change_pipeline(uuid,text,jsonb),public.reserve_contact_scan(uuid,uuid,text),public.record_contact_scan(uuid,uuid,uuid,text,jsonb),public.purge_expired_contacts(),public.import_leads(uuid,jsonb,boolean),public.export_leads(uuid) from public,anon,authenticated,service_role;
grant execute on function public.change_pipeline(uuid,text,jsonb),public.reserve_contact_scan(uuid,uuid,text),public.import_leads(uuid,jsonb,boolean),public.export_leads(uuid) to authenticated;
grant execute on function public.record_contact_scan(uuid,uuid,uuid,text,jsonb),public.purge_expired_contacts() to service_role;


create function public.pipeline_page(target uuid, search text default '', status_filter text default null, list_filter uuid default null, page_number integer default 1) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare total bigint; selected jsonb;
begin
 perform private.authorize(target,array['owner','admin','member','viewer']);
 with filtered as (
   select l.id,l.name,l.city,l.country,l.origin,coalesce(p.status,'new') as status,p.owner_id
   from public.leads l left join public.lead_pipeline p on (p.workspace_id,p.lead_id)=(l.workspace_id,l.id)
   where l.workspace_id=target and l.expires_at>now() and p.merged_into is null
    and (status_filter is null or coalesce(p.status,'new')=status_filter)
    and position(lower(left(coalesce(search,''),120)) in lower(l.name))>0
    and (list_filter is null or exists(select from public.lead_list_items i where i.workspace_id=target and i.lead_id=l.id and i.list_id=list_filter))
 ), paged as (
   select * from filtered order by name,id limit 20 offset (greatest(1,least(coalesce(page_number,1),1000))-1)*20
 )
 select (select count(*) from filtered), (select coalesce(jsonb_agg(to_jsonb(p) order by name,id),'[]') from paged p)
 into total,selected;
 return jsonb_build_object('total',total,'rows',selected);
end $$;
revoke all on function public.pipeline_page(uuid,text,text,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.pipeline_page(uuid,text,text,uuid,integer) to authenticated;
