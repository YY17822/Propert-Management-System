/* =========================================================
   維護整修：表單、常用樣板（第 4 階段起列表在「支出」分頁，js/ui/pages/expense.js）
   ========================================================= */
// 類別在「設定」分頁可以新增、刪除、排序（maintTypesOf）；原本的類別維持固定顏色，新增的依順序配色

// 類別標籤顏色
const TYPE_COLORS = { '維修':['#b2452e','#f8e0d9'], '清潔':['#2b6a99','#dcebf6'], '耗材':['#3b7a37','#e0f0dc'], '其他':['#6e6458','#ebe5dc'],
                      '保養':['#7d4fa8','#eee2f6'], '整修':['#a66d12','#f8ebcf'] };
const typeChip = tp => { const idx = maintTypesOf().filter(t => !TYPE_COLORS[t]).indexOf(tp);
  const [fg,bg] = TYPE_COLORS[tp] || (idx < 0 ? TYPE_COLORS['其他'] : OPEX_PALETTE[idx % OPEX_PALETTE.length]);
  return `<span class="type-chip" style="color:${fg};background:${bg}">${esc(tp)}</span>`; };
const typeOptions = cur => [...maintTypesOf(), ...(cur && !maintTypesOf().includes(cur) ? [cur] : [])]
  .map(tp => `<option ${cur===tp?'selected':''}>${esc(tp)}</option>`).join('');
