/* =========================================================
   產生 Supabase 建表 SQL（第 6 階段 6a）
   ---------------------------------------------------------
   依據 js/core/schema.js 的 SCHEMA 產生 supabase/schema.sql。
   改了 SCHEMA 之後重跑：  node supabase/gen-sql.js
   （tests/sql.test.js 會檢查 schema.sql 有沒有跟著更新）

   做的事：
     ・建 schema rental_management 和每張表（欄位、必填、選項、外鍵）
     ・每張表開 RLS：只有「使用者名單」（members）裡啟用中的帳號能讀寫
     ・不能真的刪除（刪除＝標記 deleted_at）；只有過渡用的 legacy_docs 可以刪
     ・建立者／修改者由資料庫填（登入的帳號），不靠程式
     ・異動紀錄由資料庫自動記（trigger），程式改不了、也刪不掉
     ・檔案放在 Storage 的 rental-management（不公開，也只有名單裡的人能讀寫）
   SQL 可以重複執行：已經有的表不會重建、資料不會不見
   ========================================================= */
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(ROOT, 'js/core/schema.js'), 'utf8');
const { SCHEMA, columnsOf } = new Function(src + '\nreturn { SCHEMA, columnsOf };')();

const S = 'rental_management', BUCKET = 'rental-management';
const AUDIT_SKIP = new Set(['charges', 'legacy_docs', 'audit_log']);   // 跟 js/storage/storage.js 一樣
const READ_ONLY = new Set(['audit_log', 'members']);                    // 程式只能讀（members 在 SQL Editor 管理）
const META = ['created_at', 'updated_at', 'created_by', 'updated_by'];
const PG_TYPE = { id:'text', text:'text', int:'integer', num:'numeric', money:'numeric(14,2)', date:'date',
  ts:'timestamptz', bool:'boolean', json:'jsonb', list:'text[]', enum:'text', ref:'text' };
