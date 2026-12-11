/* =========================================================
   應收產生器（第 3 階段）
   ---------------------------------------------------------
   依租約、入住、抄表、退款，算出「應該有的應收」；每一筆帶固定的 key（產生來源），
   之後跟已存的應收（data.charges）用 key 比對：新的加上、變了的（沒沖過帳、沒手動改過）更新、多的拿掉
     rent|租約|期別起日      房租（每一期）
     dep|租約                押金
     pen|租約                違約金
     ded|退款                退押金時的扣款
     util|表|抄表            水電費（表＝elec:101、water:101）
   產生的規則（房租期別、不足一期、續住、續約改週期、水電交接）沿用原本的 chargesOf；
   差別：押金的金額固定是合約押金（退押金不改應收，退還的錢記在退款）
   ========================================================= */
const CHARGE_KIND = { '房租':'rent', '押金':'deposit', '押金扣款':'deposit_deduct', '違約金':'penalty', '電費':'elec', '水費':'water' };
function chargeKey(i){
  if(i.type === '房租') return `rent|${i.leaseId}|${i.period.from}`;
  if(i.type === '押金') return `dep|${i.leaseId}`;
  if(i.type === '違約金') return `pen|${i.leaseId}`;
  if(i.type === '押金扣款') return `ded|${i.refundId}`;
  if(i.reading) return `util|${i.kind}:${meterKey(i.roomId)}|${i.reading.id}`;   // 表的代號：4c 以前的房間＝房號（跟以前存的一樣）
  return `other|${i.leaseId}|${i.due}|${i.type}`;
}
// 某位房客應該有的應收（依應收日排序）
//   items：原本的計算（chargesOf_）的結果；沒給就重新算。回傳的順序跟 items 一樣（第 k 筆對應第 k 筆）
function generateCharges(t, items){
  const leases = leasesOf(t.id), multi = leases.length > 1;
  return (items || chargesOf_(t)).map(i => {
    const l = leaseById(i.leaseId) || {};
    const c = { key: chargeKey(i), kind: CHARGE_KIND[i.type] || 'other', leaseId: i.leaseId, tenantId: t.id,
                roomId: i.roomId || l.roomId || '', dueDate: i.due, amount: i.deposit ? i.origAmount : i.amount };
    if(i.period){ c.periodFrom = i.period.from; c.periodTo = i.period.to;
      if(i.period.adjusted) c.originalAmount = i.period.suggested; }      // 單期自訂金額：記下原本的建議金額
    if(i.reading){ c.periodFrom = i.reading.fromDate; c.periodTo = i.reading.date; c.meterReadingId = `${i.kind}:${meterKey(i.roomId)}|${i.reading.id}`; c.usage = i.reading.usage; c.rate = i.rate; }
    c.description = i.deposit ? (multi ? `【${roomCode(l.roomId) || '—'}】押金` : '押金') : i.desc;
    return c;
  });
}

/* =========================================================
   舊資料轉換：應收明細＋沖帳（第 3 階段 3a-2）
   ---------------------------------------------------------
   照目前的算法（chargesOf_、moneyFlows、accountOf）一次產生某位房客的應收和沖帳，
   轉換後每一筆應收「已收多少」跟目前畫面上看到的完全一樣。
   3a-2 寫好轉換、用測試確認（tests/ledger.test.js）；3a-3 起計算改讀它（ledgerFor）、存檔時寫進資料表。
   應收：
     編號＝'c:' + 產生來源（key），之後重新產生時用 key 對回同一筆
     押金的金額＝合約押金（已退還也一樣；退的錢記在退款）
   沖帳（每一筆：哪筆收款或退款、沖哪筆應收、沖多少；編號＝'a:' + 應收編號 + '|p:收款' 或 '|r:退款'）：
     押金：收款裡的「其中押金」沖那份合約的押金；換房轉押金＝用退款沖新合約的押金
     其他應收：照 accountOf 的順序（舊合約先、同一份合約依應收日）一筆一筆沖
       錢依日期先後進來，每一筆收款沖「最前面還沒沖完」的應收；
       退押金時扣款、抵扣欠款的部分＝用那筆退款沖（押金扣款、欠款）；
       退還多收的錢（負數）先扣沒沖掉的預收，不夠才從最後沖的那幾筆收回
       → 最後沖掉的總額＝accountOf 的 left，順序也一樣，所以每一筆已收多少都不變
   3a-4 起只在開檔時轉換一次（migrateLedger），之後收款、退款直接寫沖帳
   ========================================================= */
