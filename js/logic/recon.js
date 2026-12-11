/* =========================================================
   計算：銀行對帳、帳面餘額
   ========================================================= */
// 銀行帳戶（第 3 階段 3c 起依帳戶對帳）：每一筆金流算在一個帳戶
//   收款、退款、支出付款、其他收支：有指定帳戶（bankAccountId）就用它；沒指定（含現金）→ 那一筆所屬那棟的收款帳戶
//     （第 4 階段 4d：收款、退款看房客屬於哪一棟；支出付款看它自己的物件；不是看畫面上目前選的那棟）
const defaultAccountId = () => receivingAccount().id;
const bankAccountById = id => (data.bankAccounts || []).find(a => a.id === id) || receivingAccount();
const acctOf = x => !x ? defaultAccountId() : x.bankAccountId
  || receivingAccount(x.tenantId ? propOf().tenantId(x.tenantId) : propOf().expensePayment(x)).id;
// 帳戶的起始日、期初餘額（第 2 階段起記在銀行帳戶；以前是 data.bank）；沒給帳戶＝收款帳戶
const bankOf = aid => { const a = aid ? bankAccountById(aid) : receivingAccount(); return { startDate: a.openingDate || '', openingBalance: a.openingBalance ?? 0 }; };
// 某個帳戶的所有金流（含日期、來源、金額）；沒給帳戶＝收款帳戶
function bankFlows(aid){
  aid = aid || defaultAccountId();
  const b = bankOf(aid), out = [];
  const tName = id => (data.tenants.find(t => t.id === id) || {}).name || '';
  // 退款的房號：退押金用那份合約的房間；其他用那天房客屬於的房間（換房前退的算舊房間）
  const tRoom = (id, lid, date) => { const l = lid && leaseById(lid); if(l && l.roomId) return l.roomId;
    const t = data.tenants.find(x => x.id === id); return t ? roomAt(t, date) : ''; };
  // 收款的房號：跟現金報表一樣，看這筆錢實際沖掉哪間房的帳（押金算那份合約的房間）；
  //   同時沖到兩間就寫「101、103」；沒沖到任何帳的預收款用收款那天住的房間
  const cash = new Map();
  const payRoom = p => {
    const t = data.tenants.find(x => x.id === p.tenantId); if(!t) return '';
    if(!cash.has(t.id)) cash.set(t.id, { e: cashIncomeEntries(t), L: ledgerFor(t) });
    const { e, L } = cash.get(t.id), rooms = new Set();
    L.allocations.forEach(a => {                       // 沖到押金：那份合約的房間
      if(a.paymentId !== p.id) return;
      const i = L.items[L.charges.findIndex(c => c.id === a.chargeId)], l = i && i.deposit && leaseById(i.leaseId);
      if(l && l.roomId) rooms.add(l.roomId);
    });
    e.filter(x => x.payId === p.id && x.kind !== 'prepaid').forEach(x => x.room && rooms.add(x.room));
    return rooms.size ? [...rooms].sort().join('、') : roomAt(t, p.date);
  };
  (data.payments || []).forEach(p => { if(acctOf(p) === aid) out.push({ id:p.id, date:p.date, src:'房客收款', desc:`${payRoom(p).split('、').map(roomCode).join('、')} ${tName(p.tenantId)}・${p.method || ''}${p.note ? '・' + p.note : ''}`, amt: p.amount }); });
  (data.refunds || []).forEach(r => { if(Number(r.payout) && acctOf(r) === aid) out.push({ id:r.id, date:r.date, src:'退款', desc:`${roomCode(tRoom(r.tenantId, r.leaseId, r.date))} ${tName(r.tenantId)}・${REFUND_KINDS[r.kind]}${r.note ? '・' + r.note : ''}`, amt: -Number(r.payout) }); });
  // 支出付款（第 3 階段 3b）：一筆付款一筆；來源看沖到哪一類支出（好幾類寫「支出」），說明寫第一筆支出（好幾筆加「等 N 筆」）
  const expDesc = m => m.category === 'maint' || m.category === 'equipment' ? `${roomCode(m.location)} ${m.item}` : m.category === 'bill' ? `${m.type}${m.from ? ' ' + md(m.from) + '～' + md(m.to) : ''}` : (m.item || m.type || '');
  //   設備購置的付款排在其他支出前面（跟 4b 以前「設備」排在維護整修前面一樣）；來源照舊寫「設備」
  const isEquipPay = p => rowsWhere('expenseAllocations', 'paymentId', p.id).some(a => ((data.expenses || []).find(m => m.id === a.expenseId) || {}).category === 'equipment');
  const eps = data.expensePayments || [];
  [...eps.filter(isEquipPay), ...eps.filter(p => !isEquipPay(p))].forEach(p => {
    if(acctOf(p) !== aid) return;
    const ms = rowsWhere('expenseAllocations', 'paymentId', p.id).map(a => (data.expenses || []).find(m => m.id === a.expenseId)).filter(Boolean);
    const cats = [...new Set(ms.map(m => expKey(m)))];   // 大類別（新增的大類別用自己的名稱）
    const src = cats.length === 1 ? (cats[0] === 'equipment' ? '設備' : EXP_CAT_LABEL[cats[0]]) : cats.length ? '支出' : '支出（未沖銷）';
    out.push({ id:p.id, date:p.date, src, desc: (ms[0] ? expDesc(ms[0]) : (p.vendor || '')) + (ms.length > 1 ? ` 等 ${ms.length} 筆` : '') + (p.note ? '・' + p.note : ''), amt: -p.amount });
  });
  (data.bankAdj || []).forEach(a => { if(acctOf(a) === aid) out.push({ id:a.id, date:a.date, src: a.amount >= 0 ? '其他收入' : '其他支出', desc:a.item + (a.note ? '・' + a.note : ''), amt: a.amount, manual:true, reconId: a.reconId || '' }); });
  return out.filter(f => f.date && (!b.startDate || f.date >= b.startDate)).sort((a,b2) => a.date < b2.date ? -1 : a.date > b2.date ? 1 : 0);
}
// 某天結束時的帳面餘額（沒給帳戶＝收款帳戶）
function bookBalance(asOf, aid){
  return Number(bankOf(aid).openingBalance || 0) + bankFlows(aid).filter(f => f.date <= asOf).reduce((a,f) => a + f.amt, 0);
}

