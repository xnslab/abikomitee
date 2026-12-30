alter table students add column if not exists benutzername text unique;

create or replace function public.name_teil(p text) returns text language sql immutable set search_path = public as $$
  select left(trim(both '-' from regexp_replace(regexp_replace(
    translate(replace(replace(replace(replace(lower(replace(replace(replace(p,'Ä','ae'),'Ö','oe'),'Ü','ue')),'ä','ae'),'ö','oe'),'ü','ue'),'ß','ss'),
      'áàâãåéèêëíìîïóòôõøúùûçćčñńšśžźżýłđğş', 'aaaaaeeeeiiiiooooouuucccnnsszzzyldgs'),
    '[\s_-]+', '-', 'g'), '[^a-z0-9-]', '', 'g')), 30)
$$;

create or replace function public.setze_benutzername(p_student uuid) returns text language plpgsql security definer set search_path = public as $$
declare s students; basis text; name text; i int := 1;
begin
  perform pg_advisory_xact_lock(hashtext('benutzername'));
  select * into s from students where id = p_student;
  if s.benutzername is not null then return s.benutzername; end if;
  basis := coalesce(nullif(name_teil(s.vorname), ''), 'x') || '.' || coalesce(nullif(name_teil(s.nachname), ''), 'x');
  name := basis;
  while exists (select 1 from students where benutzername = name) loop i := i + 1; name := basis || i; end loop;
  update students set benutzername = name where id = s.id;
  return name;
end $$;
revoke execute on function public.setze_benutzername(uuid) from public, anon, authenticated;

create or replace function public.login_name(p_code text) returns text language plpgsql security definer set search_path = public as $$
declare sid uuid; name text;
begin
  select id into sid from students where code = upper(p_code) and user_id is null;
  if sid is null then raise exception 'Code ungültig oder schon benutzt'; end if;
  name := setze_benutzername(sid);

  delete from auth.users u where lower(u.email) = name || '@abi.neunjanis.xyz'
    and not exists (select 1 from students where user_id = u.id);
  return name;
end $$;
revoke execute on function public.login_name(text) from public;
grant execute on function public.login_name(text) to anon, authenticated;

do $$ declare s record; mail text; begin
  for s in select id, user_id from students where user_id is not null order by created_at, id loop
    mail := setze_benutzername(s.id) || '@abi.neunjanis.xyz';
    delete from auth.users u where lower(u.email) = mail and u.id <> s.user_id
      and not exists (select 1 from students where user_id = u.id);
    update auth.users set email = mail where id = s.user_id;
    update auth.identities set identity_data = identity_data || jsonb_build_object('email', mail)
      where user_id = s.user_id and provider = 'email';
  end loop;
end $$;
