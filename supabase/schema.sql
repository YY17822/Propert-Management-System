-- =========================================================
-- 套房管理：Supabase 建表 SQL（自動產生，不要手改；改 js/core/schema.js 後執行 node supabase/gen-sql.js）
-- 用法：Supabase 後台 → SQL Editor → 貼上整份 → Run。可以重複執行。
-- =========================================================

create schema if not exists rental_management;
grant usage on schema rental_management to authenticated, service_role;

-- ---------- 使用者名單 ----------
-- 登入的帳號必須在 members 裡、而且 active，才能讀寫任何資料
create table if not exists rental_management.members (
  id           text primary key,
  user_id      text not null unique,          -- auth.users 的 id
  display_name text not null,
  email        text not null,
  active       boolean not null default true,
  created_at   timestamptz default now(), updated_at timestamptz,
  created_by   text, updated_by text,
  deleted_at   timestamptz,
  legacy       jsonb
);

create or replace function rental_management.is_member() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from rental_management.members m
                 where m.user_id = auth.uid()::text and m.active and m.deleted_at is null);
$$;
revoke all on function rental_management.is_member() from public;
grant execute on function rental_management.is_member() to authenticated, service_role;

-- ---------- 每一筆的建立者／修改者：由資料庫填 ----------
create or replace function rental_management.tg_row_meta() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := coalesce(new.created_at, now());
    new.created_by := auth.uid()::text;
  else
    new.created_at := old.created_at;
    new.created_by := old.created_by;
  end if;
  new.updated_by := auth.uid()::text;
  return new;
end $$;

-- ---------- 異動紀錄：由資料庫自動記 ----------
create or replace function rental_management.tg_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  b jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  a jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  act text;
begin
  if tg_op = 'INSERT' then act := 'insert';
  elsif tg_op = 'DELETE' then act := 'delete';
  elsif old.deleted_at is null and new.deleted_at is not null then act := 'delete';
  elsif old.deleted_at is not null and new.deleted_at is null then act := 'insert';   -- 還原刪掉的
  else
    -- 只有時間、修改者變了：不算異動
    if (a - '{created_at,updated_at,created_by,updated_by}'::text[]) = (b - '{created_at,updated_at,created_by,updated_by}'::text[]) then
      return null;
    end if;
    act := 'update';
  end if;
  insert into rental_management.audit_log (id, table_name, row_id, action, changed_at, changed_by, before, after)
  values ('au' || gen_random_uuid()::text, tg_table_name, coalesce(a->>'id', b->>'id'), act, now(), auth.uid()::text,
          case when act = 'insert' then null else b end, case when tg_op = 'DELETE' or (act = 'delete') then null else a end);
  return null;
end $$;

-- ---------- 銀行帳戶 ----------
create table if not exists rental_management.bank_accounts (
  id text primary key default gen_random_uuid()::text,
  name text not null,
  bank_name text,
  account_no text,
  holder text,
  opening_date date,
  opening_balance numeric(14,2),
  active boolean not null,
  created_at timestamptz default now(),
  updated_at timestamptz,
  created_by text,
  updated_by text,
  deleted_at timestamptz,
  legacy jsonb
);
alter table rental_management.bank_accounts add column if not exists name text;
alter table rental_management.bank_accounts add column if not exists bank_name text;
alter table rental_management.bank_accounts add column if not exists account_no text;
alter table rental_management.bank_accounts add column if not exists holder text;
alter table rental_management.bank_accounts add column if not exists opening_date date;
alter table rental_management.bank_accounts add column if not exists opening_balance numeric(14,2);
alter table rental_management.bank_accounts add column if not exists active boolean;
alter table rental_management.bank_accounts add column if not exists created_at timestamptz;
alter table rental_management.bank_accounts add column if not exists updated_at timestamptz;
alter table rental_management.bank_accounts add column if not exists created_by text;
alter table rental_management.bank_accounts add column if not exists updated_by text;
alter table rental_management.bank_accounts add column if not exists deleted_at timestamptz;
alter table rental_management.bank_accounts add column if not exists legacy jsonb;
alter table rental_management.bank_accounts enable row level security;
revoke all on rental_management.bank_accounts from anon, authenticated;
grant select, insert, update on rental_management.bank_accounts to authenticated;
grant all on rental_management.bank_accounts to service_role;
drop policy if exists member_select on rental_management.bank_accounts;
create policy member_select on rental_management.bank_accounts for select to authenticated using (rental_management.is_member());
drop policy if exists member_insert on rental_management.bank_accounts;
create policy member_insert on rental_management.bank_accounts for insert to authenticated with check (rental_management.is_member());
drop policy if exists member_update on rental_management.bank_accounts;
create policy member_update on rental_management.bank_accounts for update to authenticated using (rental_management.is_member()) with check (rental_management.is_member());
drop trigger if exists row_meta on rental_management.bank_accounts;
create trigger row_meta before insert or update on rental_management.bank_accounts for each row execute function rental_management.tg_row_meta();
drop trigger if exists audit on rental_management.bank_accounts;
create trigger audit after insert or update or delete on rental_management.bank_accounts for each row execute function rental_management.tg_audit();

-- ---------- 物件 ----------
create table if not exists rental_management.properties (
  id text primary key default gen_random_uuid()::text,
  name text not null,
  address text,
  receiving_account_id text references rental_management.bank_accounts(id),
  note text,
  created_at timestamptz default now(),
  updated_at timestamptz,
  created_by text,
  updated_by text,
  deleted_at timestamptz,
  legacy jsonb
);
alter table rental_management.properties add column if not exists name text;
alter table rental_management.properties add column if not exists address text;
alter table rental_management.properties add column if not exists receiving_account_id text references rental_management.bank_accounts(id);
alter table rental_management.properties add column if not exists note text;
alter table rental_management.properties add column if not exists created_at timestamptz;
alter table rental_management.properties add column if not exists updated_at timestamptz;
alter table rental_management.properties add column if not exists created_by text;
alter table rental_management.properties add column if not exists updated_by text;
alter table rental_management.properties add column if not exists deleted_at timestamptz;
alter table rental_management.properties add column if not exists legacy jsonb;
alter table rental_management.properties enable row level security;
revoke all on rental_management.properties from anon, authenticated;
grant select, insert, update on rental_management.properties to authenticated;
grant all on rental_management.properties to service_role;
drop policy if exists member_select on rental_management.properties;
create policy member_select on rental_management.properties for select to authenticated using (rental_management.is_member());
drop policy if exists member_insert on rental_management.properties;
create policy member_insert on rental_management.properties for insert to authenticated with check (rental_management.is_member());
drop policy if exists member_update on rental_management.properties;
create policy member_update on rental_management.properties for update to authenticated using (rental_management.is_member()) with check (rental_management.is_member());
drop trigger if exists row_meta on rental_management.properties;
create trigger row_meta before insert or update on rental_management.properties for each row execute function rental_management.tg_row_meta();
drop trigger if exists audit on rental_management.properties;
create trigger audit after insert or update or delete on rental_management.properties for each row execute function rental_management.tg_audit();

-- ---------- 房間 ----------
create table if not exists rental_management.rooms (
  id text primary key default gen_random_uuid()::text,
  property_id text not null references rental_management.properties(id),
  code text not null,
  kind text not null check (kind in ('suite', 'garage', 'common')),
  sort_order integer,
  default_rent numeric(14,2),
  active boolean not null,
  note text,
  created_at timestamptz default now(),
  updated_at timestamptz,
  created_by text,
  updated_by text,
  deleted_at timestamptz,
  legacy jsonb
);
alter table rental_management.rooms add column if not exists property_id text references rental_management.properties(id);
alter table rental_management.rooms add column if not exists code text;
alter table rental_management.rooms add column if not exists kind text;
alter table rental_management.rooms add column if not exists sort_order integer;
alter table rental_management.rooms add column if not exists default_rent numeric(14,2);
alter table rental_management.rooms add column if not exists active boolean;
alter table rental_management.rooms add column if not exists note text;
alter table rental_management.rooms add column if not exists created_at timestamptz;
alter table rental_management.rooms add column if not exists updated_at timestamptz;
alter table rental_management.rooms add column if not exists created_by text;
alter table rental_management.rooms add column if not exists updated_by text;
alter table rental_management.rooms add column if not exists deleted_at timestamptz;
alter table rental_management.rooms add column if not exists legacy jsonb;
create index if not exists rooms_property_idx on rental_management.rooms (property_id);
create unique index if not exists rooms_code_uq on rental_management.rooms (property_id, code) where deleted_at is null;   -- 同一棟房號不能重複
alter table rental_management.rooms enable row level security;
revoke all on rental_management.rooms from anon, authenticated;
grant select, insert, update on rental_management.rooms to authenticated;
grant all on rental_management.rooms to service_role;
drop policy if exists member_select on rental_management.rooms;
create policy member_select on rental_management.rooms for select to authenticated using (rental_management.is_member());
drop policy if exists member_insert on rental_management.rooms;
create policy member_insert on rental_management.rooms for insert to authenticated with check (rental_management.is_member());
drop policy if exists member_update on rental_management.rooms;
create policy member_update on rental_management.rooms for update to authenticated using (rental_management.is_member()) with check (rental_management.is_member());
drop trigger if exists row_meta on rental_management.rooms;
create trigger row_meta before insert or update on rental_management.rooms for each row execute function rental_management.tg_row_meta();
drop trigger if exists audit on rental_management.rooms;
create trigger audit after insert or update or delete on rental_management.rooms for each row execute function rental_management.tg_audit();

