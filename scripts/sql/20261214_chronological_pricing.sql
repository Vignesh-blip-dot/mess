-- Apply after duty access, before publishing the UI. Ledger-only production schema.
begin;
set local lock_timeout = '5s';
create table mess_role_internal.pricing_backup_20261214 as
select proname, pg_get_functiondef(oid) as ddl,
       md5(btrim(replace(prosrc,chr(13),''),E' \n\t')) as digest
from pg_proc where pronamespace='public'::regnamespace
and proname in ('record_mess_batch','update_daily_usage','resolve_historical_usage_rate');
revoke all on mess_role_internal.pricing_backup_20261214 from public, anon, authenticated;

-- Called after the proposed mutation, under the RPC's ingredient row lock.
-- Preserve every posted cost. Only the moving rate for future usage changes.
create function mess_role_internal.replay_stock(i uuid, label text, fallback numeric)
returns numeric language plpgsql set search_path=pg_catalog,pg_temp as $$
declare
  d record;
  stock numeric := 0;
  rate numeric;
  remaining numeric;
begin
  for d in
    select coalesce(usage_date,(created_at at time zone 'Asia/Kolkata')::date) as day,
      sum(quantity) as delta,
      sum(quantity) filter(where txn_type='purchase') as bought,
      sum(total_cost) filter(where txn_type='purchase') as cost,
      count(*) filter(where txn_type='purchase') as deliveries,
      bool_or(txn_type='purchase' and (total_cost is null or total_cost<0 or quantity<=0)) as invalid,
      coalesce(sum(-quantity) filter(where txn_type='usage' and purchase_timing='before_purchase'),0) as early,
      bool_or(txn_type='usage' and purchase_timing is null) as untimed,
      bool_or(txn_type='usage') as used,
      bool_or(txn_type='adjustment') as adjusted,
      max(total_cost/nullif(quantity,0)) filter(where txn_type='purchase') -
      min(total_cost/nullif(quantity,0)) filter(where txn_type='purchase') as spread
    from public.stock_transactions where ingredient_id=i group by 1 order by 1
  loop
    remaining := stock-d.early;
    if remaining<0 or stock+d.delta<0 then
      raise exception 'Insufficient stock for % on %. Check earlier usage and delivery dates.',label,d.day;
    end if;
    if d.invalid or d.day is null then
      raise exception 'Check purchase cost and ledger dates for %.',label;
    end if;
    if d.bought>0 then
      if (d.spread>0.01 and (d.used or d.adjusted)) or
         (stock>0 and (rate is null or
           (abs(rate-round(d.cost/d.bought,2))>0.01 and
            (d.untimed or d.adjusted or (d.deliveries>1 and d.used))))) then
        raise exception 'Ambiguous delivery order for % on %. Review purchase and usage timing.',label,d.day;
      end if;
      rate := round((remaining*coalesce(rate,0)+d.cost)/(remaining+d.bought),2);
    end if;
    stock := stock+d.delta;
  end loop;
  return coalesce(rate,fallback);
end $$;
revoke all on function mess_role_internal.replay_stock(uuid,text,numeric) from public,anon,authenticated;

do $migration$
declare
  f record;
  body text;
  anchor text;
begin
  if exists(select from information_schema.columns where table_schema='public' and table_name='ingredients' and column_name='current_stock')
     or (select count(*) from mess_role_internal.pricing_backup_20261214)<>3 then
    raise exception 'Unexpected stock schema or RPC overloads';
  end if;
  for f in select * from mess_role_internal.pricing_backup_20261214 loop
    if f.digest <> (case f.proname
      when 'record_mess_batch' then '59d82d63b25675f54bb5895cc52e26ed'
      when 'update_daily_usage' then '7c6c6686160ee312b573eef656e2487a'
      else 'c1211adf1ede030c497c2380b56768f7' end) then
      raise exception 'Review changed function % before migrating',f.proname;
    end if;
    body := replace(f.ddl,chr(13),'');
    if f.proname='resolve_historical_usage_rate' then continue;
    elsif f.proname='record_mess_batch' then
      anchor := $a$    perform set_config('app.system_price_update', 'on', true);$a$;
    else
      anchor := $a$    if v_has_ing_stock then
      perform set_config('app.system_price_update', 'on', true);$a$;
      body := replace(body,'quantity <= 0 or quantity >=','quantity < 0 or quantity >=');
      body := replace(body,'full outer join new_rows','right join new_rows');
      body := replace(body,'  for v_old_txn in',$guard$
  -- A correction is a patch. An explicit zero removes only the selected row.
  if jsonb_array_length(p_items)=0 or exists(
    select ingredient_id from jsonb_to_recordset(p_items) as x(ingredient_id uuid,expected_quantity numeric)
    group by ingredient_id having count(*)<>1 or count(expected_quantity)<>1
  ) then raise exception 'Reload the app before correcting usage.'; end if;
  perform 1 from public.ingredients where id in (
    select ingredient_id from jsonb_to_recordset(p_items) as x(ingredient_id uuid)
  ) order by id for update;
  if exists(
    select from jsonb_to_recordset(p_items) as x(ingredient_id uuid,expected_quantity numeric)
    where x.expected_quantity <> (
      select coalesce(sum(-t.quantity),0) from public.stock_transactions t
      where t.ingredient_id=x.ingredient_id and t.txn_type='usage'
        and t.usage_date=p_usage_date and (v_meal is null or t.meal_type=v_meal)
    )
  ) then raise exception 'Saved usage changed. Reload and review your correction.'; end if;
  for v_old_txn in$guard$);
      if position('right join new_rows' in body)=0 or position('x.expected_quantity' in body)=0
        or position('quantity < 0 or quantity >=' in body)=0 then raise exception 'Missing edit guard'; end if;
    end if;
    if array_length(string_to_array(body,anchor),1)<>2 then raise exception 'Unexpected price update'; end if;
    execute replace(body,anchor,$call$    v_new_price := mess_role_internal.replay_stock(v_ing.id,v_ing.name,v_new_price);
$call$ || anchor);
  end loop;
  -- Verify every existing ingredient without modifying balances or posted entries.
  perform mess_role_internal.replay_stock(id,name,current_price) from public.ingredients;
end $migration$;

-- Distinct name prevents a partial sheet reaching a legacy replacement RPC.
create function public.patch_daily_usage(p_batch_id uuid,p_usage_date date,p_items jsonb,
  p_meal_type text default null,p_remarks text default null,p_reason text default null)
returns jsonb language sql security invoker set search_path=pg_catalog,pg_temp as $$
  select public.update_daily_usage($1,$2,$3,$4,$5,$6)
$$;
revoke all on function public.patch_daily_usage(uuid,date,jsonb,text,text,text) from public,anon;
grant execute on function public.patch_daily_usage(uuid,date,jsonb,text,text,text) to authenticated;
notify pgrst,'reload schema';
commit;