const q = s => "'" + String(s).replace(/'/g, "''") + "'";
const T = t => `${S}.${t}`;

// 外鍵的建立順序：被指向的表先建
const order = [], seen = new Set();
const visit = t => { if(seen.has(t)) return; seen.add(t);
  Object.values(columnsOf(t)).forEach(c => { if(c.type === 'ref' && c.to !== 'members' && c.to !== t) visit(c.to); }); order.push(t); };
Object.keys(SCHEMA).forEach(visit);

const out = [];
const L = s => out.push(s);
L(`-- =========================================================
-- 套房管理：Supabase 建表 SQL（自動產生，不要手改；改 js/core/schema.js 後執行 node supabase/gen-sql.js）
-- 用法：Supabase 後台 → SQL Editor → 貼上整份 → Run。可以重複執行。
-- =========================================================

create schema if not exists ${S};
grant usage on schema ${S} to authenticated, service_role;

-- ---------- 使用者名單 ----------
-- 登入的帳號必須在 members 裡、而且 active，才能讀寫任何資料
create table if not exists ${T('members')} (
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

create or replace function ${S}.is_member() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from ${T('members')} m
                 where m.user_id = auth.uid()::text and m.active and m.deleted_at is null);
$$;
revoke all on function ${S}.is_member() from public;
grant execute on function ${S}.is_member() to authenticated, service_role;

-- ---------- 每一筆的建立者／修改者：由資料庫填 ----------
create or replace function ${S}.tg_row_meta() returns trigger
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
create or replace function ${S}.tg_audit() returns trigger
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
  insert into ${T('audit_log')} (id, table_name, row_id, action, changed_at, changed_by, before, after)
  values ('au' || gen_random_uuid()::text, tg_table_name, coalesce(a->>'id', b->>'id'), act, now(), auth.uid()::text,
          case when act = 'insert' then null else b end, case when tg_op = 'DELETE' or (act = 'delete') then null else a end);
  return null;
end $$;
`);

for(const t of order){
  const s = SCHEMA[t], cols = columnsOf(t);
  if(t !== 'members'){
    const lines = [];
    for(const [k, c] of Object.entries(cols)){
      let d = `  ${k} ${PG_TYPE[c.type]}`;
      if(k === 'id') d += t === 'audit_log' ? ` primary key default ('au' || gen_random_uuid()::text)` : ' primary key default gen_random_uuid()::text';
      else if(c.req) d += ' not null';
      if(k === 'created_at') d += ' default now()';
      if(c.type === 'enum') d += ` check (${k} in (${c.opts.map(q).join(', ')}))`;
      if(c.type === 'ref' && c.to !== 'members') d += ` references ${T(c.to)}(id)`;
      lines.push(d);
    }
    if(t === 'app_settings') lines.push(`  check (id = 'app')`);
    L(`-- ---------- ${s.label} ----------`);
    L(`create table if not exists ${T(t)} (\n${lines.join(',\n')}\n);`);
    // 已經有的表：補上之後新增的欄位（不會刪欄位）
    for(const [k, c] of Object.entries(cols)) if(k !== 'id')
      L(`alter table ${T(t)} add column if not exists ${k} ${PG_TYPE[c.type]}${c.type === 'ref' && c.to !== 'members' ? ` references ${T(c.to)}(id)` : ''};`);
  }else L(`-- ---------- ${s.label}（上面已建） ----------`);
  if(s.prop) L(`create index if not exists ${t}_property_idx on ${T(t)} (property_id);`);
  if(t === 'rooms') L(`create unique index if not exists rooms_code_uq on ${T('rooms')} (property_id, code) where deleted_at is null;   -- 同一棟房號不能重複`);
  if(t === 'audit_log') L(`create index if not exists audit_log_row_idx on ${T('audit_log')} (table_name, row_id);\ncreate index if not exists audit_log_time_idx on ${T('audit_log')} (changed_at desc);`);

  // 權限
  L(`alter table ${T(t)} enable row level security;`);
  L(`revoke all on ${T(t)} from anon, authenticated;`);
  const grants = READ_ONLY.has(t) ? 'select' : t === 'legacy_docs' ? 'select, insert, update, delete' : 'select, insert, update';
  L(`grant ${grants} on ${T(t)} to authenticated;\ngrant all on ${T(t)} to service_role;`);
  const pol = (name, body) => L(`drop policy if exists ${name} on ${T(t)};\ncreate policy ${name} on ${T(t)} ${body};`);
  pol('member_select', t === 'members'
    ? `for select to authenticated using (user_id = auth.uid()::text or ${S}.is_member())`
    : `for select to authenticated using (${S}.is_member())`);
  if(!READ_ONLY.has(t)){
    pol('member_insert', `for insert to authenticated with check (${S}.is_member())`);
    pol('member_update', `for update to authenticated using (${S}.is_member()) with check (${S}.is_member())`);
  }
  if(t === 'legacy_docs') pol('member_delete', `for delete to authenticated using (${S}.is_member())`);

  // trigger
  if(t !== 'audit_log') L(`drop trigger if exists row_meta on ${T(t)};\ncreate trigger row_meta before insert or update on ${T(t)} for each row execute function ${S}.tg_row_meta();`);
  if(!AUDIT_SKIP.has(t)) L(`drop trigger if exists audit on ${T(t)};\ncreate trigger audit after insert or update or delete on ${T(t)} for each row execute function ${S}.tg_audit();`);
  L('');
}

L(`-- ---------- 檔案（Storage） ----------
insert into storage.buckets (id, name, public) values (${q(BUCKET)}, ${q(BUCKET)}, false) on conflict (id) do nothing;
drop policy if exists rm_files_select on storage.objects;
create policy rm_files_select on storage.objects for select to authenticated using (bucket_id = ${q(BUCKET)} and ${S}.is_member());
drop policy if exists rm_files_insert on storage.objects;
create policy rm_files_insert on storage.objects for insert to authenticated with check (bucket_id = ${q(BUCKET)} and ${S}.is_member());
drop policy if exists rm_files_update on storage.objects;
create policy rm_files_update on storage.objects for update to authenticated using (bucket_id = ${q(BUCKET)} and ${S}.is_member());
drop policy if exists rm_files_delete on storage.objects;
create policy rm_files_delete on storage.objects for delete to authenticated using (bucket_id = ${q(BUCKET)} and ${S}.is_member());

-- 讓 API 立刻看到新的表
notify pgrst, 'reload schema';
`);

const file = path.join(__dirname, 'schema.sql'), text = out.join('\n');
if(require.main === module){ fs.writeFileSync(file, text); console.log('已產生', path.relative(ROOT, file), `（${order.length} 張表）`); }
module.exports = { generate: () => text, tables: order };
