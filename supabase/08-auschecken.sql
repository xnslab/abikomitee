create or replace function public.check_out(p_token text, p_event uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_komitee() then raise exception 'Nicht erlaubt'; end if;
  update tickets set eingecheckt_am = null where token::text = lower(p_token) and event_id = p_event and eingecheckt_am is not null;
  if not found then raise exception 'Ticket ist nicht eingecheckt'; end if;
end $$;
revoke execute on function public.check_out(text,uuid) from public, anon;
grant execute on function public.check_out(text,uuid) to authenticated;
