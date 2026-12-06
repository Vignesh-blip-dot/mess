-- Standalone migration to enable editing saved daily stock usage directly in DailyUsageView.
-- Safe to run once after daily_sheet_migration.sql on either the live dynamic-stock schema or supabase_schema.sql.
begin;

create or replace function public.update_daily_usage(
  p_batch_id uuid, p_usage_date date, p_items jsonb,
  p_meal_type text default null, p_remarks text default null
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_profile public.profiles%rowtype;
  v_payload jsonb;
  v_existing public.mess_entry_batches%rowtype;
  v_old_txn record;
  v_target_txn_ids uuid[] := '{}'::uuid[];
  v_item record;
  v_ing public.ingredients%rowtype;
  v_ing_json jsonb;
  v_curr_stock numeric;
  v_available numeric;
  v_stock numeric;
  v_cost numeric;
  v_unit_price numeric;
  v_txn public.stock_transactions%rowtype;
  v_deleted_ids jsonb := '[]'::jsonb;
  v_txns jsonb := '[]'::jsonb;
  v_ingredients jsonb := '[]'::jsonb;
  v_new_items jsonb := '[]'::jsonb;
  v_result jsonb;
  v_meal text;
  v_has_ing_stock boolean := exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'ingredients' and column_name = 'current_stock'
  );
  v_has_txn_unit_price boolean := exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'stock_transactions' and column_name = 'unit_price'
  );
