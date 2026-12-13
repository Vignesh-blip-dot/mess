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
alter table public.stock_transactions add column if not exists unit_price numeric;
alter table public.stock_transactions add column if not exists purchase_timing text;
do $$ begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.stock_transactions'::regclass
      and conname = 'stock_transactions_purchase_timing_check'
  ) then
    alter table public.stock_transactions
      add constraint stock_transactions_purchase_timing_check
      check (purchase_timing is null or purchase_timing in ('before_purchase', 'after_purchase'));
  end if;
end $$;
alter table public.stock_transactions alter column meal_type drop not null;
alter table public.ingredients add column if not exists conversions jsonb not null default '[]'::jsonb;
alter table public.ingredients add column if not exists created_by uuid references public.profiles(id) on delete set null;

create table if not exists public.daily_sheet_remarks (
  usage_date date primary key,
  remarks text not null default '',
  updated_by uuid references public.profiles(id) on delete set null,
  updated_by_name text,
  updated_at timestamptz not null default now()
);
alter table public.daily_sheet_remarks enable row level security;
drop policy if exists "Allow read daily_sheet_remarks" on public.daily_sheet_remarks;
create policy "Allow read daily_sheet_remarks" on public.daily_sheet_remarks
  for select to authenticated using (true);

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

drop function if exists public.resolve_historical_usage_rate(uuid, date, numeric, numeric, text);
drop function if exists public.resolve_historical_usage_rate(uuid, date, numeric, numeric, text, text, numeric);

create or replace function public.resolve_historical_usage_rate(
  p_ingredient_id uuid,
  p_usage_date date,
  p_curr_stock numeric,
  p_curr_price numeric,
  p_ing_name text default null,
  p_purchase_timing text default null,
  p_requested_qty numeric default null
) returns numeric
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_name text := coalesce(p_ing_name, 'Ingredient');
  v_unit text := 'unit';
  v_timing text := nullif(trim(coalesce(p_purchase_timing, '')), '');
  v_ledger_sum numeric := 0;
  v_opening_stock numeric := 0;
  v_has_any_purchase boolean := false;
  v_has_purchase_from_date boolean := false;
  v_has_missing_cost boolean := false;
  v_has_missing_date boolean := false;
  v_sim_stock numeric := 0;
  v_sim_rate numeric := null;
  v_pre_stock numeric := 0;
  v_effective_pre numeric := 0;
  v_day record;
  v_target_p_count integer := 0;
  v_target_p_qty numeric := 0;
  v_target_p_cost numeric := 0;
  v_target_p_min_rate numeric := null;
  v_target_p_max_rate numeric := null;
  v_target_a_qty numeric := 0;
  v_existing_u_before_qty numeric := 0;
  v_existing_u_after_qty numeric := 0;
  v_existing_u_untimed_count integer := 0;
  v_existing_u_bad_cost boolean := false;
  v_single_p_rate numeric := null;
  v_post_day_rate numeric := null;
  v_before_available numeric := 0;
  v_stored_date date := null;
  v_r record;
  v_r_qty numeric;
  v_r_unit_price numeric;
  v_explicit_price numeric := null;
  v_max_lower numeric := null;
  v_min_upper numeric := null;
  v_r_lower numeric;
  v_r_upper numeric;
  v_sum_qty numeric := 0;
  v_sum_cost numeric := 0;
  v_row_count integer := 0;
  v_day_single_p_rate numeric;
  v_day_post_rate numeric;
  v_has_txn_unit_price boolean := exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'stock_transactions' and column_name = 'unit_price'
  );
