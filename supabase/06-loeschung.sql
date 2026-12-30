create extension if not exists pg_cron;

create or replace function public.loesche_alte_daten() returns void language plpgsql security definer set search_path = public as $$
begin
  delete from auth.users where id in (select user_id from students where created_at < now() - interval '12 months' and user_id is not null);
  delete from students where created_at < now() - interval '12 months';
  delete from events where created_at < now() - interval '12 months';  
  delete from sales where created_at < now() - interval '12 months';
  delete from announcements where created_at < now() - interval '12 months';
  delete from sponsors where created_at < now() - interval '12 months';
end $$;
revoke execute on function public.loesche_alte_daten() from public, anon, authenticated;

select cron.schedule('abi-loeschung', '0 3 * * *', 'select public.loesche_alte_daten()');
