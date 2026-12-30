
drop table if exists idea_likes, ideas;
create table dismissed (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null default my_id() references students(id) on delete cascade,
  ref_id uuid not null,
  unique (student_id, ref_id)
);
alter table dismissed enable row level security;
revoke all on dismissed from anon;
grant select, insert, delete on dismissed to authenticated;
create policy dismissed_own on dismissed for all to authenticated using (student_id = my_id()) with check (student_id = my_id());
