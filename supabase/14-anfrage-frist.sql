alter table events add column if not exists anfrage_bis timestamptz;

create or replace function public.order_tickets(p_event uuid, p_anzahl int) returns void language plpgsql security definer set search_path = public as $$
declare e events; o ticket_orders; me uuid := my_id();
begin
  if me is null then raise exception 'Nicht angemeldet'; end if;
  select * into e from events where id = p_event;
  if e.id is null or not e.bestellung_offen then raise exception 'Ticket-Anfragen sind geschlossen'; end if;
  if e.anfrage_bis is not null and now() >= e.anfrage_bis then raise exception 'Die Frist für Ticket-Anfragen ist vorbei'; end if;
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
