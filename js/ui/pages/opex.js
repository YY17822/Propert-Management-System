/* =========================================================
   管銷分頁
   ========================================================= */
// 類別在「設定」分頁可以新增、刪除、排序（opexTypesOf）；原本的六個類別維持固定顏色，新增的依順序配色
const OPEX_COLORS = { '廣告':['#a63f73','#f6dfeb'], '管理人事':['#2b6a99','#dcebf6'], '稅費':['#8a5a12','#f6e9cf'],
                      '保險':['#3b7a37','#e0f0dc'], '雜支':['#5b5fa8','#e4e5f6'], '其他':['#6e6458','#ebe5dc'] };
const OPEX_PALETTE = [['#2f7d7a','#dbefee'],['#b2452e','#f8e0d9'],['#a66d12','#f8ebcf'],['#6b4fa0','#ece4f6'],['#4f7a2b','#e6f0dc']];
const opexChip = tp => { const idx = opexTypesOf().filter(t => !OPEX_COLORS[t]).indexOf(tp);
  const [fg,bg] = OPEX_COLORS[tp] || (idx < 0 ? OPEX_COLORS['其他'] : OPEX_PALETTE[idx % OPEX_PALETTE.length]);
  return `<span class="type-chip" style="color:${fg};background:${bg}">${esc(tp)}</span>`; };
const opexTypeOptions = cur => [...opexTypesOf(), ...(cur && !opexTypesOf().includes(cur) ? [cur] : [])]
  .map(tp => `<option ${cur===tp?'selected':''}>${esc(tp)}</option>`).join('');
let opexType = 'all';
let [opexFrom, opexTo] = presetRange('year');   // 預設看今年

