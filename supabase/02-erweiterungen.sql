
create table announcements (
  id uuid primary key default gen_random_uuid(),
  titel text not null, text text not null default '', created_at timestamptz not null default now()
);
create table sponsors (
  id uuid primary key default gen_random_uuid(),
  firma text not null, kontakt text not null default '', notiz text not null default '',
  status text not null default 'offen' check (status in ('offen','angefragt','zugesagt','bezahlt','abgesagt')),
  betrag numeric(9,2) not null default 0,
  student_id uuid references students(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table shift_assignments add column tausch boolean not null default false;
alter table settings add column austragen_erlaubt boolean not null default true;

do $$ declare t text; begin
  foreach t in array array['announcements','sponsors'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from anon', t);
    execute format('grant select, insert, update, delete on %I to authenticated', t);
  end loop;
  foreach t in array array['announcements','sponsors'] loop
    execute format('create policy komitee_all on %I for all to authenticated using (is_komitee()) with check (is_komitee())', t);
  end loop;
end $$;
create policy member_read on announcements for select to authenticated using (is_member());
create or replace function public.leave_shift(p_shift uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not (select austragen_erlaubt from settings where id = 1) then raise exception 'Austragen ist gesperrt – bitte zum Tausch anbieten'; end if;
  delete from shift_assignments where shift_id = p_shift and student_id = my_id();
end $$;

create or replace function public.offer_shift(p_shift uuid, p_offer boolean) returns void language sql security definer set search_path = public as
$$ update shift_assignments set tausch = p_offer where shift_id = p_shift and student_id = my_id() $$;

create or replace function public.take_shift(p_assignment uuid) returns void language plpgsql security definer set search_path = public as $$
declare a shift_assignments; s shifts; me uuid := my_id();
begin
  if me is null then raise exception 'Nicht angemeldet'; end if;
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

revoke execute on function leave_shift(uuid), offer_shift(uuid,boolean), take_shift(uuid) from public, anon;
grant execute on function leave_shift(uuid), offer_shift(uuid,boolean), take_shift(uuid) to authenticated;