-- ---------- 房客 ----------
create table if not exists rental_management.tenants (
  id text primary key default gen_random_uuid()::text,
  property_id text not null references rental_management.properties(id),
  name text not null,
  phone text,
  emergency_name text,
  emergency_phone text,
  roommate_name text,
  roommate_phone text,
  bank_name text,
  bank_account text,
  archived boolean,
  archived_at date,
  note text,
  created_at timestamptz default now(),
  updated_at timestamptz,
  created_by text,
  updated_by text,
  deleted_at timestamptz,
  legacy jsonb
);
alter table rental_management.tenants add column if not exists property_id text references rental_management.properties(id);
alter table rental_management.tenants add column if not exists name text;
alter table rental_management.tenants add column if not exists phone text;
alter table rental_management.tenants add column if not exists emergency_name text;
alter table rental_management.tenants add column if not exists emergency_phone text;
alter table rental_management.tenants add column if not exists roommate_name text;
alter table rental_management.tenants add column if not exists roommate_phone text;
alter table rental_management.tenants add column if not exists bank_name text;
alter table rental_management.tenants add column if not exists bank_account text;
alter table rental_management.tenants add column if not exists archived boolean;
alter table rental_management.tenants add column if not exists archived_at date;
alter table rental_management.tenants add column if not exists note text;
alter table rental_management.tenants add column if not exists created_at timestamptz;
alter table rental_management.tenants add column if not exists updated_at timestamptz;
alter table rental_management.tenants add column if not exists created_by text;
alter table rental_management.tenants add column if not exists updated_by text;
alter table rental_management.tenants add column if not exists deleted_at timestamptz;
alter table rental_management.tenants add column if not exists legacy jsonb;
create index if not exists tenants_property_idx on rental_management.tenants (property_id);
alter table rental_management.tenants enable row level security;
revoke all on rental_management.tenants from anon, authenticated;
grant select, insert, update on rental_management.tenants to authenticated;
grant all on rental_management.tenants to service_role;
drop policy if exists member_select on rental_management.tenants;
create policy member_select on rental_management.tenants for select to authenticated using (rental_management.is_member());
drop policy if exists member_insert on rental_management.tenants;
create policy member_insert on rental_management.tenants for insert to authenticated with check (rental_management.is_member());
drop policy if exists member_update on rental_management.tenants;
create policy member_update on rental_management.tenants for update to authenticated using (rental_management.is_member()) with check (rental_management.is_member());
drop trigger if exists row_meta on rental_management.tenants;
create trigger row_meta before insert or update on rental_management.tenants for each row execute function rental_management.tg_row_meta();
drop trigger if exists audit on rental_management.tenants;
create trigger audit after insert or update or delete on rental_management.tenants for each row execute function rental_management.tg_audit();

-- ---------- 租約 ----------
create table if not exists rental_management.leases (
  id text primary key default gen_random_uuid()::text,
  property_id text not null references rental_management.properties(id),
  tenant_id text not null references rental_management.tenants(id),
  room_id text references rental_management.rooms(id),
  start_date date not null,
  end_date date,
  rent numeric(14,2),
  deposit numeric(14,2),
  pay_cycle text check (pay_cycle in ('month', 'quarter', 'year')),
  util_mode text check (util_mode in ('monthly', 'withRent')),
  elec_rate numeric(14,2),
  water_rate numeric(14,2),
  terminated_at date,
  terminate_fee numeric(14,2),
  terminate_fee_date date,
  terminate_note text,
  completed_at date,
  rent_adjust jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz,
  created_by text,
  updated_by text,
  deleted_at timestamptz,
  legacy jsonb
);
alter table rental_management.leases add column if not exists property_id text references rental_management.properties(id);
alter table rental_management.leases add column if not exists tenant_id text references rental_management.tenants(id);
alter table rental_management.leases add column if not exists room_id text references rental_management.rooms(id);
alter table rental_management.leases add column if not exists start_date date;
alter table rental_management.leases add column if not exists end_date date;
alter table rental_management.leases add column if not exists rent numeric(14,2);
alter table rental_management.leases add column if not exists deposit numeric(14,2);
alter table rental_management.leases add column if not exists pay_cycle text;
alter table rental_management.leases add column if not exists util_mode text;
alter table rental_management.leases add column if not exists elec_rate numeric(14,2);
alter table rental_management.leases add column if not exists water_rate numeric(14,2);
alter table rental_management.leases add column if not exists terminated_at date;
alter table rental_management.leases add column if not exists terminate_fee numeric(14,2);
alter table rental_management.leases add column if not exists terminate_fee_date date;
alter table rental_management.leases add column if not exists terminate_note text;
alter table rental_management.leases add column if not exists completed_at date;
alter table rental_management.leases add column if not exists rent_adjust jsonb;
alter table rental_management.leases add column if not exists created_at timestamptz;
alter table rental_management.leases add column if not exists updated_at timestamptz;
alter table rental_management.leases add column if not exists created_by text;
alter table rental_management.leases add column if not exists updated_by text;
alter table rental_management.leases add column if not exists deleted_at timestamptz;
alter table rental_management.leases add column if not exists legacy jsonb;
create index if not exists leases_property_idx on rental_management.leases (property_id);
alter table rental_management.leases enable row level security;
revoke all on rental_management.leases from anon, authenticated;
grant select, insert, update on rental_management.leases to authenticated;
grant all on rental_management.leases to service_role;
drop policy if exists member_select on rental_management.leases;
create policy member_select on rental_management.leases for select to authenticated using (rental_management.is_member());
drop policy if exists member_insert on rental_management.leases;
create policy member_insert on rental_management.leases for insert to authenticated with check (rental_management.is_member());
drop policy if exists member_update on rental_management.leases;
create policy member_update on rental_management.leases for update to authenticated using (rental_management.is_member()) with check (rental_management.is_member());
drop trigger if exists row_meta on rental_management.leases;
create trigger row_meta before insert or update on rental_management.leases for each row execute function rental_management.tg_row_meta();
drop trigger if exists audit on rental_management.leases;
create trigger audit after insert or update or delete on rental_management.leases for each row execute function rental_management.tg_audit();

-- ---------- 租約調價 ----------
create table if not exists rental_management.lease_rate_changes (
  id text primary key default gen_random_uuid()::text,
  lease_id text not null references rental_management.leases(id),
  kind text not null check (kind in ('rent', 'elec', 'water')),
  effective_from date not null,
  rate numeric(14,2) not null,
  created_at timestamptz default now(),
  updated_at timestamptz,
  created_by text,
  updated_by text,
  deleted_at timestamptz,
  legacy jsonb
);
alter table rental_management.lease_rate_changes add column if not exists lease_id text references rental_management.leases(id);
alter table rental_management.lease_rate_changes add column if not exists kind text;
alter table rental_management.lease_rate_changes add column if not exists effective_from date;
alter table rental_management.lease_rate_changes add column if not exists rate numeric(14,2);
alter table rental_management.lease_rate_changes add column if not exists created_at timestamptz;
alter table rental_management.lease_rate_changes add column if not exists updated_at timestamptz;
alter table rental_management.lease_rate_changes add column if not exists created_by text;
alter table rental_management.lease_rate_changes add column if not exists updated_by text;
alter table rental_management.lease_rate_changes add column if not exists deleted_at timestamptz;
alter table rental_management.lease_rate_changes add column if not exists legacy jsonb;
alter table rental_management.lease_rate_changes enable row level security;
revoke all on rental_management.lease_rate_changes from anon, authenticated;
grant select, insert, update on rental_management.lease_rate_changes to authenticated;
grant all on rental_management.lease_rate_changes to service_role;
drop policy if exists member_select on rental_management.lease_rate_changes;
create policy member_select on rental_management.lease_rate_changes for select to authenticated using (rental_management.is_member());
drop policy if exists member_insert on rental_management.lease_rate_changes;
create policy member_insert on rental_management.lease_rate_changes for insert to authenticated with check (rental_management.is_member());
drop policy if exists member_update on rental_management.lease_rate_changes;
create policy member_update on rental_management.lease_rate_changes for update to authenticated using (rental_management.is_member()) with check (rental_management.is_member());
drop trigger if exists row_meta on rental_management.lease_rate_changes;
create trigger row_meta before insert or update on rental_management.lease_rate_changes for each row execute function rental_management.tg_row_meta();
drop trigger if exists audit on rental_management.lease_rate_changes;
create trigger audit after insert or update or delete on rental_management.lease_rate_changes for each row execute function rental_management.tg_audit();

