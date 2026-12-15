/* =========================================================
   畫面架構：分頁切換、視窗、共用小元件
   ========================================================= */
let currentPage = 'room';
function render(){ withCalcCache(render_); }   // 同一次畫面更新，同一位房客的帳只算一次
function render_(){
  const unread = unreadCount(), sdue = settleDueIssues();
  $('#brandLink').classList.toggle('active', currentPage === 'settings');   // 點左上角店名＝設定分頁
  renderPropertySwitch();                                                 // 左上角：目前物件的下拉選單（只有一棟也顯示，6d）
  $('#tabs').innerHTML = Object.entries(PAGES).filter(([key]) => key !== 'settings').map(([key, p]) =>
    `<a data-act="go" data-page="${key}" class="${key===currentPage?'active':''} ${p.tip ? 'icon-tab' : ''}" ${p.tip ? `title="${p.tip}"` : ''}>${p.title}${key==='account' && unread ? `<span class="tab-badge">${unread}</span>` : ''}${(n => n ? `<span class="tab-badge" title="結算月還沒抄表">${n}</span>` : '')(key === 'meter' ? sdue.filter(i => i.kind === 'elec').length : key === 'water' ? sdue.filter(i => i.kind === 'water').length : 0)}</a>`
  ).join('');
  $('#view').innerHTML = PAGES[currentPage].render();
  limitRows('.contract-scroll', 8);
  applyReadOnly($('#view'));   // 唯讀／暫停時，會改資料的按鈕變灰
  const on = $('#tabs a.active'); if(on && on.scrollIntoView) on.scrollIntoView({ block:'nearest', inline:'nearest' });   // 分頁列可以左右滑：目前的分頁捲到看得到
}
// 表格最多顯示 n 列，超過就讓外框上下捲動（每列高度不一定一樣，所以用實際位置算）
function limitRows(sel, n){
  const box = $(sel); if(!box) return;
  const rows = box.querySelectorAll('tbody tr');
  if(rows.length <= n){ box.style.maxHeight = ''; return; }
  const top = box.getBoundingClientRect().top - box.scrollTop;
  box.style.maxHeight = Math.ceil(rows[n].getBoundingClientRect().top - top) + 'px';
}
// 畫面上的警告框
const issuesBox = list => list.length ? `<div class="hint-box" style="border-color:var(--bad)"><b class="warn">⚠ ${list.every(i => i.which === '初始日期') ? '電表／水表缺初始日期' : '交接日沒有抄表'}</b>
  <div class="small">${list.map(i => esc(issueText(i))).join('<br>')}</div>
  <div class="small muted">請到電表／水表分頁補一筆當天的抄表。補上之前，跨過交接日的那一期不會向任何人收費。</div></div>` : '';
// 入住、退租後立刻檢查，缺抄表就跳出警告
function warnHandover(t, s){
  const list = stayMeterIssues(t, s);
  if(list.length) alert('⚠ 交接日沒有抄表（或表缺初始日期）\n\n' + list.map(issueText).join('\n')
    + '\n\n請到電表／水表分頁補一筆當天的抄表。補上之前，跨過交接日的那一期不會向任何人收費。');
}
const leaseBadge = t => { const a = leaseAlert(currentLease(t)); return a ? `<div class="small lease-badge ${a.level === 'expired' ? 'warn' : ''}" style="${a.level === 'soon' ? 'color:#b26a00' : ''}">⚠ ${esc(a.text)}</div>` : ''; };
// 日期區間選擇列（prefix 用來區分是哪個分頁）
function rangeBar(prefix, from, to, presets){
  const cur = presets.find(([k]) => { const [f,tt] = presetRange(k); return f === from && tt === to; });
  return `
    <span class="small muted">日期</span>
    <input type="date" id="${prefix}From" value="${from}"> <span class="muted">～</span> <input type="date" id="${prefix}To" value="${to}">
    <span class="seg">${presets.map(([k,label]) => `<button class="${cur && cur[0]===k ? 'on' : ''}" data-act="${prefix}Range" data-v="${k}">${label}</button>`).join('')}</span>`;
}
function openModal(html, wide){ $('#modalBox').innerHTML = html; $('#modalBox').classList.toggle('wide', !!wide); $('#modal').classList.remove('hidden');  applyReadOnly($('#modalBox')); }
function closeModal(){ $('#modal').classList.add('hidden'); }
