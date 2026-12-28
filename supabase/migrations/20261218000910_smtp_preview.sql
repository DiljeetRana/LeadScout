-- SMTP acceptance has no Resend receipt or provider webhook.
create function public.finish_smtp_preview_email(target uuid, item uuid, fence uuid, outcome text)
returns boolean language plpgsql security definer set search_path='' as $$
declare sender text;
begin
  perform 1 from public.workspaces where id=target for update;
  if outcome is null or outcome not in ('accepted','failed','unknown') then return false; end if;
  if not exists(select from private.email_outbox where workspace_id=target and message_id=item and lease=fence) then return false; end if;
  update public.outbound_emails set state=outcome,updated_at=now() where workspace_id=target and id=item
    and kind='test' and state='sending' and provider_id is null returning from_email into sender;
  if not found then return false; end if;
  update public.email_send_attempts set state=outcome,finished_at=now() where workspace_id=target and message_id=item and state='sending';
  if outcome='accepted' then
    update public.email_sender_connections set last_accepted_at=now() where workspace_id=target and from_email=sender;
  end if;
  delete from private.email_outbox where workspace_id=target and message_id=item;
  return true;
end $$;
revoke all on function public.finish_smtp_preview_email(uuid,uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.finish_smtp_preview_email(uuid,uuid,uuid,text) to service_role;
