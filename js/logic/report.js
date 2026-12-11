/* =========================================================
   計算：報表（權責、按應收日、現金）
   ========================================================= */
// 支出已付金額：paidOf（js/logic/expenses.js，第 3 階段起＝付款沖帳合計）   // accrual 權責（按月攤提）／ due 按應收日／ cash 現金

// 權責：把一期房租攤到它涵蓋的每個月
//   1. 先按「租期月份」平均分：年繳 $84,000 → 12 個租期月，每月 $7,000；季繳 → 3 個租期月
//   2. 租期月如果跨兩個日曆月（例如 10/15～11/14），再依天數拆給兩個月
function amortize(p, n){
  const subs = [];
  for(let i = 0; i < n; i++){
    const f = addMonths(p.from, i); if(f > p.to) break;
    const end = addDays(addMonths(p.from, i+1), -1), tt = end < p.to ? end : p.to;
    subs.push({ f, t: tt, w: (daysBetween(f, tt) + 1) / (daysBetween(f, end) + 1) });
  }
  // 每個租期月的權重：整月＝1，最後不足一月＝天數比例（年繳只租 6 個月 → 攤 6 個月，不會每月多攤）
  const wSum = subs.reduce((a,sb) => a + sb.w, 0), out = [];
  subs.forEach(sb => {
    const per = p.amount * sb.w / wSum;
    const total = daysBetween(sb.f, sb.t) + 1;
    let cur = sb.f;
    while(cur <= sb.t){
      const monthEnd = addDays(addMonths(cur.slice(0,7) + '-01', 1), -1);
      const segEnd = monthEnd < sb.t ? monthEnd : sb.t;
      out.push({ date: cur, amount: per * (daysBetween(cur, segEnd) + 1) / total });
      cur = addDays(segEnd, 1);
    }
  });
  // 四捨五入，誤差補在最後一段，確保加總等於原本金額
  let used = 0;
  out.forEach((o, i) => { o.amount = i === out.length - 1 ? p.amount - used : Math.round(o.amount); used += o.amount; });
  return out;
}
const roomOfTenant = t => lastRoomOf(t) || '未指定';
// 房租期別（所有合約）：房租收入算在合約租的那間房
function rentPeriodsForReport(t){
  return leasesOf(t.id).flatMap(l => rentPeriods(l).map(p => ({ ...p, lease: l })));
}
// 現金報表：照沖帳紀錄，每一筆收款（退款）沖到哪幾筆應收，就在那天算那幾筆的收入（房租、水電費、其他收入）
//   沒沖到應收的錢算預收；退還多收的錢從預收扣掉（負數）
//   押金不算收入（沖押金的沖帳不列）；退押金時扣款、抵扣欠款＝用那筆退款沖，在退款那天算收入
//   每一筆收款（退款）進來的錢（不含押金）：
//     收款：金額－沖到押金的；退押金：押金實收－實際退還－沖到（新合約）押金的；退還多收的錢、其他退款：－退還金額
//   回傳的每一筆帶 payId：哪一筆收款（退款）（對帳流水帳標房號用）
function cashIncomeEntries(t){
  const L = ledgerFor(t), item = new Map(L.charges.map((c, k) => [c.id, L.items[k]]));
  const out = [], room = roomOfTenant(t), date = {}, inflow = {}, used = {}, order = [];
  const src = [];
  rowsWhere('payments', 'tenantId', t.id).forEach(p => src.push({ id: p.id, date: p.date, amt: p.amount - allocatedFrom({ paymentId: p.id }, true) }));
  rowsWhere('refunds', 'tenantId', t.id).forEach(r => src.push({ id: r.id, date: r.date, amt: r.kind === 'deposit'
    ? (Number(r.deposit) || 0) - (Number(r.payout) || 0) - allocatedFrom({ refundId: r.id }, true) : -(Number(r.payout) || 0) }));
  src.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0)
    .forEach(x => { inflow[x.id] = x.amt; used[x.id] = 0; date[x.id] = x.date; order.push(x.id); });
  L.allocations.forEach(a => {
    const i = item.get(a.chargeId); if(!i || i.deposit) return;
    const id = a.paymentId || a.refundId, d = date[id], use = a.amount;
    used[id] = (used[id] || 0) + use;
    out.push({ ...(i.type === '房租' ? { date:d, kind:'rent', amount:use, room: (leaseById(i.leaseId) || {}).roomId || room, sub:t.name }
           : i.type === '押金扣款' || i.type === '違約金' ? { date:d, kind:'other', amount:use, room: (leaseById(i.leaseId) || {}).roomId || room, sub:i.type }
           : { date:d, kind:'util', amount:use, room: i.roomId || room, sub:i.type }), payId:id });
  });
  order.forEach(id => {
    const left = inflow[id] - (used[id] || 0);
    if(left) out.push({ date:date[id], kind:'prepaid', amount:left, room: roomAt(t, date[id]) || room, sub:t.name, payId:id });
  });
  return out;
}
// 依天數把一筆金額攤到各個日曆月（起迄日都包含）
function splitByDays(from, to, amount){
  if(!from || !to || to < from) return [{ date: from || to, amount }];
  const total = daysBetween(from, to) + 1, out = [];
  let cur = from, used = 0;
  while(cur <= to){
    const monthEnd = addDays(addMonths(cur.slice(0,7) + '-01', 1), -1);
    const segEnd = monthEnd < to ? monthEnd : to;
    const last = segEnd === to;
    const amt = last ? amount - used : Math.round(amount * (daysBetween(cur, segEnd) + 1) / total);
    used += amt; out.push({ date: cur, amount: amt });
    cur = addDays(segEnd, 1);
  }
  return out;
}
// 依目前的看法，整理出所有收支項目
//   pids：要算哪幾棟（物件編號陣列；第 4 階段 4e）；沒給＝目前這棟。每一筆帶 pid（屬於哪一棟）
function reportEntries(basis, pids){   // basis：accrual 權責／due 按應收日／cash 現金（由報表畫面傳入）
  const cash = basis === 'cash', due = basis === 'due', out = [], R = propOf();
  const inP = pid => pids ? pids.includes(pid) : isHere(pid);
  const mark = (from, pid) => { for(let i = from; i < out.length; i++) out[i].pid = pid; };
  data.tenants.filter(t => inP(R.tenant(t))).forEach(t => {
    const from = out.length;
    try { reportTenant(t); } finally { mark(from, R.tenant(t)); }
  });
  function reportTenant(t){
    const room = roomOfTenant(t);
    if(cash){ out.push(...cashIncomeEntries(t)); return; }
    // 房租
    rentPeriodsForReport(t).forEach(p => {
      const rRoom = p.lease.roomId || room;
      if(due) out.push({ date:p.from, kind:'rent', amount:p.amount, room:rRoom, sub:t.name });
      else amortize(p, p.months || 1).forEach(seg => out.push({ date:seg.date, kind:'rent', amount:seg.amount, room:rRoom, sub:t.name }));
    });
    // 水電費：按應收日 → 算在收款日；權責 → 依抄表期間的天數攤到各月
    // 押金扣款、違約金：算在那份合約的房間（換房後，舊合約的違約金算在舊房間）
    chargesOf(t).filter(i => i.type === '押金扣款' || i.type === '違約金').forEach(i => out.push({ date:i.due, kind:'other', amount:i.amount, room: (leaseById(i.leaseId) || {}).roomId || room, sub:i.type }));
    chargesOf(t).filter(i => i.reading).forEach(i => {
      if(t.archived && t.archivedAt && i.reading.fromDate >= t.archivedAt) return;
      const uRoom = i.roomId || room;   // 水電費算在產生費用的那間房
      if(due) out.push({ date:i.due, kind:'util', amount:i.amount, room:uRoom, sub:i.type });
      else splitByDays(i.reading.fromDate, addDays(i.reading.date, -1), i.amount)
             .forEach(seg => out.push({ date:seg.date, kind:'util', amount:seg.amount, room:uRoom, sub:i.type }));
    });
  }
  // 支出：現金 → 每一筆付款，照沖帳算在付款那天（見 expenseCashEntries）；權責、按應收日 → 支出金額
  const expOf = cat => (data.expenses || []).filter(x => x.category === cat && inP(R.expense(x)));
  const each = (cat, fn) => expOf(cat).forEach(x => { const f = out.length; fn(x); mark(f, R.expense(x)); });
  if(cash) out.push(...expenseCashEntries(inP));
  else {
    each('equipment', x => out.push({ date:x.date, kind:'equip', amount: Number(x.amount)||0, room:x.location, sub:x.item }));   // 設備購置（4b 起是支出）
    each('maint', m => out.push({ date:m.date, kind:rptKind(m), amount: Number(m.amount)||0, room:m.location, sub:m.type }));
    each('opex', x => out.push({ date:x.date, kind:rptKind(x), amount: Number(x.amount)||0, room:'', sub:x.type }));
    // 帳單：權責 → 依帳單期間攤；按應收日 → 帳單日期
    each('bill', b => {
      const room = b.location || '全棟';
      if(due || !b.from || !b.to) out.push({ date:b.date, kind:'bill', amount:Number(b.amount)||0, room, sub:b.type });
      else splitByDays(b.from, b.to, Number(b.amount)||0).forEach(seg => out.push({ date:seg.date, kind:'bill', amount:seg.amount, room, sub:b.type }));
    });
  }
  return out.filter(e => e.amount && e.date);
}
// 現金報表的支出：每一筆付款，照沖帳算在付款那天（類別、位置看沖到的那筆支出）；沒沖到支出的部分算管銷「未沖銷付款」
function expenseCashEntries(inP = isHere){
  const out = [], byId = new Map((data.expenses || []).map(m => [m.id, m])), R = propOf();
  (data.expensePayments || []).filter(p => inP(R.expensePayment(p))).forEach(p => {
    const pid = R.expensePayment(p);
    let used = 0;
    rowsWhere('expenseAllocations', 'paymentId', p.id).forEach(a => {
      const m = byId.get(a.expenseId); if(!m) return;
      used += a.amount;
      out.push({ date:p.date, kind: rptKind(m), amount:a.amount,
                 room: m.category === 'bill' ? (m.location || '全棟') : m.category === 'opex' ? '' : (m.location || ''), sub: m.category === 'equipment' ? m.item : m.type, pid });
    });
    if(p.amount - used) out.push({ date:p.date, kind:'opex', amount:p.amount - used, room:'', sub:'未沖銷付款', pid });
  });
  return out;
}
const isIncome = k => k === 'rent' || k === 'util' || k === 'prepaid' || k === 'other';
// 報表的支出種類：內建四類（順序固定：設備、維護整修、管銷、帳單），再接使用者新增的大類別（依設定的順序）
//   kind：內建的 equip／maint／opex／bill；新增的＝大類別的 key。名稱跟著設定（設備購置沒改名時照舊叫「設備」）
const rptKind = x => isCustomCat(expKey(x)) ? expKey(x) : ({ maint:'maint', opex:'opex', bill:'bill', equipment:'equip' })[x.category] || 'opex';
function expKinds(){
  const lb = k => expCatLabel(k);
  return [['equip', lb('equipment') === '設備購置' ? '設備' : lb('equipment')], ['maint', lb('maint')], ['opex', lb('opex')], ['bill', lb('bill')],
          ...expCatList().filter(c => !c.builtin).map(c => [c.key, c.label])];
}
// 新增的大類別中，比照維護整修（記位置）的那幾個：報表「各位置收支」也列出來
const locKinds = () => expCatList().filter(c => !c.builtin && c.base === 'maint').map(c => [c.key, c.label]);