const chargeRowId = key => 'c:' + key;
// 產生器的一筆 → 應收明細的一筆（空白的欄位不放）
function chargeRow(c){
  const { key, ...rest } = c, row = { id: chargeRowId(key), genKey: key };
  Object.entries(rest).forEach(([k, v]) => { if(v !== '' && v != null) row[k] = v; });
  return row;
}
//   items：原本的計算（chargesOf）的結果；沒給就重新算。回傳的 charges 跟 items 一一對應（第 k 筆對第 k 筆）
function ledgerOf(t, items){
  items = items || chargesOf_(t);
  const gen = generateCharges(t, items), f = moneyFlows(t);
  const charges = gen.map(chargeRow);
  const alloc = new Map();                                  // 'a:應收|p:收款' → 沖帳那一筆
  const add = (chargeId, src, amt) => {
    if(!(amt > 0)) return;
    const id = 'a:' + chargeId + '|' + (src.paymentId ? 'p:' + src.paymentId : 'r:' + src.refundId);
    const a = alloc.get(id) || alloc.set(id, { id, ...src, chargeId, amount: 0 }).get(id);
    a.amount += amt;
  };
  // 押金
  const depCharge = {};
  gen.forEach((c, k) => { if(items[k].deposit) depCharge[c.leaseId] = charges[k].id; });
  Object.entries(f.depOfPay).forEach(([pid, amt]) => add(depCharge[f.depLeaseOfPay[pid]], { paymentId: pid }, amt));
  Object.entries(f.depInto).forEach(([rid, x]) => add(depCharge[x.to], { refundId: rid }, x.amount));
  // 其他應收：accountOf 的順序
  const order = {};
  leasesOf(t.id).forEach((l, k) => order[l.id] = k);
  const queue = items.map((i, k) => ({ i, k })).filter(x => !x.i.deposit)
    .sort((a, b) => ((order[a.i.leaseId] ?? 0) - (order[b.i.leaseId] ?? 0)) || (a.k - b.k))
    .map(x => ({ id: charges[x.k].id, left: Math.max(0, x.i.amount) }));
  const total = queue.reduce((a, q) => a + q.left, 0), made = [];   // made：沖過的（收回時從最後一筆開始）
  let run = 0, done = 0, pos = 0;                           // run：目前為止進來的錢；done：已經沖掉的
  f.events.forEach(e => {
    run += e.amount;
    const target = Math.max(0, Math.min(run, total));
    if(target > done){                                      // 多了錢：用這一筆沖
      let m = target - done; done = target;
      const src = e.src === 'pay' ? { paymentId: e.id } : { refundId: e.id };
      while(m > 0 && pos < queue.length){
        const q = queue[pos];
        if(q.left <= 0){ pos++; continue; }
        const use = Math.min(q.left, m); q.left -= use; m -= use;
        made.push({ pos, src, amt: use });
      }
    } else if(target < done){                               // 少了錢（退還多收的錢）：從最後沖的那幾筆收回
      let back = done - target; done = target;
      while(back > 0 && made.length){
        const x = made[made.length - 1], use = Math.min(x.amt, back);
        x.amt -= use; back -= use; queue[x.pos].left += use; pos = Math.min(pos, x.pos);
        if(!x.amt) made.pop();
      }
    }
  });
  made.forEach(x => add(queue[x.pos].id, x.src, x.amt));
  return { charges, allocations: [...alloc.values()], items };
}

