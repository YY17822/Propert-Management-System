/* =========================================================
   物件、房間、銀行帳戶的管理（第 4 階段 4d-2）：設定分頁裡的幾張卡片＋按鈕
     這棟的設定：物件資料（名稱、地址、收款帳戶）、房間
     全系統設定：物件清單（新增、切換、刪除）、銀行帳戶
   刪除只在「完全沒用過」時可以（第 5 階段才有軟刪除）；用過的房間、帳戶改用「停用」
   ========================================================= */
const ROOM_KINDS = { suite: '套房', garage: '車庫', common: '公共區域' };
let settingsView = 'prop';                 // 設定分頁：prop 這棟的設定／system 全系統設定

// ---------- 目前物件 ----------
// 切換目前物件：記在這台裝置（不存進資料）；各分頁依位置的篩選回到「全部」
function setCurrentProperty(pid){
  if(!propertyById(pid)) return;
  currentPropertyId = pid;
  try{ localStorage.setItem('ui:currentProperty', pid); }catch(e){}
  if(typeof expLoc !== 'undefined') expLoc = 'all';
  if(typeof equipFilter !== 'undefined') equipFilter = 'all';
  if(typeof rptProps !== 'undefined') rptProps = null;            // 報表回到只看這棟（4e）
  closeModal(); render();
}
// 開啟時：用這台裝置上次選的物件（找不到就第一棟）
function loadCurrentProperty(){
  try{ const v = localStorage.getItem('ui:currentProperty'); if(v && propertyById(v)) currentPropertyId = v; }catch(e){}
}
// 上方列左上角：第一行是目前物件的下拉選單（只有一棟也顯示，6d）、第二行「套房管理」＝設定分頁
//   還沒有物件（例如還沒登入）時，第一行只顯示文字
function renderPropertySwitch(){
  const ps = (data && data.properties) || [], sel = $('#propSel'), name = $('#brandName');
  if(name){ name.textContent = (currentProperty() || {}).name || '園後街'; name.classList.toggle('hidden', ps.length > 0); }
  if(!sel) return;
  sel.classList.toggle('hidden', !ps.length);
  sel.innerHTML = ps.map(p => `<option value="${esc(p.id)}" ${p.id === curPid() ? 'selected' : ''}>${esc(p.name || p.id)}</option>`).join('');
}

// ---------- 查詢 ----------
const roomsAllOf = pid => (data.rooms || []).filter(r => r.propertyId === pid).sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
// 這間房用在哪裡（有用過就不能刪，只能停用）
function roomUsage(id){
  const n = (arr, f) => (arr || []).filter(f).length;
  const meter = ['meters', 'waterMeters'].some(k => { const m = (data[k] || {})[id]; return m && ((m.readings || []).length || (m.initial !== '' && m.initial != null)); });
  const u = { leases: n(data.leases, l => l.roomId === id), stays: n(data.stays, s => s.roomId === id),
              expenses: n(data.expenses, x => x.location === id) + n(data.expenseTemplates, x => x.location === id),
              equipment: n(data.equipment, e => e.location === id), meter };
  u.any = !!(u.leases || u.stays || u.expenses || u.equipment || u.meter);
  u.text = [u.leases && `${u.leases} 份合約`, u.equipment && `${u.equipment} 台設備`, u.expenses && `${u.expenses} 筆支出／樣板`, u.meter && '抄表紀錄'].filter(Boolean).join('、');
  return u;
}
// 這間房現在有還沒結束（還沒完成）的合約
const liveLeaseIn = id => (data.leases || []).find(l => l.roomId === id && !l.completedAt) || null;
// 這個帳戶用在哪裡
function accountUsage(id){
  const R = propOf(), owners = (data.properties || []).filter(p => p.receivingAccountId === id);
  const flows = [...(data.payments || []), ...(data.refunds || []), ...(data.expensePayments || []), ...(data.bankAdj || []), ...(data.recons || [])]
    .filter(x => acctOf(x) === id).length;
  return { owners, flows, any: !!(owners.length || flows), R };
}
// 這棟有沒有任何資料（有就不能刪）
function propertyUsage(pid){
  const R = propOf(), n = (arr, f) => (arr || []).filter(f).length;
  const u = { tenants: n(data.tenants, t => R.tenant(t) === pid), expenses: n(data.expenses, x => R.expense(x) === pid) + n(data.expenseTemplates, x => R.template(x) === pid),
              equipment: n(data.equipment, e => R.equipment(e) === pid), payments: n(data.expensePayments, p => R.expensePayment(p) === pid),
              rooms: roomsAllOf(pid).filter(r => roomUsage(r.id).any).length,
              meter: ['elec', 'water'].some(k => { const m = (data[METER_KINDS[k].store] || {})[publicMeterKey(k, pid)]; return m && ((m.readings || []).length || (m.initial !== '' && m.initial != null)); }) };
  u.any = !!(u.tenants || u.expenses || u.equipment || u.payments || u.rooms || u.meter);
  return u;
}

