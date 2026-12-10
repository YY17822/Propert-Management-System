/* =========================================================
   支出（第 2 階段起：維護整修、管銷、帳單合成一張 data.expenses，用 category 分）
     category：maint 維護整修／opex 管銷／bill 帳單（第 3 階段起還有 equipment 設備購置）
   樣板也一樣：data.expenseTemplates（category：maint／opex）
   ========================================================= */
const expensesOf = cat => (data.expenses || []).filter(x => x.category === cat);
const templatesOf = cat => (data.expenseTemplates || []).filter(x => x.category === cat);

/* =========================================================
   應付（第 3 階段 3b）：支出＝應付；實際付錢記一筆付款，再沖到指定的支出
     data.expensePayments：{ id, date, amount, method, bankAccountId, vendor, note }
     data.expenseAllocations：{ id, paymentId, expenseId, amount }（哪筆付款沖哪筆支出、沖多少）
   一筆付款可以沖好幾筆支出；一筆支出可以分好幾次付。已付多少＝沖帳合計（不另外存）
   ========================================================= */
const EXP_CAT_LABEL = { maint:'維護整修', opex:'管銷', bill:'帳單', equipment:'設備購置' };
// 已付金額：沖到這筆支出的合計
const paidOf = m => rowsWhere('expenseAllocations', 'expenseId', m.id).reduce((a, x) => a + x.amount, 0);
// 還沒付清的金額（金額空白的不算）
const unpaidOf = m => m.amount === '' || m.amount == null ? 0 : Math.max(0, (Number(m.amount) || 0) - paidOf(m));
// 這筆支出的付款（依日期）
const expPaymentsOf = m => [...new Set(rowsWhere('expenseAllocations', 'expenseId', m.id).map(a => a.paymentId))]
  .map(id => (data.expensePayments || []).find(p => p.id === id)).filter(Boolean).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
// 一筆付款沖了多少
const expAllocatedFrom = pid => rowsWhere('expenseAllocations', 'paymentId', pid).reduce((a, x) => a + x.amount, 0);
// 記一筆付款，沖 picks＝[{ expenseId, amount }]（沒沖掉的部分留著當未沖銷付款）
function recordExpensePayment(rec, picks){
  data.expensePayments = data.expensePayments || []; data.expenseAllocations = data.expenseAllocations || [];
  data.expensePayments.push(rec);
  picks.filter(x => x.amount > 0).forEach(x => {
    const id = 'ea:' + x.expenseId + '|' + rec.id, a = data.expenseAllocations.find(y => y.id === id);
    if(a) a.amount += x.amount; else data.expenseAllocations.push({ id, paymentId: rec.id, expenseId: x.expenseId, amount: x.amount });
  });
  return rec;
}
// 刪除一筆付款（連同它的沖帳）
function deleteExpensePayment(pid){
  data.expensePayments = (data.expensePayments || []).filter(p => p.id !== pid);
  data.expenseAllocations = (data.expenseAllocations || []).filter(a => a.paymentId !== pid);
  data.reconCleared = (data.reconCleared || []).filter(id => id !== pid);
}
// 刪除支出：它的沖帳拿掉；只付這筆支出的付款一起刪掉（付了別筆的留著，這筆的部分變成未沖銷付款）
//   回傳 { deleted:[一起刪掉的付款], kept:[留著的付款] }，確認文字用；dry＝true 只試算不刪
function removeExpense(id, dry){
  const pays = [...new Set((data.expenseAllocations || []).filter(a => a.expenseId === id).map(a => a.paymentId))]
    .map(pid => (data.expensePayments || []).find(p => p.id === pid)).filter(Boolean);
  const only = p => (data.expenseAllocations || []).filter(a => a.paymentId === p.id).every(a => a.expenseId === id);
  const res = { deleted: pays.filter(only), kept: pays.filter(p => !only(p)) };
  if(dry) return res;
  data.expenses = data.expenses.filter(x => x.id !== id);
  data.expenseAllocations = (data.expenseAllocations || []).filter(a => a.expenseId !== id);
  res.deleted.forEach(p => deleteExpensePayment(p.id));
  return res;
}
// 改支出金額：不能比已付的少（要先刪付款）
const expenseAmountTooLow = (m, amount) => amount !== '' && amount != null && m && paidOf(m) > Number(amount) ? paidOf(m) : 0;
// 舊資料轉換：支出的「已付金額」（paid）→ 一筆付款（付款日＝支出日期、轉帳、收款帳戶）＋沖帳；拿掉 paid
//   對帳勾稽：勾的是支出 → 改成勾那筆付款。讀檔時（normalizeData）執行，只轉一次（expPayV）
//   以前 paid 沒有值＝全額已付；paid 比金額多：沖帳最多到金額，多的留著當未沖銷付款；沒有日期的不轉（以前報表、對帳也不算）
function migrateExpensePay(d){
  if(d.expPayV) return d;
  d.expensePayments = d.expensePayments || []; d.expenseAllocations = d.expenseAllocations || [];
  const cleared = new Set(d.reconCleared || []), acct = ((d.properties || [])[0] || {}).receivingAccountId;
  ['maint', 'opex', 'bill', 'equipment'].forEach(cat => (d.expenses || []).filter(x => x.category === cat).forEach(m => {
    const paid = m.paid === undefined || m.paid === null ? (Number(m.amount) || 0) : (m.paid === '' ? 0 : Number(m.paid) || 0);
    delete m.paid;
    if(!(paid > 0) || !m.date) return;
    const pid = 'ep:' + m.id, amt = m.amount === '' || m.amount == null ? paid : Math.min(paid, Number(m.amount) || 0);
    const p = { id: pid, date: m.date, amount: paid, method: '轉帳', vendor: m.vendor || '' };
    if(acct) p.bankAccountId = acct;
    d.expensePayments.push(p);
    if(amt > 0) d.expenseAllocations.push({ id: 'ea:' + m.id + '|' + pid, paymentId: pid, expenseId: m.id, amount: amt });
    if(cleared.has(m.id)){ cleared.delete(m.id); cleared.add(pid); }
  }));
  (d.expenses || []).forEach(m => { delete m.paid; });
  d.reconCleared = [...cleared];
  d.expPayV = 1;
  return d;
}
