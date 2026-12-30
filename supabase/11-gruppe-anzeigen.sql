create or replace function public.check_in(p_token text, p_event uuid) returns json language plpgsql security definer set search_path = public as $$
declare t tickets; paid boolean; g uuid; n int;
begin
  if not is_staff() then raise exception 'Nicht erlaubt'; end if;
  select * into t from tickets where token::text = lower(p_token) for update;
  if t.id is null then return json_build_object('status','unbekannt'); end if;
  if t.event_id <> p_event then return json_build_object('status','falsches_event','inhaber',t.inhaber); end if;
  g := coalesce(t.order_id, t.sale_id);
  select count(*) into n from tickets where order_id = g or sale_id = g;
  if t.sale_id is not null then
    select bezahlt into paid from sales where id = t.sale_id;
    if not paid then return json_build_object('status','unbezahlt','inhaber',t.inhaber,'klasse',t.klasse,'gruppe',g,'anzahl',n); end if;
  end if;
  if t.eingecheckt_am is not null then return json_build_object('status','benutzt','inhaber',t.inhaber,'klasse',t.klasse,'am',t.eingecheckt_am,'gruppe',g,'anzahl',n); end if;
  update tickets set eingecheckt_am = now() where id = t.id;
  return json_build_object('status','ok','inhaber',t.inhaber,'klasse',t.klasse,'gruppe',g,'anzahl',n);
end $$;
