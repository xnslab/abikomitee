alter table polls add column if not exists teilen uuid unique, add column if not exists nur_link boolean not null default false;
alter table poll_votes alter column student_id drop not null,
  add column if not exists geraet text,
  add column if not exists gast_name text check (length(gast_name) <= 60);
alter table poll_votes drop constraint if exists poll_votes_wer, add constraint poll_votes_wer check ((student_id is null) <> (geraet is null));
create unique index if not exists poll_votes_geraet on poll_votes(poll_id, geraet) where geraet is not null;

create or replace function public.vote_speichern(p polls, p_me uuid, p_geraet text, p_name text, p_auswahl int[], p_antwort text) returns void language plpgsql security definer set search_path = public as $$
declare n int; i int; a int[] := coalesce(p_auswahl, '{}'); txt text := nullif(trim(p_antwort), '');
begin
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
  if p_me is not null then
    insert into poll_votes(poll_id, student_id, auswahl, antwort) values (p.id, p_me, a, txt)
    on conflict (poll_id, student_id) do update set auswahl = excluded.auswahl, antwort = excluded.antwort;
  else
    insert into poll_votes(poll_id, geraet, gast_name, auswahl, antwort) values (p.id, p_geraet, p_name, a, txt)
    on conflict (poll_id, geraet) where geraet is not null do update set auswahl = excluded.auswahl, antwort = excluded.antwort, gast_name = excluded.gast_name;
  end if;
end $$;

create or replace function public.vote(p_poll uuid, p_auswahl int[], p_antwort text default null) returns void language plpgsql security definer set search_path = public as $$
declare p polls; me uuid := my_id();
begin
  if me is null then raise exception 'Nicht angemeldet'; end if;
  select * into p from polls where id = p_poll for update;
  perform vote_speichern(p, me, null, null, p_auswahl, p_antwort);
end $$;

create or replace function public.poll_zahlen(p polls) returns json language sql stable security definer set search_path = public as $$
  select json_build_object('id', p.id, 'stimmen', (select count(*) from poll_votes v where v.poll_id = p.id),
    'gaeste', (select count(*) from poll_votes v where v.poll_id = p.id and v.student_id is null),
    'zahlen', case p.typ
      when 'text' then '[]'::json
      when 'skala' then (select json_agg((select count(*) from poll_votes v where v.poll_id = p.id and v.auswahl[1] = k) order by k) from generate_series(1, 5) k)
      when 'rang' then (select json_agg((select coalesce(sum(jsonb_array_length(p.optionen) - u.nr + 1), 0) from poll_votes v, unnest(v.auswahl) with ordinality u(x, nr) where v.poll_id = p.id and u.x = k) order by k)
        from generate_series(0, jsonb_array_length(p.optionen) - 1) k)
      else (select json_agg((select count(*) from poll_votes v where v.poll_id = p.id and k = any(v.auswahl)) order by k) from generate_series(0, jsonb_array_length(p.optionen) - 1) k) end,
    'texte', case when p.typ = 'text' then (select json_agg(v.antwort order by lower(v.antwort)) from poll_votes v where v.poll_id = p.id) end)
$$;
create or replace function public.poll_results(p_event uuid) returns json language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(poll_zahlen(p)), '[]'::json) from polls p
  where p.event_id = p_event and is_member() and (is_komitee() or (p.typ <> 'text' and (p.ergebnis = 'alle' or (p.ergebnis = 'abgestimmt'
    and (not p.offen or p.offen_bis <= now() or exists (select 1 from poll_votes v where v.poll_id = p.id and v.student_id = my_id()))))))
$$;

create or replace function public.shared_poll(p_token uuid, p_geraet uuid) returns json language plpgsql stable security definer set search_path = public as $$
declare p polls; v poll_votes; me uuid := my_id();
begin
  select * into p from polls where teilen = p_token;
  if p.id is null then return null; end if;
  if me is not null then select * into v from poll_votes where poll_id = p.id and student_id = me;
  else select * into v from poll_votes where poll_id = p.id and geraet = md5(p_geraet::text); end if;
  return json_build_object(
    'umfrage', json_build_object('id', p.id, 'frage', p.frage, 'typ', p.typ, 'optionen', p.optionen, 'mehrfach', p.mehrfach, 'max_auswahl', p.max_auswahl, 'eigene', p.eigene, 'anonym', p.anonym, 'offen', p.offen, 'offen_bis', p.offen_bis),
    'event', (select titel from events where id = p.event_id), 'konto', me is not null,
    'stimme', case when v.id is not null then json_build_object('auswahl', v.auswahl, 'antwort', v.antwort, 'name', v.gast_name) end,
    'ergebnis', case when p.typ <> 'text' and (p.ergebnis = 'alle' or (p.ergebnis = 'abgestimmt' and (v.id is not null or not p.offen or coalesce(p.offen_bis <= now(), false)))) then poll_zahlen(p) end);
end $$;
create or replace function public.shared_vote(p_token uuid, p_geraet uuid, p_name text, p_auswahl int[], p_antwort text) returns void language plpgsql security definer set search_path = public as $$
declare p polls; me uuid := my_id(); nam text := nullif(trim(p_name), ''); g text := md5(p_geraet::text);
begin
  select * into p from polls where teilen = p_token for update;
  if p.id is null then raise exception 'Diesen Link gibt es nicht mehr'; end if;
  if me is null then
    if g is null then raise exception 'Ungültige Anfrage'; end if;
    if p.anonym then nam := null;
    elsif nam is null or length(nam) > 60 then raise exception 'Bitte deinen Namen eingeben'; end if;
    if (select count(*) from poll_votes where poll_id = p.id) >= 3000 and not exists (select 1 from poll_votes where poll_id = p.id and geraet = g) then raise exception 'Es gibt schon zu viele Stimmen'; end if;
  end if;
  perform vote_speichern(p, me, g, nam, p_auswahl, p_antwort);
end $$;

revoke execute on function vote_speichern(polls,uuid,text,text,int[],text), poll_zahlen(polls) from public, anon, authenticated;
revoke execute on function vote(uuid,int[],text), poll_results(uuid), shared_poll(uuid,uuid), shared_vote(uuid,uuid,text,int[],text) from public, anon;
grant execute on function vote(uuid,int[],text), poll_results(uuid) to authenticated;
grant execute on function shared_poll(uuid,uuid), shared_vote(uuid,uuid,text,int[],text) to anon, authenticated;
