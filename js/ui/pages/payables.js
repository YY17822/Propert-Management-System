/* =========================================================
   應付（第 3 階段 3b）：維護整修、管銷、帳單共用的付款畫面
     列表的「已付」欄、表單裡的付款區、付款視窗（一筆付款可以沖好幾筆支出）、刪除付款
   計算在 js/logic/expenses.js（paidOf、unpaidOf、recordExpensePayment…）
   ========================================================= */
// 列表的「已付」欄：已付金額、未付、付款按鈕
function expPaidCell(x){
  const paid = paidOf(x), left = unpaidOf(x), full = x.amount !== '' && x.amount != null && paid >= Number(x.amount);
  return `${money(paid)}${left > 0 ? `<div class="small warn">未付 ${money(left)}</div><div><button class="btn sm" data-act="openExpPay" data-id="${x.id}">付款</button></div>`
    : full ? '<div class="paid-mark small">✓</div>' : ''}`;
}
// 表單裡的付款區：新增時勾「已付款」；編輯時列出付款紀錄（可以刪除）、還沒付清的可以按「付款」
function expPaidField(x, pf){
  if(!x || !x.id) return `<label class="full inline-check"><input type="checkbox" id="${pf}_paidNow"> 已付款（儲存時自動記一筆付款：付款日＝上面的日期、金額＝全額）</label>`;
  const pays = expPaymentsOf(x), paid = paidOf(x), left = unpaidOf(x);
  const mine = p => rowsWhere('expenseAllocations', 'paymentId', p.id).filter(a => a.expenseId === x.id).reduce((s, a) => s + a.amount, 0);
  return `<div class="full exp-pays">
    <div class="small">已付 <b>${money(paid)}</b>${left > 0 ? `・<span class="warn">未付 ${money(left)}</span>` : ''}
      ${left > 0 ? `<button type="button" class="btn sm" data-act="openExpPay" data-id="${x.id}">付款</button>` : ''}</div>
    ${pays.length ? `<table class="mtable small" style="margin-top:4px"><tbody>${pays.map(p => `<tr><td>${esc(p.date)}</td>
      <td class="num">${money(mine(p))}${mine(p) !== p.amount ? `<div class="small muted">這筆付款共 ${money(p.amount)}</div>` : ''}</td>
      <td>${esc(p.method || '')}</td><td class="desc">${show(p.note)}</td>
      <td><button type="button" class="btn sm danger" data-act="deleteExpPay" data-id="${p.id}" data-exp="${x.id}">刪除付款</button></td></tr>`).join('')}</tbody></table>`
      : '<div class="small muted">還沒有付款紀錄</div>'}
  </div>`;
}
// 儲存前檢查：勾了已付款要有金額；改金額不能比已付的少
function expSaveCheck(x, amount, pf){
  const now = $('#' + pf + '_paidNow');
  if(now && now.checked && !(Number(amount) > 0)){ alert('勾了「已付款」，請先填金額'); return false; }
  const low = x && x.id ? expenseAmountTooLow(x, amount) : 0;
  if(low){ alert(`這筆已經付了 ${money(low)}，金額不能比已付的少。\n\n要改少，請先在下方刪掉付款。`); return false; }
  return true;
}
// 新增後：勾了已付款 → 記一筆付款（付款日＝支出日期、全額、轉帳）並沖這筆
function expAfterSave(x, pf){
  const now = $('#' + pf + '_paidNow'), left = unpaidOf(x);
  if(!now || !now.checked || !(left > 0)) return;
  const rec = { id:'ep' + Date.now(), date:x.date, amount:left, method:'轉帳', vendor:x.vendor || '' };
  const a = receivingAccount(); if(a && a.id) rec.bankAccountId = a.id;
  recordExpensePayment(rec, [{ expenseId:x.id, amount:left }]);
}
// 刪除支出前的確認文字：只付這筆的付款一起刪；也付了別筆的只拿掉沖這筆的部分
function expDeleteText(x){
  const r = removeExpense(x.id, true);
  return (r.deleted.length ? `\n\n這筆的付款（${r.deleted.map(p => `${p.date} ${money(p.amount)}`).join('、')}）會一起刪掉。` : '')
    + (r.kept.length ? `\n\n付款 ${r.kept.map(p => `${p.date} ${money(p.amount)}`).join('、')} 也付了別的支出：只拿掉付這筆的部分（變成未沖銷付款）。` : '');
}
// 依類別打開支出的表單（刪除付款後回到原本的表單）
function openExpenseForm(id){
  const x = (data.expenses || []).find(m => m.id === id); if(!x) { closeModal(); return; }
  if(x.category === 'maint') openMaintForm(x); else if(x.category === 'opex') openOpexForm(x); else if(x.category === 'bill') openBillForm(x);
  else if(x.category === 'equipment'){ const e = data.equipment.find(q => q.id === x.equipmentId); if(e) openEquipForm(e); else closeModal(); }   // 設備購置：在設備表單改
}
function deleteExpPay(pid, expId){
  const p = (data.expensePayments || []).find(x => x.id === pid); if(!p) return;
  const n = rowsWhere('expenseAllocations', 'paymentId', pid).length;
  if(!confirm(`確定刪除 ${p.date} 的付款 ${money(p.amount)}？${n > 1 ? `\n\n這筆付款沖了 ${n} 筆支出，都會變回未付。` : '\n\n這筆支出會變回未付。'}`)) return;
  deleteExpensePayment(pid);
  save(); render(); openExpenseForm(expId);
}

