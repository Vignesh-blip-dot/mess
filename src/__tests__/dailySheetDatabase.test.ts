import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { beforeAll, beforeEach, afterAll, describe, expect, it } from 'vitest';
const admin = '00000000-0000-4000-8000-000000000001';
const coordinator = '00000000-0000-4000-8000-000000000002';
const incharge = '00000000-0000-4000-8000-000000000003';
const rice = '00000000-0000-4000-8000-000000000011';
const sugar = '00000000-0000-4000-8000-000000000012';
let db: PGlite;
let today: string;
const query = async (sql: string, params: any[] = []) => (await db.query<any>(sql, params)).rows;
const asUser = (id: string) => query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
const save = (items: any[], kind = 'usage', id = crypto.randomUUID(), date = today, meal: string | null = null) =>
  query('select public.record_mess_batch($1,$2,$3,$4::jsonb,$5,null,$6) as result', [
    id,
    kind,
    date,
    JSON.stringify(items),
    meal,
    'Daily sheet note',
  ]);
const updateUsage = (
  items: any[],
  date = today,
  meal: string | null = null,
  remarks: string | null = 'Edited note',
  id = crypto.randomUUID(),
  reason: string | null = null,
) =>
  query('select public.update_daily_usage($1,$2,$3::jsonb,$4,$5,$6) as result', [
    id,
    date,
    JSON.stringify(items),
    meal,
    remarks,
    reason,
  ]);
const saveRemarks = (date = today, remarks = '', id = crypto.randomUUID()) =>
  query('select public.save_daily_remarks($1,$2,$3) as result', [id, date, remarks]);
const stock = async () =>
  (await query('select current_stock::float as stock from ingredients where id=$1', [rice]))[0]
    .stock;
const count = async (table: string) =>
  Number((await query(`select count(*) as n from ${table}`))[0].n);

beforeAll(async () => {
  db = new PGlite();
  await db.exec(
    "create schema auth; create table auth.users(id uuid primary key); create role anon; create role authenticated; create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;",
  );
  const schema = readFileSync(
    new URL('../../supabase_schema.sql', import.meta.url),
    'utf8',
  ).replace('create extension if not exists "uuid-ossp";', '');
  await db.exec(schema);
  await db.exec(
    readFileSync(new URL('../../scripts/sql/daily_sheet_migration.sql', import.meta.url), 'utf8'),
  );
  today = (
    await query("select to_char(now() at time zone 'Asia/Kolkata','YYYY-MM-DD') as today")
  )[0].today;
  for (const [id, role] of [
    [admin, 'admin'],
    [coordinator, 'coordinator'],
    [incharge, 'incharge'],
  ]) {
    await query('insert into auth.users values($1)', [id]);
    await query('insert into profiles(id,name,role) values($1,$2,$2)', [id, role]);
  }
}, 30000);
beforeEach(async () => {
  await db.exec(
    'truncate stock_transactions,mess_entry_batches,daily_sheet_remarks,audit_logs,daily_summaries,coordinator_assignments,ingredients cascade;',
  );
  await query(
    "insert into ingredients(id,name,name_telugu,category,unit,current_stock,current_price) values($1,'Rice','బియ్యం','provisions','kg',10,50),($2,'Sugar','పంచదార','perishable','kg',5,40)",
    [rice, sugar],
  );
  await asUser(admin);
});
afterAll(async () => {
  await db?.close();
});

