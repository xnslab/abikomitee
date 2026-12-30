create or replace function public.group_tickets(p_group uuid) returns json language plpgsql stable security definer set search_path = public as $$
begin
  if not is_staff() then raise exception 'Nicht erlaubt'; end if;
  return (select coalesce(json_agg(json_build_object(
      'token', t.token, 'event_id', t.event_id, 'inhaber', t.inhaber, 'klasse', t.klasse,
      'eingecheckt_am', t.eingecheckt_am, 'bezahlt', coalesce(s.bezahlt, true)) order by t.created_at, t.id), '[]'::json)
    from tickets t left join sales s on s.id = t.sale_id
    where t.order_id = p_group or t.sale_id = p_group);
end $$;
revoke execute on function group_tickets(uuid) from public, anon;
grant execute on function group_tickets(uuid) to authenticated;