-- ---------- 租約異動 ----------
create table if not exists rental_management.lease_events (
  id text primary key default gen_random_uuid()::text,
  lease_id text not null references rental_management.leases(id),
  kind text not null check (kind in ('renew', 'correct', 'terminate')),
  event_date date,
  old_end_date date,
  new_end_date date,
  new_rent numeric(14,2),
  old_pay_cycle text check (old_pay_cycle in ('month', 'quarter', 'year')),
  new_pay_cycle text check (new_pay_cycle in ('month', 'quarter', 'year')),
  old_util_mode text check (old_util_mode in ('monthly', 'withRent')),
  new_util_mode text check (new_util_mode in ('monthly', 'withRent')),
  what text,
  reason text,
  note text,
  created_at timestamptz default now(),
  updated_at timestamptz,
  created_by text,
  updated_by text,
  deleted_at timestamptz,
  legacy jsonb
);
alter table rental_management.lease_events add column if not exists lease_id text references rental_management.leases(id);
alter table rental_management.lease_events add column if not exists kind text;
alter table rental_management.lease_events add column if not exists event_date date;
alter table rental_management.lease_events add column if not exists old_end_date date;
alter table rental_management.lease_events add column if not exists new_end_date date;
alter table rental_management.lease_events add column if not exists new_rent numeric(14,2);
alter table rental_management.lease_events add column if not exists old_pay_cycle text;
alter table rental_management.lease_events add column if not exists new_pay_cycle text;
alter table rental_management.lease_events add column if not exists old_util_mode text;
alter table rental_management.lease_events add column if not exists new_util_mode text;
alter table rental_management.lease_events add column if not exists what text;
alter table rental_management.lease_events add column if not exists reason text;
alter table rental_management.lease_events add column if not exists note text;
alter table rental_management.lease_events add column if not exists created_at timestamptz;
alter table rental_management.lease_events add column if not exists updated_at timestamptz;
alter table rental_management.lease_events add column if not exists created_by text;
alter table rental_management.lease_events add column if not exists updated_by text;
alter table rental_management.lease_events add column if not exists deleted_at timestamptz;
alter table rental_management.lease_events add column if not exists legacy jsonb;
alter table rental_management.lease_events enable row level security;
revoke all on rental_management.lease_events from anon, authenticated;
grant select, insert, update on rental_management.lease_events to authenticated;
grant all on rental_management.lease_events to service_role;
drop policy if exists member_select on rental_management.lease_events;
create policy member_select on rental_management.lease_events for select to authenticated using (rental_management.is_member());
drop policy if exists member_insert on rental_management.lease_events;
create policy member_insert on rental_management.lease_events for insert to authenticated with check (rental_management.is_member());
drop policy if exists member_update on rental_management.lease_events;
create policy member_update on rental_management.lease_events for update to authenticated using (rental_management.is_member()) with check (rental_management.is_member());
drop trigger if exists row_meta on rental_management.lease_events;
create trigger row_meta before insert or update on rental_management.lease_events for each row execute function rental_management.tg_row_meta();
drop trigger if exists audit on rental_management.lease_events;
create trigger audit after insert or update or delete on rental_management.lease_events for each row execute function rental_management.tg_audit();

-- ---------- 入住紀錄 ----------
create table if not exists rental_management.stays (
  id text primary key default gen_random_uuid()::text,
  property_id text not null references rental_management.properties(id),
  tenant_id text not null references rental_management.tenants(id),
  room_id text references rental_management.rooms(id),
  lease_id text references rental_management.leases(id),
  move_in date,
  move_out date,
  needs_check boolean,
  created_at timestamptz default now(),
  updated_at timestamptz,
  created_by text,
  updated_by text,
  deleted_at timestamptz,
  legacy jsonb
);
alter table rental_management.stays add column if not exists property_id text references rental_management.properties(id);
alter table rental_management.stays add column if not exists tenant_id text references rental_management.tenants(id);
alter table rental_management.stays add column if not exists room_id text references rental_management.rooms(id);
alter table rental_management.stays add column if not exists lease_id text references rental_management.leases(id);
alter table rental_management.stays add column if not exists move_in date;
alter table rental_management.stays add column if not exists move_out date;
alter table rental_management.stays add column if not exists needs_check boolean;
alter table rental_management.stays add column if not exists created_at timestamptz;
alter table rental_management.stays add column if not exists updated_at timestamptz;
alter table rental_management.stays add column if not exists created_by text;
alter table rental_management.stays add column if not exists updated_by text;
alter table rental_management.stays add column if not exists deleted_at timestamptz;
alter table rental_management.stays add column if not exists legacy jsonb;
create index if not exists stays_property_idx on rental_management.stays (property_id);
alter table rental_management.stays enable row level security;
revoke all on rental_management.stays from anon, authenticated;
grant select, insert, update on rental_management.stays to authenticated;
grant all on rental_management.stays to service_role;
drop policy if exists member_select on rental_management.stays;
create policy member_select on rental_management.stays for select to authenticated using (rental_management.is_member());
drop policy if exists member_insert on rental_management.stays;
create policy member_insert on rental_management.stays for insert to authenticated with check (rental_management.is_member());
drop policy if exists member_update on rental_management.stays;
create policy member_update on rental_management.stays for update to authenticated using (rental_management.is_member()) with check (rental_management.is_member());
drop trigger if exists row_meta on rental_management.stays;
create trigger row_meta before insert or update on rental_management.stays for each row execute function rental_management.tg_row_meta();
drop trigger if exists audit on rental_management.stays;
create trigger audit after insert or update or delete on rental_management.stays for each row execute function rental_management.tg_audit();

-- ---------- 電表／水表 ----------
create table if not exists rental_management.meters (
  id text primary key default gen_random_uuid()::text,
  property_id text not null references rental_management.properties(id),
  room_id text references rental_management.rooms(id),
  kind text not null check (kind in ('elec', 'water')),
  meter_no text,
  initial_reading numeric,
  initial_date date,
  active boolean not null,
  created_at timestamptz default now(),
  updated_at timestamptz,
  created_by text,
  updated_by text,
  deleted_at timestamptz,
  legacy jsonb
);
alter table rental_management.meters add column if not exists property_id text references rental_management.properties(id);
alter table rental_management.meters add column if not exists room_id text references rental_management.rooms(id);
alter table rental_management.meters add column if not exists kind text;
alter table rental_management.meters add column if not exists meter_no text;
alter table rental_management.meters add column if not exists initial_reading numeric;
alter table rental_management.meters add column if not exists initial_date date;
alter table rental_management.meters add column if not exists active boolean;
alter table rental_management.meters add column if not exists created_at timestamptz;
alter table rental_management.meters add column if not exists updated_at timestamptz;
alter table rental_management.meters add column if not exists created_by text;
alter table rental_management.meters add column if not exists updated_by text;
alter table rental_management.meters add column if not exists deleted_at timestamptz;
alter table rental_management.meters add column if not exists legacy jsonb;
create index if not exists meters_property_idx on rental_management.meters (property_id);
alter table rental_management.meters enable row level security;
revoke all on rental_management.meters from anon, authenticated;
grant select, insert, update on rental_management.meters to authenticated;
grant all on rental_management.meters to service_role;
drop policy if exists member_select on rental_management.meters;
create policy member_select on rental_management.meters for select to authenticated using (rental_management.is_member());
drop policy if exists member_insert on rental_management.meters;
create policy member_insert on rental_management.meters for insert to authenticated with check (rental_management.is_member());
drop policy if exists member_update on rental_management.meters;
create policy member_update on rental_management.meters for update to authenticated using (rental_management.is_member()) with check (rental_management.is_member());
drop trigger if exists row_meta on rental_management.meters;
create trigger row_meta before insert or update on rental_management.meters for each row execute function rental_management.tg_row_meta();
drop trigger if exists audit on rental_management.meters;
create trigger audit after insert or update or delete on rental_management.meters for each row execute function rental_management.tg_audit();

-- ---------- 抄表 ----------
create table if not exists rental_management.meter_readings (
  id text primary key default gen_random_uuid()::text,
  meter_id text not null references rental_management.meters(id),
  reading_date date not null,
  reading numeric not null,
  is_swap boolean not null,
  old_reading numeric,
  note text,
  created_at timestamptz default now(),
  updated_at timestamptz,
  created_by text,
  updated_by text,
  deleted_at timestamptz,
  legacy jsonb
);
alter table rental_management.meter_readings add column if not exists meter_id text references rental_management.meters(id);
alter table rental_management.meter_readings add column if not exists reading_date date;
alter table rental_management.meter_readings add column if not exists reading numeric;
alter table rental_management.meter_readings add column if not exists is_swap boolean;
alter table rental_management.meter_readings add column if not exists old_reading numeric;
alter table rental_management.meter_readings add column if not exists note text;
alter table rental_management.meter_readings add column if not exists created_at timestamptz;
alter table rental_management.meter_readings add column if not exists updated_at timestamptz;
alter table rental_management.meter_readings add column if not exists created_by text;
alter table rental_management.meter_readings add column if not exists updated_by text;
alter table rental_management.meter_readings add column if not exists deleted_at timestamptz;
alter table rental_management.meter_readings add column if not exists legacy jsonb;
alter table rental_management.meter_readings enable row level security;
revoke all on rental_management.meter_readings from anon, authenticated;
grant select, insert, update on rental_management.meter_readings to authenticated;
grant all on rental_management.meter_readings to service_role;
drop policy if exists member_select on rental_management.meter_readings;
create policy member_select on rental_management.meter_readings for select to authenticated using (rental_management.is_member());
drop policy if exists member_insert on rental_management.meter_readings;
create policy member_insert on rental_management.meter_readings for insert to authenticated with check (rental_management.is_member());
drop policy if exists member_update on rental_management.meter_readings;
create policy member_update on rental_management.meter_readings for update to authenticated using (rental_management.is_member()) with check (rental_management.is_member());
drop trigger if exists row_meta on rental_management.meter_readings;
create trigger row_meta before insert or update on rental_management.meter_readings for each row execute function rental_management.tg_row_meta();
drop trigger if exists audit on rental_management.meter_readings;
create trigger audit after insert or update or delete on rental_management.meter_readings for each row execute function rental_management.tg_audit();