begin
  if v_timing is not null and v_timing not in ('before_purchase', 'after_purchase', 'spans_rate_change') then
    raise exception 'Invalid purchase timing "%". Choose Before purchase or After purchase.', v_timing;
  end if;

  if p_ing_name is null then
    select name, coalesce(unit, 'unit') into v_name, v_unit from public.ingredients where id = p_ingredient_id;
    v_name := coalesce(v_name, 'Ingredient');
  else
    select coalesce(unit, 'unit') into v_unit from public.ingredients where id = p_ingredient_id;
    v_unit := coalesce(v_unit, 'unit');
  end if;

  if v_timing = 'spans_rate_change' then
    raise exception 'Usage for % on % spans a same-day rate change and cannot be priced at one rate. Flagged for review.', v_name, p_usage_date;
  end if;

  select
    coalesce(sum(quantity), 0),
    coalesce(bool_or(txn_type = 'purchase' and quantity > 0), false),
    coalesce(bool_or(txn_type = 'purchase' and quantity > 0 and coalesce(usage_date, (created_at at time zone 'Asia/Kolkata')::date) >= p_usage_date), false),
    coalesce(bool_or(txn_type = 'purchase' and quantity > 0 and coalesce(usage_date, (created_at at time zone 'Asia/Kolkata')::date) <= p_usage_date and (total_cost is null or total_cost < 0)), false),
    coalesce(bool_or(usage_date is null and created_at is null), false)
  into v_ledger_sum, v_has_any_purchase, v_has_purchase_from_date, v_has_missing_cost, v_has_missing_date
  from public.stock_transactions
  where ingredient_id = p_ingredient_id;

  if v_has_missing_date then
    raise exception 'Historical rate for % on % cannot be determined because a ledger entry has no reliable date. Flagged for review.', v_name, p_usage_date;
  end if;

  if v_has_missing_cost then
    raise exception 'Historical rate for % on % cannot be determined reliably because a purchase entry lacks cost history. Flagged for review.', v_name, p_usage_date;
  end if;

  v_opening_stock := coalesce(p_curr_stock, 0) - v_ledger_sum;

  if not v_has_purchase_from_date then
    if abs(v_opening_stock) <= 0.0005 and v_has_any_purchase then
      v_sim_stock := 0;
      v_sim_rate := null;
      for v_day in
        with eff as (
          select
            coalesce(usage_date, (created_at at time zone 'Asia/Kolkata')::date) as eff_date,
            txn_type,
            quantity,
            total_cost,
            purchase_timing
          from public.stock_transactions
          where ingredient_id = p_ingredient_id
            and coalesce(usage_date, (created_at at time zone 'Asia/Kolkata')::date) < p_usage_date
        )
        select
          eff_date,
          count(*) filter (where txn_type = 'purchase' and quantity > 0) as p_count,
          coalesce(sum(quantity) filter (where txn_type = 'purchase' and quantity > 0), 0) as p_qty,
          coalesce(sum(total_cost) filter (where txn_type = 'purchase' and quantity > 0), 0) as p_cost,
          min(total_cost / quantity) filter (where txn_type = 'purchase' and quantity > 0) as p_min_rate,
          max(total_cost / quantity) filter (where txn_type = 'purchase' and quantity > 0) as p_max_rate,
          coalesce(sum(-quantity) filter (where txn_type = 'usage'), 0) as u_qty,
          coalesce(sum(-quantity) filter (where txn_type = 'usage' and purchase_timing = 'before_purchase'), 0) as u_before_qty,
          coalesce(sum(-quantity) filter (where txn_type = 'usage' and purchase_timing = 'after_purchase'), 0) as u_after_qty,
          count(*) filter (where txn_type = 'usage' and purchase_timing is null) as u_untimed_count,
          coalesce(bool_or(txn_type = 'usage' and (quantity >= 0 or total_cost is null or total_cost < 0)), false) as u_bad_cost,
          coalesce(sum(quantity) filter (where txn_type = 'adjustment'), 0) as a_qty
        from eff
        group by eff_date
        order by eff_date asc
      loop
        v_pre_stock := greatest(v_sim_stock, 0);
        if v_day.p_qty > 0 then
          if v_day.u_qty > 0 and v_day.u_bad_cost then
            raise exception 'Historical rate for % on % cannot be determined reliably because usage on % lacks saved cost. Flagged for review.', v_name, p_usage_date, v_day.eff_date;
          end if;
          if v_pre_stock > 0.0005 then
            v_day_single_p_rate := round(v_day.p_cost / v_day.p_qty, 2);
            if v_sim_rate is not null and ((v_day.p_max_rate - v_day.p_min_rate) > 0.01 or abs(v_sim_rate - v_day_single_p_rate) > 0.01) then
              if v_day.u_untimed_count > 0 then
                raise exception 'Historical rate for % on % cannot be determined reliably because usage on % lacks confirmed purchase timing relative to that day''s purchase. Flagged for review.', v_name, p_usage_date, v_day.eff_date;
              end if;
              if v_day.p_count > 1 and (v_day.u_qty > 0 or v_day.a_qty <> 0) then
                raise exception 'Historical rate for % on % is ambiguous because % had multiple rate-changing purchases with same-day entries. Flagged for review.', v_name, p_usage_date, v_day.eff_date;
              end if;
            end if;
            if v_day.a_qty <> 0 then
              v_day_post_rate := round((v_pre_stock * coalesce(v_sim_rate, 0) + v_day.p_cost) / (v_pre_stock + v_day.p_qty), 2);
              if v_sim_rate is null or abs(v_sim_rate - v_day_post_rate) > 0.01 then
                raise exception 'Historical rate for % on % is ambiguous because % mixed a stock adjustment and a price-changing purchase on the same day. Flagged for review.', v_name, p_usage_date, v_day.eff_date;
              end if;
            end if;
            v_effective_pre := v_pre_stock - v_day.u_before_qty;
            if v_effective_pre < -0.0005 then
              raise exception 'Before-purchase usage on % for % exceeded available pre-delivery stock. Flagged for review.', v_day.eff_date, v_name;
            end if;
            v_day_post_rate := round((v_effective_pre * coalesce(v_sim_rate, 0) + v_day.p_cost) / (v_effective_pre + v_day.p_qty), 2);
            v_sim_stock := v_effective_pre + v_day.p_qty - (v_day.u_qty - v_day.u_before_qty) + v_day.a_qty;
            v_sim_rate := case when v_sim_stock > 0 then v_day_post_rate else null end;
          else
            if v_day.u_before_qty > 0.0005 then
              raise exception 'Before-purchase usage on % for % exceeded pre-delivery stock (0). Flagged for review.', v_day.eff_date, v_name;
            end if;
            if v_day.p_count > 1 and (v_day.p_max_rate - v_day.p_min_rate) > 0.01 and (v_day.u_qty > 0 or v_day.a_qty <> 0) then
              raise exception 'Historical rate for % on % is ambiguous because % had multiple purchases at different rates. Flagged for review.', v_name, p_usage_date, v_day.eff_date;
            end if;
            v_day_post_rate := round(v_day.p_cost / v_day.p_qty, 2);
            v_sim_stock := v_day.p_qty - v_day.u_qty + v_day.a_qty;
            v_sim_rate := case when v_sim_stock > 0 then v_day_post_rate else null end;
          end if;
        else
          v_sim_stock := v_sim_stock - v_day.u_qty + v_day.a_qty;
          if v_sim_stock <= 0 then
            v_sim_rate := null;
          end if;
        end if;
      end loop;
    end if;

    if p_curr_price is null or p_curr_price < 0 then
      raise exception 'Historical rate for % on % is missing. Flagged for review.', v_name, p_usage_date;
    end if;
    return p_curr_price;
  end if;

  if abs(v_opening_stock) > 0.0005 then
    select coalesce(u.usage_date, (u.created_at at time zone 'Asia/Kolkata')::date)
    into v_stored_date
    from public.stock_transactions u
    where u.ingredient_id = p_ingredient_id
      and u.txn_type = 'usage'
      and coalesce(u.usage_date, (u.created_at at time zone 'Asia/Kolkata')::date) <= p_usage_date
      and not exists (
        select 1 from public.stock_transactions p
        where p.ingredient_id = p_ingredient_id
          and p.txn_type = 'purchase'
          and p.quantity > 0
          and coalesce(p.usage_date, (p.created_at at time zone 'Asia/Kolkata')::date)
              between coalesce(u.usage_date, (u.created_at at time zone 'Asia/Kolkata')::date) and p_usage_date
      )
    order by coalesce(u.usage_date, (u.created_at at time zone 'Asia/Kolkata')::date) desc
    limit 1;

    if v_stored_date is not null then
      for v_r in
        select * from public.stock_transactions
        where ingredient_id = p_ingredient_id
          and txn_type = 'usage'
          and coalesce(usage_date, (created_at at time zone 'Asia/Kolkata')::date) = v_stored_date
        order by id
      loop
        v_r_qty := -v_r.quantity;
        if v_r_qty > 0 then
          v_r_unit_price := null;
          if v_has_txn_unit_price then
            v_r_unit_price := (to_jsonb(v_r) ->> 'unit_price')::numeric;
          end if;
          if v_r_unit_price is not null and v_r_unit_price >= 0
             and (v_r.total_cost is null or abs(round(v_r_qty * v_r_unit_price, 2) - v_r.total_cost) <= 0.02) then
            if v_explicit_price is not null and abs(v_explicit_price - v_r_unit_price) > 0.0001 then
              v_row_count := 0;
              exit;
            end if;
            v_explicit_price := v_r_unit_price;
            v_r_lower := v_r_unit_price;
            v_r_upper := v_r_unit_price;
          elsif v_r.total_cost is not null and v_r.total_cost > 0 then
            v_r_lower := (v_r.total_cost - 0.0051) / v_r_qty;
            v_r_upper := (v_r.total_cost + 0.0051) / v_r_qty;
          else
            v_row_count := 0;
            exit;
          end if;

          v_max_lower := case when v_max_lower is null then v_r_lower else greatest(v_max_lower, v_r_lower) end;
          v_min_upper := case when v_min_upper is null then v_r_upper else least(v_min_upper, v_r_upper) end;
          v_sum_qty := v_sum_qty + v_r_qty;
          v_sum_cost := v_sum_cost + coalesce(v_r.total_cost, round(v_r_qty * v_r_unit_price, 2));
          v_row_count := v_row_count + 1;
        end if;
      end loop;

      if v_row_count > 0 and v_sum_qty > 0 and v_max_lower <= v_min_upper + 0.000001
         and (v_explicit_price is null or (v_explicit_price >= v_max_lower - 0.000001 and v_explicit_price <= v_min_upper + 0.000001)) then
        return coalesce(v_explicit_price, round(v_sum_cost / v_sum_qty, 4));
      end if;
    end if;

    raise exception 'Historical rate for % on % cannot be determined reliably because later purchases changed current price and opening stock history is missing. Flagged for review.', v_name, p_usage_date;
  end if;

  for v_day in
    with eff as (
      select
        coalesce(usage_date, (created_at at time zone 'Asia/Kolkata')::date) as eff_date,
        txn_type,
        quantity,
        total_cost,
        purchase_timing
      from public.stock_transactions
      where ingredient_id = p_ingredient_id
        and coalesce(usage_date, (created_at at time zone 'Asia/Kolkata')::date) < p_usage_date
    )
    select
      eff_date,
      count(*) filter (where txn_type = 'purchase' and quantity > 0) as p_count,
      coalesce(sum(quantity) filter (where txn_type = 'purchase' and quantity > 0), 0) as p_qty,
      coalesce(sum(total_cost) filter (where txn_type = 'purchase' and quantity > 0), 0) as p_cost,
      min(total_cost / quantity) filter (where txn_type = 'purchase' and quantity > 0) as p_min_rate,
      max(total_cost / quantity) filter (where txn_type = 'purchase' and quantity > 0) as p_max_rate,
      coalesce(sum(-quantity) filter (where txn_type = 'usage'), 0) as u_qty,
      coalesce(sum(-quantity) filter (where txn_type = 'usage' and purchase_timing = 'before_purchase'), 0) as u_before_qty,
      coalesce(sum(-quantity) filter (where txn_type = 'usage' and purchase_timing = 'after_purchase'), 0) as u_after_qty,
      count(*) filter (where txn_type = 'usage' and purchase_timing is null) as u_untimed_count,
      coalesce(bool_or(txn_type = 'usage' and (quantity >= 0 or total_cost is null or total_cost < 0)), false) as u_bad_cost,
      coalesce(sum(quantity) filter (where txn_type = 'adjustment'), 0) as a_qty
    from eff
    group by eff_date
    order by eff_date asc
  loop
    v_pre_stock := greatest(v_sim_stock, 0);
    if v_day.p_qty > 0 then
      if v_day.u_qty > 0 and v_day.u_bad_cost then
        raise exception 'Historical rate for % on % cannot be determined reliably because usage on % lacks saved cost. Flagged for review.', v_name, p_usage_date, v_day.eff_date;
      end if;
      if v_pre_stock > 0.0005 then
        v_day_single_p_rate := round(v_day.p_cost / v_day.p_qty, 2);
        if v_sim_rate is not null and ((v_day.p_max_rate - v_day.p_min_rate) > 0.01 or abs(v_sim_rate - v_day_single_p_rate) > 0.01) then
          if v_day.u_untimed_count > 0 then
            raise exception 'Historical rate for % on % cannot be determined reliably because usage on % lacks confirmed purchase timing relative to that day''s purchase. Flagged for review.', v_name, p_usage_date, v_day.eff_date;
          end if;
          if v_day.p_count > 1 and (v_day.u_qty > 0 or v_day.a_qty <> 0) then
            raise exception 'Historical rate for % on % is ambiguous because % had multiple rate-changing purchases with same-day entries. Flagged for review.', v_name, p_usage_date, v_day.eff_date;
          end if;
        end if;
        if v_day.a_qty <> 0 then
          v_day_post_rate := round((v_pre_stock * coalesce(v_sim_rate, 0) + v_day.p_cost) / (v_pre_stock + v_day.p_qty), 2);
          if v_sim_rate is null or abs(v_sim_rate - v_day_post_rate) > 0.01 then
            raise exception 'Historical rate for % on % is ambiguous because % mixed a stock adjustment and a price-changing purchase on the same day. Flagged for review.', v_name, p_usage_date, v_day.eff_date;
          end if;
        end if;
        v_effective_pre := v_pre_stock - v_day.u_before_qty;
        if v_effective_pre < -0.0005 then
          raise exception 'Before-purchase usage on % for % exceeded available pre-delivery stock. Flagged for review.', v_day.eff_date, v_name;
        end if;
        v_day_post_rate := round((v_effective_pre * coalesce(v_sim_rate, 0) + v_day.p_cost) / (v_effective_pre + v_day.p_qty), 2);
        v_sim_stock := v_effective_pre + v_day.p_qty - (v_day.u_qty - v_day.u_before_qty) + v_day.a_qty;
        v_sim_rate := case when v_sim_stock > 0 then v_day_post_rate else null end;
      else
        if v_day.u_before_qty > 0.0005 then
          raise exception 'Before-purchase usage on % for % exceeded pre-delivery stock (0). Flagged for review.', v_day.eff_date, v_name;
        end if;
        if v_day.p_count > 1 and (v_day.p_max_rate - v_day.p_min_rate) > 0.01 and (v_day.u_qty > 0 or v_day.a_qty <> 0) then
          raise exception 'Historical rate for % on % is ambiguous because % had multiple purchases at different rates. Flagged for review.', v_name, p_usage_date, v_day.eff_date;
        end if;
        v_day_post_rate := round(v_day.p_cost / v_day.p_qty, 2);
        v_sim_stock := v_day.p_qty - v_day.u_qty + v_day.a_qty;
        v_sim_rate := case when v_sim_stock > 0 then v_day_post_rate else null end;
      end if;
    else
      v_sim_stock := v_sim_stock - v_day.u_qty + v_day.a_qty;
      if v_sim_stock <= 0 then
        v_sim_rate := null;
      end if;
    end if;
  end loop;

  select
    count(*) filter (where txn_type = 'purchase' and quantity > 0),
    coalesce(sum(quantity) filter (where txn_type = 'purchase' and quantity > 0), 0),
    coalesce(sum(total_cost) filter (where txn_type = 'purchase' and quantity > 0), 0),
    min(total_cost / quantity) filter (where txn_type = 'purchase' and quantity > 0),
    max(total_cost / quantity) filter (where txn_type = 'purchase' and quantity > 0),
    coalesce(sum(quantity) filter (where txn_type = 'adjustment'), 0),
    coalesce(sum(-quantity) filter (where txn_type = 'usage' and purchase_timing = 'before_purchase'), 0),
    coalesce(sum(-quantity) filter (where txn_type = 'usage' and purchase_timing = 'after_purchase'), 0),
    count(*) filter (where txn_type = 'usage' and purchase_timing is null),
    coalesce(bool_or(txn_type = 'usage' and (quantity >= 0 or total_cost is null or total_cost < 0)), false)
  into
    v_target_p_count, v_target_p_qty, v_target_p_cost, v_target_p_min_rate, v_target_p_max_rate,
    v_target_a_qty, v_existing_u_before_qty, v_existing_u_after_qty, v_existing_u_untimed_count,
    v_existing_u_bad_cost
  from public.stock_transactions
  where ingredient_id = p_ingredient_id
    and coalesce(usage_date, (created_at at time zone 'Asia/Kolkata')::date) = p_usage_date;

  if v_target_p_count = 0 then
    if v_sim_rate is null or (v_sim_stock + v_target_a_qty) <= 0.0005 then
      raise exception 'Historical rate for % on % cannot be determined reliably because no priced stock was available in the ledger for that date. Flagged for review.', v_name, p_usage_date;
    end if;
    return v_sim_rate;
  end if;

  if v_existing_u_bad_cost then
    raise exception 'Existing usage for % on % lacks valid cost history. Flagged for review.', v_name, p_usage_date;
  end if;

  v_pre_stock := greatest(v_sim_stock, 0);

  if v_pre_stock <= 0.0005 then
    if v_timing = 'before_purchase' then
      raise exception 'No pre-delivery stock existed for % before purchases on %. Flagged for review.', v_name, p_usage_date;
    end if;
    if v_target_p_count > 1 and (v_target_p_max_rate - v_target_p_min_rate) > 0.01 then
      raise exception 'Historical rate for % on % is ambiguous because multiple purchases at different rates share that date without reliable same-day ordering. Flagged for review.', v_name, p_usage_date;
    end if;
    return round(v_target_p_cost / v_target_p_qty, 2);
  end if;

  v_single_p_rate := round(v_target_p_cost / v_target_p_qty, 2);

  if v_sim_rate is not null
     and v_target_a_qty = 0
     and (v_target_p_max_rate - v_target_p_min_rate) <= 0.01
     and abs(v_sim_rate - v_single_p_rate) <= 0.01 then
    if v_timing = 'before_purchase' and p_requested_qty is not null and p_requested_qty > (v_pre_stock - v_existing_u_before_qty) + 0.0005 then
      raise exception 'Before-purchase quantity (% %) for % on % exceeds available pre-delivery stock (% %). Flagged for review.',
        p_requested_qty, v_unit, v_name, p_usage_date, greatest(v_pre_stock - v_existing_u_before_qty, 0), v_unit;
    end if;
    return v_sim_rate;
  end if;

  if v_target_p_count > 1 then
    raise exception 'Historical rate for % on % is ambiguous because multiple rate-changing purchases share that date. Flagged for review.', v_name, p_usage_date;
  end if;

  if v_target_a_qty <> 0 then
    raise exception 'Historical rate for % on % is ambiguous because % mixed a stock adjustment and a price-changing purchase on the same day. Flagged for review.', v_name, p_usage_date, p_usage_date;
  end if;

  if v_existing_u_untimed_count > 0 then
    raise exception 'Historical rate for % on % cannot be determined reliably because an existing usage entry on that date lacks confirmed Before/After purchase timing. Flagged for review.', v_name, p_usage_date;
  end if;

  if v_sim_rate is null then
    raise exception 'Historical rate for % on % lacks pre-delivery pricing history. Flagged for review.', v_name, p_usage_date;
  end if;

  v_before_available := v_pre_stock - v_existing_u_before_qty;
  if v_before_available < -0.0005 then
    raise exception 'Confirmed before-purchase usage for % on % exceeds available pre-delivery stock. Flagged for review.', v_name, p_usage_date;
  end if;

  v_post_day_rate := round(
    (greatest(v_before_available, 0) * v_sim_rate + v_target_p_cost) / (greatest(v_before_available, 0) + v_target_p_qty),
    2
  );

  if v_timing is null then
    raise exception 'Purchase timing required for % on %: confirm Before purchase (₹%/% max % %) or After purchase (₹%/%).',
      v_name, p_usage_date,
      to_char(v_sim_rate, 'FM999999990.00'), v_unit, v_before_available, v_unit,
      to_char(v_post_day_rate, 'FM999999990.00'), v_unit;
  end if;

  if v_timing = 'before_purchase' then
    if v_existing_u_after_qty > 0.0005 then
      raise exception '% already has After-purchase usage recorded on %; adding Before-purchase usage would span a rate change. Flagged for review.', v_name, p_usage_date;
    end if;
    if p_requested_qty is not null and p_requested_qty > v_before_available + 0.0005 then
      raise exception 'Before-purchase quantity (% %) for % on % exceeds available pre-delivery stock (% %) and spans the rate change. Flagged for review.',
        p_requested_qty, v_unit, v_name, p_usage_date, v_before_available, v_unit;
    end if;
    return v_sim_rate;
  end if;

  return v_post_day_rate;
