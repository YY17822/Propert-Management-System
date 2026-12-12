/* 第 6 階段 6a：Supabase 建表 SQL
   檢查 supabase/schema.sql 跟 js/core/schema.js 一致（改了 SCHEMA 忘了重產會失敗）
   執行：node tests/sql.test.js */
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const gen = require(path.join(ROOT, 'supabase/gen-sql.js'));
const src = fs.readFileSync(path.join(ROOT, 'js/core/schema.js'), 'utf8');
const { DB_TABLES, dbColumnsOf: columnsOf } = new Function(src + '\nreturn { DB_TABLES, dbColumnsOf };')();   // 資料庫的表和欄位（6d 起沒有 legacy_docs、legacy）
let pass = 0, fail = 0;
const ok = (c, m) => { if(c) pass++; else { fail++; console.log('✗', m); } };

const text = gen.generate();
const file = fs.readFileSync(path.join(ROOT, 'supabase/schema.sql'), 'utf8');
ok(text === file, 'supabase/schema.sql 不是最新的：請執行 node supabase/gen-sql.js');

for(const t of DB_TABLES){
  ok(new RegExp(`create table if not exists rental_management\\.${t} \\(`).test(text), `${t}：有建表`);
  ok(text.includes(`alter table rental_management.${t} enable row level security;`), `${t}：有開 RLS`);
  ok(text.includes(`drop policy if exists member_select on rental_management.${t};`), `${t}：有讀取權限規則`);
  for(const k of Object.keys(columnsOf(t))) ok(new RegExp(`\\n  ${k} `).test(text), `${t}.${k}：有欄位`);
}
// 被指向的表要先建
const pos = t => text.indexOf(`create table if not exists rental_management.${t} (`);
for(const t of DB_TABLES) for(const c of Object.values(columnsOf(t)))
  if(c.type === 'ref' && c.to !== 'members' && c.to !== t) ok(pos(c.to) < pos(t), `${c.to} 要在 ${t} 之前建`);
// 不給沒登入的人任何權限；不能真的刪除
ok(!/grant [^;]* to anon/.test(text), '沒有給 anon 權限');
ok(!/member_delete/.test(text) && !/grant [^;]*delete[^;]* to authenticated/.test(text), '程式不能真的刪除任何表');
ok(/grant select on rental_management\.audit_log to authenticated;/.test(text), '異動紀錄程式只能讀');
ok(/grant select on rental_management\.members to authenticated;/.test(text), '使用者名單程式只能讀');
ok(!text.includes('create trigger audit after insert or update or delete on rental_management.charges'), '應收不記異動（跟本機一樣）');
ok(text.includes('rooms_code_uq'), '同一棟房號不能重複');
ok(/create table if not exists rental_management\.change_log/.test(text) && /grant select on rental_management\.change_log to authenticated;/.test(text), '變動記錄：程式只能讀');
for(const t of DB_TABLES) ok(text.includes(`create trigger change_log after insert or update or delete on rental_management.${t} for each statement`) === (t !== 'audit_log'), `${t}：變動記錄`);

// 正式版清理（6d）：不建 legacy_docs 表、legacy 欄位；已經有的先搬檔案上傳日、檢查沒有其他內容，再拿掉
const body = text.slice(0, text.indexOf('-- ---------- 正式版清理'));
ok(!/legacy/.test(body), '建表的部分沒有 legacy_docs、legacy 欄位');
const iMove = text.indexOf('uploaded_on = coalesce(uploaded_on'), iGuard = text.indexOf('raise exception'), iDrop = text.indexOf('drop column if exists legacy');
ok(iMove > 0 && iGuard > iMove && iDrop > iGuard, '清理順序：先搬檔案上傳日 → 檢查 legacy 沒有其他內容（有就停下來）→ 才拿掉');
ok(DB_TABLES.every(t => text.includes(`alter table rental_management.${t} drop column if exists legacy;`)), '每張表都拿掉 legacy 欄位');
ok(text.includes('drop table if exists rental_management.legacy_docs;'), '拿掉 legacy_docs 表');
ok(text.includes("'{billTypesLoan,uploadedAt,uploadedTs}'"), '可以拿掉的只有程式會補上的記號、已搬走的上傳日');

console.log(`sql.test：${pass} 項通過${fail ? `，${fail} 項失敗` : ''}`);
if(fail) process.exitCode = 1;
