alter table polls add column if not exists kurz text unique check (kurz ~ '^[a-z0-9]{6,12}$');
drop function if exists public.shared_poll(uuid, uuid);
drop function if exists public.shared_vote(uuid, uuid, text, int[], text);
create or replace function public.shared_poll(p_token text, p_geraet uuid) returns json language plpgsql stable security definer set search_path = public as $$
declare p polls; v poll_votes; me uuid := my_id();
begin
  select * into p from polls where kurz = lower(p_token) or teilen::text = lower(p_token);
  if p.id is null then return null; end if;
  if me is not null then select * into v from poll_votes where poll_id = p.id and student_id = me;
  else select * into v from poll_votes where poll_id = p.id and geraet = md5(p_geraet::text); end if;
  return json_build_object(
    'umfrage', json_build_object('id', p.id, 'frage', p.frage, 'typ', p.typ, 'optionen', p.optionen, 'mehrfach', p.mehrfach, 'max_auswahl', p.max_auswahl, 'eigene', p.eigene, 'anonym', p.anonym, 'offen', p.offen, 'offen_bis', p.offen_bis),
    'event', (select titel from events where id = p.event_id), 'konto', me is not null,
    'stimme', case when v.id is not null then json_build_object('auswahl', v.auswahl, 'antwort', v.antwort, 'name', v.gast_name) end,
    'ergebnis', case when p.typ <> 'text' and (p.ergebnis = 'alle' or (p.ergebnis = 'abgestimmt' and (v.id is not null or not p.offen or coalesce(p.offen_bis <= now(), false)))) then poll_zahlen(p) end);
end $$;
create or replace function public.shared_vote(p_token text, p_geraet uuid, p_name text, p_auswahl int[], p_antwort text) returns void language plpgsql security definer set search_path = public as $$
declare p polls; me uuid := my_id(); nam text := nullif(trim(p_name), ''); g text := md5(p_geraet::text);
begin
  select * into p from polls where kurz = lower(p_token) or teilen::text = lower(p_token) for update;
  if p.id is null then raise exception 'Diesen Link gibt es nicht mehr'; end if;
  if me is null then
    if g is null then raise exception 'Ungültige Anfrage'; end if;
    if p.anonym then nam := null;
    elsif nam is null or length(nam) > 60 then raise exception 'Bitte deinen Namen eingeben'; end if;
    if (select count(*) from poll_votes where poll_id = p.id) >= 3000 and not exists (select 1 from poll_votes where poll_id = p.id and geraet = g) then raise exception 'Es gibt schon zu viele Stimmen'; end if;
  end if;
  perform vote_speichern(p, me, g, nam, p_auswahl, p_antwort);
end $$;
revoke execute on function shared_poll(text,uuid), shared_vote(text,uuid,text,int[],text) from public, anon;
grant execute on function shared_poll(text,uuid), shared_vote(text,uuid,text,int[],text) to anon, authenticated;
