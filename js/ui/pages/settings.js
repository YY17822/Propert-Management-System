/* =========================================================
   設定分頁
   ========================================================= */
function renderSettings(){
  const st = settingsOf(), p = currentProperty();
  const sample = tenantsHere().find(t => !t.archived && t.roomId);
  const chips = PLACEHOLDERS.map(([k,d]) => `<button class="ph-chip" data-act="insertPh" data-v="${k}" title="${d}">${k}</button>`).join('');
  const seg = `<span class="seg"><button class="${settingsView === 'prop' ? 'on' : ''}" data-act="settingsView" data-v="prop">🏠 ${esc(p.name)} 的設定</button>`
    + `<button class="${settingsView === 'system' ? 'on' : ''}" data-act="settingsView" data-v="system">🌐 全系統設定</button></span>`;
  // 第 4 階段 4d-2：設定分成「這棟的設定」（物件資料、收款帳戶、房間、提醒、訊息、類別）和「全系統設定」（物件、銀行帳戶、備份）
  if(settingsView === 'system') return `
    <div class="toolbar"><h2>設定</h2>${seg}</div>
    <div class="person-grid settings-grid">${propertiesCard()}${bankAccountsCard()}${expCatsCard()}${auditCard()}
      <div class="person">
        <div class="section" style="margin-top:0">備份與匯出</div>
        <div class="form-actions" style="justify-content:flex-start;margin:4px 0 10px">
          <button class="btn primary" data-act="exportJson">⬇ 匯出備份（JSON）</button>
          <button class="btn" data-act="exportExcel">⬇ 匯出 Excel</button>
          <button class="btn" data-act="restoreBackup">⬆ 從備份還原</button>
        </div>
        ${backupRemindRow()}
        <div class="small" style="line-height:1.7">
          <b>匯出備份（JSON）</b>：完整保存每一筆資料（含刪掉的資料、異動紀錄），之後可以用來還原。<br>
          <b>匯出 Excel</b>：給人看的，程式打不開時也能查帳（帳款總覽、應收明細、每月收支，加上每一張原始資料表）。不能拿來還原。<br>
          <b>從備份還原</b>：選之前匯出的 JSON 備份檔，確認後用它取代目前的資料；目前有、備份裡沒有的不會真的刪掉，標記為刪除（查得到）。舊版本的備份也可以用。<br>
          <span class="muted">上傳的合約書、照片只有清單，不含檔案本身，請另外保存原檔。<br>
          建議每月收完租、對完帳後匯出一次，電腦和雲端硬碟各存一份；每年 12 月那份永久保留。</span>
        </div>
      </div>
    </div>`;
  return `
    <div class="toolbar"><h2>設定</h2>${seg}</div>
    <div class="person-grid settings-grid">${propertyInfoCard()}${roomsCard()}
      <div class="person">
        <div class="section" style="margin-top:0">提醒時機</div>
        <div class="form">
          <label>應收日前幾天開始提醒<input type="number" min="0" data-set="remindDaysBefore" value="${esc(st.remindDaysBefore)}"></label>
          <label>超過應收日幾天開始催繳<input type="number" min="1" data-set="overdueDaysAfter" value="${esc(st.overdueDaysAfter)}"></label>
          <label>租約到期前幾天開始提醒<input type="number" min="0" data-set="leaseRemindDays" value="${esc(st.leaseRemindDays)}"></label>
        </div>
        <div class="small muted" style="margin-top:8px">例如設 3 和 1：12/05 要收的錢，12/02 起出現「繳費提醒」；12/06 還沒收到就出現「催繳」。</div>
      </div>
      <div class="person">
        <div class="section" style="margin-top:0">訊息內容</div>
        <div class="small muted">點下面的標籤，可以插入到游標位置：</div>
        <div class="ph-row">${chips}</div>
        <label class="tpl-label">⏰ 繳費提醒（即將到期）<textarea data-set="tplUpcoming" class="tpl-area">${esc(st.tplUpcoming)}</textarea></label>
        <label class="tpl-label">⚠ 催繳（逾期未付）<textarea data-set="tplOverdue" class="tpl-area">${esc(st.tplOverdue)}</textarea></label>
        <div class="form-actions" style="margin-top:8px">
          <button class="btn sm" data-act="resetTemplates">恢復預設內容</button>
          ${sample ? `<button class="btn sm primary" data-act="openMessage" data-id="${sample.id}">用 ${esc(sample.name)} 預覽</button>` : ''}
        </div>
      </div>
      ${typeListCard('Maint')}
      ${typeListCard('Bill')}
      ${typeListCard('Opex')}
      ${expCatList().filter(c => !c.builtin && !c.hidden).map(catTypeCard).join('')}
    </div>`;
}
let lastTplArea = null;
function insertPlaceholder(ph){
  const ta = lastTplArea || $('[data-set=tplUpcoming]');
  const s = ta.selectionStart ?? ta.value.length, e = ta.selectionEnd ?? ta.value.length;
  ta.value = ta.value.slice(0,s) + ph + ta.value.slice(e);
  ta.focus(); ta.selectionStart = ta.selectionEnd = s + ph.length;
  saveSetting(ta);
}
function saveSetting(el){   // 這棟的設定（提醒時機、訊息範本）
  const k = el.dataset.set, num = ['remindDaysBefore','overdueDaysAfter','leaseRemindDays'].includes(k);
  propSettings()[k] = num ? Math.max(0, Number(el.value)||0) : el.value;
  save();
}