function renderOpex(){
  const base = expensesOf('opex').filter(x => inRange(x.date, opexFrom, opexTo));
  const list = base.filter(x => opexType === 'all' || x.type === opexType).sort((a,b) => (b.date||'').localeCompare(a.date||''));
  const total = list.reduce((a,x)=>a+(Number(x.amount)||0),0), paid = list.reduce((a,x)=>a+paidOf(x),0);
  const allTypes = [...new Set([...opexTypesOf(), ...expensesOf('opex').map(x => x.type).filter(Boolean)])];
  const byType = allTypes.map(tp => [tp, base.filter(x => x.type === tp).reduce((a,x)=>a+(Number(x.amount)||0),0)]).filter(x => x[1] > 0);
  const rows = list.map(x => {
    const left = (Number(x.amount)||0) - paidOf(x);
    return `
    <tr>
      <td>${esc(x.date)}</td><td>${opexChip(x.type)}</td>
      <td class="desc-strong"><b>${esc(x.item)}</b>${x.note ? `<div class="small muted pre">${esc(x.note)}</div>` : ''}</td>
      <td>${show(x.vendor)}</td>
      <td class="num">${money(x.amount)}</td>
      <td class="num">${money(paidOf(x))}${left > 0 ? `<div class="small warn">未付 ${money(left)}</div>` : left === 0 && x.amount !== '' ? '<div class="paid-mark small">✓</div>' : ''}</td>
      <td><button class="btn sm" data-act="editOpex" data-id="${x.id}">編輯</button></td></tr>`; }).join('');
  return `
    <div class="toolbar">
      <h2>管銷</h2>
      <button class="btn" data-act="openOpexTemplates">📋 常用樣板（${templatesOf('opex').length}）</button>
      <button class="btn primary" data-act="newOpex">＋ 新增紀錄</button>
    </div>
    <div class="filter-bar">
      ${rangeBar('opex', opexFrom, opexTo, [['month','本月'],['year','今年'],['lastYear','去年'],['all','全部']])}
      <span class="small muted" style="margin-left:8px">類別</span>
      <select id="opexType" class="tool-select"><option value="all">全部類別</option>${allTypes.map(tp => `<option ${opexType===tp?'selected':''}>${tp}</option>`).join('')}</select>
    </div>
    <div class="sum-row four">
      <div>管銷合計<span class="small">（${rangeText(opexFrom, opexTo)}${opexType === 'all' ? '' : '・' + esc(opexType)}）</span><b>${money(total)}</b><span class="small">${list.length} 筆</span></div>
      <div>已付<b style="color:#2f8a3a">${money(paid)}</b></div>
      <div>未付<b class="${total-paid>0?'owe-text':''}">${money(total - paid)}</b></div>
      <div>依類別<span class="small">（點類別可篩選）</span>
        <span class="type-sum">${byType.length ? byType.map(([tp,v]) => `<button class="type-btn ${opexType===tp?'on':''}" data-act="opexTypePick" data-v="${tp}">${opexChip(tp)} ${money(v)}</button>`).join('') : '—'}</span></div>
    </div>
    ${list.length ? `<div class="tbl-wrap panel-table"><table class="mtable maint-table">
        <thead><tr><th>日期</th><th>類別</th><th>項目</th><th>對象／廠商</th><th class="num">金額</th><th class="num">已付金額</th><th></th></tr></thead>
        <tbody>${rows}</tbody></table></div>`
      : '<div class="empty">沒有符合的紀錄，按右上角「＋ 新增紀錄」開始記錄，或從「常用樣板」直接帶入。</div>'}`;
}
function openOpexForm(x){
  const isNew = !x || !x.id;
  x = x || { date: today(), type: opexTypesOf()[0] };
  openModal(`
    <h3>${isNew ? '新增管銷紀錄' : '編輯管銷紀錄'}</h3>
    ${isNew && templatesOf('opex').length ? `
      <div class="tpl-pick"><span class="small muted">從樣板帶入：</span>
        <select id="o_template" class="tool-select"><option value="">（選擇樣板）</option>
          ${templatesOf('opex').map(t => `<option value="${t.id}">${esc(t.name)}</option>`).join('')}</select></div>` : ''}
    <div class="form" style="margin-top:12px">
      <label>日期<input type="date" id="o_date" value="${esc(x.date || today())}"></label>
      <label>類別<select id="o_type">${opexTypeOptions(x.type)}</select></label>
      <label class="full"><span>項目 <span class="req">*</span></span><input id="o_item" value="${esc(x.item)}" placeholder="例如：591 刊登廣告、12 月管理員薪資"></label>
      <label>金額<input type="number" min="0" id="o_amount" value="${esc(x.amount)}"></label>
      <label>已付金額<span class="inline-field"><input type="number" min="0" id="o_paid" value="${x.id ? esc(paidOf(x)) : ''}"><button type="button" class="btn sm" data-act="opexPaidAll">全額已付</button></span></label>
      <label class="full">對象／廠商<input id="o_vendor" value="${esc(x.vendor)}" placeholder="例如：591 租屋網、管理員 王先生"></label>
      <label class="full">備註<textarea id="o_note">${esc(x.note)}</textarea></label>
    </div>
    <div class="form-actions">
      ${!isNew ? `<button class="btn danger" data-act="deleteOpex" data-id="${x.id}">刪除</button>` : ''}
      <button class="btn" style="margin-right:auto" data-act="opexSaveAsTemplate">另存為樣板</button>
      <button class="btn" data-act="closeModal">取消</button>
      <button class="btn primary" data-act="saveOpex" data-id="${x.id || ''}">儲存</button>
    </div>`);
}
function applyOpexTemplate(tid){
  const t = data.expenseTemplates.find(x => x.id === tid); if(!t) return;
  $('#o_type').innerHTML = opexTypeOptions(t.type); $('#o_item').value = t.item || '';
  $('#o_amount').value = t.amount ?? ''; $('#o_vendor').value = t.vendor || ''; $('#o_note').value = t.note || '';
}
function saveOpex(id){
  const v = k => $('#o_' + k).value.trim();
  if(!v('item')){ alert('請輸入項目'); return; }
  if(!v('date')){ alert('請選擇日期'); return; }
  const amount = v('amount') === '' ? '' : Number(v('amount')), paid = v('paid') === '' ? 0 : Number(v('paid'));
  if(amount !== '' && paid > amount){ if(!confirm('已付金額比金額還多，確定嗎？')) return; }
  const rec = { date:v('date'), type:v('type'), item:v('item'), amount, paid, vendor:v('vendor'), note:$('#o_note').value };
  if(id) Object.assign(data.expenses.find(x => x.id === id), rec);
  else data.expenses.push({ id:'o'+Date.now(), category:'opex', ...rec });
  save(); closeModal(); render();
}
function deleteOpex(id){
  const x = data.expenses.find(r => r.id === id);
  if(!confirm(`確定刪除「${x.date} ${x.item}」？`)) return;
  data.expenses = data.expenses.filter(r => r.id !== id);
  save(); closeModal(); render();
}
// ---------- 管銷常用樣板 ----------
function openOpexTemplates(){
  const rows = templatesOf('opex').map(t => `
    <div class="tpl-item">
      <div><b>${esc(t.name)}</b>
        <div class="small muted">${esc(t.type)}・${esc(t.item)}${t.amount !== '' && t.amount != null ? '・' + money(t.amount) : ''}${t.vendor ? '・' + esc(t.vendor) : ''}</div></div>
      <div class="tpl-act">
        <button class="btn sm primary" data-act="useOpexTemplate" data-id="${t.id}">使用</button>
        <button class="btn sm" data-act="editOpexTemplate" data-id="${t.id}">編輯</button>
        <button class="btn sm danger" data-act="deleteOpexTemplate" data-id="${t.id}">刪除</button>
      </div></div>`).join('');
  openModal(`
    <h3>管銷常用樣板</h3>
    <div class="small muted" style="margin-bottom:10px">固定會發生的開銷（例如每月管理員薪資、定期刊登廣告）存成樣板，按「使用」就會開好一筆新紀錄，日期是今天。</div>
    ${rows || '<div class="muted" style="padding:16px 0;text-align:center">還沒有樣板</div>'}
    <div class="form-actions">
      <button class="btn" data-act="closeModal">關閉</button>
      <button class="btn primary" data-act="newOpexTemplate">＋ 新增樣板</button>
    </div>`);
}
function openOpexTemplateForm(t){
  t = t || { type: opexTypesOf().includes('管理人事') ? '管理人事' : opexTypesOf()[0] };
  openModal(`
    <h3>${t.id ? '編輯樣板' : '新增樣板'}</h3>
    <div class="form" style="margin-top:12px">
      <label class="full"><span>樣板名稱 <span class="req">*</span></span><input id="ot_name" value="${esc(t.name)}" placeholder="例如：每月管理員薪資"></label>
      <label>類別<select id="ot_type">${opexTypeOptions(t.type)}</select></label>
      <label>金額<input type="number" min="0" id="ot_amount" value="${esc(t.amount)}"></label>
      <label class="full">項目<input id="ot_item" value="${esc(t.item)}"></label>
      <label class="full">對象／廠商<input id="ot_vendor" value="${esc(t.vendor)}"></label>
      <label class="full">備註<textarea id="ot_note">${esc(t.note)}</textarea></label>
    </div>
    <div class="form-actions">
      <button class="btn" data-act="openOpexTemplates">返回</button>
      <button class="btn primary" data-act="saveOpexTemplate" data-id="${t.id || ''}">儲存樣板</button>
    </div>`);
}
function saveOpexTemplate(id){
  const v = k => $('#ot_' + k).value.trim();
  if(!v('name')){ alert('請輸入樣板名稱'); return; }
  const rec = { name:v('name'), type:v('type'), item:v('item'), amount: v('amount') === '' ? '' : Number(v('amount')), vendor:v('vendor'), note:$('#ot_note').value };
  if(id) Object.assign(data.expenseTemplates.find(t => t.id === id), rec);
  else data.expenseTemplates.push({ id:'ot'+Date.now(), category:'opex', ...rec });
  save(); render(); openOpexTemplates();
}
function deleteOpexTemplate(id){
  const t = data.expenseTemplates.find(x => x.id === id);
  if(!confirm(`確定刪除樣板「${t.name}」？（已經用樣板建立的紀錄不受影響）`)) return;
  data.expenseTemplates = data.expenseTemplates.filter(x => x.id !== id);
  save(); render(); openOpexTemplates();
}
function opexSaveAsTemplate(){
  const item = $('#o_item').value.trim();
  if(!item){ alert('請先填寫項目'); return; }
  const name = prompt('樣板名稱：', item);
  if(!name) return;
  data.expenseTemplates.push({ id:'ot'+Date.now(), category:'opex', name:name.trim(), type:$('#o_type').value, item,
    amount: $('#o_amount').value === '' ? '' : Number($('#o_amount').value), vendor:$('#o_vendor').value.trim(), note:$('#o_note').value });
  save(); render(); alert(`已存成樣板「${name.trim()}」`);
}
// 設定分頁：管銷類別（新增、刪除、排序；刪掉的類別，舊紀錄和樣板保留原本的名稱）
function addOpexType(){
  const name = $('#newOpexType').value.trim();
  if(!name){ alert('請輸入類別名稱'); return; }
  const types = opexTypesOf();
  if(types.includes(name)){ alert('已經有這個類別了'); return; }
  data.settings.opexTypes = [...types, name]; save(); render();
}
function removeOpexType(name){
  const used = expensesOf('opex').filter(x => x.type === name).length, tpl = templatesOf('opex').filter(x => x.type === name).length;
  if(opexTypesOf().length <= 1){ alert('至少要保留一個類別'); return; }
  const usedText = [used ? `${used} 筆管銷` : '', tpl ? `${tpl} 個樣板` : ''].filter(Boolean).join('、');
  if(!confirm(usedText ? `「${name}」已經有 ${usedText}在用。刪除類別後，這些紀錄會保留原本的類別名稱，只是新增時不能再選它。確定刪除？` : `確定刪除類別「${name}」？`)) return;
  data.settings.opexTypes = opexTypesOf().filter(t => t !== name); save(); render();
}
function moveOpexType(name, dir){
  const t = [...opexTypesOf()], i = t.indexOf(name), j = i + dir;
  if(j < 0 || j >= t.length) return;
  [t[i], t[j]] = [t[j], t[i]]; data.settings.opexTypes = t; save(); render();
}
