-- ====================================================================
-- MESS PROVISIONS REGISTER - COMPLETE SUPABASE POSTGRESQL SCHEMA
-- Execute this script in the Supabase SQL Editor (https://supabase.com/dashboard/project/dribchwasdoxumbvhoaf/sql)
-- ====================================================================

-- 1. EXTENSIONS
create extension if not exists "uuid-ossp";

-- 2. USER PROFILES TABLE (Linked with Supabase Auth)
create table if not exists public.profiles (
    id uuid references auth.users on delete cascade primary key,
    name text not null,
    role text not null check (role in ('admin', 'incharge', 'coordinator')) default 'coordinator',
    email text,
    active boolean default true,
    created_at timestamptz default now()
);

-- 3. INGREDIENTS MASTER TABLE
create table if not exists public.ingredients (
    id uuid primary key default gen_random_uuid(),
    name text not null,
    name_telugu text,
    category text not null check (category in ('provisions', 'perishable')),
    unit text not null default 'kg', -- 'kg', 'litre', 'piece', etc.
    tracks_usage boolean default true,
    active boolean default true,
    current_stock numeric(12, 2) not null default 0.00,
    current_price numeric(12, 2) not null default 0.00, -- Weighted average unit cost
    created_at timestamptz default now()
);

-- 4. STOCK TRANSACTIONS (PURCHASES, MEAL USAGE, AUDIT ADJUSTMENTS)
create table if not exists public.stock_transactions (
    id uuid primary key default gen_random_uuid(),
    ingredient_id uuid references public.ingredients(id) on delete cascade not null,
    txn_type text not null check (txn_type in ('purchase', 'usage', 'adjustment')),
    quantity numeric(12, 2) not null, -- Positive for purchase, negative for usage/loss
    entered_quantity numeric(12, 2), -- Optional packaging quantity (e.g. 2 bags, 1 tin)
    entered_unit text, -- Optional packaging unit name (e.g. '25 kg Bag', '15 kg Tin')
    unit_price numeric, -- Recorded per-unit price at transaction time
    total_cost numeric(12, 2) not null default 0.00,
    usage_date date not null default current_date,
    meal_type text check (meal_type in ('breakfast', 'lunch', 'dinner', 'snacks', null)),
    vendor text,
    reason text,
    created_by uuid references public.profiles(id) on delete set null,
    created_at timestamptz default now()
);

-- Quick migration if stock_transactions already exists:
-- alter table public.stock_transactions add column if not exists entered_quantity numeric(12, 2);
-- alter table public.stock_transactions add column if not exists entered_unit text;

-- 5. COORDINATOR TENURE ASSIGNMENTS
create table if not exists public.coordinator_assignments (
    id uuid primary key default gen_random_uuid(),
    user_id uuid references public.profiles(id) on delete cascade not null,
    duty_start_date date not null,
    duty_end_date date not null,
    created_by uuid references public.profiles(id) on delete set null,
    created_at timestamptz default now()
);

-- 6. DAILY HEADCOUNT & EXPENDITURE SUMMARIES
create table if not exists public.daily_summaries (
    usage_date date primary key default current_date,
    total_expenditure numeric(12, 2) not null default 0.00,
    student_count integer,
    guest_count integer default 0,
    total_people integer,
    cost_per_head numeric(10, 2),
    updated_at timestamptz default now()
);

create table if not exists public.daily_sheet_remarks (
    usage_date date primary key,
    remarks text not null default '',
    updated_by uuid references public.profiles(id) on delete set null,
    updated_by_name text,
    updated_at timestamptz not null default now()
);

-- 7. IMMUTABLE AUDIT LOG TABLE
create table if not exists public.audit_logs (
    id uuid primary key default gen_random_uuid(),
    user_id uuid references public.profiles(id) on delete set null,
    user_name text,
    action text not null, -- 'LOG_PURCHASE', 'LOG_USAGE', 'ADJUSTMENT', 'HEADCOUNT_UPDATE', etc.
    entity_name text,
    highlight_reason text,
    reason text,
    created_at timestamptz default now()
);

-- 8. COMPATIBILITY VIEW FOR INGREDIENT CURRENT STOCK
create or replace view public.ingredient_current_stock as
select
    id as ingredient_id,
    name,
    name_telugu,
    category,
    unit,
    tracks_usage,
    active,
    current_stock,
    current_price
from public.ingredients;

-- 9. STORED PROCEDURE: COORDINATOR ACCESS LEVEL & 15-DAY GRACE PERIOD
create or replace function public.coordinator_access_level(p_user_id uuid)
returns text
language plpgsql
security definer
as $$
declare
    v_today date := current_date;
    v_role text;
    v_on_duty boolean := false;
    v_grace boolean := false;
begin
    -- Check user role
    select role into v_role from public.profiles where id = p_user_id;

    if v_role = 'admin' then
        return 'edit';
    elsif v_role = 'incharge' then
        return 'view';
    end if;

    -- Check if actively on duty
    select exists (
        select 1 from public.coordinator_assignments
        where user_id = p_user_id
          and duty_start_date <= v_today
          and duty_end_date >= v_today
    ) into v_on_duty;

    if v_on_duty then
        return 'edit';
    end if;

    -- Check 15-day post-tenure grace period
    select exists (
        select 1 from public.coordinator_assignments
        where user_id = p_user_id
          and duty_end_date < v_today
          and v_today <= (duty_end_date + integer '15')
    ) into v_grace;

    if v_grace then
        return 'grace';
    end if;

    return 'view';
end;
$$;

-- 10. ROW LEVEL SECURITY (RLS) POLICIES
alter table public.profiles enable row level security;
alter table public.ingredients enable row level security;
alter table public.stock_transactions enable row level security;
alter table public.coordinator_assignments enable row level security;
alter table public.daily_summaries enable row level security;
alter table public.daily_sheet_remarks enable row level security;
alter table public.audit_logs enable row level security;

-- Public read policies for authenticated users or public kiosk
create policy "Allow read profiles" on public.profiles for select using (true);
create policy "Allow read ingredients" on public.ingredients for select using (true);
create policy "Allow read stock_transactions" on public.stock_transactions for select using (true);
create policy "Allow read coordinator_assignments" on public.coordinator_assignments for select using (true);
create policy "Allow read daily_summaries" on public.daily_summaries for select using (true);
create policy "Allow read daily_sheet_remarks" on public.daily_sheet_remarks for select to authenticated using (true);
create policy "Allow read audit_logs" on public.audit_logs for select using (true);

-- Allow authenticated insertions/updates
create policy "Allow all updates on ingredients" on public.ingredients for all using (true);
create policy "Allow all inserts on transactions" on public.stock_transactions for insert with check (true);
create policy "Allow updates on daily summaries" on public.daily_summaries for all using (true);
create policy "Allow inserts on audit logs" on public.audit_logs for insert with check (true);
create policy "Allow inserts on assignments" on public.coordinator_assignments for all using (true);

-- 11. INITIAL SEED INGREDIENTS
insert into public.ingredients (name, name_telugu, category, unit, tracks_usage, active, current_stock, current_price)
values
    ('Sona Masoori Rice', 'సోనా మసూరి బియ్యం', 'provisions', 'bag', true, true, 16.00, 1350.00),
    ('Toor Dal (Pappu)', 'కందిపప్పు', 'provisions', 'kg', true, true, 85.00, 148.00),
    ('Cooking Oil', 'నూనె', 'provisions', 'tin', true, true, 12.00, 2545.00),
    ('Chakki Fresh Atta', 'గోధుమ పిండి', 'provisions', 'kg', true, true, 110.00, 42.00),
    ('Moong Dal', 'పెసరపప్పు', 'provisions', 'kg', true, true, 35.00, 125.00),
    ('Salt', 'సాల్ట్', 'provisions', 'bag', true, true, 8.00, 550.00),
    ('Crystal Salt', 'గళ్ళ ఉప్పు', 'provisions', 'bag', true, true, 6.00, 420.00),
    ('Sugar (M-Grade)', 'చక్కెర', 'provisions', 'kg', true, true, 50.00, 44.00),
    ('Tea Powder (Red Label)', 'టీ పొడి', 'provisions', 'kg', true, true, 14.50, 360.00),
    ('Tamarind', 'చింతపండు', 'provisions', 'bag', true, true, 5.00, 2900.00),
    ('Dried Red Chillies', 'ఎండుమిర్చి', 'provisions', 'bag', true, true, 4.00, 3800.00),
    ('Tomato Sauce', 'టమాటా సాస్', 'provisions', 'bottle', true, true, 10.00, 140.00),
    ('Chilli Sauce', 'చిల్లీ సాస్', 'provisions', 'bottle', true, true, 10.00, 145.00),
    ('Ragi Flour', 'రాగి పిండి', 'provisions', 'kg', true, true, 25.00, 48.00)
on conflict do nothing;