// 全部房客的應收和沖帳（舊資料轉換用）
function buildLedgerOld(){
  const charges = [], allocations = [];
  data.tenants.forEach(t => { const x = ledgerOf(t); charges.push(...x.charges); allocations.push(...x.allocations); });
  return { charges, allocations };
}
// 開檔時（normalizeData）：還沒轉過的資料，照目前的算法產生應收和沖帳，拿掉收款的「其中押金」（改成沖到押金那筆）
//   data.ledgerV＝1：已經轉過（之後應收和沖帳就是存起來的，不再重新算沖帳）
function migrateLedger(d){
  if(d.ledgerV) return d;
  const keep = data; data = d;
  try{
    const L = withCalcCache(buildLedgerOld);
    d.charges = L.charges; d.allocations = L.allocations;
    (d.payments || []).forEach(p => { delete p.deposit; });
    d.ledgerV = 1;
  } finally { data = keep; }
  return d;
}
/* =========================================================
   存起來的應收和沖帳（第 3 階段 3a-4 起）
   ---------------------------------------------------------
   應收：data.charges；沖帳：data.allocations（{ id, paymentId 或 refundId, chargeId, amount }）
   同步（planSync）：照合約、入住、抄表、退款重新產生應收，用產生來源（genKey）跟存起來的比對
     新的 → 加上；變了 → 更新；不再產生的 → 拿掉
     已經沖過帳的 → 不自動改（金額、應收日、期間都照存起來的；不再產生的也留著）：
       列成「合約變更待確認」（pendingOf），由使用者逐筆決定：
         改成新的（applyPending）：金額變少、沖帳超過新金額 → 多的收回，那些錢變成未沖銷收款；拿掉 → 沖帳一起拿掉
         保持不變（keepPending）：記 frozen，之後不再跟著合約更新、不再列出
       只有說明文字不同（金額、日期都一樣）→ 直接更新說明
     手動新增的（沒有 genKey）→ 不動
   計算一律讀 ledgerFor(t)：存起來的應收「套用同步之後」的樣子（還沒存也一樣，試算時也看得到）；
   存檔前 syncLedger() 把同步的結果寫進 data.charges
   ========================================================= */
