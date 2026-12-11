/* =========================================================
   支出（第 2 階段起：維護整修、管銷、帳單合成一張 data.expenses，用 category 分）
     category：maint 維護整修／opex 管銷／bill 帳單（第 3 階段起還有 equipment 設備購置）
   樣板也一樣：data.expenseTemplates（category：maint／opex）
   ========================================================= */
//   第 4 階段 4d：只看目前這棟（expensesHere）；要全部的直接讀 data.expenses
const expensesHere = () => (data.expenses || []).filter(x => isHere(propOf().expense(x)));
const expensesOf = cat => expensesHere().filter(x => x.category === cat);
const templatesOf = cat => (data.expenseTemplates || []).filter(x => x.category === cat && isHere(propOf().template(x)));

/* =========================================================
   應付（第 3 階段 3b）：支出＝應付；實際付錢記一筆付款，再沖到指定的支出
     data.expensePayments：{ id, date, amount, method, bankAccountId, vendor, note }
     data.expenseAllocations：{ id, paymentId, expenseId, amount }（哪筆付款沖哪筆支出、沖多少）
   一筆付款可以沖好幾筆支出；一筆支出可以分好幾次付。已付多少＝沖帳合計（不另外存）
   ========================================================= */
/* ---------------------------------------------------------
   支出大類別（4e 之後）：內建四類＋使用者自己新增的；全系統共用（data.settings.expCats，存在 legacy_docs 的 settings）
     內建：maint 維護整修、opex 管銷、bill 帳單、equipment 設備購置（不能刪，可以改名稱、排序、停用）
     新增的：key 'xc…'，base 是比照哪一類的表單和計算（maint：記位置、可連設備；opex：不分房間）
       那類的支出 category 存 base（計算跟 base 一樣），另外記 group＝大類別的 key（資料表 expenses.group_key）
     停用（hidden）：新增支出時不能選，已有的紀錄照樣顯示
   --------------------------------------------------------- */
const BUILTIN_EXP_CATS = [{ key:'maint', label:'維護整修', base:'maint' }, { key:'opex', label:'管銷', base:'opex' },
                          { key:'bill', label:'帳單', base:'bill' }, { key:'equipment', label:'設備購置', base:'equipment' }];
const EXP_CAT_BASES = { maint: '比照維護整修：記位置（房間、公共區域），可以連到設備', opex: '比照管銷：不分房間（全棟）' };
function expCatList(){
  const saved = Array.isArray(data && data.settings && data.settings.expCats) ? data.settings.expCats : [];
  const out = [], seen = new Set();
  saved.forEach(c => {
    if(!c || !c.key || seen.has(c.key)) return;
    const b = BUILTIN_EXP_CATS.find(x => x.key === c.key);
    if(!b && !EXP_CAT_BASES[c.base]) return;
    seen.add(c.key);
    out.push({ key: c.key, label: c.label || (b ? b.label : c.key), base: b ? b.base : c.base, hidden: !!c.hidden, builtin: !!b });
  });
  BUILTIN_EXP_CATS.forEach(b => { if(!seen.has(b.key)) out.push({ ...b, hidden: false, builtin: true }); });
  return out;
}
const expCatByKey = k => expCatList().find(c => c.key === k) || null;
const expCatLabel = k => (expCatByKey(k) || {}).label || k;
// 一筆支出（或樣板）屬於哪個大類別：新增的大類別看 group，其他看 category
const expKey = x => x && x.group && expCatByKey(x.group) ? x.group : (x && x.category);
const isCustomCat = k => !!k && !BUILTIN_EXP_CATS.some(b => b.key === k) && !!expCatByKey(k);   // 使用者新增、還存在的大類別
// 大類別的名稱（舊程式用 EXP_CAT_LABEL[類別]）：跟著設定的名稱
const EXP_CAT_LABEL = new Proxy({}, { get: (_, k) => typeof k === 'string' ? expCatLabel(k) : undefined });
// 存設定（全系統）：只存跟預設不同的必要內容（順序、名稱、停用、新增的）
function saveExpCats(list){
  data.settings = data.settings || {};
  data.settings.expCats = list.map(c => ({ key: c.key, label: c.label, ...(c.builtin ? {} : { base: c.base }), ...(c.hidden ? { hidden: true } : {}) }));
}
// 新增的大類別的子類別：存在這棟的設定（propSettings().catTypes[key]），預設只有「其他」
const catTypesOf = k => { const t = ((settingsOf().catTypes || {})[k]); return Array.isArray(t) && t.length ? t : ['其他']; };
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
  if(!rec.propertyId){   // 付款屬於哪一棟（4d）：沖到的第一筆支出那棟；沒沖到支出＝目前這棟
    const x = picks.find(p => p.amount > 0), m = x && (data.expenses || []).find(e => e.id === x.expenseId);
    rec.propertyId = (m && propOf().expense(m)) || curPid();
  }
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

