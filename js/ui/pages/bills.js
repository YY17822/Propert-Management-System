/* =========================================================
   帳單分頁
   ========================================================= */
const BILL_PALETTE = [['#a66d12','#f8ebcf'],['#2b6a99','#dcebf6'],['#6e6458','#ebe5dc'],['#3b7a37','#e0f0dc'],
                      ['#a63f73','#f6dfeb'],['#5b5fa8','#e4e5f6'],['#b2452e','#f8e0d9'],['#2f7d7a','#dbefee']];
function billChip(tp){
  const fixed = { '電費':BILL_PALETTE[0], '水費':BILL_PALETTE[1], '其他':BILL_PALETTE[2] };
  const types = billTypesOf(), idx = types.indexOf(tp);
  const [fg,bg] = fixed[tp] || (idx < 0 ? BILL_PALETTE[2] : BILL_PALETTE[3 + idx % (BILL_PALETTE.length - 3)]);
  return `<span class="type-chip" style="color:${fg};background:${bg}">${esc(tp)}</span>`;
}
const billTypeOptions = cur => [...billTypesOf(), ...(cur && !billTypesOf().includes(cur) ? [cur] : [])]
  .map(tp => `<option ${cur===tp?'selected':''}>${esc(tp)}</option>`).join('');
const billLocs = () => ['全棟', ...locationList()];
let billType = 'all';
let [billFrom, billTo] = presetRange('year');
function renderBills(){
  const base = expensesOf('bill').filter(b => inRange(b.date, billFrom, billTo));
  const list = base.filter(b => billType === 'all' || b.type === billType).sort((a,b) => (b.date||'').localeCompare(a.date||''));
  const total = list.reduce((a,b)=>a+(Number(b.amount)||0),0), paid = list.reduce((a,b)=>a+paidOf(b),0);
  const allTypes = [...new Set([...billTypesOf(), ...expensesOf('bill').map(b => b.type).filter(Boolean)])];
  const byType = allTypes.map(tp => [tp, base.filter(b => b.type === tp).reduce((a,b)=>a+(Number(b.amount)||0),0)]).filter(x => x[1] > 0);
  const rows = list.map(b => {
    const left = (Number(b.amount)||0) - paidOf(b);
    return `
    <tr>
      <td>${esc(b.date)}</td><td>${billChip(b.type)}</td><td>${esc(b.location || '全棟')}</td>
      <td>${b.from || b.to ? `${esc(b.from)} ～ ${esc(b.to)}` : '—'}</td>
      <td class="num">${b.usage !== '' && b.usage != null ? esc(b.usage) + ' 度' : '—'}</td>
      <td class="desc-strong">${show(b.vendor)}${b.note ? `<div class="small muted pre">${esc(b.note)}</div>` : ''}</td>
      <td class="num">${money(b.amount)}</td>
      <td class="num">${money(paidOf(b))}${left > 0 ? `<div class="small warn">未付 ${money(left)}</div>` : left === 0 && b.amount !== '' ? '<div class="paid-mark small">✓</div>' : ''}</td>
      <td><button class="btn sm" data-act="editBill" data-id="${b.id}">編輯</button></td></tr>`; }).join('');
  return `
    <div class="toolbar">
      <h2>帳單</h2>
      <button class="btn primary" data-act="newBill">＋ 新增帳單</button>
    </div>
    <div class="filter-bar">
      ${rangeBar('bill', billFrom, billTo, [['month','本月'],['year','今年'],['lastYear','去年'],['all','全部']])}
      <span class="small muted" style="margin-left:8px">類別</span>
      <select id="billType" class="tool-select"><option value="all">全部類別</option>${allTypes.map(tp => `<option ${billType===tp?'selected':''}>${esc(tp)}</option>`).join('')}</select>
      <span class="small muted" style="margin-left:auto">類別可以到「⚙ 設定」新增或刪除</span>
    </div>
    <div class="sum-row four">
      <div>帳單合計<span class="small">（帳單日期 ${rangeText(billFrom, billTo)}${billType === 'all' ? '' : '・' + esc(billType)}）</span><b>${money(total)}</b><span class="small">${list.length} 筆</span></div>
      <div>已付<b style="color:#2f8a3a">${money(paid)}</b></div>
      <div>未付<b class="${total-paid>0?'owe-text':''}">${money(total - paid)}</b></div>
      <div>依類別<span class="small">（點類別可篩選）</span>
        <span class="type-sum">${byType.length ? byType.map(([tp,v]) => `<button class="type-btn ${billType===tp?'on':''}" data-act="billTypePick" data-v="${esc(tp)}">${billChip(tp)} ${money(v)}</button>`).join('') : '—'}</span></div>
    </div>
    ${list.length ? `<div class="tbl-wrap panel-table"><table class="mtable maint-table">
        <thead><tr><th>帳單日期</th><th>類別</th><th>位置</th><th>帳單期間</th><th class="num">用量</th><th>對象／電號</th><th class="num">金額</th><th class="num">已付金額</th><th></th></tr></thead>
        <tbody>${rows}</tbody></table></div>`
      : '<div class="empty">沒有符合的帳單，按右上角「＋ 新增帳單」開始記錄。</div>'}`;
}
function openBillForm(b){
  const isNew = !b || !b.id;
  b = b || { date: today(), type: billTypesOf()[0], location:'全棟' };
  openModal(`
    <h3>${isNew ? '新增帳單' : '編輯帳單'}</h3>
    <div class="form" style="margin-top:12px">
      <label>類別<select id="b_type">${billTypeOptions(b.type)}</select></label>
      <label>位置<select id="b_location">${billLocs().map(l => `<option ${ (b.location||'全棟')===l?'selected':''}>${l}</option>`).join('')}</select></label>
      <label>帳單期間（起）<input type="date" id="b_from" value="${esc(b.from)}"></label>
      <label>帳單期間（迄）<input type="date" id="b_to" value="${esc(b.to)}"></label>
      <label>帳單日期／繳費期限<input type="date" id="b_date" value="${esc(b.date || today())}"></label>
      <label>用量（度，選填）<input type="number" min="0" id="b_usage" value="${esc(b.usage)}"></label>
      <label>金額<input type="number" min="0" id="b_amount" value="${esc(b.amount)}"></label>
      <label>已付金額<span class="inline-field"><input type="number" min="0" id="b_paid" value="${b.id ? esc(paidOf(b)) : ''}"><button type="button" class="btn sm" data-act="billPaidAll">全額已付</button></span></label>
      <label class="full">對象／電號<input id="b_vendor" value="${esc(b.vendor)}" placeholder="例如：台電 電號 01-2345-6789"></label>
      <label class="full">備註<textarea id="b_note">${esc(b.note)}</textarea></label>
    </div>
    <div class="small muted" style="margin-top:8px">「帳單期間」用來在報表的權責看法裡，把帳單金額依天數攤到各月；沒填期間就算在帳單日期那個月。</div>
    <div class="form-actions">
      ${!isNew ? `<button class="btn danger" style="margin-right:auto" data-act="deleteBill" data-id="${b.id}">刪除</button>` : ''}
      <button class="btn" data-act="closeModal">取消</button>
      <button class="btn primary" data-act="saveBill" data-id="${b.id || ''}">儲存</button>
    </div>`);
}
function saveBill(id){
  const v = k => $('#b_' + k).value.trim();
  if(!v('date')){ alert('請選擇帳單日期'); return; }
  if(v('amount') === ''){ alert('請輸入金額'); return; }
  if(v('from') && v('to') && v('to') < v('from')){ alert('帳單期間的迄日要在起日之後'); return; }
  const amount = Number(v('amount')), paid = v('paid') === '' ? 0 : Number(v('paid'));
  if(paid > amount){ if(!confirm('已付金額比金額還多，確定嗎？')) return; }
  const rec = { type:v('type'), location:v('location'), from:v('from'), to:v('to'), date:v('date'),
                usage: v('usage') === '' ? '' : Number(v('usage')), amount, paid, vendor:v('vendor'), note:$('#b_note').value };
  if(id) Object.assign(data.expenses.find(b => b.id === id), rec);
  else data.expenses.push({ id:'b'+Date.now(), category:'bill', ...rec });
  save(); closeModal(); render();
}
function deleteBill(id){
  const b = data.expenses.find(x => x.id === id);
  if(!confirm(`確定刪除「${b.date} ${b.type} ${money(b.amount)}」這張帳單？`)) return;
  data.expenses = data.expenses.filter(x => x.id !== id);
  save(); closeModal(); render();
}
// 設定分頁：帳單類別
function addBillType(){
  const name = $('#newBillType').value.trim();
  if(!name){ alert('請輸入類別名稱'); return; }
  const types = billTypesOf();
  if(types.includes(name)){ alert('已經有這個類別了'); return; }
  data.settings.billTypes = [...types, name]; save(); render();
}
function removeBillType(name){
  const used = expensesOf('bill').filter(b => b.type === name).length;
  if(billTypesOf().length <= 1){ alert('至少要保留一個類別'); return; }
  if(!confirm(used ? `「${name}」已經有 ${used} 筆帳單在用。刪除類別後，這些帳單會保留原本的類別名稱，只是新增帳單時不能再選它。確定刪除？` : `確定刪除類別「${name}」？`)) return;
  data.settings.billTypes = billTypesOf().filter(t => t !== name); save(); render();
}
function moveBillType(name, dir){
  const t = [...billTypesOf()], i = t.indexOf(name), j = i + dir;
  if(j < 0 || j >= t.length) return;
  [t[i], t[j]] = [t[j], t[i]]; data.settings.billTypes = t; save(); render();
}
