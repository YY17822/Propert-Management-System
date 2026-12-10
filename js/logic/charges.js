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
  if(i.reading) return `util|${i.kind}:${i.roomId}|${i.reading.id}`;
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
    if(i.reading){ c.periodFrom = i.reading.fromDate; c.periodTo = i.reading.date; c.meterReadingId = `${i.kind}:${i.roomId}|${i.reading.id}`; c.usage = i.reading.usage; c.rate = i.rate; }
    c.description = i.deposit ? (multi ? `【${l.roomId || '—'}】押金` : '押金') : i.desc;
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
   ========================================================= */
const chargeRowId = key => 'c:' + key;
//   items：原本的計算（chargesOf）的結果；沒給就重新算。回傳的 charges 跟 items 一一對應（第 k 筆對第 k 筆）
function ledgerOf(t, items){
  items = items || chargesOf_(t);
  const gen = generateCharges(t, items), f = moneyFlows(t);
  const charges = gen.map(c => {
    const { key, ...rest } = c, row = { id: chargeRowId(key), genKey: key };
    Object.entries(rest).forEach(([k, v]) => { if(v !== '' && v != null) row[k] = v; });
    return row;
  });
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
/* ---------------------------------------------------------
   計算讀應收和沖帳的唯一入口（第 3 階段 3a-3 起）
   ledgerFor(t) → { charges, allocations, items, paid:{ 應收id: 沖帳合計 } }
     items：畫面用的應收項目（chargesOf），第 k 筆對應 charges 的第 k 筆
   3a-3：沖帳還是照目前的算法產生（ledgerOf），存檔時寫進資料表（syncLedger）
   3a-4：改成讀存起來的應收和沖帳；收款、退款時寫沖帳
   --------------------------------------------------------- */
function ledgerFor(t){
  return cached('ledger|' + t.id, () => {
    const L = ledgerOf(t, chargesOf(t)), paid = {};
    L.allocations.forEach(a => { paid[a.chargeId] = (paid[a.chargeId] || 0) + a.amount; });
    return { ...L, paid };
  });
}
// 存檔前：把全部房客的應收和沖帳放進 data（存檔時跟其他資料表一樣，只寫有變動的幾筆）
function syncLedger(){
  if(!data || !Array.isArray(data.tenants)) return;
  const L = withCalcCache(buildLedger);
  data.charges = L.charges; data.allocations = L.allocations;
}
// 全部房客的應收和沖帳
function buildLedger(){
  const charges = [], allocations = [];
  data.tenants.forEach(t => { const x = ledgerFor(t); charges.push(...x.charges); allocations.push(...x.allocations); });
  return { charges, allocations };
}
