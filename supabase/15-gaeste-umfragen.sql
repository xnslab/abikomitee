create or replace function public.create_guest_tickets(p_event uuid, p_name text, p_klasse text, p_menge int, p_preis numeric, p_bezahlt boolean) returns uuid
language plpgsql security definer set search_path = public as $$
declare sid uuid; nam text := trim(coalesce(p_name, '')); kl text := trim(coalesce(p_klasse, ''));
begin
  if not is_komitee() then raise exception 'Nicht erlaubt'; end if;
  if not exists (select 1 from events where id = p_event) then raise exception 'Event fehlt'; end if;
  if nam = '' or length(nam) > 100 or length(kl) > 60 then raise exception 'Bitte einen Namen eingeben'; end if;
  if p_menge is null or p_menge < 1 or p_menge > 50 then raise exception 'Bitte eine Anzahl von 1 bis 50 eingeben'; end if;
  if p_preis is null or p_preis < 0 or p_preis > 9999 then raise exception 'Ungültiger Preis'; end if;
  insert into sales(event_id, produkt, menge, summe, vorname, klasse, bezahlt)
  values (p_event, 'Gästeticket', p_menge, p_preis * p_menge, nam, kl, p_bezahlt or p_preis = 0) returning id into sid;
  insert into tickets(event_id, sale_id, inhaber, klasse) select p_event, sid, nam, kl from generate_series(1, p_menge);
  return sid;
end $$;
revoke execute on function create_guest_tickets(uuid,text,text,int,numeric,boolean) from public, anon;
grant execute on function create_guest_tickets(uuid,text,text,int,numeric,boolean) to authenticated;

alter table polls
  add column if not exists typ text not null default 'auswahl' check (typ in ('auswahl','rang','skala','text')),
  add column if not exists max_auswahl int check (max_auswahl > 0),
  add column if not exists eigene boolean not null default false,
  add column if not exists offen_bis timestamptz,
  add column if not exists ergebnis text not null default 'komitee' check (ergebnis in ('komitee','abgestimmt','alle')),
  add column if not exists anonym boolean not null default false;
alter table poll_votes add column if not exists antwort text check (length(antwort) <= 1000);

drop policy if exists komitee_all on poll_votes;
drop policy if exists komitee_read on poll_votes;
create policy komitee_read on poll_votes for select to authenticated
  using (is_komitee() and exists (select 1 from polls p where p.id = poll_id and not p.anonym));

create or replace function public.guard_polls() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from poll_votes where poll_id = old.id) then
    if old.anonym and not new.anonym then raise exception 'Es gibt schon Stimmen, die Umfrage bleibt anonym'; end if;
    if new.typ <> old.typ then raise exception 'Die Art kann nach der ersten Stimme nicht mehr geändert werden'; end if;
  end if;
  return new;
end $$;
drop trigger if exists polls_guard on polls;
create trigger polls_guard before update on polls for each row execute function guard_polls();