// ---------- 這棟的設定：物件資料、收款帳戶 ----------
function propertyInfoCard(){
  const p = currentProperty(), ba = receivingAccount();
  const accts = (data.bankAccounts || []).filter(a => a.active !== false || a.id === p.receivingAccountId);
  const shared = (data.properties || []).filter(x => x.id !== p.id && x.receivingAccountId === ba.id);
  return `
      <div class="person">
        <div class="section" style="margin-top:0">物件資料</div>
        <div class="form">
          <label>名稱<input data-prop="name" value="${esc(p.name)}"></label>
          <label>地址<input data-prop="address" value="${esc(p.address)}"></label>
          <label class="full">備註<input data-prop="note" value="${esc(p.note)}"></label>
        </div>
        <div class="section">收款帳號（會放進訊息的 {收款帳號}）</div>
        <div class="form">
          <label class="full">這棟的收款帳戶<select data-prop="receivingAccountId">${accts.map(a => `<option value="${esc(a.id)}" ${a.id === ba.id ? 'selected' : ''}>🏦 ${esc(a.name || a.bankName || a.id)}</option>`).join('')}</select></label>
          <label>銀行<input data-acct="bankName" value="${esc(ba.bankName)}" placeholder="例如：台灣銀行（004）"></label>
          <label>帳號<input data-acct="accountNo" value="${esc(ba.accountNo)}"></label>
          <label class="full">戶名<input data-acct="holder" value="${esc(ba.holder)}"></label>
        </div>
        <div class="small muted" style="margin-top:6px">房客沒指定帳戶的收款，算進這個帳戶（對帳分頁）。${shared.length ? `<br>⚠ 這個帳戶也是 ${shared.map(x => esc(x.name)).join('、')} 的收款帳戶，改銀行、帳號會一起變。` : ''}
          要新增或改帳戶名稱，到「全系統設定」的銀行帳戶。</div>
      </div>`;
}
// ---------- 這棟的設定：房間 ----------
function roomsCard(){
  const rooms = roomsAllOf(curPid());
  const kindSel = (v, attrs) => `<select ${attrs}>${Object.entries(ROOM_KINDS).map(([k, l]) => `<option value="${k}" ${v === k ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  const rows = rooms.map((r, i) => {
    const u = roomUsage(r.id);
    return `<tr class="${r.active === false ? 'muted' : ''}">
      <td><input class="room-code" data-room-f="code" data-id="${esc(r.id)}" value="${esc(r.code)}"></td>
      <td>${kindSel(r.kind, `data-room-f="kind" data-id="${esc(r.id)}"`)}</td>
      <td><input class="room-rent" type="number" min="0" data-room-f="defaultRent" data-id="${esc(r.id)}" value="${esc(r.defaultRent ?? '')}" placeholder="—"></td>
      <td class="center"><input type="checkbox" data-room-f="active" data-id="${esc(r.id)}" ${r.active !== false ? 'checked' : ''}></td>
      <td class="nowrap">
        <button class="btn sm" data-act="moveRoom" data-id="${esc(r.id)}" data-dir="-1" ${i === 0 ? 'disabled' : ''} title="上移">↑</button>
        <button class="btn sm" data-act="moveRoom" data-id="${esc(r.id)}" data-dir="1" ${i === rooms.length - 1 ? 'disabled' : ''} title="下移">↓</button>
        ${u.any ? '' : `<button class="btn sm danger" data-act="deleteRoom" data-id="${esc(r.id)}">刪除</button>`}</td></tr>`;
  }).join('');
  return `
      <div class="person">
        <div class="section" style="margin-top:0">房間（${rooms.filter(r => r.active !== false).length} 間使用中）</div>
        <div class="small muted">順序就是 Room 卡片、下拉選單的順序。標準月租會在簽約選房間時帶入。用過的房間不能刪，可以取消「使用中」（舊紀錄照舊）。</div>
        <div class="table-scroll"><table class="room-admin">
          <thead><tr><th>房號</th><th>種類</th><th>標準月租</th><th>使用中</th><th></th></tr></thead>
          <tbody>${rows}</tbody></table></div>
        <div class="inline-field" style="margin-top:8px">
          <input id="newRoomCode" class="tool-select" placeholder="新房號，例如 104" style="flex:1">
          ${kindSel('suite', 'id="newRoomKind" class="tool-select"')}
          <button class="btn sm primary" data-act="addRoom">＋ 新增房間</button></div>
      </div>`;
}
// ---------- 全系統設定：物件清單 ----------
function propertiesCard(){
  const R = propOf();
  const rows = (data.properties || []).map(p => {
    const nRooms = roomsAllOf(p.id).filter(r => r.active !== false && r.kind !== 'common').length;
    const nTen = (data.tenants || []).filter(t => !t.archived && R.tenant(t) === p.id).length;
    const ba = receivingAccount(p.id), cur = p.id === curPid();
    return `<tr class="${cur ? 'row-on' : ''}"><td><b>${esc(p.name)}</b>${cur ? ' <span class="small muted">（目前）</span>' : ''}<div class="small muted">${esc(p.address || '')}</div></td>
      <td>${nRooms} 間・${nTen} 位房客</td><td class="small">🏦 ${esc(ba.name || ba.bankName || '')}</td>
      <td class="nowrap">${cur ? '' : `<button class="btn sm" data-act="switchProperty" data-id="${esc(p.id)}">切換到這棟</button>`}
        ${(data.properties.length > 1 && !propertyUsage(p.id).any) ? `<button class="btn sm danger" data-act="deleteProperty" data-id="${esc(p.id)}">刪除</button>` : ''}</td></tr>`;
  }).join('');
  return `
      <div class="person">
        <div class="section" style="margin-top:0">物件</div>
        <div class="small muted">Room、Tenant、電表、水表、帳款、設備、支出、報表一次看一棟（上方切換）；對帳依銀行帳戶；筆記本全部共用。</div>
        <div class="table-scroll"><table><thead><tr><th>名稱</th><th>房間</th><th>收款帳戶</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
        <div class="form-actions" style="justify-content:flex-start;margin-top:8px"><button class="btn sm primary" data-act="openPropertyForm">＋ 新增物件</button></div>
      </div>`;
}
// ---------- 全系統設定：銀行帳戶 ----------
function bankAccountsCard(){
  const rows = (data.bankAccounts || []).map(a => {
    const u = accountUsage(a.id), f = (k, extra = '') => `data-ba="${esc(a.id)}" data-baf="${k}" ${extra}`;
    return `<div class="type-row bank-row ${a.active === false ? 'muted' : ''}">
      <div class="form" style="flex:1">
        <label>帳戶名稱<input ${f('name')} value="${esc(a.name)}"></label>
        <label>銀行<input ${f('bankName')} value="${esc(a.bankName)}"></label>
        <label>帳號<input ${f('accountNo')} value="${esc(a.accountNo)}"></label>
        <label>戶名<input ${f('holder')} value="${esc(a.holder)}"></label>
        <label>期初日<input type="date" ${f('openingDate')} value="${esc(a.openingDate)}"></label>
        <label>期初餘額<input type="number" ${f('openingBalance')} value="${esc(a.openingBalance ?? '')}"></label>
      </div>
      <div class="bank-meta"><label class="check"><input type="checkbox" ${f('active')} ${a.active !== false ? 'checked' : ''}> 使用中</label>
        <span class="small muted">${u.owners.length ? u.owners.map(p => esc(p.name)).join('、') + ' 的收款帳戶' : ''}${u.flows ? `・${u.flows} 筆金流` : ''}</span>
        ${!u.any && data.bankAccounts.length > 1 ? `<button class="btn sm danger" data-act="deleteBankAccount" data-id="${esc(a.id)}">刪除</button>` : ''}</div></div>`;
  }).join('');
  return `
      <div class="person">
        <div class="section" style="margin-top:0">銀行帳戶</div>
        <div class="small muted">每棟在「這棟的設定」選收款帳戶；對帳分頁依帳戶對帳。用過的帳戶不能刪，可以取消「使用中」。</div>
        <div class="type-list">${rows}</div>
        <div class="inline-field" style="margin-top:8px"><input id="newBankName" class="tool-select" placeholder="新帳戶名稱，例如：第二棟收租帳戶" style="flex:1">
          <button class="btn sm primary" data-act="addBankAccount">＋ 新增帳戶</button></div>
      </div>`;
}

// ---------- 修改：物件資料 ----------
function savePropertyField(el){
  const p = currentProperty(), k = el.dataset.prop, v = el.value.trim();
  if(k === 'name'){
    if(!v){ alert('物件名稱不能空白'); render(); return; }
    if(data.properties.some(x => x.id !== p.id && x.name === v)){ alert(`已經有一棟叫「${v}」`); render(); return; }
  }
  p[k] = v; save(); render();
}
// ---------- 修改：房間 ----------
function saveRoomField(el){
  const r = roomById(el.dataset.id); if(!r) return;
  const k = el.dataset.roomF, old = r[k];
  if(k === 'code'){
    const v = el.value.trim();
    if(!v){ alert('房號不能空白'); render(); return; }
    if(v === '全棟'){ alert('「全棟」不能當房號'); render(); return; }
    if(roomsAllOf(r.propertyId).some(x => x.id !== r.id && x.code === v)){ alert(`這棟已經有 ${v} 了（同一棟房號不能重複）`); render(); return; }
    r.code = v;
  }else if(k === 'kind'){
    const l = liveLeaseIn(r.id);
    if(el.value === 'common' && l){ alert(`${r.code} 還有 ${(tenantOfLease(l) || {}).name || ''} 的合約，不能改成公共區域`); render(); return; }
    r.kind = el.value;
  }else if(k === 'defaultRent'){
    r.defaultRent = el.value === '' ? undefined : Math.max(0, Number(el.value) || 0);
    if(r.defaultRent === undefined) delete r.defaultRent;
  }else if(k === 'active'){
    const l = liveLeaseIn(r.id);
    if(!el.checked && l){ alert(`${r.code} 還有 ${(tenantOfLease(l) || {}).name || ''} 的合約（還沒完成），不能停用`); render(); return; }
    r.active = el.checked;
  }
  if(old === r[k]) return;
  save(); render();
}
function addRoom(){
  const code = ($('#newRoomCode').value || '').trim(), kind = $('#newRoomKind').value, pid = curPid();
  if(!code){ alert('請輸入房號'); return; }
  if(code === '全棟'){ alert('「全棟」不能當房號'); return; }
  if(roomsAllOf(pid).some(x => x.code === code)){ alert(`這棟已經有 ${code} 了（同一棟房號不能重複）`); return; }
  const list = roomsAllOf(pid), r = { id: 'rm' + Date.now(), propertyId: pid, code, kind, active: true };
  const at = kind === 'common' ? list.length : (k => k < 0 ? list.length : k)(list.findIndex(x => x.kind === 'common'));   // 套房、車庫排在公共區域前面
  list.splice(at, 0, r);
  data.rooms.push(r);
  list.forEach((x, i) => { x.sortOrder = i + 1; });
  save(); render();
}
function moveRoom(id, dir){
  const r = roomById(id), list = roomsAllOf(r.propertyId), i = list.indexOf(r), j = i + dir;
  if(j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  list.forEach((x, k) => { x.sortOrder = k + 1; });
  save(); render();
}
function deleteRoom(id){
  const r = roomById(id), u = roomUsage(id);
  if(u.any){ alert(`${r.code} 已經用在 ${u.text}，不能刪除（可以取消「使用中」）`); return; }
  if(!confirm(`刪除房間 ${r.code}？`)) return;
  data.rooms = data.rooms.filter(x => x.id !== id);
  ['meters', 'waterMeters'].forEach(k => { if(data[k]) delete data[k][id]; });   // 沒有內容的空表
  save(); render();
}
// ---------- 新增、刪除物件 ----------
function openPropertyForm(){
  const accts = (data.bankAccounts || []).filter(a => a.active !== false);
  openModal(`
    <h3>新增物件</h3>
    <div class="form">
      <label>名稱<input id="pf_name" placeholder="例如：中正路"></label>
      <label>地址<input id="pf_address"></label>
      <label class="full">房號（用空白或逗號分開）<input id="pf_rooms" placeholder="例如：101 102 201 202"></label>
      <label class="full">收款帳戶<select id="pf_account"><option value="__new">新增一個帳戶（之後到銀行帳戶填帳號）</option>
        ${accts.map(a => `<option value="${esc(a.id)}">🏦 ${esc(a.name || a.bankName || a.id)}（跟別棟共用）</option>`).join('')}</select></label>
    </div>
    <label class="check" style="margin-top:8px"><input type="checkbox" id="pf_garage"> 有車庫</label>
    <div class="small muted" style="margin-top:6px">會一併建立「公共區域」（公共設備、維護整修的位置）。房間之後可以在「這棟的設定」新增、改名、排序。</div>
    <div class="form-actions">
      <button class="btn" data-act="closeModal">取消</button>
      <button class="btn primary" data-act="saveProperty">建立並切換過去</button>
    </div>`);
}
function saveProperty(){
  const name = $('#pf_name').value.trim(), codes = [...new Set($('#pf_rooms').value.split(/[\s,，、]+/).map(s => s.trim()).filter(Boolean))];
  if(!name){ alert('請輸入名稱'); return; }
  if(data.properties.some(p => p.name === name)){ alert(`已經有一棟叫「${name}」`); return; }
  if(codes.includes('全棟')){ alert('「全棟」不能當房號'); return; }
  const pid = 'P' + Date.now();
  let aid = $('#pf_account').value;
  if(aid === '__new'){ aid = 'BA' + Date.now(); data.bankAccounts.push({ id: aid, name: name + ' 收租帳戶', active: true }); }
  data.properties.push({ id: pid, name, address: $('#pf_address').value.trim(), receivingAccountId: aid });
  const rooms = [...codes.map(c => [c, 'suite']), ...($('#pf_garage').checked ? [['車庫', 'garage']] : []), ['公共區域', 'common']];
  rooms.forEach(([code, kind], i) => data.rooms.push({ id: 'rm' + Date.now() + '_' + i, propertyId: pid, code, kind, sortOrder: i + 1, active: true }));
  propSettings(pid);
  save(); settingsView = 'prop'; setCurrentProperty(pid);
}
function deleteProperty(id){
  const p = propertyById(id), u = propertyUsage(id);
  if(data.properties.length < 2){ alert('至少要有一棟'); return; }
  if(u.any){ alert(`「${p.name}」已經有資料（房客、支出、設備或抄表），不能刪除`); return; }
  if(!confirm(`刪除「${p.name}」和它的 ${roomsAllOf(id).length} 間房間？`)) return;
  const ids = new Set(roomsAllOf(id).map(r => r.id));
  data.rooms = data.rooms.filter(r => !ids.has(r.id));
  ['meters', 'waterMeters'].forEach(k => { const m = data[k] || {}; Object.keys(m).forEach(key => { if(ids.has(key) || key === publicMeterKey(k === 'meters' ? 'elec' : 'water', id)) delete m[key]; }); });
  data.properties = data.properties.filter(x => x.id !== id);
  if(data.propertySettings) delete data.propertySettings[id];
  if(currentPropertyId === id) currentPropertyId = null;
  save(); render();
}
// ---------- 銀行帳戶 ----------
function saveBankField(el){
  const a = (data.bankAccounts || []).find(x => x.id === el.dataset.ba); if(!a) return;
  const k = el.dataset.baf;
  if(k === 'active'){
    const u = accountUsage(a.id);
    if(!el.checked && u.owners.length){ alert(`這是 ${u.owners.map(p => p.name).join('、')} 的收款帳戶，要先在那棟的設定換一個收款帳戶`); render(); return; }
    a.active = el.checked;
  }else if(k === 'openingBalance') a.openingBalance = Number(el.value) || 0;
  else if(k === 'name'){ const v = el.value.trim(); if(!v){ alert('帳戶名稱不能空白'); render(); return; } a.name = v; }
  else a[k] = el.value.trim();
  save(); render();
}
function addBankAccount(){
  const name = ($('#newBankName').value || '').trim();
  if(!name){ alert('請輸入帳戶名稱'); return; }
  data.bankAccounts.push({ id: 'BA' + Date.now(), name, active: true });
  save(); render();
}
function deleteBankAccount(id){
  const a = data.bankAccounts.find(x => x.id === id), u = accountUsage(id);
  if(u.any || data.bankAccounts.length < 2){ alert('這個帳戶已經用過（收款帳戶或有金流），不能刪除，可以取消「使用中」'); return; }
  if(!confirm(`刪除帳戶「${a.name}」？`)) return;
  data.bankAccounts = data.bankAccounts.filter(x => x.id !== id);
  save(); render();
}