-- ---------- 應收明細 ----------
create table if not exists rental_management.charges (
  id text primary key default gen_random_uuid()::text,
  property_id text not null references rental_management.properties(id),
  gen_key text,
  lease_id text not null references rental_management.leases(id),
  tenant_id text not null references rental_management.tenants(id),
  room_id text references rental_management.rooms(id),
  kind text not null check (kind in ('rent', 'elec', 'water', 'deposit', 'deposit_deduct', 'penalty', 'other')),
  period_from date,
  period_to date,
  due_date date not null,
  amount numeric(14,2) not null,
  original_amount numeric(14,2),
  adjust_note text,
  meter_reading_id text references rental_management.meter_readings(id),
  usage numeric,
  rate numeric(14,2),
  reminded_at timestamptz,
  description text,
  frozen boolean,
  created_at timestamptz default now(),
  updated_at timestamptz,
  created_by text,
  updated_by text,
  deleted_at timestamptz,
  legacy jsonb
);
alter table rental_management.charges add column if not exists property_id text references rental_management.properties(id);
alter table rental_management.charges add column if not exists gen_key text;
alter table rental_management.charges add column if not exists lease_id text references rental_management.leases(id);
alter table rental_management.charges add column if not exists tenant_id text references rental_management.tenants(id);
alter table rental_management.charges add column if not exists room_id text references rental_management.rooms(id);
alter table rental_management.charges add column if not exists kind text;
alter table rental_management.charges add column if not exists period_from date;
alter table rental_management.charges add column if not exists period_to date;
alter table rental_management.charges add column if not exists due_date date;
alter table rental_management.charges add column if not exists amount numeric(14,2);
alter table rental_management.charges add column if not exists original_amount numeric(14,2);
alter table rental_management.charges add column if not exists adjust_note text;
alter table rental_management.charges add column if not exists meter_reading_id text references rental_management.meter_readings(id);
alter table rental_management.charges add column if not exists usage numeric;
alter table rental_management.charges add column if not exists rate numeric(14,2);
alter table rental_management.charges add column if not exists reminded_at timestamptz;
alter table rental_management.charges add column if not exists description text;
alter table rental_management.charges add column if not exists frozen boolean;
alter table rental_management.charges add column if not exists created_at timestamptz;
alter table rental_management.charges add column if not exists updated_at timestamptz;
alter table rental_management.charges add column if not exists created_by text;
alter table rental_management.charges add column if not exists updated_by text;
alter table rental_management.charges add column if not exists deleted_at timestamptz;
alter table rental_management.charges add column if not exists legacy jsonb;
create index if not exists charges_property_idx on rental_management.charges (property_id);
alter table rental_management.charges enable row level security;
revoke all on rental_management.charges from anon, authenticated;
grant select, insert, update on rental_management.charges to authenticated;
grant all on rental_management.charges to service_role;
drop policy if exists member_select on rental_management.charges;
create policy member_select on rental_management.charges for select to authenticated using (rental_management.is_member());
drop policy if exists member_insert on rental_management.charges;
create policy member_insert on rental_management.charges for insert to authenticated with check (rental_management.is_member());
drop policy if exists member_update on rental_management.charges;
create policy member_update on rental_management.charges for update to authenticated using (rental_management.is_member()) with check (rental_management.is_member());
drop trigger if exists row_meta on rental_management.charges;
create trigger row_meta before insert or update on rental_management.charges for each row execute function rental_management.tg_row_meta();

-- ---------- 收款 ----------
create table if not exists rental_management.payments (
  id text primary key default gen_random_uuid()::text,
  property_id text not null references rental_management.properties(id),
  tenant_id text not null references rental_management.tenants(id),
  lease_id text references rental_management.leases(id),
  pay_date date not null,
  amount numeric(14,2) not null,
  method text check (method in ('轉帳', '現金', '其他')),
  bank_account_id text references rental_management.bank_accounts(id),
  ref_no text,
  cleared boolean,
  note text,
  created_at timestamptz default now(),
  updated_at timestamptz,
  created_by text,
  updated_by text,
  deleted_at timestamptz,
  legacy jsonb
);
alter table rental_management.payments add column if not exists property_id text references rental_management.properties(id);
alter table rental_management.payments add column if not exists tenant_id text references rental_management.tenants(id);
alter table rental_management.payments add column if not exists lease_id text references rental_management.leases(id);
alter table rental_management.payments add column if not exists pay_date date;
alter table rental_management.payments add column if not exists amount numeric(14,2);
alter table rental_management.payments add column if not exists method text;
alter table rental_management.payments add column if not exists bank_account_id text references rental_management.bank_accounts(id);
alter table rental_management.payments add column if not exists ref_no text;
alter table rental_management.payments add column if not exists cleared boolean;
alter table rental_management.payments add column if not exists note text;
alter table rental_management.payments add column if not exists created_at timestamptz;
alter table rental_management.payments add column if not exists updated_at timestamptz;
alter table rental_management.payments add column if not exists created_by text;
alter table rental_management.payments add column if not exists updated_by text;
alter table rental_management.payments add column if not exists deleted_at timestamptz;
alter table rental_management.payments add column if not exists legacy jsonb;
create index if not exists payments_property_idx on rental_management.payments (property_id);
alter table rental_management.payments enable row level security;
revoke all on rental_management.payments from anon, authenticated;
grant select, insert, update on rental_management.payments to authenticated;
grant all on rental_management.payments to service_role;
drop policy if exists member_select on rental_management.payments;
create policy member_select on rental_management.payments for select to authenticated using (rental_management.is_member());
drop policy if exists member_insert on rental_management.payments;
create policy member_insert on rental_management.payments for insert to authenticated with check (rental_management.is_member());
drop policy if exists member_update on rental_management.payments;
create policy member_update on rental_management.payments for update to authenticated using (rental_management.is_member()) with check (rental_management.is_member());
drop trigger if exists row_meta on rental_management.payments;
create trigger row_meta before insert or update on rental_management.payments for each row execute function rental_management.tg_row_meta();
drop trigger if exists audit on rental_management.payments;
create trigger audit after insert or update or delete on rental_management.payments for each row execute function rental_management.tg_audit();

-- ---------- 退款 ----------
create table if not exists rental_management.refunds (
  id text primary key default gen_random_uuid()::text,
  property_id text not null references rental_management.properties(id),
  tenant_id text not null references rental_management.tenants(id),
  lease_id text references rental_management.leases(id),
  refund_date date not null,
  kind text not null check (kind in ('deposit', 'over', 'other')),
  deposit_amount numeric(14,2),
  deduct_amount numeric(14,2),
  deduct_note text,
  offset_amount numeric(14,2),
  transfer_amount numeric(14,2),
  transfer_to_lease_id text references rental_management.leases(id),
  payout numeric(14,2) not null,
  method text check (method in ('轉帳', '現金', '其他', '轉押金')),
  bank_account_id text references rental_management.bank_accounts(id),
  cleared boolean,
  note text,
  created_at timestamptz default now(),
  updated_at timestamptz,
  created_by text,
  updated_by text,
  deleted_at timestamptz,
  legacy jsonb
);
alter table rental_management.refunds add column if not exists property_id text references rental_management.properties(id);
alter table rental_management.refunds add column if not exists tenant_id text references rental_management.tenants(id);
alter table rental_management.refunds add column if not exists lease_id text references rental_management.leases(id);
alter table rental_management.refunds add column if not exists refund_date date;
alter table rental_management.refunds add column if not exists kind text;
alter table rental_management.refunds add column if not exists deposit_amount numeric(14,2);
alter table rental_management.refunds add column if not exists deduct_amount numeric(14,2);
alter table rental_management.refunds add column if not exists deduct_note text;
alter table rental_management.refunds add column if not exists offset_amount numeric(14,2);
alter table rental_management.refunds add column if not exists transfer_amount numeric(14,2);
alter table rental_management.refunds add column if not exists transfer_to_lease_id text references rental_management.leases(id);
alter table rental_management.refunds add column if not exists payout numeric(14,2);
alter table rental_management.refunds add column if not exists method text;
alter table rental_management.refunds add column if not exists bank_account_id text references rental_management.bank_accounts(id);
alter table rental_management.refunds add column if not exists cleared boolean;
alter table rental_management.refunds add column if not exists note text;
alter table rental_management.refunds add column if not exists created_at timestamptz;
alter table rental_management.refunds add column if not exists updated_at timestamptz;
alter table rental_management.refunds add column if not exists created_by text;
alter table rental_management.refunds add column if not exists updated_by text;
alter table rental_management.refunds add column if not exists deleted_at timestamptz;
alter table rental_management.refunds add column if not exists legacy jsonb;
create index if not exists refunds_property_idx on rental_management.refunds (property_id);
alter table rental_management.refunds enable row level security;
revoke all on rental_management.refunds from anon, authenticated;
grant select, insert, update on rental_management.refunds to authenticated;
grant all on rental_management.refunds to service_role;
drop policy if exists member_select on rental_management.refunds;
create policy member_select on rental_management.refunds for select to authenticated using (rental_management.is_member());
drop policy if exists member_insert on rental_management.refunds;
create policy member_insert on rental_management.refunds for insert to authenticated with check (rental_management.is_member());
drop policy if exists member_update on rental_management.refunds;
create policy member_update on rental_management.refunds for update to authenticated using (rental_management.is_member()) with check (rental_management.is_member());
drop trigger if exists row_meta on rental_management.refunds;
create trigger row_meta before insert or update on rental_management.refunds for each row execute function rental_management.tg_row_meta();
drop trigger if exists audit on rental_management.refunds;
create trigger audit after insert or update or delete on rental_management.refunds for each row execute function rental_management.tg_audit();