const KIND_TYPE = { rent:'房租', deposit:'押金', deposit_deduct:'押金扣款', penalty:'違約金', elec:'電費', water:'水費', other:'其他' };
const SYNC_FIELDS = ['kind','leaseId','tenantId','roomId','dueDate','amount','periodFrom','periodTo','meterReadingId','usage','rate','description','originalAmount'];
// 已收款的應收：這幾個欄位不同才算「會改到帳」，要列出來給使用者決定（其他欄位只是說明，直接更新）
const MONEY_FIELDS = ['kind','leaseId','dueDate','amount','periodFrom','periodTo','meterReadingId','usage','rate'];
const sameFields = (a, b, fs) => fs.every(f => JSON.stringify(a[f]) === JSON.stringify(b[f]));
const copyFields = (to, from, fs) => { fs.forEach(f => { if(from[f] == null) delete to[f]; else to[f] = from[f]; }); return to; };
// 某一筆應收沖帳的合計
const allocsTo = id => rowsWhere('allocations', 'chargeId', id);
const paidTo = id => allocsTo(id).reduce((a, x) => a + x.amount, 0);
// 某份合約收到的押金（沖到押金那筆的合計）
const depositPaidOf = lid => paidTo(chargeRowId('dep|' + lid));
// 畫面用的應收項目：產生器的那一筆（有房租期別、抄表等資料）配上存起來的金額
//   want：已收款、合約變更後沒跟著改的那一筆，合約現在算出來的樣子（null＝合約已不含這筆）；undefined＝沒有待確認
function ledgerItem(row, gi, want){
  let i;
  if(gi){
    i = { ...gi, chargeId: row.id, due: row.dueDate };
    if(i.deposit){ i.origAmount = row.amount; i.amount = i.refunded ? 0 : row.amount; }
    else i.amount = row.amount;
    if(want !== undefined && !i.deposit) i.desc = row.description || i.desc;   // 還沒確認：說明照存起來的（期間、度數是當初的）
  } else {
    i = { type: KIND_TYPE[row.kind] || '其他', kind: row.kind, leaseId: row.leaseId, roomId: row.roomId || '', due: row.dueDate,
      amount: row.amount, chargeId: row.id, desc: row.description || '' };
    if(row.kind === 'deposit'){ i.deposit = true; i.origAmount = row.amount; i.refunded = ''; }
  }
  if(want !== undefined) i.pending = want ? { amount: want.amount, dueDate: want.dueDate, desc: want.description || '' } : { removed: true };
  return i;
}
function planSync(t){
  const items = chargesOf(t), gen = generateCharges(t, items);
  const stored = rowsWhere('charges', 'tenantId', t.id), byKey = new Map();
  stored.forEach(c => { if(c.genKey) byKey.set(c.genKey, c); });
  const list = [], add = [], update = [], remove = [], kept = [];
  gen.forEach((g, k) => {
    const row = chargeRow(g), s = byKey.get(g.key);
    if(!s){ add.push(row); list.push({ row, gi: items[k] }); return; }
    byKey.delete(g.key);
    if(sameFields(s, row, SYNC_FIELDS)){ list.push({ row: s, gi: items[k] }); return; }
    if(s.frozen){ list.push({ row: s, gi: items[k] }); return; }                       // 使用者選了保持不變
    if(paidTo(s.id) > 0 && !sameFields(s, row, MONEY_FIELDS)){                         // 已收款、會改到帳 → 不動，列出來
      kept.push({ row: s, want: row }); list.push({ row: s, gi: items[k], want: row }); return;
    }
    const u = copyFields({ ...s }, row, SYNC_FIELDS);
    update.push({ from: s, to: u }); list.push({ row: u, gi: items[k] });
  });
  byKey.forEach(s => {
    if(s.frozen) list.push({ row: s, gi: null });
    else if(paidTo(s.id) > 0){ kept.push({ row: s, want: null }); list.push({ row: s, gi: null, want: null }); }
    else remove.push(s);
  });
  stored.filter(c => !c.genKey).forEach(s => list.push({ row: s, gi: null }));
  list.sort((a, b) => (a.row.dueDate < b.row.dueDate ? -1 : a.row.dueDate > b.row.dueDate ? 1 : 0));   // 依應收日（同一天照原本順序）
  return { list, add, update, remove, kept };
}
// 計算讀應收和沖帳的唯一入口：{ charges, items, allocations, paid:{ 應收id: 沖帳合計 } }
//   items 跟 charges 一一對應（第 k 筆對第 k 筆），依應收日排序
function ledgerFor(t){
  return cached('ledger|' + t.id, () => {
    const plan = planSync(t), charges = plan.list.map(x => x.row), items = plan.list.map(x => ledgerItem(x.row, x.gi, x.want));
    const allocations = charges.flatMap(c => allocsTo(c.id)), paid = {};
    allocations.forEach(a => { paid[a.chargeId] = (paid[a.chargeId] || 0) + a.amount; });
    return { charges, items, allocations, paid };
  });
}
// 存檔前：同步的結果寫進 data.charges
//   沖帳：應收拿掉了、收款／退款刪掉了 → 拿掉；沖帳合計超過應收金額（金額變少）→ 從最後一筆收回多的部分
function syncLedger(){
  if(!data || !Array.isArray(data.tenants)) return;
  const charges = withCalcCache(() => data.tenants.flatMap(t => ledgerFor(t).charges));
  const amt = new Map(charges.map(c => [c.id, c.amount])), pays = new Set((data.payments || []).map(p => p.id)), refs = new Set((data.refunds || []).map(r => r.id));
  data.charges = charges;
  const keep = (data.allocations || []).filter(a => amt.has(a.chargeId) && (a.paymentId ? pays.has(a.paymentId) : refs.has(a.refundId)));
  const sum = {};
  keep.forEach(a => { sum[a.chargeId] = (sum[a.chargeId] || 0) + a.amount; });
  for(let k = keep.length - 1; k >= 0; k--){
    const a = keep[k], over = sum[a.chargeId] - Math.max(0, amt.get(a.chargeId));
    if(over > 0){ const use = Math.min(a.amount, over); a.amount -= use; sum[a.chargeId] -= use; }
  }
  data.allocations = keep.filter(a => a.amount > 0);
}

