
alter table ticket_orders add column genehmigt int not null default 0 check (genehmigt >= 0);
alter table ticket_orders add column geprueft boolean not null default false;
update ticket_orders set genehmigt = freigeschaltet, geprueft = (freigeschaltet >= anzahl);
alter table ticket_orders add constraint bezahlt_hoechstens_genehmigt check (freigeschaltet <= genehmigt);

create or replace function public.order_tickets(p_event uuid, p_anzahl int) returns void language plpgsql security definer set search_path = public as $$
declare e events; o ticket_orders; me uuid := my_id();
begin
  if me is null then raise exception 'Nicht angemeldet'; end if;
  select * into e from events where id = p_event;
  if e.id is null or not e.bestellung_offen then raise exception 'Bestellung ist geschlossen'; end if;
  if p_anzahl is null or p_anzahl < 0 or p_anzahl > e.max_tickets then raise exception 'Maximal % Tickets', e.max_tickets; end if;
  select * into o from ticket_orders where event_id = p_event and student_id = me for update;
  if o.id is null then
    insert into ticket_orders(event_id, student_id, anzahl, geprueft) values (p_event, me, p_anzahl, p_anzahl = 0);
    return;
  end if;
  if p_anzahl < o.freigeschaltet then raise exception 'Bereits bezahlte Tickets kann nur das Komitee stornieren'; end if;
  if p_anzahl = o.anzahl then return; end if;
  update ticket_orders set anzahl = p_anzahl, genehmigt = least(o.genehmigt, p_anzahl), geprueft = (p_anzahl <= o.genehmigt) where id = o.id;
end $$;


create or replace function public.approve_order(p_order uuid, p_anzahl int) returns void language plpgsql security definer set search_path = public as $$
declare o ticket_orders;
begin
  if not is_komitee() then raise exception 'Nicht erlaubt'; end if;
  select * into o from ticket_orders where id = p_order for update;
  if o.id is null or p_anzahl is null or p_anzahl < o.freigeschaltet or p_anzahl > o.anzahl then raise exception 'Ungültige Anzahl'; end if;
  update ticket_orders set genehmigt = p_anzahl, geprueft = true where id = o.id;
end $$;
revoke execute on function approve_order(uuid,int) from public, anon;
grant execute on function approve_order(uuid,int) to authenticated;

create or replace function public.set_released(p_order uuid, p_anzahl int) returns void language plpgsql security definer set search_path = public as $$
declare o ticket_orders; s students; have int;
begin
  if not is_komitee() then raise exception 'Nicht erlaubt'; end if;
  select * into o from ticket_orders where id = p_order for update;
  if o.id is null or p_anzahl is null or p_anzahl < 0 or p_anzahl > o.genehmigt then raise exception 'Ungültige Anzahl'; end if;
  select * into s from students where id = o.student_id;
  select count(*) into have from tickets where order_id = o.id;
  if p_anzahl > have then
    insert into tickets(event_id, student_id, order_id, inhaber, klasse)
    select o.event_id, o.student_id, o.id, s.vorname || ' ' || s.nachname, s.klasse from generate_series(1, p_anzahl - have);
  elsif p_anzahl < have then
    delete from tickets where id in (select id from tickets where order_id = o.id and eingecheckt_am is null order by created_at desc limit have - p_anzahl);
  end if;
  select count(*) into have from tickets where order_id = o.id;
  update ticket_orders set freigeschaltet = have, freigeschaltet_am = case when have > 0 then now() end where id = o.id;
end $$;