-- ---------- 沖帳 ----------
create table if not exists rental_management.payment_allocations (
  id text primary key default gen_random_uuid()::text,
  payment_id text references rental_management.payments(id),
  refund_id text references rental_management.refunds(id),
  charge_id text not null references rental_management.charges(id),
  amount numeric(14,2) not null,
  created_at timestamptz default now(),
  updated_at timestamptz,
  created_by text,
  updated_by text,
  deleted_at timestamptz,
  legacy jsonb
);
alter table rental_management.payment_allocations add column if not exists payment_id text references rental_management.payments(id);
alter table rental_management.payment_allocations add column if not exists refund_id text references rental_management.refunds(id);
alter table rental_management.payment_allocations add column if not exists charge_id text references rental_management.charges(id);
alter table rental_management.payment_allocations add column if not exists amount numeric(14,2);
alter table rental_management.payment_allocations add column if not exists created_at timestamptz;
alter table rental_management.payment_allocations add column if not exists updated_at timestamptz;
alter table rental_management.payment_allocations add column if not exists created_by text;
alter table rental_management.payment_allocations add column if not exists updated_by text;
alter table rental_management.payment_allocations add column if not exists deleted_at timestamptz;
alter table rental_management.payment_allocations add column if not exists legacy jsonb;
alter table rental_management.payment_allocations enable row level security;
revoke all on rental_management.payment_allocations from anon, authenticated;
grant select, insert, update on rental_management.payment_allocations to authenticated;
grant all on rental_management.payment_allocations to service_role;
drop policy if exists member_select on rental_management.payment_allocations;
create policy member_select on rental_management.payment_allocations for select to authenticated using (rental_management.is_member());
drop policy if exists member_insert on rental_management.payment_allocations;
create policy member_insert on rental_management.payment_allocations for insert to authenticated with check (rental_management.is_member());
drop policy if exists member_update on rental_management.payment_allocations;
create policy member_update on rental_management.payment_allocations for update to authenticated using (rental_management.is_member()) with check (rental_management.is_member());
drop trigger if exists row_meta on rental_management.payment_allocations;
create trigger row_meta before insert or update on rental_management.payment_allocations for each row execute function rental_management.tg_row_meta();
drop trigger if exists audit on rental_management.payment_allocations;
create trigger audit after insert or update or delete on rental_management.payment_allocations for each row execute function rental_management.tg_audit();

-- ---------- 設備 ----------
create table if not exists rental_management.equipment (
  id text primary key default gen_random_uuid()::text,
  property_id text not null references rental_management.properties(id),
  room_id text references rental_management.rooms(id),
  name text not null,
  model text,
  purchase_date date,
  price numeric(14,2),
  warranty_until date,
  status text not null check (status in ('inUse', 'scrapped')),
  scrap_date date,
  scrap_reason text,
  cleared boolean,
  note text,
  created_at timestamptz default now(),
  updated_at timestamptz,
  created_by text,
  updated_by text,
  deleted_at timestamptz,
  legacy jsonb
);
alter table rental_management.equipment add column if not exists property_id text references rental_management.properties(id);
alter table rental_management.equipment add column if not exists room_id text references rental_management.rooms(id);
alter table rental_management.equipment add column if not exists name text;
alter table rental_management.equipment add column if not exists model text;
alter table rental_management.equipment add column if not exists purchase_date date;
alter table rental_management.equipment add column if not exists price numeric(14,2);
alter table rental_management.equipment add column if not exists warranty_until date;
alter table rental_management.equipment add column if not exists status text;
alter table rental_management.equipment add column if not exists scrap_date date;
alter table rental_management.equipment add column if not exists scrap_reason text;
alter table rental_management.equipment add column if not exists cleared boolean;
alter table rental_management.equipment add column if not exists note text;
alter table rental_management.equipment add column if not exists created_at timestamptz;
alter table rental_management.equipment add column if not exists updated_at timestamptz;
alter table rental_management.equipment add column if not exists created_by text;
alter table rental_management.equipment add column if not exists updated_by text;
alter table rental_management.equipment add column if not exists deleted_at timestamptz;
alter table rental_management.equipment add column if not exists legacy jsonb;
create index if not exists equipment_property_idx on rental_management.equipment (property_id);
alter table rental_management.equipment enable row level security;
revoke all on rental_management.equipment from anon, authenticated;
grant select, insert, update on rental_management.equipment to authenticated;
grant all on rental_management.equipment to service_role;
drop policy if exists member_select on rental_management.equipment;
create policy member_select on rental_management.equipment for select to authenticated using (rental_management.is_member());
drop policy if exists member_insert on rental_management.equipment;
create policy member_insert on rental_management.equipment for insert to authenticated with check (rental_management.is_member());
drop policy if exists member_update on rental_management.equipment;
create policy member_update on rental_management.equipment for update to authenticated using (rental_management.is_member()) with check (rental_management.is_member());
drop trigger if exists row_meta on rental_management.equipment;
create trigger row_meta before insert or update on rental_management.equipment for each row execute function rental_management.tg_row_meta();
drop trigger if exists audit on rental_management.equipment;
create trigger audit after insert or update or delete on rental_management.equipment for each row execute function rental_management.tg_audit();

-- ---------- 支出 ----------
create table if not exists rental_management.expenses (
  id text primary key default gen_random_uuid()::text,
  property_id text not null references rental_management.properties(id),
  category text not null check (category in ('maint', 'opex', 'bill', 'equipment')),
  group_key text,
  type text,
  item text,
  room_id text references rental_management.rooms(id),
  equipment_id text references rental_management.equipment(id),
  expense_date date,
  period_from date,
  period_to date,
  usage numeric,
  amount numeric(14,2),
  paid numeric(14,2),
  vendor text,
  bank_account_id text references rental_management.bank_accounts(id),
  cleared boolean,
  note text,
  created_at timestamptz default now(),
  updated_at timestamptz,
  created_by text,
  updated_by text,
  deleted_at timestamptz,
  legacy jsonb
);
alter table rental_management.expenses add column if not exists property_id text references rental_management.properties(id);
alter table rental_management.expenses add column if not exists category text;
alter table rental_management.expenses add column if not exists group_key text;
alter table rental_management.expenses add column if not exists type text;
alter table rental_management.expenses add column if not exists item text;
alter table rental_management.expenses add column if not exists room_id text references rental_management.rooms(id);
alter table rental_management.expenses add column if not exists equipment_id text references rental_management.equipment(id);
alter table rental_management.expenses add column if not exists expense_date date;
alter table rental_management.expenses add column if not exists period_from date;
alter table rental_management.expenses add column if not exists period_to date;
alter table rental_management.expenses add column if not exists usage numeric;
alter table rental_management.expenses add column if not exists amount numeric(14,2);
alter table rental_management.expenses add column if not exists paid numeric(14,2);
alter table rental_management.expenses add column if not exists vendor text;
alter table rental_management.expenses add column if not exists bank_account_id text references rental_management.bank_accounts(id);
alter table rental_management.expenses add column if not exists cleared boolean;
alter table rental_management.expenses add column if not exists note text;
alter table rental_management.expenses add column if not exists created_at timestamptz;
alter table rental_management.expenses add column if not exists updated_at timestamptz;
alter table rental_management.expenses add column if not exists created_by text;
alter table rental_management.expenses add column if not exists updated_by text;
alter table rental_management.expenses add column if not exists deleted_at timestamptz;
alter table rental_management.expenses add column if not exists legacy jsonb;
create index if not exists expenses_property_idx on rental_management.expenses (property_id);
alter table rental_management.expenses enable row level security;
revoke all on rental_management.expenses from anon, authenticated;
grant select, insert, update on rental_management.expenses to authenticated;
grant all on rental_management.expenses to service_role;
drop policy if exists member_select on rental_management.expenses;
create policy member_select on rental_management.expenses for select to authenticated using (rental_management.is_member());
drop policy if exists member_insert on rental_management.expenses;
create policy member_insert on rental_management.expenses for insert to authenticated with check (rental_management.is_member());
drop policy if exists member_update on rental_management.expenses;
create policy member_update on rental_management.expenses for update to authenticated using (rental_management.is_member()) with check (rental_management.is_member());
drop trigger if exists row_meta on rental_management.expenses;
create trigger row_meta before insert or update on rental_management.expenses for each row execute function rental_management.tg_row_meta();
drop trigger if exists audit on rental_management.expenses;
create trigger audit after insert or update or delete on rental_management.expenses for each row execute function rental_management.tg_audit();

