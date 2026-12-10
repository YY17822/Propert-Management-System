// 舊資料轉換：應收明細＋沖帳（第 3 階段 3a-2）：node tests/ledger.test.js
//   範例資料＋ 66 個情境 × 4 個日期，每位房客用 ledgerOf 產生應收和沖帳，檢查：
//   1. 每一筆應收的沖帳合計＝目前的計算（accountOf）算出的「已收」（covered）
//      押金：還沒退＝已收的押金；已退還（或轉到新合約）＝當初收到的押金合計（退的錢記在退款）
//   2. 沖帳不超過應收金額；一筆收款沖出去的不超過收款金額（扣掉其中押金前）
//   3. 轉成資料表後符合規格（型別、必填、外鍵），轉回來完全一樣
//   另外列出（只是參考，不算失敗）：每筆收款沖到房租／水電／其他的金額，跟現金報表（cashIncomeEntries）不同的房客數
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..'), DS = path.join(__dirname, 'baseline', 'datasets');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const files = [...html.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]).filter(f => /^js\/(config|core\/|logic\/|storage\/|sample)/.test(f));
const TODAYS = ['2026-06-15', '2026-12-06', '2026-12-10', '2027-03-01'];
const sets = [['範例資料', null]].concat(fs.readdirSync(DS).sort().map(f => [f, fs.readFileSync(path.join(DS, f), 'utf8')]));
let bad = 0, nCharges = 0, nAlloc = 0, cashDiff = 0, cashTenants = 0;
const CODE = `(() => {
  data = __j ? JSON.parse(__j) : migrateLeases(migratePayDeposit(migrateStays(buildSample())));
  data = normalizeData(fromTables(JSON.parse(JSON.stringify(toTables(data)))));
  const out = [], r2 = n => Math.round(n * 100) / 100;
  let cashDiff = 0;
  data.tenants.forEach(t => {
    const L = ledgerOf(t), a = accountOf_(t), f = moneyFlows_(t), items = a.items;
    if(L.charges.length !== items.length){ out.push(t.id + ' 應收筆數不同'); return; }
    const got = {}, bySrc = {};
    L.allocations.forEach(x => {
      got[x.chargeId] = (got[x.chargeId] || 0) + x.amount;
      const s = x.paymentId ? 'p:' + x.paymentId : 'r:' + x.refundId; bySrc[s] = (bySrc[s] || 0) + x.amount;
      if(!L.charges.some(c => c.id === x.chargeId)) out.push(t.id + ' 沖帳指向不存在的應收 ' + x.chargeId);
    });
    items.forEach((i, k) => {
      const c = L.charges[k], g = r2(got[c.id] || 0);
      const want = r2(i.deposit && i.refunded ? (f.depPaid[i.leaseId] || 0) : i.covered);
      if(g !== want) out.push(t.id + ' ' + c.id + ' 已收 ' + want + ' → 沖帳 ' + g);
      if(g > c.amount + 1e-6) out.push(t.id + ' ' + c.id + ' 沖帳 ' + g + ' 超過應收 ' + c.amount);
    });
    rowsWhere('payments', 'tenantId', t.id).forEach(p => { if(r2(bySrc['p:' + p.id] || 0) > p.amount + 1e-6) out.push(t.id + ' 收款 ' + p.id + ' 沖出去的超過收款金額'); });
    // 參考：每筆收款（退款）沖到房租／水電／其他的金額，跟現金報表比
    const cls = c => c.kind === 'rent' ? 'rent' : c.kind === 'elec' || c.kind === 'water' ? 'util' : 'other';
    const mine = {}, theirs = {};
    L.allocations.forEach(x => { const c = L.charges.find(y => y.id === x.chargeId); if(c.kind === 'deposit') return;
      const k = (x.paymentId || x.refundId) + '|' + cls(c); mine[k] = r2((mine[k] || 0) + x.amount); });
    cashIncomeEntries(t).filter(e => e.kind !== 'prepaid').forEach(e => { const k = e.payId + '|' + e.kind; theirs[k] = r2((theirs[k] || 0) + e.amount); });
    if(JSON.stringify(Object.entries(mine).sort()) !== JSON.stringify(Object.entries(theirs).sort())) cashDiff++;
  });
  // 存成資料表：規格檢查、轉回來一樣
  const ledger = buildLedger();
  data.charges = ledger.charges; data.allocations = ledger.allocations;
  const tb = toTables(JSON.parse(JSON.stringify(data)));
  validateAll(tb).slice(0, 5).forEach(x => out.push('規格：' + x));
  const d2 = fromTables(JSON.parse(JSON.stringify(tb)));
  const canon = x => JSON.stringify(x, (k, v) => v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);
  if(canon(d2.charges) !== canon(data.charges)) out.push('應收轉回來不一樣');
  if(canon(d2.allocations) !== canon(data.allocations)) out.push('沖帳轉回來不一樣');
  const leg = tb.charges.concat(tb.payment_allocations).filter(r => r.legacy);
  if(leg.length) out.push('有 ' + leg.length + ' 筆應收／沖帳帶 legacy：' + JSON.stringify(leg[0].legacy));
  return JSON.stringify({ out, nc: ledger.charges.length, na: ledger.allocations.length, cashDiff, nt: data.tenants.length });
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
    nCharges += r.nc; nAlloc += r.na; cashDiff += r.cashDiff; cashTenants += r.nt;
    if(r.out.length){ bad++; console.log(`✘ ${name}（今天＝${d}）`); r.out.slice(0, 6).forEach(x => console.log('    ' + x)); }
  }
}
console.log(`\n參考：${cashTenants} 位房客（含重複日期）中，${cashDiff} 位的收款沖到房租／水電／其他的金額跟現金報表不同`);
console.log(bad ? `有 ${bad} 份不同` : `✔ ${sets.length} 份資料 × ${TODAYS.length} 個日期：${nCharges} 筆應收、${nAlloc} 筆沖帳，每筆已收跟目前的計算一樣，符合資料表規格`);
process.exit(bad ? 1 : 0);
