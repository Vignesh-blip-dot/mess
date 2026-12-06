-- Daily ingredient sheet: apply once in Supabase SQL Editor BEFORE deploying the UI.
-- Additive migration; preserves all ingredients, categories and transaction history.
-- Compatible with both the live dynamic-stock schema (ingredient_current_stock / audit_log /
-- daily_expenditure_summary views) and the legacy supabase_schema.sql layout. Entire script is transactional.
begin;

-- This RPC owns stock validation and weighted-average price updates.
-- Stop rather than double-apply an unknown stock-mutating trigger (audit logging triggers are expected).
do $$ begin
  if exists (
    select 1
    from pg_trigger t
    join pg_proc p on p.oid = t.tgfoid
    where t.tgrelid = 'public.stock_transactions'::regclass
      and not t.tgisinternal
      and t.tgenabled <> 'D'
      and p.proname <> 'audit_log_trigger'
  ) then
    raise exception 'Existing stock transaction triggers need review before the daily sheet migration. No changes applied.';
  end if;
end $$;

-- Only drop/recreate views when current_stock or quantity actually have constrained numeric scale < 3.
do $$
declare
  v_need_widen boolean;
  v_ing_view record;
  v_exp_view record;
  v_grants_ing record;
  v_grants_exp record;
begin
  select exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and (
        (table_name = 'ingredients' and column_name = 'current_stock' and numeric_precision is not null and numeric_scale is distinct from 3)
        or (table_name = 'stock_transactions' and column_name = 'quantity' and numeric_precision is not null and numeric_scale is distinct from 3)
      )
  ) into v_need_widen;

  if v_need_widen then
    select pg_get_viewdef(c.oid, true) as definition, c.reloptions as options
    into v_ing_view
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'ingredient_current_stock' and c.relkind = 'v';

    select pg_get_viewdef(c.oid, true) as definition, c.reloptions as options
    into v_exp_view
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'daily_expenditure_summary' and c.relkind = 'v';

    drop table if exists _sheet_view_grants;
    create temporary table _sheet_view_grants on commit drop as
    select table_name, grantee, privilege_type, is_grantable
    from information_schema.role_table_grants
    where table_schema = 'public' and table_name in ('ingredient_current_stock', 'daily_expenditure_summary');

    drop view if exists public.ingredient_current_stock;
    drop view if exists public.daily_expenditure_summary;

    if exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'ingredients' and column_name = 'current_stock'
    ) then
      alter table public.ingredients alter column current_stock type numeric(15,3);
    end if;

    alter table public.stock_transactions alter column quantity type numeric(15,3);

    if v_ing_view.definition is not null then
      execute 'create view public.ingredient_current_stock'
        || case when v_ing_view.options is null then '' else ' with (' || array_to_string(v_ing_view.options, ',') || ')' end
        || ' as ' || v_ing_view.definition;
      for v_grants_ing in select * from _sheet_view_grants where table_name = 'ingredient_current_stock' loop
        execute format(
          'grant %s on public.ingredient_current_stock to %s%s',
          v_grants_ing.privilege_type,
          case when v_grants_ing.grantee = 'PUBLIC' then 'PUBLIC' else quote_ident(v_grants_ing.grantee) end,
          case when v_grants_ing.is_grantable = 'YES' then ' with grant option' else '' end
        );
      end loop;
    end if;

    if v_exp_view.definition is not null then
      execute 'create view public.daily_expenditure_summary'
        || case when v_exp_view.options is null then '' else ' with (' || array_to_string(v_exp_view.options, ',') || ')' end
        || ' as ' || v_exp_view.definition;
      for v_grants_exp in select * from _sheet_view_grants where table_name = 'daily_expenditure_summary' loop
        execute format(
          'grant %s on public.daily_expenditure_summary to %s%s',
          v_grants_exp.privilege_type,
          case when v_grants_exp.grantee = 'PUBLIC' then 'PUBLIC' else quote_ident(v_grants_exp.grantee) end,
          case when v_grants_exp.is_grantable = 'YES' then ' with grant option' else '' end
        );
      end loop;
    end if;
  end if;
end $$;

alter table public.stock_transactions add column if not exists entered_quantity numeric(15,3);
alter table public.stock_transactions alter column entered_quantity type numeric(15,3);
alter table public.stock_transactions add column if not exists entered_unit text;
alter table public.stock_transactions alter column meal_type drop not null;
alter table public.ingredients add column if not exists conversions jsonb not null default '[]'::jsonb;
alter table public.ingredients add column if not exists created_by uuid references public.profiles(id) on delete set null;