-- ---------- 支出付款 ----------
create table if not exists rental_management.expense_payments (
  id text primary key default gen_random_uuid()::text,
  property_id text not null references rental_management.properties(id),
  pay_date date not null,
  amount numeric(14,2) not null,
  method text check (method in ('轉帳', '現金', '其他')),
  bank_account_id text references rental_management.bank_accounts(id),
  vendor text,
  cleared boolean,
  note text,
  created_at timestamptz default now(),
  updated_at timestamptz,
  created_by text,
  updated_by text,
  deleted_at timestamptz,
  legacy jsonb
);
alter table rental_management.expense_payments add column if not exists property_id text references rental_management.properties(id);
alter table rental_management.expense_payments add column if not exists pay_date date;
alter table rental_management.expense_payments add column if not exists amount numeric(14,2);
alter table rental_management.expense_payments add column if not exists method text;
alter table rental_management.expense_payments add column if not exists bank_account_id text references rental_management.bank_accounts(id);
alter table rental_management.expense_payments add column if not exists vendor text;
alter table rental_management.expense_payments add column if not exists cleared boolean;
alter table rental_management.expense_payments add column if not exists note text;
alter table rental_management.expense_payments add column if not exists created_at timestamptz;
alter table rental_management.expense_payments add column if not exists updated_at timestamptz;
alter table rental_management.expense_payments add column if not exists created_by text;
alter table rental_management.expense_payments add column if not exists updated_by text;
alter table rental_management.expense_payments add column if not exists deleted_at timestamptz;
alter table rental_management.expense_payments add column if not exists legacy jsonb;
create index if not exists expense_payments_property_idx on rental_management.expense_payments (property_id);
alter table rental_management.expense_payments enable row level security;
revoke all on rental_management.expense_payments from anon, authenticated;
grant select, insert, update on rental_management.expense_payments to authenticated;
grant all on rental_management.expense_payments to service_role;
drop policy if exists member_select on rental_management.expense_payments;
create policy member_select on rental_management.expense_payments for select to authenticated using (rental_management.is_member());
drop policy if exists member_insert on rental_management.expense_payments;
create policy member_insert on rental_management.expense_payments for insert to authenticated with check (rental_management.is_member());
drop policy if exists member_update on rental_management.expense_payments;
create policy member_update on rental_management.expense_payments for update to authenticated using (rental_management.is_member()) with check (rental_management.is_member());
drop trigger if exists row_meta on rental_management.expense_payments;
create trigger row_meta before insert or update on rental_management.expense_payments for each row execute function rental_management.tg_row_meta();
drop trigger if exists audit on rental_management.expense_payments;
create trigger audit after insert or update or delete on rental_management.expense_payments for each row execute function rental_management.tg_audit();

-- ---------- 支出沖帳 ----------
create table if not exists rental_management.expense_allocations (
  id text primary key default gen_random_uuid()::text,
  expense_payment_id text not null references rental_management.expense_payments(id),
  expense_id text not null references rental_management.expenses(id),
  amount numeric(14,2) not null,
  created_at timestamptz default now(),
  updated_at timestamptz,
  created_by text,
  updated_by text,
  deleted_at timestamptz,
  legacy jsonb
);
alter table rental_management.expense_allocations add column if not exists expense_payment_id text references rental_management.expense_payments(id);
alter table rental_management.expense_allocations add column if not exists expense_id text references rental_management.expenses(id);
alter table rental_management.expense_allocations add column if not exists amount numeric(14,2);
alter table rental_management.expense_allocations add column if not exists created_at timestamptz;
alter table rental_management.expense_allocations add column if not exists updated_at timestamptz;
alter table rental_management.expense_allocations add column if not exists created_by text;
alter table rental_management.expense_allocations add column if not exists updated_by text;
alter table rental_management.expense_allocations add column if not exists deleted_at timestamptz;
alter table rental_management.expense_allocations add column if not exists legacy jsonb;
alter table rental_management.expense_allocations enable row level security;
revoke all on rental_management.expense_allocations from anon, authenticated;
grant select, insert, update on rental_management.expense_allocations to authenticated;
grant all on rental_management.expense_allocations to service_role;
drop policy if exists member_select on rental_management.expense_allocations;
create policy member_select on rental_management.expense_allocations for select to authenticated using (rental_management.is_member());
drop policy if exists member_insert on rental_management.expense_allocations;
create policy member_insert on rental_management.expense_allocations for insert to authenticated with check (rental_management.is_member());
drop policy if exists member_update on rental_management.expense_allocations;
create policy member_update on rental_management.expense_allocations for update to authenticated using (rental_management.is_member()) with check (rental_management.is_member());
drop trigger if exists row_meta on rental_management.expense_allocations;
create trigger row_meta before insert or update on rental_management.expense_allocations for each row execute function rental_management.tg_row_meta();
drop trigger if exists audit on rental_management.expense_allocations;
create trigger audit after insert or update or delete on rental_management.expense_allocations for each row execute function rental_management.tg_audit();

-- ---------- 支出樣板 ----------
create table if not exists rental_management.expense_templates (
  id text primary key default gen_random_uuid()::text,
  property_id text not null references rental_management.properties(id),
  name text not null,
  category text not null check (category in ('maint', 'opex', 'bill', 'equipment')),
  group_key text,
  type text,
  item text,
  room_id text references rental_management.rooms(id),
  amount numeric(14,2),
  vendor text,
  note text,
  created_at timestamptz default now(),
  updated_at timestamptz,
  created_by text,
  updated_by text,
  deleted_at timestamptz,
  legacy jsonb
);
alter table rental_management.expense_templates add column if not exists property_id text references rental_management.properties(id);
alter table rental_management.expense_templates add column if not exists name text;
alter table rental_management.expense_templates add column if not exists category text;
alter table rental_management.expense_templates add column if not exists group_key text;
alter table rental_management.expense_templates add column if not exists type text;
alter table rental_management.expense_templates add column if not exists item text;
alter table rental_management.expense_templates add column if not exists room_id text references rental_management.rooms(id);
alter table rental_management.expense_templates add column if not exists amount numeric(14,2);
alter table rental_management.expense_templates add column if not exists vendor text;
alter table rental_management.expense_templates add column if not exists note text;
alter table rental_management.expense_templates add column if not exists created_at timestamptz;
alter table rental_management.expense_templates add column if not exists updated_at timestamptz;
alter table rental_management.expense_templates add column if not exists created_by text;
alter table rental_management.expense_templates add column if not exists updated_by text;
alter table rental_management.expense_templates add column if not exists deleted_at timestamptz;
alter table rental_management.expense_templates add column if not exists legacy jsonb;
create index if not exists expense_templates_property_idx on rental_management.expense_templates (property_id);
alter table rental_management.expense_templates enable row level security;
revoke all on rental_management.expense_templates from anon, authenticated;
grant select, insert, update on rental_management.expense_templates to authenticated;
grant all on rental_management.expense_templates to service_role;
drop policy if exists member_select on rental_management.expense_templates;
create policy member_select on rental_management.expense_templates for select to authenticated using (rental_management.is_member());
drop policy if exists member_insert on rental_management.expense_templates;
create policy member_insert on rental_management.expense_templates for insert to authenticated with check (rental_management.is_member());
drop policy if exists member_update on rental_management.expense_templates;
create policy member_update on rental_management.expense_templates for update to authenticated using (rental_management.is_member()) with check (rental_management.is_member());
drop trigger if exists row_meta on rental_management.expense_templates;
create trigger row_meta before insert or update on rental_management.expense_templates for each row execute function rental_management.tg_row_meta();
drop trigger if exists audit on rental_management.expense_templates;
create trigger audit after insert or update or delete on rental_management.expense_templates for each row execute function rental_management.tg_audit();

