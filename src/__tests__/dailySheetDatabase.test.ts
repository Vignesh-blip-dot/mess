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
const save = (items: any[], kind = 'usage', id = crypto.randomUUID(), date = today) =>
  query('select public.record_mess_batch($1,$2,$3,$4::jsonb,null,null,$5) as result', [
    id,
    kind,
    date,
    JSON.stringify(items),
    'Daily sheet note',
  ]);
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
    'truncate stock_transactions,mess_entry_batches,audit_logs,daily_summaries,coordinator_assignments,ingredients cascade;',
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
});
