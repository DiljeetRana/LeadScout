alter table public.outreach_generations drop constraint outreach_generations_requested_model_check,
  add constraint outreach_generations_requested_model_check check(requested_model in ('gpt-6-luna','gpt-5.4-mini','gemini-3.5-flash-lite'));
alter table public.outreach_draft_versions drop constraint outreach_draft_versions_origin_check,
  add constraint outreach_draft_versions_origin_check check(origin in ('manual','template','openai','gemini'));

create function public.claim_outreach_generation_for_model(target uuid, lead uuid, job uuid, actor uuid, expected_model text)
returns jsonb language sql security definer set search_path='' as $$
  select public.claim_outreach_generation(target,lead,job,actor)
  where exists (
    select from public.outreach_generations g
    where g.workspace_id=target and g.lead_id=lead and g.id=job and g.requested_model=expected_model
  )
$$;
revoke all on function public.claim_outreach_generation_for_model(uuid,uuid,uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.claim_outreach_generation_for_model(uuid,uuid,uuid,uuid,text) to service_role;

create or replace function public.finish_outreach_generation(target uuid, job uuid, token uuid, result jsonb)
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
    next_version:=private.append_outreach_version(target,g.lead_id,g.actor_id,g.base_version,case when g.requested_model='gemini-3.5-flash-lite' then 'gemini' else 'openai' end,result->'content',input.preferences,input.evidence,true);
  end if;
  update public.outreach_generations set state=case when next_version is null then 'failed' else 'succeeded' end,
    reason=case when next_version is not null then null when outcome='success' then 'source_changed' else outcome end,
    result_version=next_version,actual_model=left(result->>'model',100), input_tokens=(result->>'inputTokens')::integer,
    output_tokens=(result->>'outputTokens')::integer,used_finding=left(result->>'finding',40),cost_micros=cost_micros+charged
    where workspace_id=target and id=job;
  delete from private.outreach_generation_inputs where workspace_id=target and job_id=job;
  return true;
end $$;
