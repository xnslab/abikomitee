alter table settings add column if not exists logo text not null default '' check (length(logo) < 400000);

create or replace function public.public_branding() returns json language sql stable security definer set search_path = public as
$$ select json_build_object('app_name', app_name, 'logo', logo) from settings where id = 1 $$;
revoke execute on function public.public_branding() from public;
grant execute on function public.public_branding() to anon, authenticated;
