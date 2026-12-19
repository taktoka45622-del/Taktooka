begin;

create or replace function tkt_private.admin_restaurants(p_action text,p_data jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path=''
as $$
declare
 u uuid:=auth.uid();
 rid uuid:=coalesce(nullif(p_data->>'restaurant_id',''),nullif(p_data->>'id',''))::uuid;
 iid uuid:=nullif(p_data->>'item_id','')::uuid;
 v_restaurant tkt_private.restaurants;
 category_name text:=nullif(trim(p_data->>'category'),'');
begin
 if u is null then raise exception 'AUTH_REQUIRED';end if;
 if not tkt_private.is_admin() then raise exception 'ADMIN_REQUIRED';end if;
 if not exists(select 1 from public.tkt_profiles where user_id=u and not blocked and deleted_at is null) then raise exception 'ACCOUNT_BLOCKED';end if;

 if p_action='list' then
  return coalesce((
   select jsonb_agg(to_jsonb(x) order by x.created_at desc)
   from (
    select restaurant_row.id,restaurant_row.name,restaurant_row.phone,
     restaurant_row.address,restaurant_row.open,restaurant_row.created_at,
     profile_row.name as owner_name,profile_row.phone as owner_phone,
     (select count(*) from tkt_private.restaurant_items item_row
      where item_row.restaurant_id=restaurant_row.id) as item_count
    from tkt_private.restaurants restaurant_row
    left join public.tkt_profiles profile_row
      on profile_row.user_id=restaurant_row.owner_id
   ) x
  ),'[]'::jsonb);

 elsif p_action='detail' then
  select * into v_restaurant
  from tkt_private.restaurants restaurant_row
  where restaurant_row.id=rid;
  if not found then raise exception 'RESTAURANT_NOT_FOUND';end if;

  return jsonb_build_object(
   'restaurant',to_jsonb(v_restaurant)||jsonb_build_object(
    'owner_name',(select profile_row.name from public.tkt_profiles profile_row where profile_row.user_id=v_restaurant.owner_id),
    'owner_phone',(select profile_row.phone from public.tkt_profiles profile_row where profile_row.user_id=v_restaurant.owner_id)
   ),
   'categories',coalesce((
    select jsonb_agg(category_row.name order by category_row.name)
    from (
     select distinct trim(category_value) as name
     from (
      select case when jsonb_typeof(menu_value)='object'
       then coalesce(menu_value->>'name',menu_value->>'title')
       else trim(both '"' from menu_value::text) end as category_value
      from jsonb_array_elements(coalesce(v_restaurant.menu_categories,'[]'::jsonb)) menu_value
      union all
      select item_row.category
      from tkt_private.restaurant_items item_row
      where item_row.restaurant_id=v_restaurant.id
     ) category_values
     where nullif(trim(category_value),'') is not null
    ) category_row
   ),'[]'::jsonb),
   'items',coalesce((
    select jsonb_agg(to_jsonb(item_row) order by item_row.sort_order,item_row.name)
    from tkt_private.restaurant_items item_row
    where item_row.restaurant_id=v_restaurant.id
   ),'[]'::jsonb)
  );

 elsif p_action='delete_item' then
  if rid is null or iid is null then raise exception 'INVALID_ITEM';end if;
  delete from tkt_private.restaurant_items item_row
  where item_row.id=iid and item_row.restaurant_id=rid;
  if not found then raise exception 'ITEM_NOT_FOUND';end if;
  return jsonb_build_object('ok',true);

 elsif p_action='delete_category' then
  if rid is null or category_name is null then raise exception 'INVALID_CATEGORY';end if;
  update tkt_private.restaurants restaurant_row
  set menu_categories=coalesce((
   select jsonb_agg(menu_value order by ord)
   from jsonb_array_elements(coalesce(restaurant_row.menu_categories,'[]'::jsonb))
    with ordinality as category_values(menu_value,ord)
   where lower(trim(case when jsonb_typeof(menu_value)='object'
    then coalesce(menu_value->>'name',menu_value->>'title','')
    else trim(both '"' from menu_value::text) end))<>lower(category_name)
  ),'[]'::jsonb)
  where restaurant_row.id=rid;
  delete from tkt_private.restaurant_items item_row
  where item_row.restaurant_id=rid
   and lower(trim(coalesce(item_row.category,'')))=lower(category_name);
  return jsonb_build_object('ok',true);

 elsif p_action='delete_restaurant' then
  if rid is null then raise exception 'RESTAURANT_NOT_FOUND';end if;
  delete from tkt_private.restaurants restaurant_row
  where restaurant_row.id=rid;
  if not found then raise exception 'RESTAURANT_NOT_FOUND';end if;
  return jsonb_build_object('ok',true);
 end if;

 raise exception 'INVALID_ACTION';
end
$$;

revoke all on function tkt_private.admin_restaurants(text,jsonb) from public,anon,authenticated;

create or replace function public.tkt_admin_restaurants(p_action text,p_data jsonb default '{}'::jsonb)
returns jsonb
language sql
security definer
set search_path=''
as $$ select tkt_private.admin_restaurants(p_action,p_data) $$;

revoke all on function public.tkt_admin_restaurants(text,jsonb) from public,anon;
grant execute on function public.tkt_admin_restaurants(text,jsonb) to authenticated;

commit;
