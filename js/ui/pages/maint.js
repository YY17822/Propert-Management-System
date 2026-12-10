/* =========================================================
   維護整修分頁
   ========================================================= */
const MAINT_TYPES = ['維修','清潔','耗材','其他'];
let maintFilter = 'all', maintType = 'all';
let [maintFrom, maintTo] = presetRange('year');   // 預設看今年

// 類別標籤顏色
const TYPE_COLORS = { '維修':['#b2452e','#f8e0d9'], '清潔':['#2b6a99','#dcebf6'], '耗材':['#3b7a37','#e0f0dc'], '其他':['#6e6458','#ebe5dc'],
                      '保養':['#7d4fa8','#eee2f6'], '整修':['#a66d12','#f8ebcf'] };
const typeChip = tp => { const [fg,bg] = TYPE_COLORS[tp] || TYPE_COLORS['其他'];
  return `<span class="type-chip" style="color:${fg};background:${bg}">${esc(tp)}</span>`; };
const typeOptions = cur => [...MAINT_TYPES, ...(cur && !MAINT_TYPES.includes(cur) ? [cur] : [])]
  .map(tp => `<option ${cur===tp?'selected':''}>${tp}</option>`).join('');
function renderMaint(){
  const base = expensesOf('maint').filter(m => (maintFilter === 'all' || m.location === maintFilter) && inRange(m.date, maintFrom, maintTo));
  const list = base.filter(m => maintType === 'all' || m.type === maintType).sort((a,b) => (b.date||'').localeCompare(a.date||''));
  const allTypes = [...new Set([...MAINT_TYPES, ...expensesOf('maint').map(m => m.type).filter(Boolean)])];
  const total = list.reduce((a,m)=>a+(Number(m.amount)||0),0), paid = list.reduce((a,m)=>a+paidOf(m),0);
  // 依類別：用「不篩類別」的資料算，點一下可以切換篩選
  const byType = allTypes.map(tp => [tp, base.filter(m => m.type === tp).reduce((a,m)=>a+(Number(m.amount)||0),0)]).filter(x => x[1] > 0);
  const eqName = id => { const e = data.equipment.find(x => x.id === id); return e ? e.name : ''; };
  const rows = list.map(m => {
    const left = (Number(m.amount)||0) - paidOf(m);
    return `
    <tr>
      <td>${esc(m.date)}</td><td>${esc(m.location)}</td><td>${typeChip(m.type)}</td>
      <td class="desc-strong"><b>${esc(m.item)}</b>${m.equipmentId && eqName(m.equipmentId) ? `<div class="small muted">設備：${esc(eqName(m.equipmentId))}</div>` : ''}
        ${m.note ? `<div class="small muted pre">${esc(m.note)}</div>` : ''}</td>
      <td>${show(m.vendor)}</td>
      <td class="num">${money(m.amount)}</td>
      <td class="num">${money(paidOf(m))}${left > 0 ? `<div class="small warn">未付 ${money(left)}</div>` : left === 0 && m.amount !== '' ? '<div class="paid-mark small">✓</div>' : ''}</td>
      <td><button class="btn sm" data-act="editMaint" data-id="${m.id}">編輯</button></td></tr>`; }).join('');
  return `
    <div class="toolbar">
      <h2>維護整修</h2>
      <select id="maintFilter" class="tool-select"><option value="all">全部位置</option>${locationList().map(l => `<option ${maintFilter===l?'selected':''}>${l}</option>`).join('')}</select>
      <button class="btn" data-act="openTemplates">📋 常用樣板（${templatesOf('maint').length}）</button>
      <button class="btn primary" data-act="newMaint">＋ 新增紀錄</button>
    </div>
    <div class="filter-bar">
      ${rangeBar('maint', maintFrom, maintTo, [['month','本月'],['year','今年'],['lastYear','去年'],['all','全部']])}
      <span class="small muted" style="margin-left:8px">類別</span>
      <select id="maintType" class="tool-select"><option value="all">全部類別</option>${allTypes.map(tp => `<option ${maintType===tp?'selected':''}>${tp}</option>`).join('')}</select>
    </div>
    <div class="sum-row four">
      <div>開銷合計<span class="small">（${rangeText(maintFrom, maintTo)}${maintFilter === 'all' ? '' : '・' + esc(maintFilter)}${maintType === 'all' ? '' : '・' + esc(maintType)}）</span><b>${money(total)}</b><span class="small">${list.length} 筆</span></div>
      <div>已付<b style="color:#2f8a3a">${money(paid)}</b></div>
      <div>未付<b class="${total-paid>0?'owe-text':''}">${money(total - paid)}</b></div>
      <div>依類別<span class="small">（點類別可篩選）</span>
        <span class="type-sum">${byType.length ? byType.map(([tp,v]) => `<button class="type-btn ${maintType===tp?'on':''}" data-act="maintTypePick" data-v="${tp}">${typeChip(tp)} ${money(v)}</button>`).join('') : '—'}</span></div>
    </div>
    ${list.length ? `<div class="tbl-wrap panel-table"><table class="mtable maint-table">
        <thead><tr><th>日期</th><th>位置</th><th>類別</th><th>項目</th><th>廠商</th><th class="num">金額</th><th class="num">已付金額</th><th></th></tr></thead>
        <tbody>${rows}</tbody></table></div>`
      : '<div class="empty">沒有符合的紀錄，按右上角「＋ 新增紀錄」開始記錄，或從「常用樣板」直接帶入。</div>'}`;
}
function equipOptions(loc, selected){
  const list = data.equipment.filter(e => e.location === loc);
  return `<option value="">（不指定）</option>` + list.map(e =>
    `<option value="${e.id}" ${selected===e.id?'selected':''}>${esc(e.name)}${e.model ? '（'+esc(e.model)+'）' : ''}${e.status==='scrapped'?'［已報廢］':''}</option>`).join('');
}
// 新增／編輯紀錄（m.fromTemplate：從樣板帶入時的預設值）
function openMaintForm(m){
  const isNew = !m || !m.id;
  m = m || { location: maintFilter === 'all' ? locationList()[0] : maintFilter, date: today(), type:'維修' };
  openModal(`
    <h3>${isNew ? '新增維護整修紀錄' : '編輯紀錄'}</h3>
    ${isNew && templatesOf('maint').length ? `
      <div class="tpl-pick"><span class="small muted">從樣板帶入：</span>
        <select id="m_template" class="tool-select"><option value="">（選擇樣板）</option>
          ${templatesOf('maint').map(t => `<option value="${t.id}">${esc(t.name)}</option>`).join('')}</select></div>` : ''}
    <div class="form" style="margin-top:12px">
      <label>日期<input type="date" id="m_date" value="${esc(m.date || today())}"></label>
      <label>位置<select id="m_location">${locationList().map(l => `<option ${m.location===l?'selected':''}>${l}</option>`).join('')}</select></label>
      <label>類別<select id="m_type">${typeOptions(m.type)}</select></label>
      <label>相關設備（選填）<select id="m_equip">${equipOptions(m.location, m.equipmentId)}</select></label>
      <label class="full"><span>項目 <span class="req">*</span></span><input id="m_item" value="${esc(m.item)}" placeholder="例如：冷氣清洗、補冷媒"></label>
      <label>金額<input type="number" min="0" id="m_amount" value="${esc(m.amount)}"></label>
      <label>已付金額<span class="inline-field"><input type="number" min="0" id="m_paid" value="${m.id ? esc(paidOf(m)) : esc(m.paid)}"><button type="button" class="btn sm" data-act="paidAll">全額已付</button></span></label>
      <label class="full">廠商／師傅<input id="m_vendor" value="${esc(m.vendor)}"></label>
      <label class="full">備註<textarea id="m_note">${esc(m.note)}</textarea></label>
    </div>
    <div class="form-actions">
      ${!isNew ? `<button class="btn danger" data-act="deleteMaint" data-id="${m.id}">刪除</button>` : ''}
      <button class="btn" style="margin-right:auto" data-act="saveAsTemplate">另存為樣板</button>
      <button class="btn" data-act="closeModal">取消</button>
      <button class="btn primary" data-act="saveMaint" data-id="${m.id || ''}">儲存</button>
    </div>`);
}
// 選了樣板 → 把樣板內容填進表單（日期維持今天）
function applyTemplate(tid){
  const t = data.expenseTemplates.find(x => x.id === tid); if(!t) return;
  $('#m_location').value = t.location; $('#m_equip').innerHTML = equipOptions(t.location, t.equipmentId || '');
  $('#m_type').innerHTML = typeOptions(t.type); $('#m_item').value = t.item || '';
  $('#m_amount').value = t.amount ?? ''; $('#m_vendor').value = t.vendor || ''; $('#m_note').value = t.note || '';
}
function saveMaint(id){
  const v = k => $('#m_' + k).value.trim();
  if(!v('item')){ alert('請輸入項目'); return; }
  if(!v('date')){ alert('請選擇日期'); return; }
  const amount = v('amount') === '' ? '' : Number(v('amount')), paid = v('paid') === '' ? 0 : Number(v('paid'));
  if(amount !== '' && paid > amount){ if(!confirm('已付金額比金額還多，確定嗎？')) return; }
  const rec = { date:v('date'), location:v('location'), type:v('type'), equipmentId:v('equip'), item:v('item'),
                amount, paid, vendor:v('vendor'), note:$('#m_note').value };
  if(id) Object.assign(data.expenses.find(m => m.id === id), rec);
  else data.expenses.push({ id:'m'+Date.now(), category:'maint', ...rec });
  save(); closeModal(); render();
}
function deleteMaint(id){
  const m = data.expenses.find(x => x.id === id);
  if(!confirm(`確定刪除「${m.date} ${m.location} ${m.item}」？`)) return;
  data.expenses = data.expenses.filter(x => x.id !== id);
  save(); closeModal(); render();
}
// ---------- 常用樣板 ----------
function openTemplates(){
  const rows = templatesOf('maint').map(t => `
    <div class="tpl-item">
      <div><b>${esc(t.name)}</b>
        <div class="small muted">${esc(t.location)}・${esc(t.type)}・${esc(t.item)}${t.amount !== '' && t.amount != null ? '・' + money(t.amount) : ''}${t.vendor ? '・' + esc(t.vendor) : ''}</div></div>
      <div class="tpl-act">
        <button class="btn sm primary" data-act="useTemplate" data-id="${t.id}">使用</button>
        <button class="btn sm" data-act="editTemplate" data-id="${t.id}">編輯</button>
        <button class="btn sm danger" data-act="deleteTemplate" data-id="${t.id}">刪除</button>
      </div></div>`).join('');
  openModal(`
    <h3>常用樣板</h3>
    <div class="small muted" style="margin-bottom:10px">把固定會做的項目（例如每月公共區域清潔）存成樣板，按「使用」就會開好一筆新紀錄，日期是今天，確認後儲存即可。</div>
    ${rows || '<div class="muted" style="padding:16px 0;text-align:center">還沒有樣板</div>'}
    <div class="form-actions">
      <button class="btn" data-act="closeModal">關閉</button>
      <button class="btn primary" data-act="newTemplate">＋ 新增樣板</button>
    </div>`);
}
function openTemplateForm(t){
  t = t || { location: locationList().at(-1), type:'清潔' };
  openModal(`
    <h3>${t.id ? '編輯樣板' : '新增樣板'}</h3>
    <div class="form" style="margin-top:12px">
      <label class="full"><span>樣板名稱 <span class="req">*</span></span><input id="t_name" value="${esc(t.name)}" placeholder="例如：每月公共區域清潔"></label>
      <label>位置<select id="t_location">${locationList().map(l => `<option ${t.location===l?'selected':''}>${l}</option>`).join('')}</select></label>
      <label>類別<select id="t_type">${typeOptions(t.type)}</select></label>
      <label class="full">項目<input id="t_item" value="${esc(t.item)}"></label>
      <label>金額<input type="number" min="0" id="t_amount" value="${esc(t.amount)}"></label>
      <label>廠商／師傅<input id="t_vendor" value="${esc(t.vendor)}"></label>
      <label class="full">備註<textarea id="t_note">${esc(t.note)}</textarea></label>
    </div>
    <div class="form-actions">
      <button class="btn" data-act="openTemplates">返回</button>
      <button class="btn primary" data-act="saveTemplate" data-id="${t.id || ''}">儲存樣板</button>
    </div>`);
}
function saveTemplate(id){
  const v = k => $('#t_' + k).value.trim();
  if(!v('name')){ alert('請輸入樣板名稱'); return; }
  const rec = { name:v('name'), location:v('location'), type:v('type'), item:v('item'),
                amount: v('amount') === '' ? '' : Number(v('amount')), vendor:v('vendor'), note:$('#t_note').value };
  if(id) Object.assign(data.expenseTemplates.find(t => t.id === id), rec);
  else data.expenseTemplates.push({ id:'t'+Date.now(), category:'maint', ...rec });
  save(); render(); openTemplates();
}
function deleteTemplate(id){
  const t = data.expenseTemplates.find(x => x.id === id);
  if(!confirm(`確定刪除樣板「${t.name}」？（已經用樣板建立的紀錄不受影響）`)) return;
  data.expenseTemplates = data.expenseTemplates.filter(x => x.id !== id);
  save(); render(); openTemplates();
}
// 從目前表單另存為樣板
function saveAsTemplate(){
  const item = $('#m_item').value.trim();
  if(!item){ alert('請先填寫項目'); return; }
  const name = prompt('樣板名稱：', `${$('#m_location').value} ${item}`);
  if(!name) return;
  data.expenseTemplates.push({ id:'t'+Date.now(), category:'maint', name:name.trim(), location:$('#m_location').value, type:$('#m_type').value,
    item, amount: $('#m_amount').value === '' ? '' : Number($('#m_amount').value), vendor:$('#m_vendor').value.trim(),
    note:$('#m_note').value, equipmentId:$('#m_equip').value });
  save(); render(); alert(`已存成樣板「${name.trim()}」`);
}