describe('daily-sheet SQL migration and transactional writes', () => {
  it('saves duplicate rows once, retains grams, stores remarks and computes usage cost', async () => {
    await save([
      { ingredient_id: rice, quantity: 0.001 },
      { ingredient_id: rice, quantity: 0.299 },
    ]);
    expect(await stock()).toBe(9.7);
    expect(await count('stock_transactions')).toBe(1);
    const t = (
      await query(
        'select quantity::float as quantity,total_cost::float as cost,reason from stock_transactions',
      )
    )[0];
    expect(t).toEqual({ quantity: -0.3, cost: 15, reason: 'Daily sheet note' });
    expect(
      (await query('select total_expenditure::float as cost from daily_summaries'))[0].cost,
    ).toBe(15);
  });
  it('retries the same batch idempotently and rejects changed payloads with that ID', async () => {
    const id = crypto.randomUUID(),
      items = [{ ingredient_id: rice, quantity: 2 }];
    expect(await save(items, 'usage', id)).toEqual(await save(items, 'usage', id));
    expect(await stock()).toBe(8);
    expect(await count('stock_transactions')).toBe(1);
    await expect(save([{ ingredient_id: rice, quantity: 3 }], 'usage', id)).rejects.toThrow(
      'different entry',
    );
  });
  it('rolls back all rows if one ingredient has insufficient stock', async () => {
    await expect(
      save([
        { ingredient_id: rice, quantity: 2 },
        { ingredient_id: sugar, quantity: 99 },
      ]),
    ).rejects.toThrow('Insufficient stock');
    expect(await stock()).toBe(10);
    expect(await count('stock_transactions')).toBe(0);
    expect(await count('mess_entry_batches')).toBe(0);
  });
  it('computes weighted-average purchase cost for every ingredient', async () => {
    await save(
      [
        { ingredient_id: rice, quantity: 5, total_cost: 300 },
        { ingredient_id: sugar, quantity: 1, total_cost: 50 },
      ],
      'purchase',
    );
    expect(await stock()).toBe(15);
    expect(
      (await query('select current_price::float as price from ingredients where id=$1', [rice]))[0]
        .price,
    ).toBe(53.33);
    expect(await count('stock_transactions')).toBe(2);
  });
  it('enforces role and coordinator duty dates on the server', async () => {
    await asUser(incharge);
    await expect(save([{ ingredient_id: rice, quantity: 1 }])).rejects.toThrow('cannot record');
    await asUser(coordinator);
    await expect(save([{ ingredient_id: rice, quantity: 1 }])).rejects.toThrow('cannot record');
    await query(
      'insert into coordinator_assignments(user_id,duty_start_date,duty_end_date) values($1,$2::date - 1,$2::date + 1)',
      [coordinator, today],
    );
    await save([{ ingredient_id: rice, quantity: 1 }]);
    await expect(
      save([{ ingredient_id: rice, quantity: 1 }], 'usage', crypto.randomUUID(), '2020-01-01'),
    ).rejects.toThrow('cannot record');
    expect(await stock()).toBe(9);
  });
  it('rejects zero and nonfinite quantities without partial data', async () => {
    for (const quantity of [0, -1, null, 'NaN', 'Infinity', 0.0001])
      await expect(save([{ ingredient_id: rice, quantity }])).rejects.toThrow();
    expect(await stock()).toBe(10);
    expect(await count('stock_transactions')).toBe(0);
  });
  it('can be reapplied without changing stock or history', async () => {
    await save([{ ingredient_id: rice, quantity: 0.001 }]);
    await db.exec(
      readFileSync(new URL('../../scripts/sql/daily_sheet_migration.sql', import.meta.url), 'utf8'),
    );
    expect(await stock()).toBe(9.999);
    expect(await count('stock_transactions')).toBe(1);
  });
  it('updates and clears saved daily usage atomically while recalculating stock and daily totals', async () => {
    await save([{ ingredient_id: rice, quantity: 2 }, { ingredient_id: sugar, quantity: 1 }], 'usage', crypto.randomUUID(), today, 'breakfast');
    await save([{ ingredient_id: rice, quantity: 1 }], 'usage', crypto.randomUUID(), today, 'dinner');
    expect(await stock()).toBe(7);

    // Edit only breakfast (raise rice 2 -> 3, clear sugar 1 -> 0); dinner (rice 1) must stay untouched
    const edited = (await updateUsage([{ ingredient_id: rice, quantity: 3 }], today, 'breakfast', 'Adjusted breakfast'))[0].result;
    expect(edited.deleted_ids.length).toBe(2);
    expect(edited.transactions.length).toBe(1);
    expect(await stock()).toBe(6);
    const sugarStock = (await query('select current_stock::float as stock from ingredients where id=$1', [sugar]))[0].stock;
    expect(sugarStock).toBe(5);
    expect((await query('select total_expenditure::float as cost from daily_summaries'))[0].cost).toBe(200);

    // Reject insufficient stock without rolling partial state
    await expect(updateUsage([{ ingredient_id: rice, quantity: 20 }], today, 'breakfast')).rejects.toThrow('Insufficient stock');
    expect(await stock()).toBe(6);

    // Clearing all entries for the day removes remaining transactions and zeroes total_expenditure
    const cleared = (await updateUsage([], today, null, null))[0].result;
    expect(cleared.deleted_ids.length).toBe(2);
    expect(cleared.transactions).toEqual([]);
    expect(await stock()).toBe(10);
    expect(await count('stock_transactions')).toBe(0);
    expect((await query('select total_expenditure::float as cost from daily_summaries'))[0].cost).toBe(0);
  });
  it('enforces role and coordinator duty window when editing saved daily usage', async () => {
    await save([{ ingredient_id: rice, quantity: 1 }]);
    await asUser(incharge);
    await expect(updateUsage([{ ingredient_id: rice, quantity: 2 }])).rejects.toThrow('cannot edit');
    await asUser(coordinator);
    await expect(updateUsage([{ ingredient_id: rice, quantity: 2 }])).rejects.toThrow('cannot edit');
    await query(
      'insert into coordinator_assignments(user_id,duty_start_date,duty_end_date) values($1,$2::date - 10,$2::date - 2)',
      [coordinator, today],
    );
    const graceDate = (await query('select ($1::date - 3)::text as d', [today]))[0].d;
    await asUser(admin);
    await save([{ ingredient_id: rice, quantity: 1 }], 'usage', crypto.randomUUID(), graceDate);
    await asUser(coordinator);
    await updateUsage([{ ingredient_id: rice, quantity: 2.5 }], graceDate);
    expect(await stock()).toBe(6.5);
  });

  it('recomputes historical usage from original ₹40/kg rate -> ₹120, returns exact +2 kg, keeps ₹60/kg current price & untouched rows, logs audit, and preserves idempotent retries', async () => {
    await query('update ingredients set current_stock = 10, current_price = 40 where id = $1', [sugar]);
    const oldDate = (await query('select ($1::date - 10)::text as d', [today]))[0].d;
    const purchaseDate = (await query('select ($1::date - 5)::text as d', [today]))[0].d;

    // 5 kg @ ₹40/kg = ₹200 (Sugar acts as Ragi Flour), plus Rice 2 kg @ ₹50/kg = ₹100
    await save(
      [
        { ingredient_id: sugar, quantity: 5 },
        { ingredient_id: rice, quantity: 2 },
      ],
      'usage',
      crypto.randomUUID(),
      oldDate,
    );
    const untouchedRiceRow = (
      await query(
        "select id, total_cost::float as total_cost, created_at::text as created_at from stock_transactions where ingredient_id=$1 and usage_date=$2 and txn_type='usage'",
        [rice, oldDate],
      )
    )[0];
    expect(untouchedRiceRow.total_cost).toBe(100);

    // Later purchase lifts Sugar's current_price from ₹40 -> ₹60/kg (remaining 5*40 + 10*70 = 900 / 15 = 60)
    await save([{ ingredient_id: sugar, quantity: 10, total_cost: 700 }], 'purchase', crypto.randomUUID(), purchaseDate);
    expect(
      (await query('select current_stock::float as s, current_price::float as p from ingredients where id=$1', [sugar]))[0],
    ).toEqual({ s: 15, p: 60 });

    // Edit oldDate: reduce Sugar 5 -> 3 kg, keep Rice unchanged at 2 kg
    const retryBatchId = crypto.randomUUID();
    const editRes = (
      await updateUsage(
        [
          { ingredient_id: sugar, quantity: 3 },
          { ingredient_id: rice, quantity: 2 },
        ],
        oldDate,
        null,
        null,
        retryBatchId,
        'Measured wrong scoop',
      )
    )[0].result;

    // Only Sugar row replaced; Rice row completely untouched!
    expect(editRes.deleted_ids).toHaveLength(1);
    expect(editRes.transactions).toHaveLength(1);
    const riceRowAfter = (
      await query(
        "select id, total_cost::float as total_cost, created_at::text as created_at from stock_transactions where ingredient_id=$1 and usage_date=$2 and txn_type='usage'",
        [rice, oldDate],
      )
    )[0];
    expect(riceRowAfter).toEqual(untouchedRiceRow);

    // Exactly +2 kg returned to Sugar stock (15 -> 17 kg), and current_price stays ₹60/kg!
    expect(
      (await query('select current_stock::float as s, current_price::float as p from ingredients where id=$1', [sugar]))[0],
    ).toEqual({ s: 17, p: 60 });

    // Day's Sugar cost drops from ₹200 -> ₹120 (at recorded ₹40/kg, NOT ₹180)
    const sugarTxnAfter = (
      await query(
        "select quantity::float as q, unit_price::float as up, total_cost::float as c from stock_transactions where ingredient_id=$1 and usage_date=$2 and txn_type='usage'",
        [sugar, oldDate],
      )
    )[0];
    expect(sugarTxnAfter).toEqual({ q: -3, up: 40, c: 120 });

    // Daily expenditure total on oldDate becomes ₹120 + ₹100 = ₹220
    expect(
      (await query('select total_expenditure::float as cost from daily_summaries where usage_date=$1', [oldDate]))[0].cost,
    ).toBe(220);

    // Audit records old/new qty, stock diff, who, and why
    const audit = (
      await query("select action, user_name, reason from audit_logs where action='EDIT_USAGE' order by created_at desc limit 1")
    )[0];
    expect(audit.user_name).toBe('admin');
    expect(audit.reason).toContain('5.000 -> 3.000');
    expect(audit.reason).toContain('+2.000');
    expect(audit.reason).toContain('200.00 -> ₹120.00');
    expect(audit.reason).toContain('Why: Measured wrong scoop');

    // Retrying same request ID does NOT apply stock difference twice
    const retryRes = (
      await updateUsage(
        [
          { ingredient_id: sugar, quantity: 3 },
          { ingredient_id: rice, quantity: 2 },
        ],
        oldDate,
        null,
        null,
        retryBatchId,
        'Measured wrong scoop',
      )
    )[0].result;
    expect(retryRes).toEqual(editRes);
    expect(
      (await query('select current_stock::float as s from ingredients where id=$1', [sugar]))[0].s,
    ).toBe(17);
  });

  it('flags conflicting historical rates and post-purchase additions without falling back to current price or modifying DB', async () => {
    const conflictDate = (await query('select ($1::date - 12)::text as d', [today]))[0].d;
    const laterDate = (await query('select ($1::date - 2)::text as d', [today]))[0].d;
    await query(
      "insert into stock_transactions(ingredient_id,txn_type,quantity,total_cost,usage_date,created_by) values($1,'usage',-2,80,$3,$4),($1,'usage',-3,180,$3,$4),($2,'purchase',2,200,$5,$4)",
      [sugar, rice, conflictDate, admin, laterDate],
    );
    const beforeTxns = await query('select id, quantity::float as q, total_cost::float as c from stock_transactions order by id');

    await expect(
      updateUsage([{ ingredient_id: sugar, quantity: 4 }], conflictDate),
    ).rejects.toThrow(/Multiple original rates.*Flagged for review/i);

    await expect(
      updateUsage(
        [
          { ingredient_id: sugar, quantity: 5 },
          { ingredient_id: rice, quantity: 1 },
        ],
        conflictDate,
      ),
    ).rejects.toThrow(/later purchases changed current price.*Flagged for review/i);

    expect(
      await query('select id, quantity::float as q, total_cost::float as c from stock_transactions order by id'),
    ).toEqual(beforeTxns);
  });

  it('saves, updates, and clears plain-text remarks without modifying ledger rows, stock, prices, or summaries', async () => {
    const oldDate = (await query('select ($1::date - 4)::text as d', [today]))[0].d;
    await save([{ ingredient_id: rice, quantity: 2 }], 'usage', crypto.randomUUID(), oldDate);

    const snapTxns = await query('select id, ingredient_id, quantity::float as q, total_cost::float as c, reason from stock_transactions order by id');
    const snapIngs = await query('select id, current_stock::float as s, current_price::float as p from ingredients order by id');
    const snapSum = await query('select usage_date::text, total_expenditure::float as cost from daily_summaries order by usage_date');

    await saveRemarks(oldDate, 'Plain note only');
    await saveRemarks(oldDate, 'Ragi - 3');
    expect(
      (await query('select remarks from daily_sheet_remarks where usage_date=$1', [oldDate]))[0].remarks,
    ).toBe('Ragi - 3');

    await saveRemarks(oldDate, '');
    expect(
      (await query('select remarks from daily_sheet_remarks where usage_date=$1', [oldDate]))[0].remarks,
    ).toBe('');

    expect(await query('select id, ingredient_id, quantity::float as q, total_cost::float as c, reason from stock_transactions order by id')).toEqual(snapTxns);
    expect(await query('select id, current_stock::float as s, current_price::float as p from ingredients order by id')).toEqual(snapIngs);
    expect(await query('select usage_date::text, total_expenditure::float as cost from daily_summaries order by usage_date')).toEqual(snapSum);
    expect(Number((await query("select count(*) as n from audit_logs where action='SAVE_REMARKS'"))[0].n)).toBe(3);

    // Reapplying add_update_daily_usage_rpc.sql preserves everything cleanly
    await db.exec(
      readFileSync(new URL('../../scripts/sql/add_update_daily_usage_rpc.sql', import.meta.url), 'utf8'),
    );
    expect(
      (await query('select remarks from daily_sheet_remarks where usage_date=$1', [oldDate]))[0].remarks,
    ).toBe('');
  });
});