/* ---------------------------------------------------------
   對帳（第 3 階段 3c）：不再逐筆打勾；每次對帳輸入各帳戶的存摺餘額，跟帳上餘額比
     對不上 → 補一筆收支調整（bankAdj，記 reconId＝這次對帳），補完帳上就跟存摺一樣
     對帳紀錄記：帳戶、日期、存摺餘額、當時的帳上餘額（補差額之前）、備註；補了哪幾筆看 bankAdj.reconId
   --------------------------------------------------------- */
// 存一次對帳：linkIds＝這次在對帳畫面補的收支調整（掛到這次對帳）；settleItem＝還有差額時，用這個項目名稱補一筆調整
//   同一個帳戶、同一天只留最新一次（舊的那次補的調整改掛到新的）
function recordRecon(rec, linkIds = [], settleItem = ''){
  const aid = rec.bankAccountId || defaultAccountId(), id = 'rc' + Date.now();
  const old = (data.recons || []).filter(r => acctOf(r) === aid && r.date === rec.date).map(r => r.id);
  data.recons = (data.recons || []).filter(r => !old.includes(r.id));
  const adjs = data.bankAdj = data.bankAdj || [];
  adjs.forEach(a => { if(old.includes(a.reconId)) a.reconId = id; });
  linkIds.forEach(x => { const a = adjs.find(y => y.id === x); if(a) a.reconId = id; });
  const linked = adjs.filter(a => a.reconId === id).reduce((s, a) => s + a.amount, 0);
  const book = bookBalance(rec.date, aid), r = { ...rec, id, bankAccountId: aid, bookBalance: book - linked };   // 當時的帳上餘額＝補差額之前
  data.recons.push(r);
  const diff = Math.round((rec.bankBalance - book) * 100) / 100;
  if(settleItem && diff) adjs.push({ id: 'adj' + Date.now(), bankAccountId: aid, date: rec.date, item: settleItem, amount: diff, reconId: id, note: '對帳補差額' });
  return r;
}
// 刪除對帳紀錄：補的收支調整留著（只是不再屬於這次對帳）
function deleteRecon(id){
  data.recons = (data.recons || []).filter(r => r.id !== id);
  (data.bankAdj || []).forEach(a => { if(a.reconId === id) delete a.reconId; });
}
// 舊資料轉換（讀檔時）：拿掉逐筆打勾的紀錄；對帳紀錄、其他收支沒記帳戶的 → 收款帳戶
function migrateRecon(d){
  d.reconCleared = [];
  const acct = ((d.properties || [])[0] || {}).receivingAccountId || ((d.bankAccounts || [])[0] || {}).id;
  if(acct) ['recons', 'bankAdj'].forEach(k => (d[k] || []).forEach(x => { if(!x.bankAccountId) x.bankAccountId = acct; }));
  return d;
}