end $$;
revoke all on function public.resolve_historical_usage_rate(uuid,date,numeric,numeric,text,text,numeric) from public, anon, authenticated;

create or replace function public.get_mess_batch_receipt(p_batch_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_row public.mess_entry_batches%rowtype;
begin
  select * into v_profile from public.profiles where id = v_user;
  if v_user is null or v_profile.id is null or v_profile.active is not true then
    raise exception 'Sign in with an active account to reconcile pending saves.' using errcode = '42501';
  end if;
  if p_batch_id is null then
    return jsonb_build_object('found', false, 'committed', false);
  end if;
  select * into v_row from public.mess_entry_batches where id = p_batch_id;
  if not found or v_row.result is null then
    return jsonb_build_object('found', false, 'committed', false);
  end if;
  if v_row.created_by <> v_user then
    raise exception 'This save ID belongs to a different user.' using errcode = '42501';
  end if;
  return jsonb_build_object('found', true, 'committed', true, 'result', v_row.result);
end $$;
revoke all on function public.get_mess_batch_receipt(uuid) from public, anon;
grant execute on function public.get_mess_batch_receipt(uuid) to authenticated;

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
  v_canonical_items jsonb;
  v_payload jsonb;
  v_existing public.mess_entry_batches%rowtype;
  v_item record;
  v_ing public.ingredients%rowtype;
  v_ing_json jsonb;
  v_prev_stock numeric;
  v_new_price numeric;
  v_rate numeric;
  v_unit_price numeric;
  v_post_purchase_rate numeric;
  v_has_same_day_purchase boolean;
  v_has_later_purchase boolean;
  v_existing_before_qty numeric := 0;
  v_txn public.stock_transactions%rowtype;
  v_txns jsonb := '[]'::jsonb;
  v_ingredients jsonb := '[]'::jsonb;
  v_cost numeric;
  v_stock numeric;
  v_result jsonb;
  v_meal text;
  v_vendor text;
  v_item_timing text;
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
  if exists (select 1 from jsonb_to_recordset(p_items) as x(ingredient_id uuid, quantity numeric, total_cost numeric, purchase_timing text, expected_rate numeric)
    where ingredient_id is null or quantity is null or quantity <= 0 or quantity >= 1000000000 or quantity::text in ('NaN','Infinity','-Infinity') or quantity <> round(quantity,3)
    or (p_kind = 'purchase' and (total_cost is null or total_cost < 0 or total_cost >= 1000000000 or total_cost::text in ('NaN','Infinity','-Infinity')))
    or (nullif(trim(coalesce(purchase_timing, '')), '') is not null and nullif(trim(coalesce(purchase_timing, '')), '') not in ('before_purchase', 'after_purchase', 'spans_rate_change'))
    or (expected_rate is not null and (expected_rate < 0 or expected_rate::text in ('NaN','Infinity','-Infinity')))) then
    raise exception 'Invalid ingredient, quantity, cost, or purchase timing. Quantities support three decimal places.';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'ingredient_id', ingredient_id,
    'quantity', qty,
    'total_cost', cost,
    'purchase_timing', timing
  ) order by ingredient_id), '[]'::jsonb)
  into v_canonical_items
  from (
    select
      ingredient_id,
      round(sum(quantity), 3) as qty,
      round(sum(coalesce(total_cost, 0)), 2) as cost,
      max(nullif(trim(coalesce(purchase_timing, '')), '')) as timing
    from jsonb_to_recordset(p_items) as x(ingredient_id uuid, quantity numeric, total_cost numeric, purchase_timing text)
    group by ingredient_id
  ) s;

  v_payload := jsonb_build_object('kind',p_kind,'date',p_usage_date,'items',v_canonical_items,'meal',v_meal,'vendor',p_vendor,'remarks',p_remarks);
  insert into public.mess_entry_batches(id,created_by,payload) values(p_batch_id,v_user,v_payload) on conflict do nothing;
  select * into v_existing from public.mess_entry_batches where id = p_batch_id for update;
  if v_existing.created_by <> v_user or v_existing.payload <> v_payload then raise exception 'This save ID belongs to a different entry.'; end if;
  if v_existing.result is not null then return v_existing.result; end if;

  v_vendor := case when p_kind = 'purchase' then nullif(p_vendor, '') else null end;

  for v_item in
    select
      ingredient_id,
      sum(quantity) as quantity,
      round(sum(total_cost), 2) as cost,
      nullif(trim(coalesce(max(purchase_timing), '')), '') as purchase_timing,
      max(expected_rate) as expected_rate,
      count(distinct nullif(trim(coalesce(purchase_timing, '')), '')) as timing_variants
    from jsonb_to_recordset(p_items) as x(ingredient_id uuid, quantity numeric, total_cost numeric, purchase_timing text, expected_rate numeric)
    group by ingredient_id
    order by ingredient_id
  loop
    if v_item.timing_variants > 1 then
      raise exception 'Conflicting Before/After purchase timings supplied for the same ingredient.';
    end if;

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

    v_item_timing := v_item.purchase_timing;

    if p_kind = 'usage' then
      v_rate := public.resolve_historical_usage_rate(
        v_ing.id,
        p_usage_date,
        v_prev_stock,
        v_ing.current_price,
        v_ing.name,
        v_item_timing,
        v_item.quantity
      );

      if v_item_timing = 'after_purchase' then
        select coalesce(sum(-quantity) filter (where purchase_timing = 'before_purchase'), 0)
        into v_existing_before_qty
        from public.stock_transactions
        where ingredient_id = v_ing.id
          and txn_type = 'usage'
          and coalesce(usage_date, (created_at at time zone 'Asia/Kolkata')::date) = p_usage_date;
        if v_existing_before_qty > 0.0005 then
          raise exception 'Combined daily usage for % on % spans a rate change (Before-purchase usage already saved today). Flagged for review.', v_ing.name, p_usage_date;
        end if;
      end if;

      if v_item.expected_rate is not null and abs(v_rate - v_item.expected_rate) > 0.01 then
        raise exception 'Ledger rate for % on % changed from ₹% to ₹% since your preview loaded. Refreshing ledger — please confirm the updated rate and save again.',
          v_ing.name, p_usage_date, to_char(round(v_item.expected_rate, 2), 'FM999999990.00'), to_char(round(v_rate, 2), 'FM999999990.00');
      end if;

      v_cost := round(v_item.quantity * v_rate, 2);
      v_unit_price := v_rate;
      v_new_price := v_ing.current_price;
    else
      v_item_timing := null;
      v_cost := v_item.cost;
      v_unit_price := case when v_item.quantity > 0 then round(v_cost / v_item.quantity, 4) else null end;
      v_new_price := case
        when (greatest(v_prev_stock, 0) + v_item.quantity) > 0 then
          round((greatest(v_prev_stock, 0) * v_ing.current_price + v_cost) / (greatest(v_prev_stock, 0) + v_item.quantity), 2)
        else v_ing.current_price
      end;
    end if;

    v_stock := v_prev_stock + case when p_kind = 'usage' then -v_item.quantity else v_item.quantity end;

    if v_has_txn_unit_price then
      execute 'insert into public.stock_transactions(ingredient_id,txn_type,quantity,total_cost,unit_price,purchase_timing,usage_date,meal_type,vendor,reason,created_by) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning *'
        into v_txn
        using v_ing.id, p_kind, case when p_kind = 'usage' then -v_item.quantity else v_item.quantity end,
              v_cost, v_unit_price, v_item_timing, p_usage_date, case when p_kind = 'usage' then v_meal else null end,
              v_vendor, nullif(p_remarks, ''), v_user;
    else
      insert into public.stock_transactions(ingredient_id,txn_type,quantity,total_cost,purchase_timing,usage_date,meal_type,vendor,reason,created_by)
        values(v_ing.id,p_kind,case when p_kind = 'usage' then -v_item.quantity else v_item.quantity end,v_cost,v_item_timing,p_usage_date,
          case when p_kind = 'usage' then v_meal else null end,v_vendor,nullif(p_remarks,''),v_user)
        returning * into v_txn;
    end if;

    if p_kind = 'usage' and v_item_timing = 'before_purchase' then
      select
        coalesce(bool_or(coalesce(usage_date, (created_at at time zone 'Asia/Kolkata')::date) = p_usage_date), false),
        coalesce(bool_or(coalesce(usage_date, (created_at at time zone 'Asia/Kolkata')::date) > p_usage_date), false)
      into v_has_same_day_purchase, v_has_later_purchase
      from public.stock_transactions
      where ingredient_id = v_ing.id and txn_type = 'purchase' and quantity > 0;

      if v_has_same_day_purchase and not v_has_later_purchase then
        v_post_purchase_rate := public.resolve_historical_usage_rate(
          v_ing.id, p_usage_date, v_stock, v_ing.current_price, v_ing.name, 'after_purchase', 0
        );
        v_new_price := v_post_purchase_rate;
      end if;
    end if;

    perform set_config('app.system_price_update', 'on', true);
    if v_has_ing_stock then
      execute 'update public.ingredients set current_stock = $1, current_price = $2 where id = $3'
        using v_stock, v_new_price, v_ing.id;
    elsif v_new_price is distinct from v_ing.current_price then
      update public.ingredients set current_price = v_new_price where id = v_ing.id;
    end if;
    perform set_config('app.system_price_update', 'off', true);

    select * into v_ing from public.ingredients where id = v_ing.id;

    v_txns := v_txns || jsonb_build_array(to_jsonb(v_txn));
    v_ingredients := v_ingredients || jsonb_build_array(
      to_jsonb(v_ing) || jsonb_build_object('current_stock', v_stock, 'current_price', v_new_price)
    );
  end loop;

  if p_kind = 'usage' and nullif(regexp_replace(coalesce(p_remarks, ''), E'\\n+$', ''), '') is not null then
    insert into public.daily_sheet_remarks(usage_date, remarks, updated_by, updated_by_name, updated_at)
    values (p_usage_date, regexp_replace(p_remarks, E'\\n+$', ''), v_user, v_profile.name, now())
    on conflict(usage_date) do update
      set remarks = case
        when nullif(public.daily_sheet_remarks.remarks, '') is null then excluded.remarks
        when public.daily_sheet_remarks.remarks = excluded.remarks then public.daily_sheet_remarks.remarks
        else public.daily_sheet_remarks.remarks || E'\n' || excluded.remarks
      end,
      updated_by = excluded.updated_by,
      updated_by_name = excluded.updated_by_name,
      updated_at = excluded.updated_at;
  end if;

  if to_regclass('public.audit_logs') is not null then
    execute 'insert into public.audit_logs(user_id,user_name,action,entity_name,reason) values($1,$2,$3,$4,$5)'
      using v_user, v_profile.name, case when p_kind = 'usage' then 'LOG_USAGE' else 'LOG_PURCHASE' end,
            'stock_transactions', format('Saved %s ingredient entries for %s (%s).', jsonb_array_length(v_txns), p_usage_date, p_kind);
  end if;

  perform pg_advisory_xact_lock(70321, p_usage_date - date '2000-01-01');
  if exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'daily_summaries' and c.relkind = 'r'
  ) then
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

