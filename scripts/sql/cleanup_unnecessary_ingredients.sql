-- Hard-delete the 16 unnecessary/duplicate/untracked ingredients and their linked transactions
-- so only the 62 tracked daily-sheet ingredients (including Ragi Flour) remain.
-- Run once (safe to re-run) in the Supabase SQL Editor. Entire script is transactional.
begin;

do $$
declare
  v_remove_ids uuid[] := array[
    -- Duplicates of tracked daily-sheet items
    'adb820ff-c0cb-43c7-8c3f-9571699fa736'::uuid, -- Black Salt
    '09a2edbd-9189-452d-83d0-159c326b25fe'::uuid, -- Freedom oil
    '693e1def-7d9f-49ff-b07d-42c04f9b3fe0'::uuid, -- Mustard Oil
    -- Untracked printed-sheet slots
    'a8e8fd69-6cd2-49a6-8a94-f88cdfcb4773'::uuid, -- Black Pepper
    '414aefb6-0ca6-4c02-a380-67280c6aa5fa'::uuid, -- Dalda (Vanaspati)
    'ff534a6f-e491-44e1-98d4-d33b197f015e'::uuid, -- Harmoni E-fresh Atta
    '9915f408-b876-4954-b3b4-d2d9bc340cab'::uuid, -- Sago (Tapioca Pearls)
    -- Off-sheet items
    '9340cf48-ae00-429c-8715-5aa8ce3910dc'::uuid, -- Baking Powder
    'e31acc12-3fb0-4e00-a738-98cebacb6fc0'::uuid, -- Chicken
    'ef9c3cfd-dd5e-4e0b-81ba-0fd4c44ec227'::uuid, -- Curd
    'dab723ab-c908-4e98-b9a2-7f0946f2bfdd'::uuid, -- Eggs
    '6913ed09-23ca-4950-9829-28a4f19760ab'::uuid, -- Milk
    '89ce5974-fac9-4040-a2e6-bf5ce666cafd'::uuid, -- Paneer
    '29880711-301e-475c-89b0-6a79fabbbf9c'::uuid, -- Sprouts
    'c0833356-73b1-44a4-9f7b-234df2cd1d2c'::uuid, -- Tomato Puree
    'ce9bb905-6ddf-446f-8bf1-d2da9215012a'::uuid  -- Vegetables
  ];
  v_affected_dates date[];
  v_deleted_txns integer := 0;
  v_deleted_ings integer := 0;
  v_remaining_ings integer := 0;
  v_d date;
  v_has_daily_summaries boolean := exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'daily_summaries' and c.relkind = 'r'
  );
begin
  -- Record affected usage dates before removing transactions
  select coalesce(array_agg(distinct usage_date), array[]::date[])
  into v_affected_dates
  from public.stock_transactions
  where ingredient_id = any(v_remove_ids);

  -- Clean up any legacy adjustment_requests rows if that table exists
  if to_regclass('public.adjustment_requests') is not null then
    execute 'delete from public.adjustment_requests where ingredient_id = any($1)' using v_remove_ids;
  end if;

  -- Delete linked transactions first (trigger trg_audit_stock_transactions logs deletions cleanly if present)
  delete from public.stock_transactions
  where ingredient_id = any(v_remove_ids);
  get diagnostics v_deleted_txns = row_count;

  -- Delete the unnecessary ingredients
  delete from public.ingredients
  where id = any(v_remove_ids);
  get diagnostics v_deleted_ings = row_count;

  -- Recompute daily_summaries totals if running against the table-based schema
  if v_has_daily_summaries and coalesce(array_length(v_affected_dates, 1), 0) > 0 then
    foreach v_d in array v_affected_dates loop
      execute '
        update public.daily_summaries ds
        set total_expenditure = coalesce((
              select sum(st.total_cost)
              from public.stock_transactions st
              where st.usage_date = $1
                and (st.txn_type = ''usage'' or (st.txn_type = ''purchase'' and st.quantity = 0))
            ), 0),
            cost_per_head = case
              when ds.total_people > 0 then round(coalesce((
                select sum(st.total_cost)
                from public.stock_transactions st
                where st.usage_date = $1
                  and (st.txn_type = ''usage'' or (st.txn_type = ''purchase'' and st.quantity = 0))
              ), 0) / ds.total_people, 2)
              else null
            end,
            updated_at = now()
        where ds.usage_date = $1'
        using v_d;
    end loop;
  end if;

  -- Ensure Ragi Flour stays active and tracked
  update public.ingredients
  set active = true,
      tracks_usage = true
  where id = '4554a197-3d28-47b7-ab53-cfb6086f1ccb'::uuid;

  if exists (select 1 from public.ingredients where id = any(v_remove_ids)) then
    raise exception 'Cleanup verification failed: one or more target ingredients still exist.';
  end if;

  select count(*) into v_remaining_ings from public.ingredients;
  raise notice 'Removed % transaction(s) and % unnecessary ingredient(s). Remaining ingredients: %.',
    v_deleted_txns, v_deleted_ings, v_remaining_ings;
end $$;

notify pgrst, 'reload schema';
commit;
