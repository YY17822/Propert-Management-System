// 應收產生器測試（第 3 階段）：node tests/charges.test.js
//   範例資料＋ 66 個情境 × 4 個日期：每位房客產生的應收
//   1. key（產生來源）不重複  2. 每一筆的種類、應收日、金額、說明跟原本的計算（chargesOf）一樣（押金除外：金額固定是合約押金）
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..'), DS = path.join(__dirname, 'baseline', 'datasets');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const files = [...html.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]).filter(f => /^js\/(config|core\/|logic\/|storage\/|sample)/.test(f));
const TODAYS = ['2026-06-15', '2026-12-06', '2026-12-10', '2027-03-01'];
const sets = [['範例資料', null]].concat(fs.readdirSync(DS).sort().map(f => [f, fs.readFileSync(path.join(DS, f), 'utf8')]));
let bad = 0, total = 0;
for(const d of TODAYS){
  const RD = Date, fixed = new RD(d + 'T10:00:00').getTime();
  class FD extends RD { constructor(...a){ if(a.length) super(...a); else super(fixed); } static now(){ return fixed; } }
  const ctx = { console, Date: FD, Math, JSON, localStorage: { getItem: () => null, setItem(){} }, document: { querySelector: () => null }, window: { addEventListener(){} } };
  vm.createContext(ctx);
  files.forEach(f => vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx));
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/ui/pages/account.js'), 'utf8').match(/^const REFUND_KINDS\s*=.*$/m)[0], ctx);
  for(const [name, json] of sets){
    ctx.__j = json;
    const r = JSON.parse(vm.runInContext(`(() => {
      data = __j ? JSON.parse(__j) : migrateLeases(migratePayDeposit(migrateStays(buildSample())));
      data = normalizeData(fromTables(JSON.parse(JSON.stringify(toTables(data)))));
      const out = [];
      data.tenants.forEach(t => {
        const gen = generateCharges(t), old = chargesOf_(t), keys = new Set();
        gen.forEach(c => { if(keys.has(c.key)) out.push(t.id + ' key 重複：' + c.key); keys.add(c.key); });
        if(gen.length !== old.length) out.push(t.id + ' 筆數不同 ' + old.length + '→' + gen.length);
        old.forEach((i, k) => { const c = gen[k]; if(!c) return;
          const amt = i.deposit ? i.origAmount : i.amount;
          if(c.dueDate !== i.due || c.amount !== amt || (!i.deposit && c.description !== i.desc)) out.push(t.id + ' 第 ' + k + ' 筆不同：' + JSON.stringify([i.type, i.due, amt]) + ' → ' + JSON.stringify([c.kind, c.dueDate, c.amount])); });
      });
      return JSON.stringify({ out, n: data.tenants.reduce((a, t) => a + generateCharges(t).length, 0) });
    })()`, ctx));
    total += r.n;
    if(r.out.length){ bad++; console.log(`✘ ${name}（今天＝${d}）`); r.out.slice(0, 5).forEach(x => console.log('    ' + x)); }
  }
}
console.log(bad ? `\n有 ${bad} 份不同` : `\n✔ ${sets.length} 份資料 × ${TODAYS.length} 個日期、共 ${total} 筆應收：key 不重複，金額、日期跟原本的計算一樣`);
process.exit(bad ? 1 : 0);