begin
  select * into v_profile from public.profiles where id = v_user;
  if v_user is null or v_profile.id is null or v_profile.active is not true then
    raise exception 'Sign in with an active account to edit daily usage.' using errcode = '42501';
  end if;
  if p_batch_id is null or p_usage_date is null or p_usage_date > v_today then
    raise exception 'Invalid batch ID or usage date.';
  end if;
  v_meal := nullif(p_meal_type, '');
  if v_meal is not null and v_meal not in ('breakfast','lunch','dinner') then
    raise exception 'Invalid meal.';
  end if;
  if not (v_profile.role = 'admin' or (v_profile.role = 'coordinator' and exists (
    select 1 from public.coordinator_assignments a where a.user_id = v_user
    and v_today between a.duty_start_date and a.duty_end_date + 15
    and p_usage_date between a.duty_start_date and a.duty_end_date
  ))) then
    raise exception 'Your account cannot edit entries for this date.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) > 500 then
    raise exception 'Enter 0–500 ingredient quantities.';
  end if;
  if jsonb_array_length(p_items) > 0 and exists (
    select 1 from jsonb_to_recordset(p_items) as x(ingredient_id uuid, quantity numeric)
    where ingredient_id is null or quantity is null or quantity <= 0 or quantity >= 1000000000
      or quantity::text in ('NaN','Infinity','-Infinity') or quantity <> round(quantity,3)
  ) then
    raise exception 'Invalid ingredient or quantity. Quantities support three decimal places.';
  end if;

  v_payload := jsonb_build_object('kind','usage_edit','date',p_usage_date,'items',p_items,'meal',v_meal,'remarks',p_remarks);
  insert into public.mess_entry_batches(id,created_by,payload) values(p_batch_id,v_user,v_payload) on conflict do nothing;
  select * into v_existing from public.mess_entry_batches where id = p_batch_id for update;
  if v_existing.created_by <> v_user or v_existing.payload <> v_payload then
    raise exception 'This save ID belongs to a different edit.';
  end if;
  if v_existing.result is not null then
    return v_existing.result;
  end if;

  for v_old_txn in
    select id
    from public.stock_transactions
    where txn_type = 'usage'
      and usage_date = p_usage_date
      and (v_meal is null or meal_type = v_meal)
    order by id
    for update
  loop
    v_target_txn_ids := array_append(v_target_txn_ids, v_old_txn.id);
  end loop;

  -- Lock all old and new ingredients in ID order and validate stock before mutating transactions.
  for v_item in
    with old_rows as (
      select ingredient_id, sum(-quantity) as old_qty
      from public.stock_transactions
      where id = any(v_target_txn_ids)
      group by ingredient_id
    ),
    new_rows as (
      select ingredient_id, sum(quantity) as new_qty
      from jsonb_to_recordset(p_items) as x(ingredient_id uuid, quantity numeric)
      group by ingredient_id
    )
    select
      coalesce(n.ingredient_id, o.ingredient_id) as ingredient_id,
      coalesce(o.old_qty, 0)::numeric as old_qty,
      coalesce(n.new_qty, 0)::numeric as new_qty
    from old_rows o
    full outer join new_rows n on n.ingredient_id = o.ingredient_id
    order by 1
  loop
    select * into v_ing from public.ingredients where id = v_item.ingredient_id for update;
    if not found then raise exception 'Ingredient is missing.'; end if;
    if v_item.new_qty > v_item.old_qty and v_ing.active is not true then
      raise exception 'Inactive ingredient % cannot add usage.', v_ing.name;
    end if;

    v_ing_json := to_jsonb(v_ing);
    if v_has_ing_stock then
      v_curr_stock := coalesce((v_ing_json ->> 'current_stock')::numeric, 0);
    else
      select coalesce(sum(quantity), 0) into v_curr_stock
      from public.stock_transactions where ingredient_id = v_ing.id;
    end if;

    v_available := v_curr_stock + v_item.old_qty;
    if v_item.new_qty > v_item.old_qty and v_item.new_qty > v_available then
      raise exception 'Insufficient stock for %: % % available.', v_ing.name, v_available, v_ing.unit;
    end if;

    v_stock := v_available - v_item.new_qty;

    if v_has_ing_stock then
      perform set_config('app.system_price_update', 'on', true);
      execute 'update public.ingredients set current_stock = $1 where id = $2'
        using v_stock, v_ing.id;
      perform set_config('app.system_price_update', 'off', true);
      select * into v_ing from public.ingredients where id = v_ing.id;
    end if;

    if v_item.new_qty > 0 then
      v_cost := round(v_item.new_qty * v_ing.current_price, 2);
      v_unit_price := v_ing.current_price;
      v_new_items := v_new_items || jsonb_build_array(
        jsonb_build_object(
          'ingredient_id', v_ing.id,
          'quantity', -v_item.new_qty,
          'total_cost', v_cost,
          'unit_price', v_unit_price
        )
      );
    end if;

    v_ingredients := v_ingredients || jsonb_build_array(
      to_jsonb(v_ing) || jsonb_build_object('current_stock', v_stock)
    );
  end loop;

  if coalesce(array_length(v_target_txn_ids, 1), 0) > 0 then
    delete from public.stock_transactions where id = any(v_target_txn_ids);
    v_deleted_ids := to_jsonb(v_target_txn_ids);
  end if;

  for v_item in
    select ingredient_id, quantity, total_cost, unit_price
    from jsonb_to_recordset(v_new_items) as x(ingredient_id uuid, quantity numeric, total_cost numeric, unit_price numeric)
  loop
    if v_has_txn_unit_price then
      execute 'insert into public.stock_transactions(ingredient_id,txn_type,quantity,total_cost,unit_price,usage_date,meal_type,vendor,reason,created_by) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning *'
        into v_txn
        using v_item.ingredient_id, 'usage', v_item.quantity, v_item.total_cost, v_item.unit_price,
              p_usage_date, v_meal, null::text, nullif(p_remarks, ''), v_user;
    else
      insert into public.stock_transactions(ingredient_id,txn_type,quantity,total_cost,usage_date,meal_type,vendor,reason,created_by)
        values(v_item.ingredient_id,'usage',v_item.quantity,v_item.total_cost,p_usage_date,v_meal,null,nullif(p_remarks,''),v_user)
        returning * into v_txn;
    end if;
    v_txns := v_txns || jsonb_build_array(to_jsonb(v_txn));
  end loop;

  if to_regclass('public.audit_logs') is not null then
    execute 'insert into public.audit_logs(user_id,user_name,action,entity_name,reason) values($1,$2,$3,$4,$5)'
      using v_user, v_profile.name, 'EDIT_USAGE', 'stock_transactions',
            format('Updated daily usage for %s%s (%s items, %s removed).',
              p_usage_date,
              case when v_meal is not null then ' (' || v_meal || ')' else '' end,
              jsonb_array_length(v_txns),
              jsonb_array_length(v_deleted_ids));
  end if;

  perform pg_advisory_xact_lock(70321, p_usage_date - date '2000-01-01');
  if to_regclass('public.daily_summaries') is not null then
    execute '
      insert into public.daily_summaries(usage_date,total_expenditure)
      select $1, coalesce(sum(total_cost),0) from public.stock_transactions
      where usage_date = $1 and (txn_type = ''usage'' or (txn_type = ''purchase'' and quantity = 0))
      on conflict(usage_date) do update set total_expenditure = excluded.total_expenditure,
        cost_per_head = case when public.daily_summaries.total_people > 0 then round(excluded.total_expenditure/public.daily_summaries.total_people,2) else null end,
        updated_at = now()'
      using p_usage_date;
  end if;

  v_result := jsonb_build_object(
    'deleted_ids', v_deleted_ids,
    'transactions', v_txns,
    'ingredients', v_ingredients
  );
  update public.mess_entry_batches set result = v_result where id = p_batch_id;
  return v_result;
end $$;
revoke all on function public.update_daily_usage(uuid,date,jsonb,text,text) from public, anon;
grant execute on function public.update_daily_usage(uuid,date,jsonb,text,text) to authenticated;

notify pgrst, 'reload schema';
commit;