/* =========================================================
   設備購置（第 4 階段 4b）：設備的購入金額＝一筆「設備購置」支出（category equipment，equipmentId 連到設備）
     購入金額、購入日、位置還是在設備表單填，儲存時同步那筆支出（syncEquipExpense）；付款跟其他支出一樣
     報表、對帳讀支出和付款（不再直接讀設備的購入金額）
   ========================================================= */
const equipExpenseOf = id => (data.expenses || []).find(x => x.category === 'equipment' && x.equipmentId === id) || null;
// 設備 → 那筆支出應該長的樣子（沒有購入金額或購入日 → null）
function equipExpenseFields(e){
  const amt = e.price === '' || e.price == null ? 0 : Number(e.price) || 0;
  if(!(amt > 0) || !e.purchaseDate) return null;
  return { date: e.purchaseDate, type: '設備購置', item: e.name, location: e.location, equipmentId: e.id, amount: amt };
}
// 存設備前檢查：已付款的那筆，金額不能改得比已付的少、不能拿掉金額或購入日。回傳要提示的文字（沒問題回傳 ''）
function equipSaveProblem(e){
  const x = equipExpenseOf(e.id), want = equipExpenseFields(e);
  if(!x || !paidOf(x)) return '';
  if(!want) return `這台設備的購入金額已經付了 ${money(paidOf(x))}，不能拿掉購入金額或購入日。\n\n要拿掉，請先刪掉付款。`;
  if(want.amount < paidOf(x)) return `這台設備已經付了 ${money(paidOf(x))}，購入金額不能比已付的少。\n\n要改少，請先刪掉付款。`;
  return '';
}
// 存設備後：同步那筆支出（新增、更新；沒有金額或購入日就拿掉，連同只付這筆的付款）。回傳那筆支出（或 null）
function syncEquipExpense(e){
  const x = equipExpenseOf(e.id), want = equipExpenseFields(e);
  if(!want){ if(x) removeExpense(x.id); return null; }
  if(x){ Object.assign(x, want); return x; }
  const nx = { id: 'eq:' + e.id, category: 'equipment', propertyId: propOf().equipment(e), vendor: '', note: '', ...want };
  data.expenses.push(nx);
  return nx;
}
// 舊資料轉換（讀檔時，只轉一次 equipExpV）：有購入金額、購入日的設備 → 一筆設備購置支出＋全額付款（付款日＝購入日、轉帳、收款帳戶）
//   以前設備的購入金額在購入日直接算支出、算銀行支出 → 轉完報表、對帳都一樣
function migrateEquipExpense(d){
  if(d.equipExpV) return d;
  d.expenses = d.expenses || []; d.expensePayments = d.expensePayments || []; d.expenseAllocations = d.expenseAllocations || [];
  const acct = ((d.properties || [])[0] || {}).receivingAccountId;
  (d.equipment || []).forEach(e => {
    if(d.expenses.some(x => x.category === 'equipment' && x.equipmentId === e.id)) return;
    const want = equipExpenseFields(e); if(!want) return;
    const xid = 'eq:' + e.id, pid = 'ep:' + xid;
    d.expenses.push({ id: xid, category: 'equipment', vendor: '', note: '', ...want });
    const p = { id: pid, date: want.date, amount: want.amount, method: '轉帳', vendor: '' };
    if(acct) p.bankAccountId = acct;
    d.expensePayments.push(p);
    d.expenseAllocations.push({ id: 'ea:' + xid + '|' + pid, paymentId: pid, expenseId: xid, amount: want.amount });
  });
  d.equipExpV = 1;
  return d;
}
