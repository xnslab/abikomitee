create or replace function public.gen_code() returns text language sql volatile set search_path = public as $$
  select string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789',
    1 + (('x' || substr(replace(gen_random_uuid()::text,'-',''),1,6))::bit(24)::int % 31), 1), '')
  from generate_series(1,8)
$$;

create table students (
  id uuid primary key default gen_random_uuid(),
  vorname text not null, nachname text not null, klasse text not null default '',
  rolle text not null default 'schueler' check (rolle in ('schueler','helfer','komitee','admin')),
  code text not null unique default gen_code(),
  user_id uuid unique references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create table settings (
  id int primary key default 1 check (id = 1),
  app_name text not null default 'Abikomitee',
  empfaenger text not null default '', iban text not null default '', paypal text not null default ''
);
insert into settings(id) values (1);
create table events (
  id uuid primary key default gen_random_uuid(),
  titel text not null, start_date date not null, end_date date, ort text not null default '',
  beschreibung text not null default '',
  ticket_preis numeric(8,2) not null default 0 check (ticket_preis >= 0),
  max_tickets int not null default 0 check (max_tickets >= 0),
  bestellung_offen boolean not null default false,
  created_at timestamptz not null default now()
);
create table ticket_orders (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  student_id uuid not null references students(id) on delete cascade,
  anzahl int not null check (anzahl >= 0),
  freigeschaltet int not null default 0,
  freigeschaltet_am timestamptz,
  unique (event_id, student_id)
);
create table products (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  name text not null, preis numeric(8,2) not null default 0 check (preis >= 0),
  mit_empfaenger boolean not null default false,
  ist_ticket boolean not null default false
);
create table sales (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  product_id uuid references products(id) on delete set null,
  produkt text not null, menge int not null check (menge between 1 and 100), summe numeric(9,2) not null,
  vorname text not null default '', nachname text not null default '', klasse text not null default '',
  an_name text not null default '', an_klasse text not null default '', nachricht text not null default '',
  bezahlt boolean not null default true, geliefert boolean not null default false,
  created_by uuid default auth.uid(), created_at timestamptz not null default now()
);
create table tickets (
  id uuid primary key default gen_random_uuid(),
  token uuid not null unique default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  student_id uuid references students(id) on delete cascade,
  order_id uuid references ticket_orders(id) on delete cascade,
  sale_id uuid references sales(id) on delete cascade,
  inhaber text not null, klasse text not null default '',
  eingecheckt_am timestamptz,
  created_at timestamptz not null default now()
);
create table polls (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  frage text not null, optionen jsonb not null, mehrfach boolean not null default false,
  offen boolean not null default true, created_at timestamptz not null default now()
);
create table poll_votes (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid not null references polls(id) on delete cascade,
  student_id uuid not null references students(id) on delete cascade,
  auswahl int[] not null, unique (poll_id, student_id)
);
create table shifts (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  titel text not null, tag date not null, von time not null, bis time not null,
  plaetze int not null default 2 check (plaetze > 0)
);
create table shift_assignments (
  id uuid primary key default gen_random_uuid(),
  shift_id uuid not null references shifts(id) on delete cascade,
  student_id uuid not null references students(id) on delete cascade,
  unique (shift_id, student_id)
);
create table expenses (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  titel text not null, betrag numeric(9,2) not null, created_at timestamptz not null default now()
);
create table tasks (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  titel text not null, student_id uuid references students(id) on delete set null,
  faellig date, erledigt boolean not null default false
);
create table seatplans (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null unique references events(id) on delete cascade,
  data jsonb not null
);

create or replace function public.my_id() returns uuid language sql stable security definer set search_path = public as
$$ select id from students where user_id = auth.uid() $$;
create or replace function public.my_role() returns text language sql stable security definer set search_path = public as
$$ select rolle from students where user_id = auth.uid() $$;
create or replace function public.is_member() returns boolean language sql stable security definer set search_path = public as
$$ select my_role() is not null $$;
create or replace function public.is_staff() returns boolean language sql stable security definer set search_path = public as
$$ select coalesce(my_role() in ('helfer','komitee','admin'), false) $$;
create or replace function public.is_komitee() returns boolean language sql stable security definer set search_path = public as
$$ select coalesce(my_role() in ('komitee','admin'), false) $$;

create or replace function public.guard_students() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if; 
  if tg_op = 'INSERT' then
    if new.user_id is not null then raise exception 'Nicht erlaubt'; end if;
    if new.rolle <> 'schueler' and coalesce(my_role(),'') <> 'admin' then raise exception 'Nur Admins vergeben Rollen'; end if;
  else
    if new.rolle is distinct from old.rolle and coalesce(my_role(),'') <> 'admin' then raise exception 'Nur Admins vergeben Rollen'; end if;
    if new.user_id is distinct from old.user_id and new.user_id is not null and new.user_id <> auth.uid() then raise exception 'Nicht erlaubt'; end if;
  end if;
  return new;
end $$;
create trigger students_guard before insert or update on students for each row execute function guard_students();
do $$ declare t text; begin
  foreach t in array array['students','settings','events','ticket_orders','products','sales','tickets','polls','poll_votes','shifts','shift_assignments','expenses','tasks','seatplans'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from anon', t);
    execute format('grant select, insert, update, delete on %I to authenticated', t);
  end loop;
  foreach t in array array['events','ticket_orders','products','polls','shifts','shift_assignments','expenses','tasks','seatplans','settings','poll_votes'] loop
    execute format('create policy komitee_all on %I for all to authenticated using (is_komitee()) with check (is_komitee())', t);
  end loop;
  foreach t in array array['events','settings','polls','shifts','products'] loop
    execute format('create policy member_read on %I for select to authenticated using (is_member())', t);
  end loop;
end $$;
revoke insert, update, delete on tickets from authenticated;
create policy tickets_read on tickets for select to authenticated using (is_komitee() or student_id = my_id());

create policy students_admin on students for all to authenticated using (my_role() = 'admin') with check (my_role() = 'admin');
create policy students_komitee on students for all to authenticated
  using (my_role() = 'komitee' and rolle = 'schueler') with check (my_role() = 'komitee' and rolle = 'schueler');
create policy students_self on students for select to authenticated using (user_id = auth.uid());

create policy orders_own on ticket_orders for select to authenticated using (student_id = my_id());
create policy votes_own on poll_votes for select to authenticated using (student_id = my_id());
create policy assign_own on shift_assignments for select to authenticated using (is_member());
create policy tasks_own on tasks for select to authenticated using (student_id = my_id());
create policy sales_staff on sales for select to authenticated using (is_staff());
create policy sales_update on sales for update to authenticated using (is_staff()) with check (is_staff());
create policy sales_delete on sales for delete to authenticated using (is_komitee());
revoke insert on sales from authenticated;
revoke update on sales from authenticated;
grant update (bezahlt, geliefert) on sales to authenticated;

create or replace function public.student_names() returns table(id uuid, vorname text, nachname text, klasse text)
language sql stable security definer set search_path = public as
$$ select id, vorname, nachname, klasse from students where is_member() $$;

create or replace function public.claim_code(p_code text) returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet'; end if;
  if my_id() is not null then return; end if;
  update students set user_id = auth.uid() where code = upper(p_code) and user_id is null;
  if not found then raise exception 'Code ungültig oder schon benutzt'; end if;
end $$;

create or replace function public.order_tickets(p_event uuid, p_anzahl int) returns void language plpgsql security definer set search_path = public as $$
declare e events; me uuid := my_id(); have int;
begin
  if me is null then raise exception 'Nicht angemeldet'; end if;
  select * into e from events where id = p_event;
  if e.id is null or not e.bestellung_offen then raise exception 'Bestellung ist geschlossen'; end if;
  if p_anzahl is null or p_anzahl < 0 or p_anzahl > e.max_tickets then raise exception 'Maximal % Tickets', e.max_tickets; end if;
  select freigeschaltet into have from ticket_orders where event_id = p_event and student_id = me;
  if p_anzahl < coalesce(have,0) then raise exception 'Bereits freigeschaltete Tickets können nur vom Komitee storniert werden'; end if;
  insert into ticket_orders(event_id, student_id, anzahl) values (p_event, me, p_anzahl)
  on conflict (event_id, student_id) do update set anzahl = excluded.anzahl;
end $$;

create or replace function public.set_released(p_order uuid, p_anzahl int) returns void language plpgsql security definer set search_path = public as $$
declare o ticket_orders; s students; have int;
begin
  if not is_komitee() then raise exception 'Nicht erlaubt'; end if;
  select * into o from ticket_orders where id = p_order for update;
  if o.id is null or p_anzahl is null or p_anzahl < 0 or p_anzahl > o.anzahl then raise exception 'Ungültige Anzahl'; end if;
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

create or replace function public.create_sale(p_product uuid, p_menge int, p_vorname text, p_nachname text, p_klasse text,
  p_an_name text, p_an_klasse text, p_nachricht text, p_bezahlt boolean) returns uuid language plpgsql security definer set search_path = public as $$
declare p products; sid uuid;
begin
  if not is_staff() then raise exception 'Nicht erlaubt'; end if;
  select * into p from products where id = p_product;
  if p.id is null then raise exception 'Produkt fehlt'; end if;
  insert into sales(event_id, product_id, produkt, menge, summe, vorname, nachname, klasse, an_name, an_klasse, nachricht, bezahlt)
  values (p.event_id, p.id, p.name, p_menge, p.preis * p_menge, p_vorname, p_nachname, p_klasse, p_an_name, p_an_klasse, p_nachricht, p_bezahlt) returning id into sid;
  if p.ist_ticket then
    insert into tickets(event_id, sale_id, inhaber, klasse)
    select p.event_id, sid, coalesce(nullif(trim(p_vorname || ' ' || p_nachname), ''), 'Abendkasse'), p_klasse from generate_series(1, p_menge);
  end if;
  return sid;
end $$;

create or replace function public.sale_tickets(p_sale uuid) returns setof tickets language sql stable security definer set search_path = public as
$$ select * from tickets where sale_id = p_sale and is_staff() $$;

create or replace function public.check_in(p_token text, p_event uuid) returns json language plpgsql security definer set search_path = public as $$
declare t tickets; paid boolean;
begin
  if not is_staff() then raise exception 'Nicht erlaubt'; end if;
  select * into t from tickets where token::text = lower(p_token) for update;
  if t.id is null then return json_build_object('status','unbekannt'); end if;
  if t.event_id <> p_event then return json_build_object('status','falsches_event','inhaber',t.inhaber); end if;
  if t.sale_id is not null then
    select bezahlt into paid from sales where id = t.sale_id;
    if not paid then return json_build_object('status','unbezahlt','inhaber',t.inhaber,'klasse',t.klasse); end if;
  end if;
  if t.eingecheckt_am is not null then return json_build_object('status','benutzt','inhaber',t.inhaber,'klasse',t.klasse,'am',t.eingecheckt_am); end if;
  update tickets set eingecheckt_am = now() where id = t.id;
  return json_build_object('status','ok','inhaber',t.inhaber,'klasse',t.klasse);
end $$;

create or replace function public.vote(p_poll uuid, p_auswahl int[]) returns void language plpgsql security definer set search_path = public as $$
declare p polls; me uuid := my_id(); n int;
begin
  if me is null then raise exception 'Nicht angemeldet'; end if;
  select * into p from polls where id = p_poll;
  if p.id is null or not p.offen then raise exception 'Umfrage ist geschlossen'; end if;
  n := jsonb_array_length(p.optionen);
  if coalesce(cardinality(p_auswahl),0) = 0 or (not p.mehrfach and cardinality(p_auswahl) > 1)
     or exists (select 1 from unnest(p_auswahl) x where x is null or x < 0 or x >= n) then raise exception 'Ungültige Auswahl'; end if;
  insert into poll_votes(poll_id, student_id, auswahl) values (p_poll, me, p_auswahl)
  on conflict (poll_id, student_id) do update set auswahl = excluded.auswahl;
end $$;

create or replace function public.join_shift(p_shift uuid) returns void language plpgsql security definer set search_path = public as $$
declare s shifts; me uuid := my_id();
begin
  if me is null then raise exception 'Nicht angemeldet'; end if;
  select * into s from shifts where id = p_shift for update;
  if s.id is null then raise exception 'Schicht fehlt'; end if;
  if (select count(*) from shift_assignments where shift_id = p_shift) >= s.plaetze then raise exception 'Schicht ist voll'; end if;
  insert into shift_assignments(shift_id, student_id) values (p_shift, me) on conflict do nothing;
end $$;
create or replace function public.leave_shift(p_shift uuid) returns void language sql security definer set search_path = public as
$$ delete from shift_assignments where shift_id = p_shift and student_id = my_id() $$;

create or replace function public.finish_task(p_task uuid, p_done boolean) returns void language sql security definer set search_path = public as
$$ update tasks set erledigt = p_done where id = p_task and (student_id = my_id() or is_komitee()) $$;

create or replace function public.create_first_admin(p_vorname text, p_nachname text) returns text language plpgsql security definer set search_path = public as $$
declare c text;
begin
  insert into students(vorname, nachname, rolle) values (p_vorname, p_nachname, 'admin') returning code into c;
  return c;
end $$;

revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
revoke execute on function create_first_admin(text,text) from authenticated;