function equipOptions(loc, selected){
  const list = data.equipment.filter(e => e.location === loc);
  return `<option value="">（不指定）</option>` + list.map(e =>
    `<option value="${e.id}" ${selected===e.id?'selected':''}>${esc(e.name)}${e.model ? '（'+esc(e.model)+'）' : ''}${e.status==='scrapped'?'［已報廢］':''}</option>`).join('');
}
// 新增／編輯紀錄（m.fromTemplate：從樣板帶入時的預設值）
function openMaintForm(m){
  const isNew = !m || !m.id;
  m = m || { location: expLoc !== 'all' && locationList().includes(expLoc) ? expLoc : locationList()[0], date: today(), type: maintTypesOf()[0] };   // 支出分頁篩了位置就預設那裡
  const g = m.group && expCatByKey(m.group) ? m.group : '';                   // 新增的大類別（比照維護整修）：類別選單用它自己的子類別、沒有樣板
  const tOpts = cur => g ? [...catTypesOf(g), ...(cur && !catTypesOf(g).includes(cur) ? [cur] : [])].map(tp => `<option ${cur===tp?'selected':''}>${esc(tp)}</option>`).join('') : typeOptions(cur);
  openModal(`
    <h3>${isNew ? `新增${esc(expCatLabel(g || 'maint'))}紀錄` : '編輯紀錄'}</h3>
    <input type="hidden" id="m_group" value="${esc(g)}">
    ${isNew && !g && templatesOf('maint').length ? `
      <div class="tpl-pick"><span class="small muted">從樣板帶入：</span>
        <select id="m_template" class="tool-select"><option value="">（選擇樣板）</option>
          ${templatesOf('maint').map(t => `<option value="${t.id}">${esc(t.name)}</option>`).join('')}</select></div>` : ''}
    <div class="form" style="margin-top:12px">
      <label>日期<input type="date" id="m_date" value="${esc(m.date || today())}"></label>
      <label>位置<select id="m_location">${locationList().map(l => `<option value="${esc(l)}" ${m.location===l?'selected':''}>${esc(roomCode(l))}</option>`).join('')}</select></label>
      <label>類別<select id="m_type">${tOpts(m.type)}</select></label>
      <label>相關設備（選填）<select id="m_equip">${equipOptions(m.location, m.equipmentId)}</select></label>
      <label class="full"><span>項目 <span class="req">*</span></span><input id="m_item" value="${esc(m.item)}" placeholder="例如：冷氣清洗、補冷媒"></label>
      <label>金額<input type="number" min="0" id="m_amount" value="${esc(m.amount)}"></label>
      <label class="full">廠商／師傅<input id="m_vendor" value="${esc(m.vendor)}"></label>
      ${expPaidField(m, 'm')}
      <label class="full">備註<textarea id="m_note">${esc(m.note)}</textarea></label>
    </div>
    <div class="form-actions">
      ${!isNew ? `<button class="btn danger" data-act="deleteMaint" data-id="${m.id}">刪除</button>` : ''}
      ${g ? '<span style="margin-right:auto"></span>' : '<button class="btn" style="margin-right:auto" data-act="saveAsTemplate">另存為樣板</button>'}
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
  const amount = v('amount') === '' ? '' : Number(v('amount')), old = id && data.expenses.find(m => m.id === id);
  if(!expSaveCheck(old, amount, 'm')) return;               // 勾了已付款要有金額；金額不能比已付的少
  const rec = { date:v('date'), location:v('location'), type:v('type'), equipmentId:v('equip'), item:v('item'),
                amount, vendor:v('vendor'), note:$('#m_note').value };
  if(old) Object.assign(old, rec);
  else { const g = ($('#m_group') || {}).value, x = { id:'m'+Date.now(), category:'maint', propertyId: curPid(), ...(g ? { group: g } : {}), ...rec }; data.expenses.push(x); expAfterSave(x, 'm'); }   // 勾了已付款 → 記一筆付款
  save(); closeModal(); render();
}
function deleteMaint(id){
  const m = data.expenses.find(x => x.id === id);
  if(!confirm(`確定刪除「${m.date} ${roomCode(m.location)} ${m.item}」？` + expDeleteText(m))) return;
  removeExpense(id);                                         // 連同付款（只付這筆的）一起刪
  save(); closeModal(); render();
}
// ---------- 常用樣板 ----------
function openTemplates(){
  const rows = templatesOf('maint').map(t => `
    <div class="tpl-item">
      <div><b>${esc(t.name)}</b>
        <div class="small muted">${esc(roomCode(t.location))}・${esc(t.type)}・${esc(t.item)}${t.amount !== '' && t.amount != null ? '・' + money(t.amount) : ''}${t.vendor ? '・' + esc(t.vendor) : ''}</div></div>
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
      <label>位置<select id="t_location">${locationList().map(l => `<option value="${esc(l)}" ${t.location===l?'selected':''}>${esc(roomCode(l))}</option>`).join('')}</select></label>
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
  else data.expenseTemplates.push({ id:'t'+Date.now(), category:'maint', propertyId: curPid(), ...rec });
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
  data.expenseTemplates.push({ id:'t'+Date.now(), category:'maint', propertyId: curPid(), name:name.trim(), location:$('#m_location').value, type:$('#m_type').value,
    item, amount: $('#m_amount').value === '' ? '' : Number($('#m_amount').value), vendor:$('#m_vendor').value.trim(),
    note:$('#m_note').value, equipmentId:$('#m_equip').value });
  save(); render(); alert(`已存成樣板「${name.trim()}」`);
}

// 設定分頁：維護整修類別（新增、刪除、排序；刪掉的類別，舊紀錄和樣板保留原本的名稱）
function addMaintType(){
  const name = $('#newMaintType').value.trim();
  if(!name){ alert('請輸入類別名稱'); return; }
  const types = maintTypesOf();
  if(types.includes(name)){ alert('已經有這個類別了'); return; }
  propSettings().maintTypes = [...types, name]; save(); render();
}
function removeMaintType(name){
  const used = expensesOf('maint').filter(x => x.type === name).length, tpl = templatesOf('maint').filter(x => x.type === name).length;
  if(maintTypesOf().length <= 1){ alert('至少要保留一個類別'); return; }
  const usedText = [used ? `${used} 筆維護整修` : '', tpl ? `${tpl} 個樣板` : ''].filter(Boolean).join('、');
  if(!confirm(usedText ? `「${name}」已經有 ${usedText}在用。刪除類別後，這些紀錄會保留原本的類別名稱，只是新增時不能再選它。確定刪除？` : `確定刪除類別「${name}」？`)) return;
  propSettings().maintTypes = maintTypesOf().filter(t => t !== name); save(); render();
}
function moveMaintType(name, dir){
  const t = [...maintTypesOf()], i = t.indexOf(name), j = i + dir;
  if(j < 0 || j >= t.length) return;
  [t[i], t[j]] = [t[j], t[i]]; propSettings().maintTypes = t; save(); render();
}