drop function if exists public.update_daily_usage(uuid, date, jsonb, text, text);
drop function if exists public.update_daily_usage(uuid, date, jsonb, text, text, text);

create or replace function public.update_daily_usage(
  p_batch_id uuid,
  p_usage_date date,
  p_items jsonb,
  p_meal_type text default null,
  p_remarks text default null,
  p_reason text default null
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_profile public.profiles%rowtype;
  v_canonical_items jsonb;
  v_payload jsonb;
  v_existing public.mess_entry_batches%rowtype;
  v_target_txn_ids uuid[] := '{}'::uuid[];
  v_old_txn record;
  v_item record;
  v_ing public.ingredients%rowtype;
  v_ing_json jsonb;
  v_curr_stock numeric;
  v_available numeric;
  v_stock numeric;
  v_changed_ing_ids uuid[] := '{}'::uuid[];
  v_old_cost numeric;
  v_cost numeric;
  v_unit_price numeric;
  v_rate numeric;
  v_item_timing text;
  v_old_timing text;
  v_old_timing_variants integer;
  v_has_untimed boolean;
  v_new_price numeric;
  v_has_same_day_purchase boolean;
  v_has_later_purchase boolean;
  v_pre_delivery_avail numeric;
  v_r record;
  v_r_unit_price numeric;
  v_row_qty numeric;
  v_explicit_price numeric;
  v_max_lower numeric;
  v_min_upper numeric;
  v_r_lower numeric;
  v_r_upper numeric;
  v_sum_qty numeric;
  v_sum_cost numeric;
  v_row_count integer;
  v_txn public.stock_transactions%rowtype;
  v_deleted_ids jsonb := '[]'::jsonb;
  v_txns jsonb := '[]'::jsonb;
  v_ingredients jsonb := '[]'::jsonb;
  v_new_items jsonb := '[]'::jsonb;
  v_audit_before jsonb := '[]'::jsonb;
  v_audit_after jsonb := '[]'::jsonb;
  v_change_texts text[] := '{}'::text[];
  v_audit_text text;
  v_result jsonb;
  v_meal text;
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_tx_reason text;
  v_is_grace boolean := false;
  v_highlight text := null;
  v_legacy_note text := null;
  v_has_ing_stock boolean := exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'ingredients' and column_name = 'current_stock'
  );
  v_has_txn_unit_price boolean := exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'stock_transactions' and column_name = 'unit_price'
  );
  v_has_audit_logs boolean := exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'audit_logs' and c.relkind = 'r'
  );
  v_has_audit_log boolean := exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'audit_log' and c.relkind = 'r'
  );
  v_has_daily_summaries boolean := exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'daily_summaries' and c.relkind = 'r'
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

  if v_profile.role = 'coordinator' and not exists (
    select 1 from public.coordinator_assignments a
    where a.user_id = v_user and v_today between a.duty_start_date and a.duty_end_date
  ) then
    v_is_grace := true;
    v_highlight := 'grace_edit';
  end if;

  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) > 500 then
    raise exception 'Enter 0–500 ingredient quantities.';
  end if;
  if jsonb_array_length(p_items) > 0 and exists (
    select 1 from jsonb_to_recordset(p_items) as x(ingredient_id uuid, quantity numeric, purchase_timing text, expected_rate numeric)
    where ingredient_id is null or quantity is null or quantity <= 0 or quantity >= 1000000000
      or quantity::text in ('NaN','Infinity','-Infinity') or quantity <> round(quantity,3)
      or (nullif(trim(coalesce(purchase_timing, '')), '') is not null and nullif(trim(coalesce(purchase_timing, '')), '') not in ('before_purchase', 'after_purchase', 'spans_rate_change'))
      or (expected_rate is not null and (expected_rate < 0 or expected_rate::text in ('NaN','Infinity','-Infinity')))
  ) then
    raise exception 'Invalid ingredient, quantity, or purchase timing. Quantities support three decimal places.';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'ingredient_id', ingredient_id,
    'quantity', qty,
    'purchase_timing', timing
  ) order by ingredient_id), '[]'::jsonb)
  into v_canonical_items
  from (
    select
      ingredient_id,
      round(sum(quantity), 3) as qty,
      max(nullif(trim(coalesce(purchase_timing, '')), '')) as timing
    from jsonb_to_recordset(p_items) as x(ingredient_id uuid, quantity numeric, purchase_timing text)
    group by ingredient_id
  ) s;

  v_payload := jsonb_build_object(
    'kind','usage_edit',
    'date',p_usage_date,
    'items',v_canonical_items,
    'meal',v_meal,
    'remarks',p_remarks,
    'reason',v_reason
  );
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

  if coalesce(array_length(v_target_txn_ids, 1), 0) > 0 then
    select nullif(string_agg(distinct reason, E'\n'), '')
    into v_legacy_note
    from public.stock_transactions
    where id = any(v_target_txn_ids) and nullif(reason, '') is not null;
  end if;

  for v_item in
    with old_rows as (
      select
        ingredient_id,
        round(sum(-quantity), 3) as old_qty,
        bool_or(purchase_timing is null) as has_untimed
      from public.stock_transactions
      where id = any(v_target_txn_ids)
      group by ingredient_id
    ),
    new_rows as (
      select
        ingredient_id,
        round(sum(quantity), 3) as new_qty,
        nullif(trim(coalesce(max(purchase_timing), '')), '') as purchase_timing,
        max(expected_rate) as expected_rate,
        count(distinct nullif(trim(coalesce(purchase_timing, '')), '')) as timing_variants
      from jsonb_to_recordset(p_items) as x(ingredient_id uuid, quantity numeric, purchase_timing text, expected_rate numeric)
      group by ingredient_id
    )
    select
      coalesce(n.ingredient_id, o.ingredient_id) as ingredient_id,
      coalesce(o.old_qty, 0)::numeric as old_qty,
      coalesce(n.new_qty, 0)::numeric as new_qty,
      coalesce(o.has_untimed, false) as old_has_untimed,
      n.purchase_timing as req_timing,
      n.expected_rate as expected_rate,
      coalesce(n.timing_variants, 0) as timing_variants
    from old_rows o
    full outer join new_rows n on n.ingredient_id = o.ingredient_id
    where coalesce(n.new_qty, 0) <> coalesce(o.old_qty, 0)
       or (coalesce(o.old_qty, 0) > 0 and coalesce(o.has_untimed, false) and n.purchase_timing is not null)
    order by 1
  loop
    if v_item.timing_variants > 1 then
      raise exception 'Conflicting Before/After purchase timings supplied for the same ingredient.';
    end if;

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

    select
      coalesce(sum(total_cost), 0),
      max(purchase_timing),
      count(distinct purchase_timing) filter (where purchase_timing is not null),
      bool_or(purchase_timing is null)
    into v_old_cost, v_old_timing, v_old_timing_variants, v_has_untimed
    from public.stock_transactions
    where id = any(v_target_txn_ids) and ingredient_id = v_ing.id;

    if v_old_timing_variants > 1 then
      raise exception 'Mixed Before-purchase and After-purchase timings found for % on %. Flagged for review.', v_ing.name, p_usage_date;
    end if;

    v_changed_ing_ids := array_append(v_changed_ing_ids, v_ing.id);

    v_cost := 0;
    v_unit_price := null;
    v_item_timing := v_old_timing;
    v_new_price := v_ing.current_price;

    if v_item.new_qty > 0 and v_item.old_qty > 0 and not (v_has_untimed and v_item.req_timing is not null) then
      if v_has_untimed and exists (
        select 1 from public.stock_transactions
        where ingredient_id = v_ing.id
          and txn_type = 'purchase'
          and quantity > 0
          and coalesce(usage_date, (created_at at time zone 'Asia/Kolkata')::date) = p_usage_date
      ) then
        perform public.resolve_historical_usage_rate(
          v_ing.id, p_usage_date, v_curr_stock, v_ing.current_price, v_ing.name, null, v_item.new_qty
        );
      end if;

      v_row_count := 0;
      v_sum_qty := 0;
      v_sum_cost := 0;
      v_explicit_price := null;
      v_max_lower := null;
      v_min_upper := null;

      for v_r in
        select * from public.stock_transactions
        where id = any(v_target_txn_ids) and ingredient_id = v_ing.id
        order by id
      loop
        v_row_qty := -v_r.quantity;
        if v_row_qty <= 0 then
          raise exception 'Original quantity for % on % is invalid. Flagged for review.', v_ing.name, p_usage_date;
        end if;

        v_r_unit_price := null;
        if v_has_txn_unit_price then
          v_r_unit_price := (to_jsonb(v_r) ->> 'unit_price')::numeric;
        end if;

        if v_r_unit_price is not null then
          if v_r_unit_price < 0 then
            raise exception 'Original recorded rate for % on % is invalid. Flagged for review.', v_ing.name, p_usage_date;
          end if;
          if v_r.total_cost is not null and abs(round(v_row_qty * v_r_unit_price, 2) - v_r.total_cost) > 0.02 then
            raise exception 'Saved cost and recorded unit rate disagree for % on %. Flagged for review.', v_ing.name, p_usage_date;
          end if;
          if v_explicit_price is not null and abs(v_explicit_price - v_r_unit_price) > 0.0001 then
            raise exception 'Multiple original rates found for % on %. Flagged for review instead of using current price.', v_ing.name, p_usage_date;
          end if;
          v_explicit_price := v_r_unit_price;
          v_r_lower := v_r_unit_price;
          v_r_upper := v_r_unit_price;
        else
          if v_r.total_cost is null or v_r.total_cost <= 0 then
            raise exception 'Original recorded rate for % on % could not be determined reliably. Flagged for review instead of using current price.', v_ing.name, p_usage_date;
          end if;
          v_r_lower := (v_r.total_cost - 0.0051) / v_row_qty;
          v_r_upper := (v_r.total_cost + 0.0051) / v_row_qty;
        end if;

        v_max_lower := case when v_max_lower is null then v_r_lower else greatest(v_max_lower, v_r_lower) end;
        v_min_upper := case when v_min_upper is null then v_r_upper else least(v_min_upper, v_r_upper) end;
        v_sum_qty := v_sum_qty + v_row_qty;
        v_sum_cost := v_sum_cost + coalesce(v_r.total_cost, round(v_row_qty * v_r_unit_price, 2));
        v_row_count := v_row_count + 1;
      end loop;

      if v_row_count = 0 or v_sum_qty <= 0 or v_max_lower > v_min_upper + 0.000001 then
        raise exception 'Multiple original rates found for % on %. Flagged for review instead of using current price.', v_ing.name, p_usage_date;
      end if;
      if v_explicit_price is not null and (v_explicit_price < v_max_lower - 0.000001 or v_explicit_price > v_min_upper + 0.000001) then
        raise exception 'Multiple original rates found for % on %. Flagged for review instead of using current price.', v_ing.name, p_usage_date;
      end if;

      v_rate := coalesce(v_explicit_price, v_sum_cost / v_sum_qty);

      if v_old_timing = 'before_purchase' and v_item.new_qty > v_item.old_qty then
        select coalesce(sum(quantity), 0) into v_pre_delivery_avail
        from public.stock_transactions
        where ingredient_id = v_ing.id
          and (
            coalesce(usage_date, (created_at at time zone 'Asia/Kolkata')::date) < p_usage_date
            or (
              coalesce(usage_date, (created_at at time zone 'Asia/Kolkata')::date) = p_usage_date
              and txn_type = 'usage'
              and purchase_timing = 'before_purchase'
              and not (id = any(v_target_txn_ids))
            )
          );
        if v_item.new_qty > v_pre_delivery_avail + 0.0005 then
          raise exception 'Before-purchase quantity (% %) for % on % exceeds available pre-delivery stock (% %) and spans the rate change. Flagged for review.',
            v_item.new_qty, v_ing.unit, v_ing.name, p_usage_date, greatest(v_pre_delivery_avail, 0), v_ing.unit;
        end if;
      end if;

      v_unit_price := coalesce(v_explicit_price, round(v_rate, 4));
      v_cost := round(v_item.new_qty * v_rate, 2);
    end if;

    select coalesce(v_deleted_ids, '[]'::jsonb) || coalesce(jsonb_agg(id order by id), '[]'::jsonb)
    into v_deleted_ids
    from public.stock_transactions
    where id = any(v_target_txn_ids) and ingredient_id = v_ing.id;

    if coalesce(array_length(v_target_txn_ids, 1), 0) > 0 then
      delete from public.stock_transactions
      where id = any(v_target_txn_ids) and ingredient_id = v_ing.id;
    end if;

    if v_item.new_qty > 0 and (v_item.old_qty = 0 or (v_has_untimed and v_item.req_timing is not null)) then
      v_item_timing := coalesce(v_item.req_timing, v_old_timing);
      v_rate := public.resolve_historical_usage_rate(
        v_ing.id,
        p_usage_date,
        v_available,
        v_ing.current_price,
        v_ing.name,
        v_item_timing,
        v_item.new_qty
      );

      if v_item_timing = 'after_purchase' then
        if exists (
          select 1 from public.stock_transactions
          where ingredient_id = v_ing.id
            and txn_type = 'usage'
            and purchase_timing = 'before_purchase'
            and coalesce(usage_date, (created_at at time zone 'Asia/Kolkata')::date) = p_usage_date
        ) then
          raise exception 'Combined daily usage for % on % spans a rate change (Before-purchase usage already saved today). Flagged for review.', v_ing.name, p_usage_date;
        end if;
      end if;

      if v_item.expected_rate is not null and abs(v_rate - v_item.expected_rate) > 0.01 then
        raise exception 'Ledger rate for % on % changed from ₹% to ₹% since your preview loaded. Refreshing ledger — please confirm the updated rate and save again.',
          v_ing.name, p_usage_date, to_char(round(v_item.expected_rate, 2), 'FM999999990.00'), to_char(round(v_rate, 2), 'FM999999990.00');
      end if;

      v_unit_price := v_rate;
      v_cost := round(v_item.new_qty * v_rate, 2);
    end if;

    if v_item.new_qty > 0 then
      v_tx_reason := nullif(p_remarks, '');
      if v_has_txn_unit_price then
        execute 'insert into public.stock_transactions(ingredient_id,txn_type,quantity,total_cost,unit_price,purchase_timing,usage_date,meal_type,vendor,reason,created_by) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning *'
          into v_txn
          using v_ing.id, 'usage', -v_item.new_qty, v_cost, v_unit_price, v_item_timing,
                p_usage_date, v_meal, null::text, v_tx_reason, v_user;
      else
        insert into public.stock_transactions(ingredient_id,txn_type,quantity,total_cost,purchase_timing,usage_date,meal_type,vendor,reason,created_by)
          values(v_ing.id,'usage',-v_item.new_qty,v_cost,v_item_timing,p_usage_date,v_meal,null,v_tx_reason,v_user)
          returning * into v_txn;
      end if;
      v_txns := v_txns || jsonb_build_array(to_jsonb(v_txn));
    end if;

    if coalesce(v_item_timing, v_old_timing) = 'before_purchase' then
      select
        coalesce(bool_or(coalesce(usage_date, (created_at at time zone 'Asia/Kolkata')::date) = p_usage_date), false),
        coalesce(bool_or(coalesce(usage_date, (created_at at time zone 'Asia/Kolkata')::date) > p_usage_date), false)
      into v_has_same_day_purchase, v_has_later_purchase
      from public.stock_transactions
      where ingredient_id = v_ing.id and txn_type = 'purchase' and quantity > 0;

      if v_has_same_day_purchase and not v_has_later_purchase then
        v_new_price := public.resolve_historical_usage_rate(
          v_ing.id, p_usage_date, v_stock, v_ing.current_price, v_ing.name, 'after_purchase', 0
        );
      end if;
    end if;

    if v_has_ing_stock then
      perform set_config('app.system_price_update', 'on', true);
      execute 'update public.ingredients set current_stock = $1, current_price = $2 where id = $3'
        using v_stock, v_new_price, v_ing.id;
      perform set_config('app.system_price_update', 'off', true);
    elsif v_new_price is distinct from v_ing.current_price then
      perform set_config('app.system_price_update', 'on', true);
      update public.ingredients set current_price = v_new_price where id = v_ing.id;
      perform set_config('app.system_price_update', 'off', true);
    end if;

    select * into v_ing from public.ingredients where id = v_ing.id;

    v_ingredients := v_ingredients || jsonb_build_array(
      to_jsonb(v_ing) || jsonb_build_object('current_stock', v_stock, 'current_price', v_new_price)
    );
    v_audit_before := v_audit_before || jsonb_build_array(
      jsonb_build_object('ingredient_id', v_ing.id, 'name', v_ing.name, 'quantity', v_item.old_qty, 'unit', v_ing.unit, 'total_cost', round(v_old_cost, 2), 'purchase_timing', v_old_timing)
    );
    v_audit_after := v_audit_after || jsonb_build_array(
      jsonb_build_object('ingredient_id', v_ing.id, 'name', v_ing.name, 'quantity', v_item.new_qty, 'unit', v_ing.unit, 'total_cost', v_cost, 'unit_price', v_unit_price, 'purchase_timing', v_item_timing, 'stock_diff', v_item.old_qty - v_item.new_qty, 'why', coalesce(v_reason, 'Daily sheet quantity correction'))
    );
    v_change_texts := array_append(
      v_change_texts,
      format('%s: %s -> %s %s (stock %s%s %s, cost ₹%s -> ₹%s)',
        v_ing.name,
        v_item.old_qty,
        v_item.new_qty,
        v_ing.unit,
        case when (v_item.old_qty - v_item.new_qty) > 0 then '+' else '' end,
        (v_item.old_qty - v_item.new_qty),
        v_ing.unit,
        to_char(round(v_old_cost, 2), 'FM999999990.00'),
        to_char(v_cost, 'FM999999990.00'))
    );
  end loop;

  if coalesce(array_length(v_changed_ing_ids, 1), 0) > 0 then
    if v_legacy_note is not null then
      insert into public.daily_sheet_remarks(usage_date, remarks, updated_by, updated_by_name, updated_at)
      values (p_usage_date, v_legacy_note, v_user, v_profile.name, now())
      on conflict (usage_date) do nothing;
    end if;

    v_audit_text := format(
      'Corrected daily usage for %s%s by %s — %s | Why: %s',
      p_usage_date,
      case when v_meal is not null then ' (' || v_meal || ')' else '' end,
      v_profile.name,
      array_to_string(v_change_texts, '; '),
      coalesce(v_reason, 'Daily sheet quantity correction')
    );

    if v_has_audit_logs then
      execute 'insert into public.audit_logs(user_id,user_name,action,entity_name,highlight_reason,reason) values($1,$2,$3,$4,$5,$6)'
        using v_user, v_profile.name, 'EDIT_USAGE', 'stock_transactions', v_highlight, v_audit_text;
    elsif v_has_audit_log then
      execute 'insert into public.audit_log(user_id,action,entity_name,entity_id,before_value,after_value,reason,highlighted,highlight_reason) values($1,$2,$3,$4,$5,$6,$7,$8,$9)'
        using v_user, 'EDIT_USAGE', 'daily_usage', p_batch_id, v_audit_before, v_audit_after, v_audit_text, v_is_grace, v_highlight;
    end if;

    perform pg_advisory_xact_lock(70321, p_usage_date - date '2000-01-01');
    if v_has_daily_summaries then
      execute '
        insert into public.daily_summaries(usage_date,total_expenditure)
        select $1, coalesce(sum(total_cost),0) from public.stock_transactions
        where usage_date = $1 and (txn_type = ''usage'' or (txn_type = ''purchase'' and quantity = 0))
        on conflict(usage_date) do update set total_expenditure = excluded.total_expenditure,
          cost_per_head = case when public.daily_summaries.total_people > 0 then round(excluded.total_expenditure/public.daily_summaries.total_people,2) else null end,
          updated_at = now()'
        using p_usage_date;
    end if;
  end if;

  v_result := jsonb_build_object(
    'deleted_ids', v_deleted_ids,
    'transactions', v_txns,
    'ingredients', v_ingredients
  );
  update public.mess_entry_batches set result = v_result where id = p_batch_id;
  return v_result;