-- ---------- 對帳紀錄 ----------
create table if not exists rental_management.reconciliations (
  id text primary key default gen_random_uuid()::text,
  bank_account_id text not null references rental_management.bank_accounts(id),
  recon_date date not null,
  bank_balance numeric(14,2) not null,
  book_balance numeric(14,2),
  note text,
  created_at timestamptz default now(),
  updated_at timestamptz,
  created_by text,
  updated_by text,
  deleted_at timestamptz,
  legacy jsonb
);
alter table rental_management.reconciliations add column if not exists bank_account_id text references rental_management.bank_accounts(id);
alter table rental_management.reconciliations add column if not exists recon_date date;
alter table rental_management.reconciliations add column if not exists bank_balance numeric(14,2);
alter table rental_management.reconciliations add column if not exists book_balance numeric(14,2);
alter table rental_management.reconciliations add column if not exists note text;
alter table rental_management.reconciliations add column if not exists created_at timestamptz;
alter table rental_management.reconciliations add column if not exists updated_at timestamptz;
alter table rental_management.reconciliations add column if not exists created_by text;
alter table rental_management.reconciliations add column if not exists updated_by text;
alter table rental_management.reconciliations add column if not exists deleted_at timestamptz;
alter table rental_management.reconciliations add column if not exists legacy jsonb;
alter table rental_management.reconciliations enable row level security;
revoke all on rental_management.reconciliations from anon, authenticated;
grant select, insert, update on rental_management.reconciliations to authenticated;
grant all on rental_management.reconciliations to service_role;
drop policy if exists member_select on rental_management.reconciliations;
create policy member_select on rental_management.reconciliations for select to authenticated using (rental_management.is_member());
drop policy if exists member_insert on rental_management.reconciliations;
create policy member_insert on rental_management.reconciliations for insert to authenticated with check (rental_management.is_member());
drop policy if exists member_update on rental_management.reconciliations;
create policy member_update on rental_management.reconciliations for update to authenticated using (rental_management.is_member()) with check (rental_management.is_member());
drop trigger if exists row_meta on rental_management.reconciliations;
create trigger row_meta before insert or update on rental_management.reconciliations for each row execute function rental_management.tg_row_meta();
drop trigger if exists audit on rental_management.reconciliations;
create trigger audit after insert or update or delete on rental_management.reconciliations for each row execute function rental_management.tg_audit();

-- ---------- 對帳調整 ----------
create table if not exists rental_management.bank_adjustments (
  id text primary key default gen_random_uuid()::text,
  bank_account_id text not null references rental_management.bank_accounts(id),
  adj_date date not null,
  item text,
  amount numeric(14,2) not null,
  reconciliation_id text references rental_management.reconciliations(id),
  cleared boolean,
  note text,
  created_at timestamptz default now(),
  updated_at timestamptz,
  created_by text,
  updated_by text,
  deleted_at timestamptz,
  legacy jsonb
);
alter table rental_management.bank_adjustments add column if not exists bank_account_id text references rental_management.bank_accounts(id);
alter table rental_management.bank_adjustments add column if not exists adj_date date;
alter table rental_management.bank_adjustments add column if not exists item text;
alter table rental_management.bank_adjustments add column if not exists amount numeric(14,2);
alter table rental_management.bank_adjustments add column if not exists reconciliation_id text references rental_management.reconciliations(id);
alter table rental_management.bank_adjustments add column if not exists cleared boolean;
alter table rental_management.bank_adjustments add column if not exists note text;
alter table rental_management.bank_adjustments add column if not exists created_at timestamptz;
alter table rental_management.bank_adjustments add column if not exists updated_at timestamptz;
alter table rental_management.bank_adjustments add column if not exists created_by text;
alter table rental_management.bank_adjustments add column if not exists updated_by text;
alter table rental_management.bank_adjustments add column if not exists deleted_at timestamptz;
alter table rental_management.bank_adjustments add column if not exists legacy jsonb;
alter table rental_management.bank_adjustments enable row level security;
revoke all on rental_management.bank_adjustments from anon, authenticated;
grant select, insert, update on rental_management.bank_adjustments to authenticated;
grant all on rental_management.bank_adjustments to service_role;
drop policy if exists member_select on rental_management.bank_adjustments;
create policy member_select on rental_management.bank_adjustments for select to authenticated using (rental_management.is_member());
drop policy if exists member_insert on rental_management.bank_adjustments;
create policy member_insert on rental_management.bank_adjustments for insert to authenticated with check (rental_management.is_member());
drop policy if exists member_update on rental_management.bank_adjustments;
create policy member_update on rental_management.bank_adjustments for update to authenticated using (rental_management.is_member()) with check (rental_management.is_member());
drop trigger if exists row_meta on rental_management.bank_adjustments;
create trigger row_meta before insert or update on rental_management.bank_adjustments for each row execute function rental_management.tg_row_meta();
drop trigger if exists audit on rental_management.bank_adjustments;
create trigger audit after insert or update or delete on rental_management.bank_adjustments for each row execute function rental_management.tg_audit();

-- ---------- 全系統設定 ----------
create table if not exists rental_management.app_settings (
  id text primary key default gen_random_uuid()::text,
  note_only_pinned boolean,
  note_compact boolean,
  misc_compress boolean,
  exp_cats jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz,
  created_by text,
  updated_by text,
  deleted_at timestamptz,
  legacy jsonb,
  check (id = 'app')
);
alter table rental_management.app_settings add column if not exists note_only_pinned boolean;
alter table rental_management.app_settings add column if not exists note_compact boolean;
alter table rental_management.app_settings add column if not exists misc_compress boolean;
alter table rental_management.app_settings add column if not exists exp_cats jsonb;
alter table rental_management.app_settings add column if not exists created_at timestamptz;
alter table rental_management.app_settings add column if not exists updated_at timestamptz;
alter table rental_management.app_settings add column if not exists created_by text;
alter table rental_management.app_settings add column if not exists updated_by text;
alter table rental_management.app_settings add column if not exists deleted_at timestamptz;
alter table rental_management.app_settings add column if not exists legacy jsonb;
alter table rental_management.app_settings enable row level security;
revoke all on rental_management.app_settings from anon, authenticated;
grant select, insert, update on rental_management.app_settings to authenticated;
grant all on rental_management.app_settings to service_role;
drop policy if exists member_select on rental_management.app_settings;
create policy member_select on rental_management.app_settings for select to authenticated using (rental_management.is_member());
drop policy if exists member_insert on rental_management.app_settings;
create policy member_insert on rental_management.app_settings for insert to authenticated with check (rental_management.is_member());
drop policy if exists member_update on rental_management.app_settings;
create policy member_update on rental_management.app_settings for update to authenticated using (rental_management.is_member()) with check (rental_management.is_member());
drop trigger if exists row_meta on rental_management.app_settings;
create trigger row_meta before insert or update on rental_management.app_settings for each row execute function rental_management.tg_row_meta();
drop trigger if exists audit on rental_management.app_settings;
create trigger audit after insert or update or delete on rental_management.app_settings for each row execute function rental_management.tg_audit();

-- ---------- 備忘錄 ----------
create table if not exists rental_management.notes (
  id text primary key default gen_random_uuid()::text,
  title text,
  content text,
  color text,
  pinned boolean,
  created_at timestamptz default now(),
  updated_at timestamptz,
  created_by text,
  updated_by text,
  deleted_at timestamptz,
  legacy jsonb
);
alter table rental_management.notes add column if not exists title text;
alter table rental_management.notes add column if not exists content text;
alter table rental_management.notes add column if not exists color text;
alter table rental_management.notes add column if not exists pinned boolean;
alter table rental_management.notes add column if not exists created_at timestamptz;
alter table rental_management.notes add column if not exists updated_at timestamptz;
alter table rental_management.notes add column if not exists created_by text;
alter table rental_management.notes add column if not exists updated_by text;
alter table rental_management.notes add column if not exists deleted_at timestamptz;
alter table rental_management.notes add column if not exists legacy jsonb;
alter table rental_management.notes enable row level security;
revoke all on rental_management.notes from anon, authenticated;
grant select, insert, update on rental_management.notes to authenticated;
grant all on rental_management.notes to service_role;
drop policy if exists member_select on rental_management.notes;
create policy member_select on rental_management.notes for select to authenticated using (rental_management.is_member());
drop policy if exists member_insert on rental_management.notes;
create policy member_insert on rental_management.notes for insert to authenticated with check (rental_management.is_member());
drop policy if exists member_update on rental_management.notes;
create policy member_update on rental_management.notes for update to authenticated using (rental_management.is_member()) with check (rental_management.is_member());
drop trigger if exists row_meta on rental_management.notes;
create trigger row_meta before insert or update on rental_management.notes for each row execute function rental_management.tg_row_meta();
drop trigger if exists audit on rental_management.notes;
create trigger audit after insert or update or delete on rental_management.notes for each row execute function rental_management.tg_audit();