drop function if exists public.vote(uuid, int[]);
create or replace function public.vote(p_poll uuid, p_auswahl int[], p_antwort text default null) returns void language plpgsql security definer set search_path = public as $$
declare p polls; me uuid := my_id(); n int; i int; a int[] := coalesce(p_auswahl, '{}'); txt text := nullif(trim(p_antwort), '');
begin
  if me is null then raise exception 'Nicht angemeldet'; end if;
  select * into p from polls where id = p_poll for update;
  if p.id is null or not p.offen or (p.offen_bis is not null and now() >= p.offen_bis) then raise exception 'Umfrage ist geschlossen'; end if;
  n := jsonb_array_length(p.optionen);
  if p.typ = 'text' then
    if txt is null then raise exception 'Bitte etwas schreiben'; end if;
    if length(txt) > 1000 then raise exception 'Höchstens 1000 Zeichen'; end if;
    a := '{}';
  elsif p.typ = 'skala' then
    if cardinality(a) <> 1 or a[1] is null or a[1] not between 1 and 5 then raise exception 'Ungültige Auswahl'; end if;
    txt := null;
  else
    if p.typ = 'auswahl' and txt is not null then
      if not p.eigene then raise exception 'Eigene Antworten sind nicht erlaubt'; end if;
      if length(txt) > 80 then raise exception 'Höchstens 80 Zeichen'; end if;
      select o.nr - 1 into i from jsonb_array_elements_text(p.optionen) with ordinality o(t, nr) where lower(o.t) = lower(txt) limit 1;
      if i is null then
        if n >= 40 then raise exception 'Es gibt schon zu viele Antworten'; end if;
        update polls set optionen = optionen || to_jsonb(txt) where id = p.id;
        i := n; n := n + 1;
      end if;
      a := case when p.mehrfach then array_remove(a, i) || i else array[i] end;
    end if;
    if cardinality(a) = 0 or exists (select 1 from unnest(a) x where x is null or x < 0 or x >= n)
       or (select count(distinct x) from unnest(a) x) <> cardinality(a) then raise exception 'Ungültige Auswahl'; end if;
    if p.typ = 'auswahl' and not p.mehrfach and cardinality(a) > 1 then raise exception 'Nur eine Antwort möglich'; end if;
    if p.typ = 'auswahl' and p.mehrfach and cardinality(a) > p.max_auswahl then raise exception 'Höchstens % Antworten', p.max_auswahl; end if;
    txt := null;
  end if;
  insert into poll_votes(poll_id, student_id, auswahl, antwort) values (p_poll, me, a, txt)
  on conflict (poll_id, student_id) do update set auswahl = excluded.auswahl, antwort = excluded.antwort;
end $$;

create or replace function public.poll_results(p_event uuid) returns json language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(json_build_object('id', p.id, 'stimmen', (select count(*) from poll_votes v where v.poll_id = p.id),
    'zahlen', case p.typ
      when 'text' then '[]'::json
      when 'skala' then (select json_agg((select count(*) from poll_votes v where v.poll_id = p.id and v.auswahl[1] = k) order by k) from generate_series(1, 5) k)
      when 'rang' then (select json_agg((select coalesce(sum(jsonb_array_length(p.optionen) - u.nr + 1), 0) from poll_votes v, unnest(v.auswahl) with ordinality u(x, nr) where v.poll_id = p.id and u.x = k) order by k)
        from generate_series(0, jsonb_array_length(p.optionen) - 1) k)
      else (select json_agg((select count(*) from poll_votes v where v.poll_id = p.id and k = any(v.auswahl)) order by k) from generate_series(0, jsonb_array_length(p.optionen) - 1) k) end,
    'texte', case when p.typ = 'text' then (select json_agg(v.antwort order by lower(v.antwort)) from poll_votes v where v.poll_id = p.id) end)), '[]'::json)
  from polls p
  where p.event_id = p_event and is_member() and (is_komitee() or (p.typ <> 'text' and (p.ergebnis = 'alle' or (p.ergebnis = 'abgestimmt'
    and (not p.offen or p.offen_bis <= now() or exists (select 1 from poll_votes v where v.poll_id = p.id and v.student_id = my_id()))))))
$$;

create or replace function public.poll_remove_option(p_poll uuid, p_index int) returns void language plpgsql security definer set search_path = public as $$
declare p polls;
begin
  if not is_komitee() then raise exception 'Nicht erlaubt'; end if;
  select * into p from polls where id = p_poll for update;
  if p.id is null or p.typ not in ('auswahl','rang') or p_index is null or p_index < 0 or p_index >= jsonb_array_length(p.optionen) then raise exception 'Antwort fehlt'; end if;
  if jsonb_array_length(p.optionen) <= 2 then raise exception 'Mindestens zwei Antworten müssen bleiben'; end if;
  update polls set optionen = optionen - p_index where id = p.id;
  update poll_votes v set auswahl = coalesce((select array_agg(case when u.x > p_index then u.x - 1 else u.x end order by u.nr) from unnest(v.auswahl) with ordinality u(x, nr) where u.x <> p_index), '{}') where v.poll_id = p.id;
  delete from poll_votes where poll_id = p.id and cardinality(auswahl) = 0;
end $$;

revoke execute on function vote(uuid,int[],text), poll_results(uuid), poll_remove_option(uuid,int), guard_polls() from public, anon;
grant execute on function vote(uuid,int[],text), poll_results(uuid), poll_remove_option(uuid,int) to authenticated;
