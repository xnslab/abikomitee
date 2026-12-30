drop policy if exists member_read on polls;
create policy member_read on polls for select to authenticated using (is_member() and not nur_link);

create or replace function public.poll_results(p_event uuid) returns json language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(poll_zahlen(p)), '[]'::json) from polls p
  where p.event_id = p_event and is_member() and (is_komitee() or (p.typ <> 'text' and not p.nur_link and (p.ergebnis = 'alle' or (p.ergebnis = 'abgestimmt'
    and (not p.offen or p.offen_bis <= now() or exists (select 1 from poll_votes v where v.poll_id = p.id and v.student_id = my_id()))))))
$$;
