// 開檔時的舊資料轉換：應收明細＋沖帳（第 3 階段）：node tests/ledger.test.js
//   範例資料＋ 66 個情境 × 4 個日期，開檔（normalizeData → migrateLedger）後檢查：
//   1. 轉過的標記（ledgerV）；收款不再有「其中押金」（改成沖到押金那筆）
//   2. 存起來的應收跟產生器的結果一樣（同步時沒有要加、要改、要拿掉、沒跟著改的）
//   3. 沖帳不超過應收金額；一筆收款沖出去的不超過收款金額；沖帳指向的應收、收款、退款都存在
//   4. 轉成資料表符合規格（型別、必填、外鍵），轉回來一樣；再開一次不會重新轉換（沖帳不變）
//   每一筆已收、欠款、報表數字跟改結構前一樣：由 tests/baseline.js 檢查
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..'), DS = path.join(__dirname, 'baseline', 'datasets');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const files = [...html.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]).filter(f => /^js\/(config|core\/|logic\/|storage\/|sample)/.test(f));
const TODAYS = ['2026-06-15', '2026-12-06', '2026-12-10', '2027-03-01'];
const sets = [['範例資料', null]].concat(fs.readdirSync(DS).sort().map(f => [f, fs.readFileSync(path.join(DS, f), 'utf8')]));
let bad = 0, nCharges = 0, nAlloc = 0;
const CODE = `(() => {
  data = __j ? JSON.parse(__j) : migrateLeases(migratePayDeposit(migrateStays(buildSample())));
  data = normalizeData(fromTables(JSON.parse(JSON.stringify(toTables(data)))));
  const out = [], r2 = n => Math.round(n * 100) / 100;
  if(data.ledgerV !== 1) out.push('沒有轉過的標記 ledgerV');
  const withDep = data.payments.filter(p => 'deposit' in p);
  if(withDep.length) out.push(withDep.length + ' 筆收款還有「其中押金」');
  const chg = new Map(data.charges.map(c => [c.id, c])), pays = new Map(data.payments.map(p => [p.id, p])), refs = new Set((data.refunds || []).map(r => r.id));
  withCalcCache(() => data.tenants.forEach(t => {
    const p = planSync(t);
    ['add', 'update', 'remove', 'kept'].forEach(k => { if(p[k].length) out.push(t.id + ' 同步時有 ' + p[k].length + ' 筆' + k); });
  }));
  const toC = {}, fromP = {};
  data.allocations.forEach(a => {
    if(!chg.has(a.chargeId)) out.push('沖帳指向不存在的應收 ' + a.chargeId);
    if(a.paymentId ? !pays.has(a.paymentId) : !refs.has(a.refundId)) out.push('沖帳指向不存在的收款／退款 ' + a.id);
    if(!(a.amount > 0)) out.push('沖帳金額不是正數 ' + a.id);
    toC[a.chargeId] = (toC[a.chargeId] || 0) + a.amount;
    if(a.paymentId) fromP[a.paymentId] = (fromP[a.paymentId] || 0) + a.amount;
  });
  Object.entries(toC).forEach(([id, v]) => { const c = chg.get(id); if(c && r2(v) > c.amount + 1e-6) out.push(id + ' 沖帳 ' + r2(v) + ' 超過應收 ' + c.amount); });
  Object.entries(fromP).forEach(([id, v]) => { const p = pays.get(id); if(p && r2(v) > p.amount + 1e-6) out.push('收款 ' + id + ' 沖出去的超過收款金額'); });
  const canon = x => JSON.stringify(x, (k, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);
  const tb = toTables(JSON.parse(JSON.stringify(data)));
  validateAll(tb).slice(0, 5).forEach(x => out.push('規格：' + x));
  const leg = tb.charges.concat(tb.payment_allocations).filter(r => r.legacy);
  if(leg.length) out.push('有 ' + leg.length + ' 筆應收／沖帳帶 legacy：' + JSON.stringify(leg[0].legacy));
  const d2 = normalizeData(fromTables(JSON.parse(JSON.stringify(tb))));
  if(canon(d2.charges) !== canon(data.charges)) out.push('應收轉回來不一樣');
  if(canon(d2.allocations) !== canon(data.allocations)) out.push('再開一次，沖帳不一樣（不應該重新轉換）');
  return JSON.stringify({ out, nc: data.charges.length, na: data.allocations.length });
})()`;
for(const d of TODAYS){
  const RD = Date, fixed = new RD(d + 'T10:00:00').getTime();
  class FD extends RD { constructor(...a){ if(a.length) super(...a); else super(fixed); } static now(){ return fixed; } }
  const ctx = { console, Date: FD, Math, JSON, localStorage: { getItem: () => null, setItem(){} }, document: { querySelector: () => null }, window: { addEventListener(){} } };
  vm.createContext(ctx);
  files.forEach(f => vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f }));
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/ui/pages/account.js'), 'utf8').match(/^const REFUND_KINDS\s*=.*$/m)[0], ctx);
  for(const [name, json] of sets){
    ctx.__j = json;
    const r = JSON.parse(vm.runInContext(CODE, ctx));
    nCharges += r.nc; nAlloc += r.na;
    if(r.out.length){ bad++; console.log(`✘ ${name}（今天＝${d}）`); r.out.slice(0, 6).forEach(x => console.log('    ' + x)); }
  }
}
console.log(bad ? `\n有 ${bad} 份不同` : `\n✔ ${sets.length} 份資料 × ${TODAYS.length} 個日期：開檔轉換出 ${nCharges} 筆應收、${nAlloc} 筆沖帳，跟產生器一致、符合資料表規格，再開一次不會重新轉換`);
process.exit(bad ? 1 : 0);