end $$;

create or replace function public.save_daily_remarks(
  p_batch_id uuid, p_usage_date date, p_remarks text default null
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_profile public.profiles%rowtype;
  v_remarks text := regexp_replace(coalesce(p_remarks, ''), E'\\n+$', '');
  v_payload jsonb;
  v_existing public.mess_entry_batches%rowtype;
  v_old_row public.daily_sheet_remarks%rowtype;
  v_old_remarks text := '';
  v_saved_row public.daily_sheet_remarks%rowtype;
  v_result jsonb;
  v_is_grace boolean := false;
  v_highlight text := null;
  v_audit_text text;
  v_has_audit_logs boolean := exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'audit_logs' and c.relkind = 'r'
  );
  v_has_audit_log boolean := exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'audit_log' and c.relkind = 'r'
  );
begin
  select * into v_profile from public.profiles where id = v_user;
  if v_user is null or v_profile.id is null or v_profile.active is not true then
    raise exception 'Sign in with an active account to save remarks.' using errcode = '42501';
  end if;
  if p_batch_id is null or p_usage_date is null or p_usage_date > v_today then
    raise exception 'Invalid batch ID or usage date.';
  end if;
  if not (v_profile.role = 'admin' or (v_profile.role = 'coordinator' and exists (
    select 1 from public.coordinator_assignments a where a.user_id = v_user
    and v_today between a.duty_start_date and a.duty_end_date + 15
    and p_usage_date between a.duty_start_date and a.duty_end_date
  ))) then
    raise exception 'Your account cannot edit remarks for this date.' using errcode = '42501';
  end if;

  if v_profile.role = 'coordinator' and not exists (
    select 1 from public.coordinator_assignments a
    where a.user_id = v_user and v_today between a.duty_start_date and a.duty_end_date
  ) then
    v_is_grace := true;
    v_highlight := 'grace_edit';
  end if;

  v_payload := jsonb_build_object('kind','daily_remarks','date',p_usage_date,'remarks',v_remarks);
  insert into public.mess_entry_batches(id,created_by,payload) values(p_batch_id,v_user,v_payload) on conflict do nothing;
  select * into v_existing from public.mess_entry_batches where id = p_batch_id for update;
  if v_existing.created_by <> v_user or v_existing.payload <> v_payload then
    raise exception 'This save ID belongs to a different remark edit.';
  end if;
  if v_existing.result is not null then
    return v_existing.result;
  end if;

  select * into v_old_row from public.daily_sheet_remarks where usage_date = p_usage_date for update;
  if found then
    v_old_remarks := coalesce(v_old_row.remarks, '');
  else
    select coalesce(string_agg(distinct reason, E'\n'), '')
    into v_old_remarks
    from public.stock_transactions
    where txn_type = 'usage' and usage_date = p_usage_date and nullif(reason, '') is not null;
  end if;

  insert into public.daily_sheet_remarks(usage_date,remarks,updated_by,updated_by_name,updated_at)
  values(p_usage_date, v_remarks, v_user, v_profile.name, now())
  on conflict(usage_date) do update
    set remarks = excluded.remarks,
        updated_by = excluded.updated_by,
        updated_by_name = excluded.updated_by_name,
        updated_at = excluded.updated_at
  returning * into v_saved_row;

  v_audit_text := format(
    'Saved plain-text remarks for %s by %s (%s).',
    p_usage_date,
    v_profile.name,
    case when v_remarks = '' then 'cleared remark' else 'updated note' end
  );

  if v_has_audit_logs then
    execute 'insert into public.audit_logs(user_id,user_name,action,entity_name,highlight_reason,reason) values($1,$2,$3,$4,$5,$6)'
      using v_user, v_profile.name, 'SAVE_REMARKS', 'daily_sheet_remarks', v_highlight, v_audit_text;
  elsif v_has_audit_log then
    execute 'insert into public.audit_log(user_id,action,entity_name,entity_id,before_value,after_value,reason,highlighted,highlight_reason) values($1,$2,$3,$4,$5,$6,$7,$8,$9)'
      using v_user, 'SAVE_REMARKS', 'daily_sheet_remarks', p_batch_id,
            jsonb_build_object('usage_date', p_usage_date, 'remarks', v_old_remarks),
            jsonb_build_object('usage_date', p_usage_date, 'remarks', v_remarks),
            v_audit_text, v_is_grace, v_highlight;
  end if;

  v_result := jsonb_build_object('remark', to_jsonb(v_saved_row));
  update public.mess_entry_batches set result = v_result where id = p_batch_id;
  return v_result;
end $$;

revoke all on function public.update_daily_usage(uuid,date,jsonb,text,text,text) from public, anon;
grant execute on function public.update_daily_usage(uuid,date,jsonb,text,text,text) to authenticated;
revoke all on function public.save_daily_remarks(uuid,date,text) from public, anon;
grant execute on function public.save_daily_remarks(uuid,date,text) to authenticated;
notify pgrst, 'reload schema';
commit;