// 子類別清單（設定分頁，這棟的設定）：維護整修、帳單、管銷各一張卡片；新增、刪除、上下移
//   按鈕：add／remove／move + Maint／Bill／OpexType；輸入框：newMaintType、newBillType、newOpexType
const TYPE_LISTS = {
  Maint: { title: '維護整修類別', desc: '新增維護整修、維護整修樣板時可以選的類別', list: () => maintTypesOf(), chip: tp => typeChip(tp), ph: '新類別，例如：保養、油漆' },
  Bill:  { title: '帳單類別', desc: '新增帳單時可以選的類別', list: () => billTypesOf(), chip: tp => billChip(tp), ph: '新類別，例如：瓦斯費、網路費' },
  Opex:  { title: '管銷類別', desc: '新增管銷、管銷樣板時可以選的類別', list: () => opexTypesOf(), chip: tp => opexChip(tp), ph: '新類別，例如：清潔外包、記帳費' }
};
function typeListCard(k){
  const c = TYPE_LISTS[k], arr = c.list();
  return `<div class="person">
        <div class="section" style="margin-top:0">${c.title}（支出分頁用）</div>
        <div class="small muted">${c.desc}，順序就是下拉選單的順序。刪掉的類別，舊紀錄保留原本的名稱。</div>
        <div class="type-list">${arr.map((tp, i) => `
          <div class="type-row">${c.chip(tp)}
            <span class="type-row-act">
              <button class="btn sm" data-act="move${k}Type" data-v="${esc(tp)}" data-dir="-1" ${i===0?'disabled':''} title="上移">↑</button>
              <button class="btn sm" data-act="move${k}Type" data-v="${esc(tp)}" data-dir="1" ${i===arr.length-1?'disabled':''} title="下移">↓</button>
              <button class="btn sm danger" data-act="remove${k}Type" data-v="${esc(tp)}">刪除</button></span></div>`).join('')}</div>
        <div class="inline-field" style="margin-top:8px"><input id="new${k}Type" class="tool-select" placeholder="${c.ph}" style="flex:1">
          <button class="btn sm primary" data-act="add${k}Type">＋ 新增類別</button></div>
      </div>`;
}

/* ---------------------------------------------------------
   支出大類別（全系統設定；4e 之後）：改名稱、排序、停用；新增時選比照維護整修或管銷；沒用過的新增類別可以刪
   --------------------------------------------------------- */
