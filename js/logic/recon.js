/* =========================================================
   計算：銀行對帳、帳面餘額
   ========================================================= */
// 帳戶的起始日、期初餘額：記在收款帳戶（第 2 階段起；以前是 data.bank）
const bankOf = () => { const a = receivingAccount(); return { startDate: a.openingDate || '', openingBalance: a.openingBalance ?? 0 }; };
// 所有會經過銀行帳戶的金流（含日期、來源、金額）
function bankFlows(){
  const b = bankOf(), out = [];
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
  (data.payments || []).forEach(p => out.push({ id:p.id, date:p.date, src:'房客收款', desc:`${payRoom(p)} ${tName(p.tenantId)}・${p.method || ''}${p.note ? '・' + p.note : ''}`, amt: p.amount }));
  (data.refunds || []).forEach(r => { if(Number(r.payout)) out.push({ id:r.id, date:r.date, src:'退款', desc:`${tRoom(r.tenantId, r.leaseId, r.date)} ${tName(r.tenantId)}・${REFUND_KINDS[r.kind]}${r.note ? '・' + r.note : ''}`, amt: -Number(r.payout) }); });
  data.equipment.forEach(e => { if(Number(e.price)) out.push({ id:e.id, date:e.purchaseDate, src:'設備', desc:`${e.location} ${e.name}`, amt: -Number(e.price) }); });
  // 支出付款（第 3 階段 3b）：一筆付款一筆；來源看沖到哪一類支出（好幾類寫「支出」），說明寫第一筆支出（好幾筆加「等 N 筆」）
  const expDesc = m => m.category === 'maint' ? `${m.location} ${m.item}` : m.category === 'bill' ? `${m.type}${m.from ? ' ' + md(m.from) + '～' + md(m.to) : ''}` : (m.item || m.type || '');
  (data.expensePayments || []).forEach(p => {
    const ms = rowsWhere('expenseAllocations', 'paymentId', p.id).map(a => (data.expenses || []).find(m => m.id === a.expenseId)).filter(Boolean);
    const cats = [...new Set(ms.map(m => m.category))];
    const src = cats.length === 1 ? EXP_CAT_LABEL[cats[0]] : cats.length ? '支出' : '支出（未沖銷）';
    out.push({ id:p.id, date:p.date, src, desc: (ms[0] ? expDesc(ms[0]) : (p.vendor || '')) + (ms.length > 1 ? ` 等 ${ms.length} 筆` : '') + (p.note ? '・' + p.note : ''), amt: -p.amount });
  });
  (data.bankAdj || []).forEach(a => out.push({ id:a.id, date:a.date, src: a.amount >= 0 ? '其他收入' : '其他支出', desc:a.item + (a.note ? '・' + a.note : ''), amt: a.amount, manual:true }));
  return out.filter(f => f.date && (!b.startDate || f.date >= b.startDate)).sort((a,b2) => a.date < b2.date ? -1 : a.date > b2.date ? 1 : 0);
}
// 某天結束時的帳面餘額
function bookBalance(asOf){
  return Number(bankOf().openingBalance || 0) + bankFlows().filter(f => f.date <= asOf).reduce((a,f) => a + f.amt, 0);
}
