-- MedRep: Database Setup (Historical / Partial Reference)
-- تنبيه: هذا الملف قديم ولا يشمل جميع الجداول والدوال وسياسات RLS المستخدمة في الواجهة الحالية (v0.32).
-- راجع الملف: supabase/SCHEMA_REFERENCE.md لمعرفة المتطلبات الكاملة للواجهة.
-- يُنصح بتصدير المخطط الفعلي من Supabase (Database Dump) وحفظه كـ migration رسمي.

-- 1. الجداول الأساسية
create table if not exists organizations (id uuid primary key default gen_random_uuid(), name text not null, doctor_limit int default 6, pharmacy_limit int default 15);
create table if not exists profiles (id uuid primary key references auth.users, org_id uuid references organizations(id), full_name text, role text, supervisor_id uuid references profiles(id), location_id uuid);
create table if not exists customers (id uuid primary key default gen_random_uuid(), org_id uuid references organizations(id), name text, kind text, territory_id uuid);
create table if not exists products (id uuid primary key default gen_random_uuid(), org_id uuid references organizations(id), name text, unit_price numeric);
create table if not exists orders (id uuid primary key default gen_random_uuid(), org_id uuid, customer_id uuid, rep_id uuid, warehouse_id uuid, status text, total numeric);
create table if not exists visits (id uuid primary key default gen_random_uuid(), org_id uuid, shift_id uuid, rep_id uuid, customer_id uuid, check_in timestamptz, check_out timestamptz);

-- 2. جداول المهام والخطة (Portfolio)
create table if not exists rep_customers (
  org_id uuid not null references organizations(id),
  rep_id uuid not null references profiles(id) on delete cascade,
  customer_id uuid not null references customers(id) on delete cascade,
  category text not null default 'B' check (category in ('A','B','C')),
  target_visits int not null default 2,
  added_at timestamptz default now(),
  primary key (rep_id, customer_id)
);

create table if not exists tasks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  assigned_to uuid not null references profiles(id),
  assigned_by uuid not null references profiles(id),
  title text not null,
  details text,
  status text not null default 'open' check (status in ('open', 'done', 'cancelled')),
  due_date date,
  done_note text,
  completion_notes text,
  created_at timestamptz default now()
);

-- 3. الدوال (Functions)
create or replace function set_portfolio_limits(p_doc int, p_pharm int) returns void language plpgsql security definer as $$
begin
  if my_role() not in ('admin','office','supervisor') then raise exception 'not allowed'; end if;
  update organizations set doctor_limit = p_doc, pharmacy_limit = p_pharm where id = my_org();
end $$;

create or replace function create_task(p_rep uuid, p_title text, p_details text) returns void language plpgsql security definer as $$
begin
  if my_role() not in ('admin', 'office', 'supervisor', 'team_leader') then raise exception 'not allowed'; end if;
  insert into tasks(org_id, assigned_to, assigned_by, title, details) values (my_org(), p_rep, auth.uid(), p_title, p_details);
end $$;