-- Allow record_mess_batch to persist weighted-average price recalculations on purchases even when
-- ingredients_before_update restricts direct coordinator price edits (including during grace period).
do $$
declare
  v_def text;
begin
  if to_regprocedure('public.ingredients_before_update()') is not null then
    v_def := pg_get_functiondef('public.ingredients_before_update()'::regprocedure);
    if v_def like '%pg_trigger_depth() <= 1%' and v_def not like '%app.system_price_update%' then
      v_def := replace(
        v_def,
        'pg_trigger_depth() <= 1',
        'pg_trigger_depth() <= 1 and current_setting(''app.system_price_update'', true) is distinct from ''on'''
      );
      execute v_def;
    end if;
  end if;
end $$;

create table if not exists public.mess_entry_batches (
  id uuid primary key,
  created_by uuid not null references public.profiles(id),
  payload jsonb not null,
  result jsonb,
  created_at timestamptz not null default now()
);
alter table public.mess_entry_batches enable row level security;
revoke all on public.mess_entry_batches from public, anon, authenticated;

create or replace function public.record_mess_batch(
  p_batch_id uuid, p_kind text, p_usage_date date, p_items jsonb,
  p_meal_type text default null, p_vendor text default null, p_remarks text default null
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_profile public.profiles%rowtype;
  v_payload jsonb;
  v_existing public.mess_entry_batches%rowtype;
  v_item record;
  v_ing public.ingredients%rowtype;
  v_ing_json jsonb;
  v_prev_stock numeric;
  v_new_price numeric;
  v_unit_price numeric;
  v_txn public.stock_transactions%rowtype;
  v_txns jsonb := '[]'::jsonb;
  v_ingredients jsonb := '[]'::jsonb;
  v_cost numeric;
  v_stock numeric;
  v_result jsonb;
  v_meal text;
  v_vendor text;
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
    raise exception 'Sign in with an active account to save entries.' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('purchase','usage') or p_batch_id is null or p_usage_date is null or p_usage_date > v_today then
    raise exception 'Invalid entry type, batch ID or date.';
  end if;
  v_meal := nullif(p_meal_type, '');
  if v_meal is not null and v_meal not in ('breakfast','lunch','dinner') then raise exception 'Invalid meal.'; end if;
  if not (v_profile.role = 'admin' or (v_profile.role = 'coordinator' and exists (
    select 1 from public.coordinator_assignments a where a.user_id = v_user
    and v_today between a.duty_start_date and a.duty_end_date + 15
    and p_usage_date between a.duty_start_date and a.duty_end_date
  ))) then raise exception 'Your account cannot record entries for this date.' using errcode = '42501'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > 500 then raise exception 'Enter 1–500 ingredient quantities.'; end if;
  if exists (select 1 from jsonb_to_recordset(p_items) as x(ingredient_id uuid, quantity numeric, total_cost numeric)
    where ingredient_id is null or quantity is null or quantity <= 0 or quantity >= 1000000000 or quantity::text in ('NaN','Infinity','-Infinity') or quantity <> round(quantity,3)
    or (p_kind = 'purchase' and (total_cost is null or total_cost < 0 or total_cost >= 1000000000 or total_cost::text in ('NaN','Infinity','-Infinity')))) then
    raise exception 'Invalid ingredient, quantity or cost. Quantities support three decimal places.';
  end if;
  v_payload := jsonb_build_object('kind',p_kind,'date',p_usage_date,'items',p_items,'meal',v_meal,'vendor',p_vendor,'remarks',p_remarks);
  insert into public.mess_entry_batches(id,created_by,payload) values(p_batch_id,v_user,v_payload) on conflict do nothing;
  select * into v_existing from public.mess_entry_batches where id = p_batch_id for update;
  if v_existing.created_by <> v_user or v_existing.payload <> v_payload then raise exception 'This save ID belongs to a different entry.'; end if;
  if v_existing.result is not null then return v_existing.result; end if;

  v_vendor := case when p_kind = 'purchase' then nullif(p_vendor, '') else null end;

  -- Lock ingredients in a stable order; repeated rows are summed once before updating.
  for v_item in select ingredient_id, sum(quantity) as quantity, round(sum(total_cost),2) as cost
    from jsonb_to_recordset(p_items) as x(ingredient_id uuid,quantity numeric,total_cost numeric)
    group by ingredient_id order by ingredient_id
  loop
    select * into v_ing from public.ingredients where id = v_item.ingredient_id for update;
    if not found or v_ing.active is not true then raise exception 'Ingredient is missing or inactive.'; end if;

    v_ing_json := to_jsonb(v_ing);
    if v_has_ing_stock then
      v_prev_stock := coalesce((v_ing_json ->> 'current_stock')::numeric, 0);
    else
      select coalesce(sum(quantity), 0) into v_prev_stock from public.stock_transactions where ingredient_id = v_ing.id;
    end if;

    if p_kind = 'usage' and v_item.quantity > v_prev_stock then
      raise exception 'Insufficient stock for %: % % available.', v_ing.name, v_prev_stock, v_ing.unit;
    end if;

    v_cost := case when p_kind = 'usage' then round(v_item.quantity * v_ing.current_price, 2) else v_item.cost end;
    v_stock := v_prev_stock + case when p_kind = 'usage' then -v_item.quantity else v_item.quantity end;
    v_new_price := case
      when p_kind = 'purchase' and (greatest(v_prev_stock, 0) + v_item.quantity) > 0 then
        round((greatest(v_prev_stock, 0) * v_ing.current_price + v_cost) / (greatest(v_prev_stock, 0) + v_item.quantity), 2)
      else v_ing.current_price
    end;

    perform set_config('app.system_price_update', 'on', true);
    if v_has_ing_stock then
      execute 'update public.ingredients set current_stock = $1, current_price = $2 where id = $3'
        using v_stock, v_new_price, v_ing.id;
    elsif p_kind = 'purchase' and v_new_price is distinct from v_ing.current_price then
      update public.ingredients set current_price = v_new_price where id = v_ing.id;
    end if;
    perform set_config('app.system_price_update', 'off', true);

    select * into v_ing from public.ingredients where id = v_ing.id;

    v_unit_price := case
      when p_kind = 'usage' then v_ing.current_price
      when v_item.quantity > 0 then round(v_cost / v_item.quantity, 4)
      else null
    end;

    if v_has_txn_unit_price then
      execute 'insert into public.stock_transactions(ingredient_id,txn_type,quantity,total_cost,unit_price,usage_date,meal_type,vendor,reason,created_by) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning *'
        into v_txn
        using v_ing.id, p_kind, case when p_kind = 'usage' then -v_item.quantity else v_item.quantity end,
              v_cost, v_unit_price, p_usage_date, case when p_kind = 'usage' then v_meal else null end,
              v_vendor, nullif(p_remarks, ''), v_user;
    else
      insert into public.stock_transactions(ingredient_id,txn_type,quantity,total_cost,usage_date,meal_type,vendor,reason,created_by)
        values(v_ing.id,p_kind,case when p_kind = 'usage' then -v_item.quantity else v_item.quantity end,v_cost,p_usage_date,
          case when p_kind = 'usage' then v_meal else null end,v_vendor,nullif(p_remarks,''),v_user)
        returning * into v_txn;
    end if;

    v_txns := v_txns || jsonb_build_array(to_jsonb(v_txn));
    v_ingredients := v_ingredients || jsonb_build_array(
      to_jsonb(v_ing) || jsonb_build_object('current_stock', v_stock, 'current_price', v_new_price)
    );
  end loop;

  if to_regclass('public.audit_logs') is not null then
    execute 'insert into public.audit_logs(user_id,user_name,action,entity_name,reason) values($1,$2,$3,$4,$5)'
      using v_user, v_profile.name, case when p_kind = 'usage' then 'LOG_USAGE' else 'LOG_PURCHASE' end,
            'stock_transactions', format('Saved %s ingredient entries for %s (%s).', jsonb_array_length(v_txns), p_usage_date, p_kind);
  end if;

  -- Serialize same-day summary updates, including disjoint ingredient batches.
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

  v_result := jsonb_build_object('transactions',v_txns,'ingredients',v_ingredients);
  update public.mess_entry_batches set result = v_result where id = p_batch_id;
  return v_result;
end $$;
revoke all on function public.record_mess_batch(uuid,text,date,jsonb,text,text,text) from public, anon;
grant execute on function public.record_mess_batch(uuid,text,date,jsonb,text,text,text) to authenticated;
notify pgrst, 'reload schema';
commit;
