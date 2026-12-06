-- Daily ingredient sheet: apply once in Supabase SQL Editor BEFORE deploying the UI.
-- Additive migration; preserves all ingredients, categories and transaction history.
-- Targets supabase_schema.sql / master_migration.sql. Entire script is transactional.
begin;

-- This RPC owns stock updates. Stop rather than double-apply an unknown stock trigger.
do $$ begin
  if exists (select 1 from pg_trigger where tgrelid = 'public.stock_transactions'::regclass and not tgisinternal and tgenabled <> 'D') then
    raise exception 'Existing stock transaction triggers need review before the daily sheet migration. No changes applied.';
  end if;
end $$;

-- Preserve the known stock view definition, options and grants while widening quantities.
-- DROP without CASCADE intentionally stops if other views depend on this view.
create temporary table _sheet_view on commit drop as
select pg_get_viewdef(c.oid, true) as definition, c.reloptions as options
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relname = 'ingredient_current_stock' and c.relkind = 'v';
create temporary table _sheet_view_grants on commit drop as
select grantee, privilege_type, is_grantable from information_schema.role_table_grants
where table_schema = 'public' and table_name = 'ingredient_current_stock';
drop view if exists public.ingredient_current_stock;
alter table public.ingredients alter column current_stock type numeric(15,3);
alter table public.stock_transactions alter column quantity type numeric(15,3);
alter table public.stock_transactions add column if not exists entered_quantity numeric(15,3);
alter table public.stock_transactions alter column entered_quantity type numeric(15,3);
alter table public.stock_transactions add column if not exists entered_unit text;
alter table public.ingredients add column if not exists conversions jsonb not null default '[]'::jsonb;
alter table public.ingredients add column if not exists created_by uuid references public.profiles(id) on delete set null;
do $$ declare v record; g record; begin
  select * into v from _sheet_view;
  if found then
    execute 'create view public.ingredient_current_stock' || case when v.options is null then '' else ' with (' || array_to_string(v.options, ',') || ')' end || ' as ' || v.definition;
    for g in select * from _sheet_view_grants loop
      execute format('grant %s on public.ingredient_current_stock to %s%s', g.privilege_type, case when g.grantee = 'PUBLIC' then 'PUBLIC' else quote_ident(g.grantee) end, case when g.is_grantable = 'YES' then ' with grant option' else '' end);
    end loop;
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
  v_txn public.stock_transactions%rowtype;
  v_txns jsonb := '[]'::jsonb;
  v_ingredients jsonb := '[]'::jsonb;
  v_cost numeric;
  v_stock numeric;
  v_result jsonb;
begin
  select * into v_profile from public.profiles where id = v_user;
  if v_user is null or v_profile.id is null or v_profile.active is not true then
    raise exception 'Sign in with an active account to save entries.' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('purchase','usage') or p_batch_id is null or p_usage_date is null or p_usage_date > v_today then
    raise exception 'Invalid entry type, batch ID or date.';
  end if;
  if nullif(p_meal_type,'') is not null and p_meal_type not in ('breakfast','lunch','dinner') then raise exception 'Invalid meal.'; end if;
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
  v_payload := jsonb_build_object('kind',p_kind,'date',p_usage_date,'items',p_items,'meal',nullif(p_meal_type,''),'vendor',p_vendor,'remarks',p_remarks);
  insert into public.mess_entry_batches(id,created_by,payload) values(p_batch_id,v_user,v_payload) on conflict do nothing;
  select * into v_existing from public.mess_entry_batches where id = p_batch_id for update;
  if v_existing.created_by <> v_user or v_existing.payload <> v_payload then raise exception 'This save ID belongs to a different entry.'; end if;
  if v_existing.result is not null then return v_existing.result; end if;

  -- Lock ingredients in a stable order; repeated rows are summed once before updating.
  for v_item in select ingredient_id, sum(quantity) as quantity, round(sum(total_cost),2) as cost
    from jsonb_to_recordset(p_items) as x(ingredient_id uuid,quantity numeric,total_cost numeric)
    group by ingredient_id order by ingredient_id
  loop
    select * into v_ing from public.ingredients where id = v_item.ingredient_id for update;
    if not found or v_ing.active is not true then raise exception 'Ingredient is missing or inactive.'; end if;
    if p_kind = 'usage' and v_item.quantity > v_ing.current_stock then raise exception 'Insufficient stock for %: % % available.',v_ing.name,v_ing.current_stock,v_ing.unit; end if;
    v_cost := case when p_kind = 'usage' then round(v_item.quantity * v_ing.current_price,2) else v_item.cost end;
    v_stock := v_ing.current_stock + case when p_kind = 'usage' then -v_item.quantity else v_item.quantity end;
    update public.ingredients set current_stock = v_stock,
      current_price = case when p_kind = 'purchase' and v_stock > 0 then round((v_ing.current_stock * v_ing.current_price + v_cost) / v_stock,2) else v_ing.current_price end
      where id = v_ing.id returning * into v_ing;
    insert into public.stock_transactions(ingredient_id,txn_type,quantity,total_cost,usage_date,meal_type,vendor,reason,created_by)
      values(v_ing.id,p_kind,case when p_kind = 'usage' then -v_item.quantity else v_item.quantity end,v_cost,p_usage_date,
        case when p_kind = 'usage' then nullif(p_meal_type,'') else null end,nullif(p_vendor,''),nullif(p_remarks,''),v_user) returning * into v_txn;
    v_txns := v_txns || jsonb_build_array(to_jsonb(v_txn));
    v_ingredients := v_ingredients || jsonb_build_array(to_jsonb(v_ing));
  end loop;
  insert into public.audit_logs(user_id,user_name,action,entity_name,reason)
    values(v_user,v_profile.name,case when p_kind = 'usage' then 'LOG_USAGE' else 'LOG_PURCHASE' end,'stock_transactions',format('Saved %s ingredient entries for %s (%s).',jsonb_array_length(v_txns),p_usage_date,p_kind));

  -- Serialize same-day summary updates, including disjoint ingredient batches.
  perform pg_advisory_xact_lock(70321, p_usage_date - date '2000-01-01');
  insert into public.daily_summaries(usage_date,total_expenditure)
    select p_usage_date,coalesce(sum(total_cost),0) from public.stock_transactions
    where usage_date = p_usage_date and (txn_type = 'usage' or (txn_type = 'purchase' and quantity = 0))
    on conflict(usage_date) do update set total_expenditure = excluded.total_expenditure,
      cost_per_head = case when public.daily_summaries.total_people > 0 then round(excluded.total_expenditure/public.daily_summaries.total_people,2) else null end,
      updated_at = now();
  v_result := jsonb_build_object('transactions',v_txns,'ingredients',v_ingredients);
  update public.mess_entry_batches set result = v_result where id = p_batch_id;
  return v_result;
end $$;
revoke all on function public.record_mess_batch(uuid,text,date,jsonb,text,text,text) from public, anon;
grant execute on function public.record_mess_batch(uuid,text,date,jsonb,text,text,text) to authenticated;
notify pgrst, 'reload schema';
commit;