// ---------- 寫沖帳 ----------
const srcKey = src => src.paymentId ? 'p:' + src.paymentId : 'r:' + src.refundId;
const isFrom = (a, src) => src.paymentId ? a.paymentId === src.paymentId : a.refundId === src.refundId;
// 一筆收款（退款）沖了多少；只算沖到押金的（dep=true）
function allocatedFrom(src, dep){
  const isDep = id => id.startsWith('c:dep|');
  return (data.allocations || []).filter(a => isFrom(a, src) && (dep === undefined || isDep(a.chargeId) === dep)).reduce((x, a) => x + a.amount, 0);
}
function addAlloc(chargeId, src, amount){
  if(!(amount > 0) || !chargeId) return;
  data.allocations = data.allocations || [];
  const id = 'a:' + chargeId + '|' + srcKey(src), a = data.allocations.find(x => x.id === id);
  if(a) a.amount += amount; else data.allocations.push({ id, ...src, chargeId, amount });
}
const dropAllocs = src => { data.allocations = (data.allocations || []).filter(a => !isFrom(a, src)); };
// 還沒收齊的應收（押金除外），依沖帳順序：舊合約先、同一份合約依應收日
function openCharges(t){
  const L = ledgerFor(t), order = {};
  leasesOf(t.id).forEach((l, k) => order[l.id] = k);
  return L.items.map((i, k) => ({ i, k, id: L.charges[k].id, left: L.charges[k].amount - (L.paid[L.charges[k].id] || 0) }))
    .filter(x => !x.i.deposit && x.left > 0)
    .sort((a, b) => ((order[a.i.leaseId] ?? 0) - (order[b.i.leaseId] ?? 0)) || (a.k - b.k));
}
// 依序沖銷：用 src 的錢（最多 amount）從最前面還沒收齊的應收開始沖；回傳沒沖掉的金額
function allocateInOrder(t, src, amount){
  syncLedger();
  let left = amount;
  for(const x of openCharges(t)){
    if(left <= 0) break;
    const use = Math.min(x.left, left); addAlloc(x.id, src, use); left -= use;
  }
  return left;
}
// 未沖銷的錢：每一筆收款（退款）還沒沖掉的部分（依日期）
//   收款：金額－沖帳；退押金：押金實收－實際退還－沖帳（扣款、抵扣、轉到新合約都是用這筆退款沖）
//   退還多收的錢、其他退款：從最早的未沖銷收款扣掉
function creditSources(t){
  const out = [];
  rowsWhere('payments', 'tenantId', t.id).forEach(p => out.push({ src: { paymentId: p.id }, date: p.date, left: p.amount - allocatedFrom({ paymentId: p.id }) }));
  const refs = rowsWhere('refunds', 'tenantId', t.id);
  refs.filter(r => r.kind === 'deposit').forEach(r => out.push({ src: { refundId: r.id }, date: r.date,
    left: (Number(r.deposit) || 0) - (Number(r.payout) || 0) - allocatedFrom({ refundId: r.id }) }));
  out.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
  let out_ = refs.filter(r => r.kind !== 'deposit').reduce((a, r) => a + (Number(r.payout) || 0), 0);
  out.forEach(x => { const use = Math.max(0, Math.min(x.left, out_)); x.left -= use; out_ -= use; });
  return out.filter(x => x.left > 0.005);
}
const creditOf = t => creditSources(t).reduce((a, x) => a + x.left, 0);
// 把未沖銷的錢依序沖到還沒收齊的應收（帳款視窗的「沖銷未沖銷收款」）；回傳沖了多少
function settleCredit(t){
  let used = 0;
  creditSources(t).forEach(x => { used += x.left - allocateInOrder(t, x.src, x.left); });
  return used;
}
// 收回沖帳（退還多收的錢、其他退款超過未沖銷的錢時）：從最後沖的那幾筆收回 amount
function takeBack(t, amount){
  syncLedger();
  const L = ledgerFor(t), order = {};
  leasesOf(t.id).forEach((l, k) => order[l.id] = k);
  const seq = L.items.map((i, k) => ({ i, k, id: L.charges[k].id })).filter(x => !x.i.deposit)
    .sort((a, b) => ((order[b.i.leaseId] ?? 0) - (order[a.i.leaseId] ?? 0)) || (b.k - a.k));
  let left = amount;
  for(const x of seq){
    for(const a of data.allocations.filter(a => a.chargeId === x.id).reverse()){
      if(left <= 0) break;
      const use = Math.min(a.amount, left); a.amount -= use; left -= use;
    }
  }
  data.allocations = data.allocations.filter(a => a.amount > 0);
}