-- ---------- 檔案 ----------
create table if not exists rental_management.files (
  id text primary key default gen_random_uuid()::text,
  category text not null check (category in ('contract', 'misc', 'photo')),
  title text,
  storage_path text not null,
  file_name text,
  mime_type text,
  size integer,
  thumb text,
  room_id text references rental_management.rooms(id),
  tenant_id text references rental_management.tenants(id),
  lease_id text references rental_management.leases(id),
  equipment_id text references rental_management.equipment(id),
  sign_date date,
  end_date date,
  note text,
  created_at timestamptz default now(),
  updated_at timestamptz,
  created_by text,
  updated_by text,
  deleted_at timestamptz,
  legacy jsonb
);
alter table rental_management.files add column if not exists category text;
alter table rental_management.files add column if not exists title text;
alter table rental_management.files add column if not exists storage_path text;
alter table rental_management.files add column if not exists file_name text;
alter table rental_management.files add column if not exists mime_type text;
alter table rental_management.files add column if not exists size integer;
alter table rental_management.files add column if not exists thumb text;
alter table rental_management.files add column if not exists room_id text references rental_management.rooms(id);
alter table rental_management.files add column if not exists tenant_id text references rental_management.tenants(id);
alter table rental_management.files add column if not exists lease_id text references rental_management.leases(id);
alter table rental_management.files add column if not exists equipment_id text references rental_management.equipment(id);
alter table rental_management.files add column if not exists sign_date date;
alter table rental_management.files add column if not exists end_date date;
alter table rental_management.files add column if not exists note text;
alter table rental_management.files add column if not exists created_at timestamptz;
alter table rental_management.files add column if not exists updated_at timestamptz;
alter table rental_management.files add column if not exists created_by text;
alter table rental_management.files add column if not exists updated_by text;
alter table rental_management.files add column if not exists deleted_at timestamptz;
alter table rental_management.files add column if not exists legacy jsonb;
alter table rental_management.files enable row level security;
revoke all on rental_management.files from anon, authenticated;
grant select, insert, update on rental_management.files to authenticated;
grant all on rental_management.files to service_role;
drop policy if exists member_select on rental_management.files;
create policy member_select on rental_management.files for select to authenticated using (rental_management.is_member());
drop policy if exists member_insert on rental_management.files;
create policy member_insert on rental_management.files for insert to authenticated with check (rental_management.is_member());
drop policy if exists member_update on rental_management.files;
create policy member_update on rental_management.files for update to authenticated using (rental_management.is_member()) with check (rental_management.is_member());
drop trigger if exists row_meta on rental_management.files;
create trigger row_meta before insert or update on rental_management.files for each row execute function rental_management.tg_row_meta();
drop trigger if exists audit on rental_management.files;
create trigger audit after insert or update or delete on rental_management.files for each row execute function rental_management.tg_audit();

-- ---------- 設定 ----------
create table if not exists rental_management.settings (
  id text primary key default gen_random_uuid()::text,
  property_id text not null references rental_management.properties(id),
  remind_days_before integer,
  overdue_days_after integer,
  lease_remind_days integer,
  tpl_upcoming text,
  tpl_overdue text,
  bill_types text[],
  opex_types text[],
  maint_types text[],
  created_at timestamptz default now(),
  updated_at timestamptz,
  created_by text,
  updated_by text,
  deleted_at timestamptz,
  legacy jsonb
);
alter table rental_management.settings add column if not exists property_id text references rental_management.properties(id);
alter table rental_management.settings add column if not exists remind_days_before integer;
alter table rental_management.settings add column if not exists overdue_days_after integer;
alter table rental_management.settings add column if not exists lease_remind_days integer;
alter table rental_management.settings add column if not exists tpl_upcoming text;
alter table rental_management.settings add column if not exists tpl_overdue text;
alter table rental_management.settings add column if not exists bill_types text[];
alter table rental_management.settings add column if not exists opex_types text[];
alter table rental_management.settings add column if not exists maint_types text[];
alter table rental_management.settings add column if not exists created_at timestamptz;
alter table rental_management.settings add column if not exists updated_at timestamptz;
alter table rental_management.settings add column if not exists created_by text;
alter table rental_management.settings add column if not exists updated_by text;
alter table rental_management.settings add column if not exists deleted_at timestamptz;
alter table rental_management.settings add column if not exists legacy jsonb;
create index if not exists settings_property_idx on rental_management.settings (property_id);
alter table rental_management.settings enable row level security;
revoke all on rental_management.settings from anon, authenticated;
grant select, insert, update on rental_management.settings to authenticated;
grant all on rental_management.settings to service_role;
drop policy if exists member_select on rental_management.settings;
create policy member_select on rental_management.settings for select to authenticated using (rental_management.is_member());
drop policy if exists member_insert on rental_management.settings;
create policy member_insert on rental_management.settings for insert to authenticated with check (rental_management.is_member());
drop policy if exists member_update on rental_management.settings;
create policy member_update on rental_management.settings for update to authenticated using (rental_management.is_member()) with check (rental_management.is_member());
drop trigger if exists row_meta on rental_management.settings;
create trigger row_meta before insert or update on rental_management.settings for each row execute function rental_management.tg_row_meta();
drop trigger if exists audit on rental_management.settings;
create trigger audit after insert or update or delete on rental_management.settings for each row execute function rental_management.tg_audit();

-- ---------- 使用者（上面已建） ----------
alter table rental_management.members enable row level security;
revoke all on rental_management.members from anon, authenticated;
grant select on rental_management.members to authenticated;
grant all on rental_management.members to service_role;
drop policy if exists member_select on rental_management.members;
create policy member_select on rental_management.members for select to authenticated using (user_id = auth.uid()::text or rental_management.is_member());
drop trigger if exists row_meta on rental_management.members;
create trigger row_meta before insert or update on rental_management.members for each row execute function rental_management.tg_row_meta();
drop trigger if exists audit on rental_management.members;
create trigger audit after insert or update or delete on rental_management.members for each row execute function rental_management.tg_audit();

-- ---------- 異動紀錄 ----------
create table if not exists rental_management.audit_log (
  id text primary key default ('au' || gen_random_uuid()::text),
  table_name text not null,
  row_id text not null,
  action text not null check (action in ('insert', 'update', 'delete')),
  changed_at timestamptz not null,
  changed_by text,
  before jsonb,
  after jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz,
  created_by text,
  updated_by text,
  deleted_at timestamptz,
  legacy jsonb
);
alter table rental_management.audit_log add column if not exists table_name text;
alter table rental_management.audit_log add column if not exists row_id text;
alter table rental_management.audit_log add column if not exists action text;
alter table rental_management.audit_log add column if not exists changed_at timestamptz;
alter table rental_management.audit_log add column if not exists changed_by text;
alter table rental_management.audit_log add column if not exists before jsonb;
alter table rental_management.audit_log add column if not exists after jsonb;
alter table rental_management.audit_log add column if not exists created_at timestamptz;
alter table rental_management.audit_log add column if not exists updated_at timestamptz;
alter table rental_management.audit_log add column if not exists created_by text;
alter table rental_management.audit_log add column if not exists updated_by text;
alter table rental_management.audit_log add column if not exists deleted_at timestamptz;
alter table rental_management.audit_log add column if not exists legacy jsonb;
create index if not exists audit_log_row_idx on rental_management.audit_log (table_name, row_id);
create index if not exists audit_log_time_idx on rental_management.audit_log (changed_at desc);
alter table rental_management.audit_log enable row level security;
revoke all on rental_management.audit_log from anon, authenticated;
grant select on rental_management.audit_log to authenticated;
grant all on rental_management.audit_log to service_role;
drop policy if exists member_select on rental_management.audit_log;
create policy member_select on rental_management.audit_log for select to authenticated using (rental_management.is_member());

-- ---------- 舊格式零散資料（過渡） ----------
create table if not exists rental_management.legacy_docs (
  id text primary key default gen_random_uuid()::text,
  value jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz,
  created_by text,
  updated_by text,
  deleted_at timestamptz,
  legacy jsonb
);
alter table rental_management.legacy_docs add column if not exists value jsonb;
alter table rental_management.legacy_docs add column if not exists created_at timestamptz;
alter table rental_management.legacy_docs add column if not exists updated_at timestamptz;
alter table rental_management.legacy_docs add column if not exists created_by text;
alter table rental_management.legacy_docs add column if not exists updated_by text;
alter table rental_management.legacy_docs add column if not exists deleted_at timestamptz;
alter table rental_management.legacy_docs add column if not exists legacy jsonb;
alter table rental_management.legacy_docs enable row level security;
revoke all on rental_management.legacy_docs from anon, authenticated;
grant select, insert, update, delete on rental_management.legacy_docs to authenticated;
grant all on rental_management.legacy_docs to service_role;
drop policy if exists member_select on rental_management.legacy_docs;
create policy member_select on rental_management.legacy_docs for select to authenticated using (rental_management.is_member());
drop policy if exists member_insert on rental_management.legacy_docs;
create policy member_insert on rental_management.legacy_docs for insert to authenticated with check (rental_management.is_member());
drop policy if exists member_update on rental_management.legacy_docs;
create policy member_update on rental_management.legacy_docs for update to authenticated using (rental_management.is_member()) with check (rental_management.is_member());
drop policy if exists member_delete on rental_management.legacy_docs;
create policy member_delete on rental_management.legacy_docs for delete to authenticated using (rental_management.is_member());
drop trigger if exists row_meta on rental_management.legacy_docs;
create trigger row_meta before insert or update on rental_management.legacy_docs for each row execute function rental_management.tg_row_meta();

-- ---------- 檔案（Storage） ----------
insert into storage.buckets (id, name, public) values ('rental-management', 'rental-management', false) on conflict (id) do nothing;
drop policy if exists rm_files_select on storage.objects;
create policy rm_files_select on storage.objects for select to authenticated using (bucket_id = 'rental-management' and rental_management.is_member());
drop policy if exists rm_files_insert on storage.objects;
create policy rm_files_insert on storage.objects for insert to authenticated with check (bucket_id = 'rental-management' and rental_management.is_member());
drop policy if exists rm_files_update on storage.objects;
create policy rm_files_update on storage.objects for update to authenticated using (bucket_id = 'rental-management' and rental_management.is_member());
drop policy if exists rm_files_delete on storage.objects;
create policy rm_files_delete on storage.objects for delete to authenticated using (bucket_id = 'rental-management' and rental_management.is_member());

-- 讓 API 立刻看到新的表
notify pgrst, 'reload schema';