describe('daily-sheet SQL migration against live dynamic-stock schema', () => {
  let liveDb: PGlite;
  let liveToday: string;
  const liveQuery = async (sql: string, params: any[] = []) => (await liveDb.query<any>(sql, params)).rows;
  const asLiveUser = (id: string) => liveQuery("select set_config('request.jwt.claim.sub',$1,false)", [id]);
  const liveSave = (
    items: any[],
    kind = 'usage',
    id = crypto.randomUUID(),
    date = liveToday,
    vendor: string | null = null,
  ) =>
    liveQuery('select public.record_mess_batch($1,$2,$3,$4::jsonb,null,$5,$6) as result', [
      id,
      kind,
      date,
      JSON.stringify(items),
      vendor,
      '\n\n\nRagi - 3',
    ]);
  const liveStock = async () =>
    Number(
      (await liveQuery('select current_stock::float as stock from ingredient_current_stock where ingredient_id=$1', [rice]))[0]
        .stock,
    );

  beforeAll(async () => {
    liveDb = new PGlite();
    await liveDb.exec(`
      create schema auth;
      create table auth.users(id uuid primary key);
      create role anon;
      create role authenticated;
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
      $$;

      create table public.profiles (
        id uuid primary key references auth.users on delete cascade,
        name text not null,
        role text not null check (role in ('admin','incharge','coordinator')) default 'coordinator',
        email text,
        active boolean not null default true,
        created_at timestamptz not null default now()
      );
      create table public.ingredients (
        id uuid primary key default gen_random_uuid(),
        name text not null unique,
        name_telugu text,
        category text not null check (category in ('provisions','perishable')),
        unit text not null default 'kg',
        unit_to_kg numeric,
        tracks_usage boolean not null default true,
        current_price numeric not null default 0,
        active boolean not null default true,
        created_by uuid references public.profiles(id),
        created_at timestamptz not null default now()
      );
      create table public.stock_transactions (
        id uuid primary key default gen_random_uuid(),
        ingredient_id uuid not null references public.ingredients(id),
        txn_type text not null check (txn_type in ('purchase','usage','adjustment')),
        quantity numeric not null,
        unit_price numeric,
        total_cost numeric,
        usage_date date not null default current_date,
        meal_type text check (meal_type in ('breakfast','lunch','dinner','snacks','general') or meal_type is null),
        vendor text,
        reason text,
        created_by uuid not null references public.profiles(id),
        created_at timestamptz not null default now(),
        constraint quantity_sign_matches_type check (
          (txn_type = 'purchase' and quantity > 0) or
          (txn_type = 'usage' and quantity < 0) or
          txn_type = 'adjustment'
        ),
        constraint vendor_only_for_purchase check (txn_type = 'purchase' or vendor is null)
      );
      create table public.coordinator_assignments (
        id uuid primary key default gen_random_uuid(),
        user_id uuid not null references public.profiles(id),
        duty_start_date date not null,
        duty_end_date date not null,
        reason text,
        created_by uuid references public.profiles(id),
        created_at timestamptz not null default now()
      );
      create table public.daily_headcount (
        id uuid primary key default gen_random_uuid(),
        attendance_date date not null,
        student_count integer,
        guest_count integer,
        student_count_updated_by uuid,
        guest_count_updated_by uuid,
        updated_at timestamptz not null default now()
      );
      create table public.audit_log (
        id uuid primary key default gen_random_uuid(),
        user_id uuid references public.profiles(id),
        action text not null,
        entity_name text not null,
        entity_id uuid not null,
        before_value jsonb,
        after_value jsonb,
        reason text,
        highlighted boolean not null default false,
        highlight_reason text check (highlight_reason in ('adjustment','grace_edit')),
        created_at timestamptz not null default now()
      );
      create view public.ingredient_current_stock as
        select i.id as ingredient_id, i.name, i.unit, i.category, i.current_price, i.active,
          coalesce(sum(st.quantity), 0::numeric) as current_stock
        from public.ingredients i
        left join public.stock_transactions st on st.ingredient_id = i.id
        group by i.id, i.name, i.unit, i.category, i.current_price, i.active;
      create view public.daily_expenditure_summary as
        with exp as (
          select usage_date as d, sum(total_cost) as total_expenditure
          from public.stock_transactions where txn_type = 'usage' group by usage_date
        ), hc as (
          select attendance_date as d, student_count, guest_count from public.daily_headcount
        ), days as (
          select d from exp union select d from hc
        )
        select days.d as usage_date, coalesce(exp.total_expenditure, 0::numeric) as total_expenditure,
          hc.student_count, hc.guest_count,
          case when hc.student_count is null and hc.guest_count is null then null::integer
               else coalesce(hc.student_count, 0) + coalesce(hc.guest_count, 0) end as total_people,
          case when coalesce(hc.student_count, 0) + coalesce(hc.guest_count, 0) > 0
               then round(coalesce(exp.total_expenditure, 0::numeric) / (coalesce(hc.student_count, 0) + coalesce(hc.guest_count, 0))::numeric, 2)
               else null::numeric end as cost_per_head
        from days left join exp on exp.d = days.d left join hc on hc.d = days.d order by days.d desc;

      create function public.current_role() returns text language sql security definer as $$
        select role from public.profiles where id = auth.uid();
      $$;
      create function public.coordinator_is_on_duty(p_user_id uuid, p_as_of date default current_date) returns boolean language sql security definer as $$
        select exists (select 1 from public.coordinator_assignments where user_id = p_user_id and p_as_of between duty_start_date and duty_end_date);
      $$;
      create function public.coordinator_access_level(p_user_id uuid, p_as_of date default current_date) returns text language sql security definer as $$
        select case
          when exists (select 1 from public.coordinator_assignments where user_id = p_user_id and p_as_of between duty_start_date and duty_end_date) then 'edit'
          when exists (select 1 from public.coordinator_assignments where user_id = p_user_id and p_as_of > duty_end_date and p_as_of <= duty_end_date + 15) then 'grace'
          else 'none'
        end;
      $$;
      create function public.audit_log_trigger() returns trigger language plpgsql security definer set search_path = public as $$
      declare
        v_user uuid := auth.uid();
        v_row jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
        v_is_grace boolean := false;
        v_highlight text;
      begin
        if (v_row ->> 'txn_type') <> 'adjustment' then
          v_is_grace := public.coordinator_access_level(nullif(v_row ->> 'created_by', '')::uuid) = 'grace';
        end if;
        v_highlight := case when (v_row ->> 'txn_type') = 'adjustment' then 'adjustment' when v_is_grace then 'grace_edit' else null end;
        if tg_op = 'DELETE' then
          insert into public.audit_log(user_id, action, entity_name, entity_id, before_value, reason, highlighted, highlight_reason)
          values (v_user, 'delete', tg_table_name, old.id, v_row, (v_row ->> 'reason'), v_highlight is not null, v_highlight);
          return old;
        end if;
        insert into public.audit_log(user_id, action, entity_name, entity_id, after_value, reason, highlighted, highlight_reason)
        values (v_user, lower(tg_op), tg_table_name, new.id, v_row, (v_row ->> 'reason'), v_highlight is not null, v_highlight);
        return new;
      end $$;
      create trigger trg_audit_stock_transactions after insert or update or delete on public.stock_transactions
        for each row execute function public.audit_log_trigger();

      create function public.ingredients_before_update() returns trigger language plpgsql as $$
      begin
        if public.current_role() = 'coordinator' and pg_trigger_depth() <= 1 then
          if not public.coordinator_is_on_duty(auth.uid()) then
            raise exception 'You do not have edit access right now.';
          end if;
          if new.name is distinct from old.name or new.name_telugu is distinct from old.name_telugu
             or new.category is distinct from old.category or new.unit is distinct from old.unit
             or new.unit_to_kg is distinct from old.unit_to_kg or new.tracks_usage is distinct from old.tracks_usage
             or new.current_price is distinct from old.current_price or new.created_by is distinct from old.created_by
             or new.created_at is distinct from old.created_at then
            raise exception 'Coordinators may only mark an ingredient active or inactive.';
          end if;
        end if;
        return new;
      end $$;
      create trigger trg_ingredients_before_update before update on public.ingredients
        for each row execute function public.ingredients_before_update();
    `);
    await liveDb.exec(
      readFileSync(new URL('../../scripts/sql/daily_sheet_migration.sql', import.meta.url), 'utf8'),
    );
    liveToday = (
      await liveQuery("select to_char(now() at time zone 'Asia/Kolkata','YYYY-MM-DD') as today")
    )[0].today;
    for (const [id, role] of [
      [admin, 'admin'],
      [coordinator, 'coordinator'],
      [incharge, 'incharge'],
    ]) {
      await liveQuery('insert into auth.users values($1)', [id]);
      await liveQuery('insert into profiles(id,name,role) values($1,$2,$2)', [id, role]);
    }
  }, 30000);

  beforeEach(async () => {
    await liveDb.exec('truncate audit_log, stock_transactions, mess_entry_batches, daily_sheet_remarks, daily_headcount, coordinator_assignments, ingredients cascade;');
    await liveQuery(
      "insert into ingredients(id,name,name_telugu,category,unit,current_price) values($1,'Rice','బియ్యం','provisions','kg',50),($2,'Ghee','నెయ్యి','perishable','kg',580)",
      [rice, sugar],
    );
    await asLiveUser(admin);
    await liveQuery(
      "insert into stock_transactions(ingredient_id,txn_type,quantity,total_cost,usage_date,created_by) values($1,'purchase',10,500,$3,$4),($2,'purchase',5,2900,$3,$4)",
      [rice, sugar, liveToday, admin],
    );
  });

  afterAll(async () => {
    await liveDb?.close();
  });

  it('computes dynamic stock, preserves triggers/views, and logs via audit_log_trigger', async () => {
    const res = await liveSave([{ ingredient_id: rice, quantity: 0.3 }]);
    expect(Number(res[0].result.ingredients[0].current_stock)).toBe(9.7);
    expect(await liveStock()).toBe(9.7);
    expect(
      Number((await liveQuery('select total_expenditure::float as exp from daily_expenditure_summary where usage_date=$1', [liveToday]))[0].exp),
    ).toBe(15);
    const logs = await liveQuery("select entity_name, reason from audit_log where entity_name='stock_transactions' order by created_at desc limit 1");
    expect(logs[0].reason).toBe('\n\n\nRagi - 3');
  });

  it('allows on-duty & grace-period coordinator purchases while blocking direct coordinator price edits', async () => {
    await asLiveUser(coordinator);
    await liveQuery(
      'insert into coordinator_assignments(user_id,duty_start_date,duty_end_date) values($1,$2::date - 20,$2::date - 2)',
      [coordinator, liveToday],
    );
    const graceDate = (await liveQuery('select ($1::date - 5)::text as d', [liveToday]))[0].d;
    await liveSave([{ ingredient_id: rice, quantity: 5, total_cost: 300 }], 'purchase', crypto.randomUUID(), graceDate, 'Sri Sai Traders');
    expect(await liveStock()).toBe(15);
    expect(
      Number((await liveQuery('select current_price::float as p from ingredients where id=$1', [rice]))[0].p),
    ).toBe(53.33);
    const audit = (await liveQuery("select highlight_reason from audit_log where highlight_reason='grace_edit'"))[0];
    expect(audit.highlight_reason).toBe('grace_edit');

    await expect(liveQuery('update ingredients set current_price = 99 where id = $1', [rice])).rejects.toThrow();

    // Can also be reapplied safely without dropping views or failing on trg_audit_stock_transactions
    await liveDb.exec(
      readFileSync(new URL('../../scripts/sql/daily_sheet_migration.sql', import.meta.url), 'utf8'),
    );
    expect(await liveStock()).toBe(15);
  });

  it('updates ingredient units and replaces Capsicum Sauce with Chilli Sauce idempotently', async () => {
    await asLiveUser(admin);
    await liveQuery(
      `insert into ingredients(name,name_telugu,category,unit,current_price) values
        ('Cooking Oil','నూనె','provisions','litre',0),
        ('Tamarind','చింతపండు','provisions','kg',0),
        ('Salt','ఉప్పు','provisions','kg',0),
        ('Crystal Salt','గల్లు ఉప్పు','provisions','kg',0),
        ('Dried Red Chillies','ఎండిమిర్చి','provisions','kg',0),
        ('Tomato Sauce','టొమాటో సాస్','provisions','kg',0),
        ('Capsicum Sauce','క్యాప్సికం సాస్','provisions','kg',0)`,
    );
    const sql = readFileSync(new URL('../../scripts/sql/update_sheet_units_and_sauce.sql', import.meta.url), 'utf8');
    await liveDb.exec(sql);
    await liveDb.exec(sql);
    const rows = await liveQuery('select name, name_telugu, unit from ingredients order by name');
    const byName = new Map(rows.map((r: any) => [r.name, r]));
    expect(byName.get('Cooking Oil').unit).toBe('tin');
    expect(byName.get('Tamarind').unit).toBe('bag');
    expect(byName.get('Salt').unit).toBe('bag');
    expect(byName.get('Crystal Salt').unit).toBe('bag');
    expect(byName.get('Dried Red Chillies').unit).toBe('bag');
    expect(byName.get('Tomato Sauce').unit).toBe('bottle');
    expect(byName.get('Capsicum Sauce')).toBeUndefined();
    expect(byName.get('Chilli Sauce')).toEqual({ name: 'Chilli Sauce', name_telugu: 'చిల్లీ సాస్', unit: 'bottle' });
  });

  it('edits and clears saved usage in live dynamic-stock schema and records delete/insert audits', async () => {
    await liveSave([{ ingredient_id: rice, quantity: 0.3 }, { ingredient_id: sugar, quantity: 1 }]);
    expect(await liveStock()).toBe(9.7);

    const editRes = (
      await liveQuery('select public.update_daily_usage($1,$2,$3::jsonb,null,$4) as result', [
        crypto.randomUUID(),
        liveToday,
        JSON.stringify([{ ingredient_id: rice, quantity: 0.5 }]),
        '\nUpdated daily note',
      ])
    )[0].result;
    expect(editRes.deleted_ids.length).toBe(2);
    expect(editRes.transactions.length).toBe(1);
    expect(await liveStock()).toBe(9.5);
    expect(
      Number(
        (await liveQuery('select current_stock::float as stock from ingredient_current_stock where ingredient_id=$1', [sugar]))[0].stock,
      ),
    ).toBe(5);
    expect(
      Number((await liveQuery('select total_expenditure::float as exp from daily_expenditure_summary where usage_date=$1', [liveToday]))[0].exp),
    ).toBe(25);

    const auditActions = await liveQuery(
      "select action, reason from audit_log where entity_name='stock_transactions'",
    );
    expect(auditActions.filter((a: any) => a.action === 'delete').length).toBe(2);
    expect(
      auditActions.filter((a: any) => a.action === 'insert' && a.reason === '\nUpdated daily note').length,
    ).toBe(1);

    await liveDb.exec(
      readFileSync(new URL('../../scripts/sql/add_update_daily_usage_rpc.sql', import.meta.url), 'utf8'),
    );
    expect(await liveStock()).toBe(9.5);
  });

  it('preserves historical rates (₹200 -> ₹120, +2 kg stock, keeps ₹60 price & untouched rows) and plain-text remarks in live dynamic-stock schema', async () => {
    const oldDate = (await liveQuery('select ($1::date - 7)::text as d', [liveToday]))[0].d;
    await liveQuery(
      "update stock_transactions set usage_date = $2::date - 1, total_cost = 400 where ingredient_id = $1 and txn_type = 'purchase'",
      [rice, oldDate],
    );
    await liveQuery(
      "update stock_transactions set usage_date = $2::date - 1 where ingredient_id = $1 and txn_type = 'purchase'",
      [sugar, oldDate],
    );
    await liveQuery("update ingredients set current_price = 40 where id = $1", [rice]);
    await liveSave([{ ingredient_id: rice, quantity: 5 }, { ingredient_id: sugar, quantity: 1 }], 'usage', crypto.randomUUID(), oldDate);
    const untouchedSugarId = (
      await liveQuery("select id from stock_transactions where ingredient_id=$1 and usage_date=$2 and txn_type='usage'", [sugar, oldDate])
    )[0].id;

    // Later purchase leaves net 5 kg @ 40 + 10 kg @ 70 => weighted price becomes ₹60/kg
    await liveSave([{ ingredient_id: rice, quantity: 10, total_cost: 700 }], 'purchase', crypto.randomUUID(), liveToday, 'Sri Sai Traders');
    expect(
      Number((await liveQuery('select current_price::float as p from ingredients where id=$1', [rice]))[0].p),
    ).toBe(60);

    const stockBeforeEdit = await liveStock();
    const editBatch = crypto.randomUUID();
    const editRes = (
      await liveQuery('select public.update_daily_usage($1,$2,$3::jsonb,null,null,$4) as result', [
        editBatch,
        oldDate,
        JSON.stringify([{ ingredient_id: rice, quantity: 3 }, { ingredient_id: sugar, quantity: 1 }]),
        'Historical recount',
      ])
    )[0].result;

    // Only Rice was changed; Sugar stayed untouched
    expect(editRes.deleted_ids).toHaveLength(1);
    expect(
      (await liveQuery("select id from stock_transactions where ingredient_id=$1 and usage_date=$2 and txn_type='usage'", [sugar, oldDate]))[0].id,
    ).toBe(untouchedSugarId);
    expect(await liveStock()).toBe(stockBeforeEdit + 2);
    expect(
      Number((await liveQuery('select current_price::float as p from ingredients where id=$1', [rice]))[0].p),
    ).toBe(60);
    expect(
      (await liveQuery("select unit_price::float as up, total_cost::float as c from stock_transactions where ingredient_id=$1 and usage_date=$2 and txn_type='usage'", [rice, oldDate]))[0],
    ).toEqual({ up: 40, c: 120 });

    // Idempotent retry does not double stock return
    await liveQuery('select public.update_daily_usage($1,$2,$3::jsonb,null,null,$4) as result', [
      editBatch,
      oldDate,
      JSON.stringify([{ ingredient_id: rice, quantity: 3 }, { ingredient_id: sugar, quantity: 1 }]),
      'Historical recount',
    ]);
    expect(await liveStock()).toBe(stockBeforeEdit + 2);

    // Plain-text remarks save does not fire stock_transactions triggers or change daily_expenditure_summary
    const sumBefore = await liveQuery('select usage_date::text, total_expenditure::float as exp from daily_expenditure_summary order by usage_date');
    const txnCountBefore = Number((await liveQuery('select count(*) as n from stock_transactions'))[0].n);
    await liveQuery('select public.save_daily_remarks($1,$2,$3) as result', [
      crypto.randomUUID(),
      oldDate,
      'Ragi - 3',
    ]);
    expect(
      (await liveQuery('select remarks from daily_sheet_remarks where usage_date=$1', [oldDate]))[0].remarks,
    ).toBe('Ragi - 3');
    expect(await liveStock()).toBe(stockBeforeEdit + 2);
    expect(Number((await liveQuery('select count(*) as n from stock_transactions'))[0].n)).toBe(txnCountBefore);
    expect(await liveQuery('select usage_date::text, total_expenditure::float as exp from daily_expenditure_summary order by usage_date')).toEqual(sumBefore);
    expect(
      Number((await liveQuery("select count(*) as n from audit_log where action='SAVE_REMARKS'"))[0].n),
    ).toBe(1);
  });

  it('removes the 16 unnecessary ingredients and their transactions cleanly while keeping Ragi Flour active and recalculating summaries', async () => {
    const ragiId = '4554a197-3d28-47b7-ab53-cfb6086f1ccb';
    const chickenId = 'e31acc12-3fb0-4e00-a738-98cebacb6fc0';
    const blackSaltId = 'adb820ff-c0cb-43c7-8c3f-9571699fa736';
    await liveQuery(
      `insert into ingredients(id,name,name_telugu,category,unit,current_price,tracks_usage,active) values
        ($1,'Ragi Flour','రాగి పిండి','provisions','kg',45,true,true),
        ($2,'Chicken',null,'perishable','kg',220,true,true),
        ($3,'Black Salt','నల్ల ఉప్పు','provisions','kg',30,true,true)`,
      [ragiId, chickenId, blackSaltId],
    );
    await liveSave([{ ingredient_id: chickenId, quantity: 2, total_cost: 440 }], 'purchase', crypto.randomUUID(), liveToday, 'Vendor');
    await liveSave([{ ingredient_id: rice, quantity: 1 }, { ingredient_id: chickenId, quantity: 1 }], 'usage', crypto.randomUUID(), liveToday);
    expect(
      Number((await liveQuery('select total_expenditure::float as exp from daily_expenditure_summary where usage_date=$1', [liveToday]))[0].exp),
    ).toBe(270);

    // Execute as SQL editor (null auth.uid()) and run twice to verify idempotency
    await liveQuery("select set_config('request.jwt.claim.sub','',false)");
    const cleanupSql = readFileSync(new URL('../../scripts/sql/cleanup_unnecessary_ingredients.sql', import.meta.url), 'utf8');
    await liveDb.exec(cleanupSql);
    await liveDb.exec(cleanupSql);

    const remainingIds = (await liveQuery('select id::text from ingredients order by id')).map((r: any) => r.id);
    expect(remainingIds).toContain(rice);
    expect(remainingIds).toContain(sugar);
    expect(remainingIds).toContain(ragiId);
    expect(remainingIds).not.toContain(chickenId);
    expect(remainingIds).not.toContain(blackSaltId);
    expect(
      Number((await liveQuery('select count(*) as n from stock_transactions where ingredient_id = any($1)', [[chickenId, blackSaltId]]))[0].n),
    ).toBe(0);
    expect(
      Number((await liveQuery('select total_expenditure::float as exp from daily_expenditure_summary where usage_date=$1', [liveToday]))[0].exp),
    ).toBe(50);
  });

  it('prices first-time backdated usage using historical moving weighted-average (₹150 vs ₹225), handles current-date ₹75, preserves later corrections, rejects missing/ambiguous history atomically, and stays retry-safe across IST boundaries', async () => {
    // Re-apply standalone migration script to verify idempotency and exact function signatures
    const backdatedSql = readFileSync(
      new URL('../../scripts/sql/backdated_usage_pricing_fix.sql', import.meta.url),
      'utf8',
    );
    await liveDb.exec(backdatedSql);
    await liveDb.exec(backdatedSql);

    // Replace seeded purchases with explicit Nov 18 (10 kg @ ₹500 => ₹50/kg) and Nov 21 (10 kg @ ₹1000 => ₹75/kg)
    await liveDb.exec('truncate stock_transactions, mess_entry_batches, daily_sheet_remarks cascade');
    await liveQuery("update ingredients set current_price = 0 where id in ($1, $2)", [rice, sugar]);

    await liveSave([{ ingredient_id: rice, quantity: 10, total_cost: 500 }], 'purchase', crypto.randomUUID(), '2026-11-18', 'Vendor A');
    expect(Number((await liveQuery('select current_price::float as p from ingredients where id=$1', [rice]))[0].p)).toBe(50);

    await liveSave([{ ingredient_id: rice, quantity: 10, total_cost: 1000 }], 'purchase', crypto.randomUUID(), '2026-11-21', 'Vendor B');
    expect(Number((await liveQuery('select current_price::float as p from ingredients where id=$1', [rice]))[0].p)).toBe(75);
    expect(await liveStock()).toBe(20);

    // 1. First-time backdated usage on 2026-11-20 for 3 kg MUST save ₹150 (3 * 50), NOT ₹225 (3 * 75), without altering current_price (75)
    const nov20BatchId = crypto.randomUUID();
    const nov20Res = await liveSave(
      [{ ingredient_id: rice, quantity: 3 }],
      'usage',
      nov20BatchId,
      '2026-11-20',
    );
    expect(Number(nov20Res[0].result.transactions[0].unit_price)).toBe(50);
    expect(Number(nov20Res[0].result.transactions[0].total_cost)).toBe(150);
    expect(Number((await liveQuery('select current_price::float as p from ingredients where id=$1', [rice]))[0].p)).toBe(75);
    expect(await liveStock()).toBe(17);

    // Retry of same record_mess_batch p_batch_id causes zero second deduction
    await liveSave([{ ingredient_id: rice, quantity: 3 }], 'usage', nov20BatchId, '2026-11-20');
    expect(await liveStock()).toBe(17);
    expect(
      Number((await liveQuery("select count(*) as n from stock_transactions where ingredient_id=$1 and usage_date='2026-11-20' and txn_type='usage'", [rice]))[0].n),
    ).toBe(1);

    // 2. Current-date first-time usage on 2026-11-22 (2 kg) saves at current weighted-average ₹75/kg => ₹150
    await liveSave([{ ingredient_id: rice, quantity: 2 }], 'usage', crypto.randomUUID(), '2026-11-22');
    expect(
      (await liveQuery("select unit_price::float as up, total_cost::float as c from stock_transactions where ingredient_id=$1 and usage_date='2026-11-22' and txn_type='usage'", [rice]))[0],
    ).toEqual({ up: 75, c: 150 });
    expect(await liveStock()).toBe(15);

    // 3. Quantity correction on 2026-11-20 (3 kg -> 4 kg) preserves historical ₹50/kg rate => ₹200
    await liveQuery('select public.update_daily_usage($1,$2,$3::jsonb,null,null,$4) as result', [
      crypto.randomUUID(),
      '2026-11-20',
      JSON.stringify([{ ingredient_id: rice, quantity: 4 }]),
      'Correction at historical rate',
    ]);
    expect(
      (await liveQuery("select unit_price::float as up, total_cost::float as c from stock_transactions where ingredient_id=$1 and usage_date='2026-11-20' and txn_type='usage'", [rice]))[0],
    ).toEqual({ up: 50, c: 200 });
    expect(await liveStock()).toBe(14);

    // Later purchase on 2026-11-23 must not reprice past usage on 2026-11-20
    await liveSave([{ ingredient_id: rice, quantity: 10, total_cost: 1000 }], 'purchase', crypto.randomUUID(), '2026-11-23', 'Vendor C');
    expect(
      Number((await liveQuery("select total_cost::float as c from stock_transactions where ingredient_id=$1 and usage_date='2026-11-20' and txn_type='usage'", [rice]))[0].c),
    ).toBe(200);

    // 4. Atomic rejection on multi-item batch when second ingredient lacks history before date
    // Give Ghee (sugar id) a purchase ONLY on 2026-11-25, then try saving [Rice 1 kg, Ghee 1 kg] on 2026-11-19
    await liveSave([{ ingredient_id: sugar, quantity: 5, total_cost: 3000 }], 'purchase', crypto.randomUUID(), '2026-11-25', 'Vendor D');
    const stockBeforeReject = await liveStock();
    await expect(
      liveSave(
        [
          { ingredient_id: rice, quantity: 1 },
          { ingredient_id: sugar, quantity: 1 },
        ],
        'usage',
        crypto.randomUUID(),
        '2026-11-19',
      ),
    ).rejects.toThrow(/Flagged for review/i);
    expect(await liveStock()).toBe(stockBeforeReject);
    expect(
      Number((await liveQuery("select count(*) as n from stock_transactions where usage_date='2026-11-19'"))[0].n),
    ).toBe(0);

    // 5. Same-day ambiguous ordering: multiple purchases at different rates on 2026-11-24 flags cleanly without saving
    await liveSave([{ ingredient_id: sugar, quantity: 5, total_cost: 2500 }], 'purchase', crypto.randomUUID(), '2026-11-24', 'V1');
    await liveSave([{ ingredient_id: sugar, quantity: 5, total_cost: 3500 }], 'purchase', crypto.randomUUID(), '2026-11-24', 'V2');
    await expect(
      liveQuery('select public.update_daily_usage($1,$2,$3::jsonb,null,null,$4) as result', [
        crypto.randomUUID(),
        '2026-11-24',
        JSON.stringify([{ ingredient_id: sugar, quantity: 1 }]),
        'Ambiguous day test',
      ]),
    ).rejects.toThrow(/ambiguous/i);

    // 6. IST midnight boundary: purchase created at 2026-12-09T19:00:00Z (= 2026-12-10 00:30 IST)
    // is NOT included when logging on 2026-12-09 IST (uses pre-existing Rice rate before Dec 10 purchase).
    await liveDb.exec('alter table public.stock_transactions alter column usage_date drop not null');
    try {
      await liveQuery(
        "insert into stock_transactions(ingredient_id,txn_type,quantity,total_cost,usage_date,created_at,created_by) values($1,'purchase',10,1200,null,'2026-12-09T19:00:00Z',$2)",
        [rice, admin],
      );
      const rateDec09 = Number(
        (
          await liveQuery('select public.resolve_historical_usage_rate($1,$2::date,$3,$4,$5)::float as r', [
            rice,
            '2026-12-09',
            34,
            100,
            'Rice',
          ])
        )[0].r,
      );
      expect(rateDec09).toBeLessThan(100);
    } finally {
      await liveQuery("delete from stock_transactions where usage_date is null");
      await liveDb.exec('alter table public.stock_transactions alter column usage_date set not null');
    }
  });

  it('handles same-day purchase timing, U_before-only post-purchase average (77.78 vs 75), stale rate rollback, and batch receipt reconciliation in isolated Postgres', async () => {
    const pricingSql = readFileSync(
      new URL('../../scripts/sql/backdated_usage_pricing_fix.sql', import.meta.url),
      'utf8',
    );
    await liveDb.exec(pricingSql);

    // Clear initial seed so dates & ledger match the exact scenarios cleanly.
    await liveDb.exec(
      'truncate audit_log, stock_transactions, mess_entry_batches, daily_sheet_remarks cascade;',
    );
    await liveQuery('update public.ingredients set current_price = 50 where id = $1', [rice]);

    // Scenario 1: 10 kg @ ₹50 on 2026-11-18, then same-day purchase 10 kg @ ₹1,000 on 2026-11-19 -> ₹75/kg
    await liveSave([{ ingredient_id: rice, quantity: 10, total_cost: 500 }], 'purchase', crypto.randomUUID(), '2026-11-18', 'V1');
    await liveSave([{ ingredient_id: rice, quantity: 10, total_cost: 1000 }], 'purchase', crypto.randomUUID(), '2026-11-19', 'V2');

    // Unknown ordering (no purchase_timing) must fail cleanly without changing stock or ledger
    await expect(
      liveSave([{ ingredient_id: rice, quantity: 3 }], 'usage', crypto.randomUUID(), '2026-11-19'),
    ).rejects.toThrow(/Purchase timing required/i);
    expect(await liveStock()).toBe(20);

    // Unlogged ingredient added via update_daily_usage without timing on 2026-11-19 must also fail cleanly
    await expect(
      liveQuery('select public.update_daily_usage($1,$2,$3::jsonb,null,null,$4) as result', [
        crypto.randomUUID(),
        '2026-11-19',
        JSON.stringify([{ ingredient_id: rice, quantity: 3 }]),
        'Unconfirmed timing',
      ]),
    ).rejects.toThrow(/Purchase timing required/i);
    expect(await liveStock()).toBe(20);

    // Spans rate change must flag for review
    await expect(
      liveSave(
        [{ ingredient_id: rice, quantity: 3, purchase_timing: 'spans_rate_change' }],
        'usage',
        crypto.randomUUID(),
        '2026-11-19',
      ),
    ).rejects.toThrow(/spans a same-day rate change/i);

    // Pre-delivery limit check: > 10 kg before_purchase must flag
    await expect(
      liveSave(
        [{ ingredient_id: rice, quantity: 11, purchase_timing: 'before_purchase' }],
        'usage',
        crypto.randomUUID(),
        '2026-11-19',
      ),
    ).rejects.toThrow(/exceeds available pre-delivery stock/i);

    // Stale expected_rate concurrency check: passing 50 for after_purchase (authoritative 75) rolls back cleanly
    await expect(
      liveSave(
        [{ ingredient_id: rice, quantity: 3, purchase_timing: 'after_purchase', expected_rate: 50 }],
        'usage',
        crypto.randomUUID(),
        '2026-11-19',
      ),
    ).rejects.toThrow(/Ledger rate for Rice on 2026-11-19 changed/i);
    expect(await liveStock()).toBe(20);

    // Reproduction of prompt scenario: 3 kg after_purchase -> ₹75/kg = ₹225, 17 kg remaining, idempotent retry + get_mess_batch_receipt
    const afterBatchId = crypto.randomUUID();
    const afterRes = await liveSave(
      [{ ingredient_id: rice, quantity: 3, purchase_timing: 'after_purchase', expected_rate: 75 }],
      'usage',
      afterBatchId,
      '2026-11-19',
    );
    expect(Number(afterRes[0].result.transactions[0].unit_price)).toBe(75);
    expect(Number(afterRes[0].result.transactions[0].total_cost)).toBe(225);
    expect(afterRes[0].result.transactions[0].purchase_timing).toBe('after_purchase');
    expect(await liveStock()).toBe(17);

    // Simulating lost response after commit: even if another purchase changes price afterwards,
    // both get_mess_batch_receipt and retrying afterBatchId return committed receipt without second deduction.
    await liveSave([{ ingredient_id: rice, quantity: 10, total_cost: 1200 }], 'purchase', crypto.randomUUID(), '2026-11-20', 'V3');
    const receiptCheck = (
      await liveQuery('select public.get_mess_batch_receipt($1) as rec', [afterBatchId])
    )[0].rec;
    expect(receiptCheck.committed).toBe(true);
    expect(Number(receiptCheck.result.transactions[0].total_cost)).toBe(225);

    const missingCheck = (
      await liveQuery('select public.get_mess_batch_receipt($1) as rec', [crypto.randomUUID()])
    )[0].rec;
    expect(missingCheck.committed).toBe(false);

    await liveSave(
      [{ ingredient_id: rice, quantity: 3, purchase_timing: 'after_purchase', expected_rate: 75 }],
      'usage',
      afterBatchId,
      '2026-11-19',
    );
    expect(await liveStock()).toBe(27); // 17 + 10 from 2026-11-20 purchase; NO second 3 kg deduction

    // Scenario 2a (Prompt 10 Ordering A): 2 kg BEFORE delivery + 10 @ ₹1,000 -> post-purchase avg = ₹77.78/kg
    await liveDb.exec('truncate audit_log, stock_transactions, mess_entry_batches, daily_sheet_remarks cascade;');
    await liveQuery('update public.ingredients set current_price = 50 where id = $1', [rice]);
    await liveSave([{ ingredient_id: rice, quantity: 10, total_cost: 500 }], 'purchase', crypto.randomUUID(), '2026-11-18', 'V1');
    await liveSave([{ ingredient_id: rice, quantity: 10, total_cost: 1000 }], 'purchase', crypto.randomUUID(), '2026-11-19', 'V2');

    // Save 2 kg before_purchase after delivery was already entered -> must price at ₹50 and recalculate latest current_price to ₹77.78
    const beforeRes = await liveSave(
      [{ ingredient_id: rice, quantity: 2, purchase_timing: 'before_purchase', expected_rate: 50 }],
      'usage',
      crypto.randomUUID(),
      '2026-11-19',
    );
    expect(Number(beforeRes[0].result.transactions[0].unit_price)).toBe(50);
    expect(Number(beforeRes[0].result.transactions[0].total_cost)).toBe(100);
    expect(beforeRes[0].result.transactions[0].purchase_timing).toBe('before_purchase');
    expect(Number(beforeRes[0].result.ingredients[0].current_price)).toBe(77.78);
    expect(
      Number(
        (
          await liveQuery(
            'select public.resolve_historical_usage_rate($1,$2::date,$3,$4,$5)::float as r',
            [rice, '2026-11-20', 18, 77.78, 'Rice'],
          )
        )[0].r,
      ),
    ).toBe(77.78);

    // Trying to ALSO add after_purchase on same day in record_mess_batch (combined daily quantity spans rate change) -> rejected
    await expect(
      liveSave(
        [{ ingredient_id: rice, quantity: 1, purchase_timing: 'after_purchase' }],
        'usage',
        crypto.randomUUID(),
        '2026-11-19',
      ),
    ).rejects.toThrow(/spans a rate change/i);

    // Scenario 2b (Prompt 10 Ordering B): 2 kg AFTER delivery + 10 @ ₹1,000 -> post-purchase avg stays ₹75/kg
    await liveDb.exec('truncate audit_log, stock_transactions, mess_entry_batches, daily_sheet_remarks cascade;');
    await liveQuery('update public.ingredients set current_price = 50 where id = $1', [rice]);
    await liveSave([{ ingredient_id: rice, quantity: 10, total_cost: 500 }], 'purchase', crypto.randomUUID(), '2026-11-18', 'V1');
    await liveSave([{ ingredient_id: rice, quantity: 10, total_cost: 1000 }], 'purchase', crypto.randomUUID(), '2026-11-19', 'V2');

    const post2Res = await liveSave(
      [{ ingredient_id: rice, quantity: 2, purchase_timing: 'after_purchase', expected_rate: 75 }],
      'usage',
      crypto.randomUUID(),
      '2026-11-19',
    );
    expect(Number(post2Res[0].result.transactions[0].unit_price)).toBe(75);
    expect(Number(post2Res[0].result.transactions[0].total_cost)).toBe(150);
    expect(Number(post2Res[0].result.ingredients[0].current_price)).toBe(75);
    expect(
      Number(
        (
          await liveQuery(
            'select public.resolve_historical_usage_rate($1,$2::date,$3,$4,$5)::float as r',
            [rice, '2026-11-20', 18, 75, 'Rice'],
          )
        )[0].r,
      ),
    ).toBe(75);

    // Scenario 3: Adding previously unlogged Ghee via update_daily_usage on a same-day purchase date
    await liveSave([{ ingredient_id: sugar, quantity: 10, total_cost: 500 }], 'purchase', crypto.randomUUID(), '2026-11-18', 'G1');
    await liveSave([{ ingredient_id: sugar, quantity: 10, total_cost: 1000 }], 'purchase', crypto.randomUUID(), '2026-11-19', 'G2');
    const dailyEditRes = (
      await liveQuery('select public.update_daily_usage($1,$2,$3::jsonb,null,null,$4) as result', [
        crypto.randomUUID(),
        '2026-11-19',
        JSON.stringify([
          { ingredient_id: rice, quantity: 2 },
          { ingredient_id: sugar, quantity: 3, purchase_timing: 'after_purchase', expected_rate: 75 },
        ]),
        'Add unlogged same-day Ghee',
      ])
    )[0].result;
    const addedGhee = dailyEditRes.transactions.find((t: any) => t.ingredient_id === sugar);
    expect(Number(addedGhee.unit_price)).toBe(75);
    expect(Number(addedGhee.total_cost)).toBe(225);
    expect(addedGhee.purchase_timing).toBe('after_purchase');

    // Scenario 4: Same-day purchase with NO rate change auto-resolves silently; older untimed row flags on same day
    await liveSave([{ ingredient_id: sugar, quantity: 10, total_cost: 750 }], 'purchase', crypto.randomUUID(), '2026-11-25', 'G-same');
    const sameRateUsage = await liveSave([{ ingredient_id: sugar, quantity: 2 }], 'usage', crypto.randomUUID(), '2026-11-25');
    expect(Number(sameRateUsage[0].result.transactions[0].unit_price)).toBe(75);

    // Insert legacy untimed usage on a rate-changing purchase day (2026-11-26: 10 @ ₹1,000 raises Ghee from ₹75 -> higher rate)
    await liveSave([{ ingredient_id: sugar, quantity: 10, total_cost: 1250 }], 'purchase', crypto.randomUUID(), '2026-11-26', 'G-up');
    await liveQuery(
      "insert into stock_transactions(ingredient_id,txn_type,quantity,unit_price,total_cost,usage_date,purchase_timing,created_by) values($1,'usage',-1,75,75,'2026-11-26',null,$2)",
      [sugar, admin],
    );
    await expect(
      liveSave([{ ingredient_id: sugar, quantity: 1, purchase_timing: 'after_purchase' }], 'usage', crypto.randomUUID(), '2026-11-26'),
    ).rejects.toThrow(/lacks confirmed Before\/After purchase timing/i);

    // Server also blocks editing an untimed row on a rate-changing purchase day unless timing is explicitly confirmed
    await expect(
      liveQuery('select public.update_daily_usage($1,$2,$3::jsonb,null,null,$4) as result', [
        crypto.randomUUID(),
        '2026-11-26',
        JSON.stringify([{ ingredient_id: sugar, quantity: 2 }]),
        'Attempt unconfirmed untimed edit',
      ]),
    ).rejects.toThrow(/lacks confirmed Before\/After purchase timing/i);

    // Prior no-rate-change purchase day with untimed usage subtracts that untimed usage cleanly before the next rate-changing purchase
    // Sugar on 2026-11-25 had 17 + 10 (at ₹75) - 2 untimed = 25 kg @ ₹75; plus 10 @ ₹1,250 on 2026-11-26 => (25*75 + 1250)/35 = ₹89.29 (NOT 27 => ₹88.51)
    await liveQuery("delete from stock_transactions where ingredient_id=$1 and usage_date='2026-11-26' and txn_type='usage'", [sugar]);
    const nov27Rate = Number(
      (
        await liveQuery('select public.resolve_historical_usage_rate($1,$2::date,$3,$4,$5)::float as r', [
          sugar,
          '2026-11-27',
          35,
          89.29,
          'Ghee',
        ])
      )[0].r,
    );
    expect(nov27Rate).toBe(89.29);
  });

  it('applies stock_handovers_migration.sql idempotently and enforces strict read-only permissions for coordinators and incharges', async () => {
    const handoverSql = readFileSync(
      new URL('../../scripts/sql/stock_handovers_migration.sql', import.meta.url),
      'utf8',
    );
    await liveDb.exec(handoverSql);
    await liveDb.exec(handoverSql);

    await liveQuery(
      "insert into public.stock_handovers(month, ingredient_id, leftover_quantity, unit, confirmed) values('2026-10', $1, 2, 'kg', true), ('2026-11', $1, null, 'kg', false)",
      [rice],
    );
    await liveQuery(
      "insert into public.stock_handovers(month, ingredient_id, newly_issued_quantity, unit, confirmed) values('2026-11', $1, 10, 'kg', true) on conflict (month, ingredient_id) do update set newly_issued_quantity = excluded.newly_issued_quantity, confirmed = excluded.confirmed",
      [rice],
    );

    await asLiveUser(coordinator);
    await liveDb.exec('set role authenticated');
    try {
      const visibleRows = await liveQuery("select month, leftover_quantity::float as l, newly_issued_quantity::float as ni, confirmed from public.stock_handovers where ingredient_id = $1 order by month", [rice]);
      expect(visibleRows).toEqual([
        { month: '2026-10', l: 2, ni: null, confirmed: true },
        { month: '2026-11', l: null, ni: 10, confirmed: true },
      ]);

      await expect(
        liveQuery("insert into public.stock_handovers(month, ingredient_id, leftover_quantity, confirmed) values('2026-12', $1, 1, true)", [rice]),
      ).rejects.toThrow(/permission denied|row-level security/i);
    } finally {
      await liveDb.exec('reset role');
    }
    await asLiveUser(admin);
  });
});