// ---------- 記錄收款、退款（畫面和測試都用這兩個，沖帳一起寫好） ----------
// 記一筆收款 rec，沖帳二選一：
//   picks＝[{ chargeId, amount }]：收款視窗勾選的那幾筆（沒勾的錢留著當未沖銷收款）
//   picks＝數字（或不給）：其中押金，沖 rec.leaseId 那份合約的押金；其餘依序沖還沒收齊的應收（舊資料、測試用）
function recordPayment(rec, picks = 0){
  const t = data.tenants.find(x => x.id === rec.tenantId), src = { paymentId: rec.id };
  data.payments = data.payments || [];
  data.payments.push(rec);
  syncLedger();
  if(Array.isArray(picks)){ picks.forEach(x => addAlloc(x.chargeId, src, x.amount)); return rec; }
  if(picks) addAlloc(chargeRowId('dep|' + rec.leaseId), src, picks);
  allocateInOrder(t, src, rec.amount - picks);
  return rec;
}
// 重新沖帳：一筆收款原本的沖帳拿掉，改成 picks
function reallocatePayment(pid, picks){
  const src = { paymentId: pid };
  dropAllocs(src); syncLedger();
  picks.forEach(x => addAlloc(x.chargeId, src, x.amount));
}
// 收款視窗可以沖的應收：還沒收齊的（含押金，已退的除外），依沖帳順序（舊合約先、同一份合約依應收日）
//   mine：{ 應收id: 這筆收款原本沖的 }（重新沖帳時，這筆原本沖的可以重新分配）
function payTargets(t, mine = {}){
  const L = ledgerFor(t), order = {};
  leasesOf(t.id).forEach((l, k) => order[l.id] = k);
  return L.items.map((i, k) => ({ i, k, id: L.charges[k].id, left: (i.deposit && i.refunded) ? 0 : L.charges[k].amount - (L.paid[L.charges[k].id] || 0) + (mine[L.charges[k].id] || 0) }))
    .filter(x => x.left > 0)
    .sort((a, b) => ((order[a.i.leaseId] ?? 0) - (order[b.i.leaseId] ?? 0)) || (a.k - b.k));
}
// 記一筆退款 rec：
//   退押金：扣款沖「押金扣款」、抵扣沖還沒收齊的帳（依序）、轉押金沖新合約的押金（最多到還沒收的押金，多的留著當未沖銷）
//   退還多收的錢、其他退款：未沖銷的錢不夠退時，從最後沖的那幾筆收回
function recordRefund(rec){
  const t = data.tenants.find(x => x.id === rec.tenantId), src = { refundId: rec.id };
  if(rec.kind !== 'deposit'){
    const credit = creditOf(t), amt = Number(rec.payout) || 0;
    if(amt > credit) takeBack(t, amt - credit);
  }
  data.refunds = data.refunds || [];
  data.refunds.push(rec);
  if(rec.kind === 'deposit'){
    syncLedger();
    if(Number(rec.deduct)) addAlloc(chargeRowId('ded|' + rec.id), src, Number(rec.deduct));
    if(Number(rec.offset)) allocateInOrder(t, src, Number(rec.offset));
    if(Number(rec.transfer) && rec.transferTo){
      const di = accountOf(t).items.find(i => i.deposit && !i.refunded && i.leaseId === rec.transferTo);
      if(di) addAlloc(chargeRowId('dep|' + rec.transferTo), src, Math.min(Number(rec.transfer), Math.max(0, di.amount - di.covered)));
    }
  }
  return rec;
}

// ---------- 合約變更待確認：已收款的應收，合約（抄表）改了之後沒有自動跟著改 ----------
// 某位房客待確認的清單：[{ row: 存起來的那一筆, want: 合約現在算出來的（null＝合約已不含這筆）, paid: 已沖帳 }]
const pendingOf = t => planSync(t).kept.map(x => ({ ...x, paid: paidTo(x.row.id) }));
const dropAllocsTo = chargeId => { data.allocations = (data.allocations || []).filter(a => a.chargeId !== chargeId); };
// 改成新的：照合約現在算的更新（金額變少 → 多的沖帳收回，變成未沖銷收款）；合約已不含這筆 → 拿掉、沖帳一起拿掉
function applyPending(t, chargeId){
  const x = pendingOf(t).find(p => p.row.id === chargeId); if(!x) return false;
  const s = data.charges.find(c => c.id === chargeId); if(!s) return false;
  if(x.want) copyFields(s, x.want, SYNC_FIELDS);
  else { data.charges = data.charges.filter(c => c.id !== chargeId); dropAllocsTo(chargeId); }
  syncLedger();
  return true;
}
// 保持不變：之後不再跟著合約更新、不再列出
function keepPending(t, chargeId){
  const s = data.charges.find(c => c.id === chargeId); if(!s) return false;
  s.frozen = true;
  return true;
}