// ---------- 付款視窗：一筆付款可以沖好幾筆還沒付清的支出 ----------
let expPayTouched = false;
const expDescOf = m => `${EXP_CAT_LABEL[m.category] || ''}・${m.category === 'bill' ? `${m.type}${m.from ? ' ' + md(m.from) + '～' + md(m.to) : ''}` : (m.item || m.type || '')}`;
function openExpPay(id){
  const x = (data.expenses || []).find(m => m.id === id); if(!x) return;
  const rows = (data.expenses || []).filter(m => unpaidOf(m) > 0).sort((a, b) => (a.id === id ? -1 : b.id === id ? 1 : (a.date || '').localeCompare(b.date || '')));
  const left = unpaidOf(x);
  openModal(`
    <h3>付款</h3>
    <div class="form" style="margin-top:8px">
      <label>付款日期<input type="date" id="ep_date" value="${today()}" max="${today()}"></label>
      <label>金額<input type="number" min="0" id="ep_amount" value="${left}"></label>
      <label>方式<select id="ep_method">${PAY_METHODS.map(m => `<option>${m}</option>`).join('')}</select></label>
      <label>對象／廠商<input id="ep_vendor" value="${esc(x.vendor || '')}"></label>
      <label class="full">備註<input id="ep_note" placeholder="例如：轉帳末五碼"></label>
    </div>
    <div class="small" style="margin-top:10px">這筆付款要沖哪幾筆支出（沒勾的錢留著當未沖銷付款）</div>
    <div class="tbl-wrap"><table class="mtable exp-alloc"><thead><tr><th></th><th>日期</th><th>項目</th><th class="num">未付</th><th class="num">這筆付</th></tr></thead><tbody>
    ${rows.map(m => `<tr><td><input type="checkbox" class="ep_chk" data-exp="${m.id}" ${m.id === id ? 'checked' : ''}></td><td>${esc(m.date || '')}</td>
      <td class="desc">${esc(expDescOf(m))}</td><td class="num">${money(unpaidOf(m))}</td>
      <td class="num"><input type="number" min="0" class="ep_use" data-exp="${m.id}" data-left="${unpaidOf(m)}" data-what="${esc(expDescOf(m))}" value="${m.id === id ? left : ''}" style="width:96px"></td></tr>`).join('')}
    </tbody></table></div>
    <div id="ep_sum" class="small muted" style="margin-top:4px"></div>
    <div class="form-actions"><button class="btn" data-act="closeModal">取消</button>
      <button class="btn primary" data-act="saveExpPay" data-id="${id}">記錄付款</button></div>`);
  expPayTouched = false; updateExpPay();
}
const expPayRows = () => [...document.querySelectorAll('.ep_use')].map(u => ({ u, c: u.closest('tr').querySelector('.ep_chk'), left: Number(u.dataset.left) || 0 }));
function updateExpPay(){
  const box = $('#ep_sum'); if(!box) return;
  const amt = Number($('#ep_amount').value) || 0, sum = expPayRows().filter(r => r.c.checked).reduce((a, r) => a + (Number(r.u.value) || 0), 0);
  box.innerHTML = sum > amt ? `<span class="warn">勾選的合計 ${money(sum)} 超過付款金額 ${money(amt)}</span>`
    : `沖帳合計 ${money(sum)}${amt - sum > 0 ? `・<b>未沖銷 ${money(amt - sum)}</b>（留著，之後可以再沖）` : ''}`;
}
// 改金額：還沒自己勾過 → 依序填（從最上面開始）；勾選、改金額同收款視窗
function expPayChanged(el){
  if(el.id === 'ep_amount'){
    if(!expPayTouched){ let m = Number(el.value) || 0; expPayRows().forEach(r => { const use = Math.max(0, Math.min(r.left, m)); m -= use; r.c.checked = use > 0; r.u.value = use > 0 ? use : ''; }); }
    updateExpPay(); return;
  }
  expPayTouched = true;
  const r = expPayRows().find(x => x.u === el || x.c === el); if(!r) return;
  if(el === r.c){
    if(r.c.checked && !(Number(r.u.value) > 0)){
      const amt = Number($('#ep_amount').value) || 0, used = expPayRows().filter(x => x !== r && x.c.checked).reduce((a, x) => a + (Number(x.u.value) || 0), 0);
      r.u.value = Math.max(0, Math.min(r.left, amt - used)) || r.left;
    }
    if(!r.c.checked) r.u.value = '';
  } else r.c.checked = Number(r.u.value) > 0;
  updateExpPay();
}
function saveExpPay(id){
  const date = $('#ep_date').value, amount = Number($('#ep_amount').value);
  if(!date){ alert('請選擇付款日期'); return; }
  if(date > today()){ alert('付款日期不能晚於今天：錢付出去那天再記。'); return; }
  if(!(amount > 0)){ alert('請輸入付款金額'); return; }
  const picks = [];
  for(const r of expPayRows()){
    if(!r.c.checked) continue;
    const use = Number(r.u.value) || 0;
    if(use > r.left){ alert(`「${r.u.dataset.what}」還沒付的只有 ${money(r.left)}，最多付 ${money(r.left)}。`); return; }
    if(use > 0) picks.push({ expenseId: r.u.dataset.exp, amount: use });
  }
  const sum = picks.reduce((a, x) => a + x.amount, 0);
  if(sum > amount){ alert(`勾選的合計 ${money(sum)} 超過付款金額 ${money(amount)}，請調整。`); return; }
  if(sum < amount && !confirm(`這筆付款 ${money(amount)} 只沖了 ${money(sum)}，多的 ${money(amount - sum)} 會留著當未沖銷付款。確定嗎？`)) return;
  const rec = { id:'ep' + Date.now(), date, amount, method:$('#ep_method').value, vendor:$('#ep_vendor').value.trim(), note:$('#ep_note').value.trim() };
  const a = receivingAccount(); if(rec.method === '轉帳' && a && a.id) rec.bankAccountId = a.id;
  recordExpensePayment(rec, picks);
  save(); closeModal(); render();
}