const expCatUsed = k => (data.expenses || []).filter(x => expKey(x) === k).length + (data.expenseTemplates || []).filter(x => expKey(x) === k).length;
function expCatsCard(){
  const list = expCatList();
  const rows = list.map((c, i) => `
          <div class="exp-cat-row ${c.hidden ? 'muted' : ''}">
            <input class="exp-cat-name" style="border-left:4px solid ${(EXP_CAT_COLORS[c.key] || EXP_CAT_PALETTE[list.filter(x => !x.builtin).indexOf(c) % EXP_CAT_PALETTE.length] || EXP_CAT_COLORS.opex)[0]}" data-expcat="${esc(c.key)}" data-ecf="label" value="${esc(c.label)}" title="名稱">
            <span class="small muted exp-cat-base">${c.builtin ? '內建' : esc(EXP_CAT_BASES[c.base].split('：')[0])}</span>
            <label class="small check"><input type="checkbox" data-expcat="${esc(c.key)}" data-ecf="active" ${c.hidden ? '' : 'checked'}> 使用中</label>
            <span class="exp-cat-act">
              <button class="btn sm" data-act="moveExpCat" data-v="${esc(c.key)}" data-dir="-1" ${i===0?'disabled':''} title="上移">↑</button>
              <button class="btn sm" data-act="moveExpCat" data-v="${esc(c.key)}" data-dir="1" ${i===list.length-1?'disabled':''} title="下移">↓</button>
              ${!c.builtin && !expCatUsed(c.key) ? `<button class="btn sm danger" data-act="removeExpCat" data-v="${esc(c.key)}">刪除</button>` : ''}</span></div>`).join('');
  return `<div class="person">
        <div class="section" style="margin-top:0">支出大類別</div>
        <div class="small muted">支出分頁的類別標籤、新增支出時的選項，順序就是這裡的順序；所有物件共用。可以改名稱、取消「使用中」（舊紀錄照樣顯示）。
          新增的類別要選比照哪一種表單；用過的不能刪。內建四類各有自己的計算（例如帳單的期間、設備購置跟著設備），不能刪。</div>
        <div class="type-list">${rows}</div>
        <div class="inline-field" style="margin-top:8px;flex-wrap:wrap">
          <input id="newExpCatName" class="tool-select" placeholder="新大類別，例如：裝潢、貸款" style="flex:1;min-width:140px">
          <select id="newExpCatBase" class="tool-select">${Object.entries(EXP_CAT_BASES).map(([k, d]) => `<option value="${k}">${esc(d.split('：')[0])}</option>`).join('')}</select>
          <button class="btn sm primary" data-act="addExpCat">＋ 新增大類別</button></div>
        <div class="small muted" style="margin-top:4px">${Object.values(EXP_CAT_BASES).map(esc).join('<br>')}</div>
      </div>`;
}
function addExpCat(){
  const name = ($('#newExpCatName').value || '').trim(), base = $('#newExpCatBase').value, list = expCatList();
  if(!name){ alert('請輸入大類別名稱'); return; }
  if(list.some(c => c.label === name)){ alert('已經有這個大類別了'); return; }
  if(!EXP_CAT_BASES[base]){ return; }
  saveExpCats([...list, { key: 'xc' + Date.now(), label: name, base }]);
  save(); render();
}
function moveExpCat(k, dir){
  const list = expCatList(), i = list.findIndex(c => c.key === k), j = i + dir;
  if(i < 0 || j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  saveExpCats(list); save(); render();
}
function removeExpCat(k){
  const c = expCatByKey(k); if(!c || c.builtin) return;
  if(expCatUsed(k)){ alert(`「${c.label}」已經有紀錄，不能刪除（可以取消「使用中」）`); return; }
  if(!confirm(`確定刪除大類別「${c.label}」？`)) return;
  saveExpCats(expCatList().filter(x => x.key !== k));
  (data.properties || []).forEach(p => { const s = propSettings(p.id); if(s.catTypes) delete s.catTypes[k]; });
  if(expCat === k) expCat = 'all';
  save(); render();
}
function saveExpCatField(el){
  const list = expCatList(), c = list.find(x => x.key === el.dataset.expcat); if(!c) return;
  if(el.dataset.ecf === 'label'){
    const v = el.value.trim();
    if(!v){ alert('名稱不能空白'); render(); return; }
    if(list.some(x => x.key !== c.key && x.label === v)){ alert('已經有這個大類別了'); render(); return; }
    c.label = v;
  }else c.hidden = !el.checked;
  saveExpCats(list); save(); render();
}
// 新增的大類別的子類別（這棟的設定）：跟帳單、管銷類別一樣的卡片
function catTypeCard(c){
  const arr = catTypesOf(c.key), k = esc(c.key);
  return `<div class="person">
        <div class="section" style="margin-top:0">${esc(c.label)}類別（支出分頁用）</div>
        <div class="small muted">新增${esc(c.label)}時可以選的類別，順序就是下拉選單的順序。刪掉的類別，舊紀錄保留原本的名稱。</div>
        <div class="type-list">${arr.map((tp, i) => `
          <div class="type-row">${catTypeChip(c.key, tp)}
            <span class="type-row-act">
              <button class="btn sm" data-act="moveCatType" data-cat="${k}" data-v="${esc(tp)}" data-dir="-1" ${i===0?'disabled':''} title="上移">↑</button>
              <button class="btn sm" data-act="moveCatType" data-cat="${k}" data-v="${esc(tp)}" data-dir="1" ${i===arr.length-1?'disabled':''} title="下移">↓</button>
              <button class="btn sm danger" data-act="removeCatType" data-cat="${k}" data-v="${esc(tp)}">刪除</button></span></div>`).join('')}</div>
        <div class="inline-field" style="margin-top:8px"><input id="newCatType_${k}" class="tool-select new-cat-type" data-cat="${k}" placeholder="新類別" style="flex:1">
          <button class="btn sm primary" data-act="addCatType" data-cat="${k}">＋ 新增類別</button></div>
      </div>`;
}
const setCatTypes = (k, list) => { const s = propSettings(); s.catTypes = { ...(s.catTypes || {}), [k]: list }; };
function addCatType(k){
  const inp = document.getElementById('newCatType_' + k), name = ((inp && inp.value) || '').trim(), types = catTypesOf(k);
  if(!name){ alert('請輸入類別名稱'); return; }
  if(types.includes(name)){ alert('已經有這個類別了'); return; }
  setCatTypes(k, [...types, name]); save(); render();
}
function removeCatType(k, name){
  const used = expensesHere().filter(x => expKey(x) === k && x.type === name).length;
  if(catTypesOf(k).length <= 1){ alert('至少要保留一個類別'); return; }
  if(!confirm(used ? `「${name}」已經有 ${used} 筆在用。刪除類別後，這些紀錄會保留原本的類別名稱，只是新增時不能再選它。確定刪除？` : `確定刪除類別「${name}」？`)) return;
  setCatTypes(k, catTypesOf(k).filter(t => t !== name)); save(); render();
}
function moveCatType(k, name, dir){
  const t = [...catTypesOf(k)], i = t.indexOf(name), j = i + dir;
  if(j < 0 || j >= t.length) return;
  [t[i], t[j]] = [t[j], t[i]]; setCatTypes(k, t); save(); render();
}
// 備份提醒（第 6 階段 6d；只有資料庫版）：上次下載備份的時間、幾天提醒一次
function backupRemindRow(){
  if(!noLegacy()) return '';
  const last = data.settings && data.settings.lastBackupAt, n = daysSince(last), every = backupRemindDays();
  const when = last ? `${auditTime(last)}（${n <= 0 ? '今天' : n + ' 天前'}）` : '還沒有下載過';
  const opts = [[3, '3 天'], [7, '7 天'], [14, '14 天'], [30, '30 天'], [0, '不提醒']];
  if(!opts.some(([v]) => v === every)) opts.push([every, every + ' 天']);
  return `<div class="small" style="margin:0 0 10px;display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <span>上次下載備份：<b>${esc(when)}</b></span>
          <label class="small">超過<select id="backupRemind" class="tool-select" style="margin:0 4px">${opts.map(([v, t]) => `<option value="${v}" ${v === every ? 'selected' : ''}>${t}</option>`).join('')}</select>沒備份就提醒</label>
        </div>`;
}
