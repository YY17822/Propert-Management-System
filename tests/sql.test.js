/* 第 6 階段 6a：Supabase 建表 SQL
   檢查 supabase/schema.sql 跟 js/core/schema.js 一致（改了 SCHEMA 忘了重產會失敗）
   執行：node tests/sql.test.js */
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const gen = require(path.join(ROOT, 'supabase/gen-sql.js'));
const src = fs.readFileSync(path.join(ROOT, 'js/core/schema.js'), 'utf8');
const { SCHEMA, columnsOf } = new Function(src + '\nreturn { SCHEMA, columnsOf };')();
let pass = 0, fail = 0;
const ok = (c, m) => { if(c) pass++; else { fail++; console.log('✗', m); } };

const text = gen.generate();
const file = fs.readFileSync(path.join(ROOT, 'supabase/schema.sql'), 'utf8');
ok(text === file, 'supabase/schema.sql 不是最新的：請執行 node supabase/gen-sql.js');

for(const t of Object.keys(SCHEMA)){
  ok(new RegExp(`create table if not exists rental_management\\.${t} \\(`).test(text), `${t}：有建表`);
  ok(text.includes(`alter table rental_management.${t} enable row level security;`), `${t}：有開 RLS`);
  ok(text.includes(`drop policy if exists member_select on rental_management.${t};`), `${t}：有讀取權限規則`);
  for(const k of Object.keys(columnsOf(t))) ok(new RegExp(`\\n  ${k} `).test(text), `${t}.${k}：有欄位`);
}
// 被指向的表要先建
const pos = t => text.indexOf(`create table if not exists rental_management.${t} (`);
for(const t of Object.keys(SCHEMA)) for(const c of Object.values(columnsOf(t)))
  if(c.type === 'ref' && c.to !== 'members' && c.to !== t) ok(pos(c.to) < pos(t), `${c.to} 要在 ${t} 之前建`);
// 不給沒登入的人任何權限；不能真的刪除（legacy_docs 除外）
ok(!/grant [^;]* to anon/.test(text), '沒有給 anon 權限');
ok((text.match(/member_delete on/g) || []).length === 2, '只有 legacy_docs 可以刪除');   // drop + create
ok(/grant select on rental_management\.audit_log to authenticated;/.test(text), '異動紀錄程式只能讀');
ok(/grant select on rental_management\.members to authenticated;/.test(text), '使用者名單程式只能讀');
ok(!text.includes('create trigger audit after insert or update or delete on rental_management.charges'), '應收不記異動（跟本機一樣）');
ok(text.includes('rooms_code_uq'), '同一棟房號不能重複');
ok(/create table if not exists rental_management\.change_log/.test(text) && /grant select on rental_management\.change_log to authenticated;/.test(text), '變動記錄：程式只能讀');
for(const t of Object.keys(SCHEMA)) ok(text.includes(`create trigger change_log after insert or update or delete on rental_management.${t} for each statement`) === (t !== 'audit_log'), `${t}：變動記錄`);

console.log(`sql.test：${pass} 項通過${fail ? `，${fail} 項失敗` : ''}`);
if(fail) process.exitCode = 1;
