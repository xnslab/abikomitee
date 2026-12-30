alter table settings add column if not exists tausch_erlaubt boolean not null default true;

create or replace function public.offer_shift(p_shift uuid, p_offer boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  if p_offer and not (select tausch_erlaubt from settings where id = 1) then raise exception 'Tauschen ist gerade nicht erlaubt'; end if;
  update shift_assignments set tausch = p_offer where shift_id = p_shift and student_id = my_id();
end $$;

create or replace function public.take_shift(p_assignment uuid) returns void language plpgsql security definer set search_path = public as $$
declare a shift_assignments; s shifts; me uuid := my_id();
begin
  if me is null then raise exception 'Nicht angemeldet'; end if;
  if not (select tausch_erlaubt from settings where id = 1) then raise exception 'Tauschen ist gerade nicht erlaubt'; end if;
  select * into a from shift_assignments where id = p_assignment for update;
  if a.id is null or not a.tausch then raise exception 'Diese Schicht wird nicht mehr angeboten'; end if;
  select * into s from shifts where id = a.shift_id;
  if exists (
    select 1 from shift_assignments x join shifts o on o.id = x.shift_id
    where x.student_id = me and (o.id = s.id or (
      o.tag + o.von < s.tag + s.bis + case when s.bis <= s.von then interval '1 day' else interval '0' end
      and s.tag + s.von < o.tag + o.bis + case when o.bis <= o.von then interval '1 day' else interval '0' end))
  ) then raise exception 'Du hast zu der Zeit schon eine Schicht'; end if;
  update shift_assignments set student_id = me, tausch = false where id = a.id;
end $$;
revoke execute on function offer_shift(uuid,boolean), take_shift(uuid) from public, anon;
grant execute on function offer_shift(uuid,boolean), take_shift(uuid) to authenticated;

create or replace function public.keine_admin_tickets() returns trigger language plpgsql set search_path = public as $$
begin
  if (select rolle from students where id = new.student_id) = 'admin' then raise exception 'Admins bekommen keine Tickets'; end if;
  return new;
end $$;
drop trigger if exists orders_kein_admin on ticket_orders;
create trigger orders_kein_admin before insert or update on ticket_orders for each row execute function keine_admin_tickets();
delete from ticket_orders where student_id in (select id from students where rolle = 'admin');
