/* =========================================================
   Tenant 分頁：房客資料、租約（續約、解約、更正、簽新約）、單價／房租調整、歸檔
   ========================================================= */
let tenantView = 'current';   // 'current' 目前房客 ／ 'history' 歷史房客

// 一個人的卡片（目前房客、歷史房客共用）
const STATE_TAG = { living:'', movedOut:'合約已結束・待完成', away:'合約中・暫時沒住', notYet:'合約中・尚未入住', none:'沒有合約' };
const LEASE_STATE = { completed:'已完成', ended:'已結束・待完成', terminating:'已約定解約', holdover:'到期續住中', active:'合約中' };
function personCard(t){
  const l = L(t), st = tenantState(t), others = leasesOf(t.id).filter(x => x.id !== l.id);
  return `
    <div class="person ${t.archived ? 'archived' : ''}">
      <div class="person-name">👤 ${esc(t.name)}
        ${t.archived ? `<span class="tag">${esc(t.archivedAt)} 移至歷史</span>`
                     : `<span class="tag">${t.roomId ? '🚪 ' + esc(roomCode(t.roomId)) : esc(STATE_TAG[st] || '')}</span>`}</div>

      <div class="section">房客資料</div>
      <dl>
        <dt>電話</dt><dd>${show(t.phone)}</dd>
        <dt>緊急聯絡人</dt><dd>${show(t.emergencyName)}</dd>
        <dt>緊急聯絡電話</dt><dd>${show(t.emergencyPhone)}</dd>
        <dt>同住人</dt><dd>${show(t.roommateName)}</dd>
        <dt>同住人電話</dt><dd>${show(t.roommatePhone)}</dd>
        <dt>常用匯款銀行</dt><dd>${show(t.bankName)}</dd>
        <dt>常用匯款帳號</dt><dd>${show(t.bankAccount)}</dd>
        <dt>備註</dt><dd>${show(t.note)}</dd>
      </dl>

      <div class="section">租約${l.id ? `<span class="tag">${esc(LEASE_STATE[leaseState(l)])}</span>` : ''}</div>
      ${l.id ? `<dl>
        <dt>房號</dt><dd>${l.roomId ? esc(roomCode(l.roomId)) : '<span class="muted">還沒指定（放入房間時決定）</span>'}</dd>
        <dt>租期</dt><dd>${show(l.startDate)} ～ ${show(l.endDate)}${leaseBadge(t)}</dd>
        ${l.terminatedAt ? `<dt>解約</dt><dd class="warn">${esc(l.terminatedAt)} 解約${Number(l.terminateFee) ? `・違約金 ${money(l.terminateFee)}` : ''}${l.terminateNote ? `<div class="small muted">${esc(l.terminateNote)}</div>` : ''}</dd>` : ''}
        <dt>月租金</dt><dd>${rateDisplay(l, 'rent')}</dd>
        <dt>繳費週期</dt><dd>${termText(l, 'payCycle')}</dd>
        <dt>電費</dt><dd>${rateDisplay(l, 'elec')}</dd>
        <dt>水費</dt><dd>${rateDisplay(l, 'water')}</dd>
        <dt>水電費收款</dt><dd>${termText(l, 'utilMode')}</dd>
        <dt>押金</dt><dd>${money(l.deposit)}</dd>
      </dl>
      ${periodDayNote(l) ? `<div class="small muted" style="margin-top:4px">📅 ${esc(periodDayNote(l))}</div>` : ''}
      ${leaseRenewals(l).length ? `<div class="small muted" style="margin-top:4px">續約紀錄：${leaseRenewals(l).map(r => `${esc(r.date)} 續到 ${esc(r.toEnd)}${[r.rent !== '' && r.rent != null ? `月租 ${money(r.rent)}` : '', r.payCycle !== undefined ? PAY_CYCLE[r.payCycle] : '', r.utilMode !== undefined ? '水電' + UTIL_MODE[r.utilMode] : ''].filter(Boolean).map(x => `（${x}）`).join('')}`).join('、')}</div>` : ''}
      ${leaseUtilChanges(l).length ? `<div class="small muted" style="margin-top:2px">水電收費方式變更：${leaseUtilChanges(l).map(e => `${esc(e.date)} 記錄：${esc(e.from)} 起改為${esc(UTIL_MODE[e.utilMode] || e.utilMode)}${e.note ? `（${esc(e.note)}）` : ''}`).join('、')}</div>` : ''}
      ${leaseCorrections(l).length ? `<div class="small muted" style="margin-top:2px">更正紀錄：${leaseCorrections(l).map(c => `${esc(c.date)} ${esc(c.what)}（${esc(c.reason)}）`).join('、')}</div>` : ''}
      ${others.length ? `<div class="small muted" style="margin-top:4px">其他合約：${others.map(o => `${esc(roomCode(o.roomId) || '—')} ${esc(o.startDate)}～${esc(o.terminatedAt || o.endDate || '')}（${LEASE_STATE[leaseState(o)]}）`
          + (t.archived || o.completedAt ? '' : ` <button class="btn sm" data-act="correctLease" data-id="${t.id}" data-lease="${o.id}" title="起租日、到期日打錯時使用">更正</button>`)
          + (t.archived ? '' : leaseState(o) === 'ended' ? ` <button class="btn sm" data-act="completeLease" data-lease="${o.id}">完成合約</button>`
                                : o.completedAt ? ` <button class="btn sm" data-act="undoCompleteLease" data-lease="${o.id}" title="按錯時用">取消完成</button>` : '')).join('、')}</div>` : ''}`
      : '<div class="small muted">還沒有租約。按「簽約」建立租約。</div>'}

      <div class="section">入住紀錄</div>
      <dl>${staysOf(t.id).map(s => `
        <dt>${isGarage(s.roomId) ? '🚗 ' + esc(roomCode(s.roomId)) : '🚪 ' + esc(roomCode(s.roomId))}</dt>
        <dd>${show(s.moveIn)} ～ ${s.moveOut ? esc(s.moveOut) : s.needsCheck ? `<span class="warn">退租日未知</span> <button class="btn sm" data-act="fixMoveOut" data-sid="${s.id}">補填</button>` : canEditMoveIn(s) ? `預定入住 <button class="btn sm" data-act="editMoveIn" data-sid="${s.id}">修改</button>` : '入住中'}
          ${stayMeterIssues(t, s).map(i => `<div class="warn small">⚠ ${esc(issueText(i))}</div>`).join('')}</dd>`).join('')
        || '<dt>—</dt><dd class="muted">尚未入住過房間</dd>'}</dl>

      <div class="person-actions">
        ${t.archived
          ? `<button class="btn sm" data-act="restoreTenant" data-id="${t.id}">移回目前房客</button>`
          : `<button class="btn sm" data-act="editTenant" data-id="${t.id}">編輯</button>
             <button class="btn sm" data-act="openRates" data-id="${t.id}">調整房租／單價／收費方式</button>
             ${canRenew(l) ? `<button class="btn sm" data-act="renewLease" data-id="${t.id}">續約</button>` : ''}
             ${canTerminate(l) ? `<button class="btn sm" data-act="terminateLease" data-id="${t.id}">解約</button>` : ''}
             ${canEditTerminate(l) ? `<button class="btn sm" data-act="terminateLease" data-id="${t.id}" data-lease="${l.id}">修改解約日</button>` : ''}
             ${l.terminatedAt && !l.completedAt ? `<button class="btn sm" data-act="undoTerminateLease" data-id="${t.id}">撤銷解約</button>` : ''}
             ${leaseLocked(l) && !l.completedAt ? `<button class="btn sm" data-act="correctLease" data-id="${t.id}" title="起租日、到期日打錯時使用">更正</button>` : ''}
             ${leaseState(l) === 'ended' ? `<button class="btn sm" data-act="completeLease" data-lease="${l.id}">完成合約</button>` : ''}
             ${canSignNew(t) ? `<button class="btn sm primary" data-act="signLease" data-id="${t.id}">${l.id ? '簽新約' : '簽約'}</button>` : ''}`}
        <button class="btn sm danger" data-act="deleteTenant" data-id="${t.id}">刪除</button>
      </div>
    </div>`;
}
// 卡片上的單價：目前單價；有調整過就註明生效日和原價
function rateDisplay(l, kind){
  const now = rateAt(l, kind, today()), ch = rateChangesOf(l, kind), last = ch.filter(c => c.from <= today()).pop();
  const next = ch.find(c => c.from > today());
  const unit = kind === 'rent' ? '' : '每度 ';
  return `${unit}${money(now)}`
    + (last ? `<span class="small muted">（${esc(last.from)} 起調整）</span>` : '')
    + (next ? `<div class="small" style="color:#b26a00">${esc(next.from)} 起改為${unit}${money(next.rate)}</div>` : '');
}
function renderTenant(){
  const current = tenantsHere().filter(t => !t.archived);                         // 只看目前這棟（4d）
  const history = tenantsHere().filter(t => t.archived).sort((a,b) => (b.archivedAt||'').localeCompare(a.archivedAt||''));

  // 歷史房客畫面
  if(tenantView === 'history'){
    return `
      <div class="toolbar">
        <button class="btn" data-act="tenantView" data-v="current">← 返回</button>
        <h2>歷史房客</h2><span class="muted small">共 ${history.length} 人</span>
      </div>
      ${history.length ? `<div class="person-grid">${history.map(personCard).join('')}</div>`
                       : `<div class="empty">目前沒有歷史房客。房客的合約都「完成」後，就會移到這裡。</div>`}`;
  }

  // 目前房客畫面
  return `
    <div class="toolbar">
      <h2>Tenant</h2><span class="muted small">共 ${current.length} 人</span>
      ${sampleAllowed() ? `<button class="btn" data-act="loadSample">載入範例資料</button>` : ''}
      <button class="btn" data-act="tenantView" data-v="history">📁 歷史房客（${history.length}）</button>
      <button class="btn primary" data-act="newTenant">＋ 新增房客</button>
    </div>
    ${current.length ? `<div class="person-grid">${current.map(personCard).join('')}</div>`
                     : `<div class="empty">還沒有房客，按右上角「＋ 新增房客」開始建立。</div>`}`;
}
/* ---------- 新增／編輯 房客表單 ---------- */
function openTenantForm(t){
  t = t || {};
  const l = t.id ? L(t) : {};
  const opt = (obj, val) => Object.entries(obj).map(([k,v]) =>
    `<option value="${k}" ${val===k?'selected':''}>${v}</option>`).join('');

  openModal(`
    <h3>${t.id ? '編輯房客' : '新增房客'}</h3>

    <div class="section">房客資料</div>
    <div class="form">
      <label><span>姓名 <span class="req">*</span></span><input id="f_name" value="${esc(t.name)}"></label>
      <label>電話<input id="f_phone" type="tel" value="${esc(t.phone)}"></label>
      <label>緊急聯絡人<input id="f_emergencyName" value="${esc(t.emergencyName)}"></label>
      <label>緊急聯絡人電話<input id="f_emergencyPhone" type="tel" value="${esc(t.emergencyPhone)}"></label>
      <label>同住人姓名<input id="f_roommateName" value="${esc(t.roommateName)}"></label>
      <label>同住人電話<input id="f_roommatePhone" type="tel" value="${esc(t.roommatePhone)}"></label>
      <label>常用匯款銀行<input id="f_bankName" value="${esc(t.bankName)}" placeholder="例如：台灣銀行"></label>
      <label>常用匯款帳號<input id="f_bankAccount" inputmode="numeric" value="${esc(t.bankAccount)}"></label>
      <label class="full">備註<textarea id="f_note">${esc(t.note)}</textarea></label>
    </div>

    ${l.id ? `
    <div class="section">租約條件（目前這份合約）</div>
    <div class="form">
      <label>起租日<input id="f_startDate" type="date" value="${esc(l.startDate)}" ${leaseLocked(l) ? 'disabled' : ''}></label>
      <label>到期日<input id="f_endDate" type="date" value="${esc(l.endDate)}" ${leaseLocked(l) ? 'disabled' : ''}></label>
      ${leaseLocked(l) ? `<div class="small muted full">房客已經入住，合約條件已鎖住（改了會從起租日整份重算，連過去的帳一起改掉）：<br>
        ・月租、電費、水費單價：用「調整房租／單價／收費方式」，從某天起生效<br>
        ・水電收費方式：用「調整房租／單價／收費方式」從某天起變更（已收款的帳不會被改到），或在「續約」時調整<br>
        ・繳費週期：在「續約」時調整，從續約起算日生效<br>
        ・起租日、到期日、押金打錯：用「更正」（要寫原因、先列出影響）；延長請用「續約」、提前結束請用「解約」</div>` : ''}
      <label>月租金（起租時）<input id="f_rent" type="number" min="0" value="${esc(l.rent)}" ${leaseLocked(l) ? 'disabled' : ''}></label>
      <label>繳費週期<select id="f_payCycle" ${leaseLocked(l) ? 'disabled' : ''}>${opt(PAY_CYCLE, l.payCycle || 'month')}</select></label>
      <label>電費（一度幾元，起租時）<input id="f_elecRate" type="number" min="0" step="0.1" value="${esc(l.elecRate)}" ${leaseLocked(l) ? 'disabled' : ''}></label>
      <label>水費（一度幾元，起租時）<input id="f_waterRate" type="number" min="0" step="0.1" value="${esc(l.waterRate)}" ${leaseLocked(l) ? 'disabled' : ''}></label>
      <label>水電費收費方式<select id="f_utilMode" ${leaseLocked(l) ? 'disabled' : ''}>${opt(UTIL_MODE, l.utilMode || 'monthly')}</select></label>
      <label>押金金額<input id="f_deposit" type="number" min="0" value="${esc(l.deposit)}" ${leaseLocked(l) ? 'disabled' : ''}></label>
    </div>` : (t.id ? '<div class="small muted" style="margin-top:10px">還沒有租約：存好後按房客卡片上的「簽約」。</div>' : '<div class="small muted" style="margin-top:10px">存好後會接著打開「簽約」，填房間、租期、月租等合約條件。</div>')}

    <div class="form-actions">
      ${t.id && !openLeasesOf(t.id).length ? `<button class="btn danger" style="margin-right:auto" data-act="archiveTenant" data-id="${t.id}">移至歷史房客</button>` : ''}
      <button class="btn" data-act="closeModal">取消</button>
      <button class="btn primary" data-act="saveTenant" data-id="${t.id || ''}">儲存</button>
    </div>`);
}
function saveTenant(id){
  const v = key => { const el = $('#f_' + key); return el ? el.value.trim() : ''; };   // 沒有合約時，表單沒有合約欄位
  const num = key => v(key) === '' ? '' : Number(v(key));

  if(!v('name')){ alert('請輸入姓名'); return; }
  if(v('startDate') && v('endDate') && v('endDate') <= v('startDate')){ alert('到期日要晚於起租日'); return; }

  // 房客資料（記在房客身上）
  const record = {
    name: v('name'), phone: v('phone'),
    emergencyName: v('emergencyName'), emergencyPhone: v('emergencyPhone'),
    roommateName: v('roommateName'), roommatePhone: v('roommatePhone'),
    bankName: v('bankName'), bankAccount: v('bankAccount'),
    note: v('note')
  };
  // 租約資料（記在目前這份合約上）
  const leaseRec = {
    startDate: v('startDate'), endDate: v('endDate'),
    rent: num('rent'), payCycle: v('payCycle'),
    elecRate: num('elecRate'), waterRate: num('waterRate'),
    utilMode: v('utilMode'), deposit: num('deposit')
  };
  const newLease = tid => ({ id: 'L' + Date.now(), tenantId: tid, roomId: '', ...leaseRec, rentAdjust: {} });

  if(id){
    const t = data.tenants.find(t => t.id === id), l = currentLease(t);
    // 已入住：合約條件鎖住，不從表單改（就算畫面被改過也一樣）
    if(l && leaseLocked(l)) ['startDate','endDate','rent','payCycle','elecRate','waterRate','utilMode','deposit'].forEach(k => { leaseRec[k] = l[k] ?? ''; });
    if(l && !leaseRec.startDate){ alert('合約的起租日不能清空（要結束合約請用「解約」）'); return; }
    const apply = () => {
      Object.assign(t, record);
      if(l){
        const first = leaseStays(l)[0];
        if(first && first.moveIn === (l.startDate || '') && leaseRec.startDate) first.moveIn = leaseRec.startDate;
        Object.assign(l, leaseRec);
      }else if(leaseRec.startDate) data.leases.push(newLease(t.id));
    };
    // 會改到已到期的帳（改起租日、月租、週期、單價…）→ 先列出影響，確認後才存
    const imp = dueImpact(t, apply);
    if(imp && !confirm(`這次修改會改到「已經到期」的帳：\n\n${imp}\n\n`
        + (l && String(leaseRec.rent) !== String(l.rent) ? '如果是續約調整房租，請改用「調整單價／房租」新增生效日，過去的期別就不會變。\n\n' : '')
        + '確定要修改嗎？')) return;
    apply();
  }else{
    const tid = 't' + Date.now();
    data.tenants.push({ id: tid, propertyId: curPid(), ...record });   // 房客屬於目前這棟（4d）
    save(); render();
    openSignLease(tid);          // 新增房客後，接著簽約
    return;
  }
  save(); closeModal(); render();
}
// ---------- 調整單價 ----------
function openRates(id){
  const t = data.tenants.find(x => x.id === id), l = currentLease(t);
  if(!l){ alert('這位房客還沒有租約，請先按「編輯」填起租日、月租'); return; }
  const periods = rentPeriods(l);
  const table = kind => {
    const name = kind === 'elec' ? '⚡ 電費' : kind === 'water' ? '💧 水費' : '🏠 房租', base = kind === 'elec' ? l.elecRate : kind === 'water' ? l.waterRate : l.rent;
    const unit = kind === 'rent' ? '月租' : '每度';
    // 房租：生效日在期中 → 從下一期開始
    const startsAt = c => { const p = periods.find(p => p.from >= c.from); return p && p.from !== c.from ? `<div class="small muted">從 ${esc(p.from)} 那期起</div>` : ''; };
    const rows = rateChangesOf(l, kind).map(c => `
      <tr><td>${esc(c.from)} 起${kind === 'rent' ? startsAt(c) : ''}</td><td class="num">${unit} ${money(c.rate)}</td>
        <td><button class="btn sm danger" data-act="deleteRate" data-id="${t.id}" data-cid="${c.id}">刪除</button></td></tr>`).join('');
    return `<div class="rate-block"><div class="util-h">${name}</div>
      <div class="tbl-wrap"><table class="mtable"><tbody>
        <tr><td>${esc(l.startDate || '起租時')}${l.startDate ? ' 起（起租）' : ''}</td><td class="num">${unit} ${money(base)}</td><td></td></tr>${rows}
      </tbody></table></div></div>`;
  };
  openModal(`
    <h3>調整房租／單價／收費方式・${esc(t.name)}${l.roomId ? `（${esc(roomCode(l.roomId))} 合約）` : ''}</h3>
    <div class="small muted" style="margin-bottom:10px">電費、水費用每期抄表「起算日」有效的單價（調價日落在抄表期間中間，這一期還是舊價，下一期才用新價）；房租每一期用「那期第一天」有效的月租（生效日在期中，從下一期開始）。新增未來的調整，已經過去的帳不會變。</div>
    ${table('rent')}${table('elec')}${table('water')}
    ${utilModeBlock(t, l)}
    <div class="section">新增調整</div>
    <div class="form rate-form">
      <label>項目<select id="rt_kind"><option value="rent">房租（月租）</option><option value="elec">電費</option><option value="water">水費</option></select></label>
      <label>生效日<input type="date" id="rt_from" value="${today()}"></label>
      <label>新金額（房租：每月；水電：每度）<input type="number" min="0" step="0.1" id="rt_rate"></label>
    </div>
    <div class="form-actions">
      <button class="btn" data-act="closeModal">關閉</button>
      <button class="btn primary" data-act="addRate" data-id="${t.id}">＋ 新增調整</button>
    </div>`);
}
function addRate(id){
  const t = data.tenants.find(x => x.id === id), l = currentLease(t);
  const kind = $('#rt_kind').value, from = $('#rt_from').value, rate = $('#rt_rate').value;
  if(!from){ alert('請選擇生效日'); return; }
  if(rate === ''){ alert('請輸入新單價'); return; }
  if(l.startDate && from <= l.startDate){ alert('生效日要在起租日之後。起租時的單價請直接在「編輯」修改。'); return; }
  if(leaseRateChanges(l).some(c => c.kind === kind && c.from === from)){ alert('這一天已經有同項目的調整了'); return; }
  const add = () => { data.leaseRateChanges.push({ id:'c'+Date.now(), leaseId:l.id, kind, from, rate:Number(rate) }); };
  const imp = dueImpact(t, add);   // 生效日在過去：會改到已到期的帳 → 先確認
  if(imp && !confirm(`這筆調整的生效日在過去，會改到「已經到期」的帳：\n\n${imp}\n\n確定要新增嗎？`)) return;
  add();
  save(); render(); openRates(id);
}
function deleteRate(id, cid){
  const t = data.tenants.find(x => x.id === id), l = currentLease(t), c = data.leaseRateChanges.find(x => x.id === cid);
  const imp = dueImpact(t, () => { data.leaseRateChanges = data.leaseRateChanges.filter(x => x.id !== cid); });
  if(!confirm(`確定刪除「${c.from} 起${c.kind === 'rent' ? '月租' : '每度'} ${money(c.rate)}」這筆調整？`
      + (imp ? `\n\n會改到「已經到期」的帳：\n\n${imp}` : ''))) return;
  data.leaseRateChanges = data.leaseRateChanges.filter(x => x.id !== cid);
  save(); render(); openRates(id);
}
// ---------- 合約期間變更水電收費方式 ----------
function utilModeBlock(t, l){
  const ev = termEvents(l, 'utilMode'), last = ev[ev.length - 1];
  const rows = ev.map(e => `<tr><td>${esc(e.at)} 起${e.util ? '' : '（續約）'}</td><td>${esc(UTIL_MODE[e.next] || e.next)}
      ${e.util ? `<div class="small muted">${esc(e.util.date)} 記錄${e.util.note ? '・' + esc(e.util.note) : ''}</div>` : ''}</td>
      <td>${e.util && e === last ? `<button class="btn sm danger" data-act="deleteUtilChange" data-id="${t.id}" data-eid="${e.util.id}">刪除</button>` : ''}</td></tr>`).join('');
  return `<div class="rate-block"><div class="util-h">🧾 水電收費方式</div>
    <div class="tbl-wrap"><table class="mtable util-tbl"><tbody>
      <tr><td>${esc(l.startDate || '起租時')}${l.startDate ? ' 起（起租）' : ''}</td><td>${esc(UTIL_MODE[ev.length ? ev[0].prev : (l.utilMode || 'monthly')] || '—')}</td><td></td></tr>${rows}
    </tbody></table></div>
    ${leaseLocked(l) ? `
    <div class="small muted" style="margin:8px 0 6px">合約期間跟房客講好換收費方式時用：從生效日起算的抄表期間用新方式，之前的照舊。已經收款的帳不會被改到；還沒收款的帳會先列出怎麼變，讓你確認。</div>
    <div class="form rate-form">
      <label>新的收費方式<select id="uc_mode">${Object.entries(UTIL_MODE).filter(([k]) => k !== (l.utilMode || 'monthly')).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></label>
      <label>生效日<input type="date" id="uc_from" value="${today()}"></label>
      <label>備註<input id="uc_note" placeholder="例如：跟房客協議，已簽變更協議"></label>
    </div>
    <div style="display:flex;justify-content:flex-end;margin-top:8px"><button class="btn sm" data-act="addUtilChange" data-id="${t.id}">變更收費方式</button></div>`
    : '<div class="small muted" style="margin-top:6px">還沒入住：直接按「編輯」改水電費收費方式。</div>'}</div>`;
}
// 檢查影響：已收款的會被改到 → 擋下來（回傳 false）；有還沒收款的會變 → 列出來確認
function confirmUtilChange(t, l, change, title, minFrom){
  const imp = utilChangeImpact(t, l, change);
  if(imp.blocked.length){
    alert(`${title}，會改到已經收款的水電費，帳會對不上，不能變更：\n\n・${imp.blocked.join('\n・')}`
      + (minFrom ? `\n\n生效日最早可以設 ${minFrom}（最後一筆已收款水電費那期起算日的隔天）。` : ''));
    return false;
  }
  if(imp.lines.length) return confirm(`${title}，會改到這些還沒收款的水電費：\n\n・${imp.lines.join('\n・')}\n\n確定要變更嗎？`);
  return confirm(`${title}？\n\n已經開出的帳都不受影響。`);
}
function addUtilChange(id){
  const t = data.tenants.find(x => x.id === id), l = currentLease(t);
  const mode = $('#uc_mode').value, from = $('#uc_from').value, note = $('#uc_note').value.trim(), cur = l.utilMode || 'monthly';
  if(!from){ alert('請選擇生效日'); return; }
  if(!leaseLocked(l)){ alert('還沒入住：請直接按「編輯」改水電費收費方式。'); return; }
  if(l.startDate && from < l.startDate){ alert(`生效日不能早於起租日 ${l.startDate}。要整份合約都改，生效日設起租日就可以。`); return; }   // 設起租日＝整份合約改（已收款的帳一樣不會被改到）
  const last = termEvents(l, 'utilMode').pop();
  if(last && from <= last.at){ alert(`生效日要在 ${last.at} 之後（${last.at} 起已經有一次${last.util ? '變更' : '續約改收費方式'}）。`); return; }
  if(mode === cur){ alert('跟目前的收費方式一樣'); return; }
  const rec = { id:'uc' + Date.now(), leaseId:l.id, kind:'util', date: today(), from, prevUtilMode: cur, utilMode: mode, note };
  const change = () => { data.leaseEvents.push(rec); l.utilMode = mode; };
  if(!confirmUtilChange(t, l, change, `從 ${from} 起把水電收費方式改成「${UTIL_MODE[mode]}」`, utilChangeMinFrom(t, l))) return;
  change();
  save(); render(); openRates(id);
}
function deleteUtilChange(id, eid){
  const t = data.tenants.find(x => x.id === id), l = currentLease(t), e = data.leaseEvents.find(x => x.id === eid);
  const last = termEvents(l, 'utilMode').pop();
  if(!e || !last || last.util !== e){ alert('只能刪除最後一次的變更'); return; }
  const change = () => { data.leaseEvents = data.leaseEvents.filter(x => x.id !== eid); l.utilMode = e.prevUtilMode; };
  if(!confirmUtilChange(t, l, change, `刪除「${e.from} 起改成${UTIL_MODE[e.utilMode]}」這次變更（改回「${UTIL_MODE[e.prevUtilMode]}」）`)) return;
  change();
  save(); render(); openRates(id);
}
function archiveTenant(id){
  const t = data.tenants.find(x => x.id === id);
  // 全部結清才能歸檔（還住在房間裡的，要先到 Room 移出）
  const st = settleStatus(t);
  if(!st.ok){
    alert(`「${t.name}」還沒結清，不能移至歷史：\n\n・` + st.reasons.join('\n・')
      + '\n\n可以在「帳款」分頁的「合約已結束、待完成」收款、退押金。');
    return;
  }
  if(!confirm(`確定要把「${t.name}」移至歷史房客嗎？
（資料會保留，之後可以在「歷史房客」查看或移回）`)) return;
  doArchiveTenant(id, true);
}
function doArchiveTenant(id, noRoom){
  const t = data.tenants.find(x => x.id === id);
  let d = '';
  if(!noRoom){ d = readMoveOut(openStayOf(t.id)); if(!d) return; }
  t.archived = true; t.archivedAt = today(); if(t.roomId) t.lastRoomId = t.roomId; t.roomId = '';   // 移至歷史時一併移出房間
  openLeasesOf(t.id).forEach(l => { l.completedAt = today(); });                                      // 合約都完成
  const s = d ? closeStay(t.id, d) : null;   // 入住紀錄補上退租日
  save(); closeModal(); render(); if(s) warnHandover(t, s);
}
function restoreTenant(id){
  const t = data.tenants.find(x => x.id === id);
  if(!confirm(`確定要把「${t.name}」移回目前房客嗎？`)) return;
  t.archived = false; delete t.archivedAt;
  const last = leasesOf(t.id).pop(); if(last) delete last.completedAt;   // 最後一份合約改回「還沒完成」
  save(); render();
}
function deleteTenant(id){
  const t = data.tenants.find(x => x.id === id);
  const np = (data.payments || []).filter(p => p.tenantId === id).length, nr = (data.refunds || []).filter(r => r.tenantId === id).length;
  if(np || nr){
    alert(`「${t.name}」有 ${np ? np + ' 筆收款' : ''}${np && nr ? '、' : ''}${nr ? nr + ' 筆退款' : ''}紀錄，不能刪除。\n\n`
      + '・房客退租或不住了：結清後按「完成合約」，房客會移到歷史房客保留紀錄\n・收款是記錯的：先到「帳款」刪掉那幾筆收款，再刪除房客');
    return;
  }
  if(!confirm(`確定要刪除「${t.name}」嗎？`)) return;
  data.tenants = data.tenants.filter(x => x.id !== id);
  data.stays = (data.stays || []).filter(s => s.tenantId !== id);   // 入住紀錄一起刪
  const gone = new Set((data.leases || []).filter(l => l.tenantId === id).map(l => l.id));
  data.leases = (data.leases || []).filter(l => l.tenantId !== id);  // 租約一起刪（連同調價、續約、更正紀錄）
  data.leaseRateChanges = data.leaseRateChanges.filter(c => !gone.has(c.leaseId));
  data.leaseEvents = data.leaseEvents.filter(e => !gone.has(e.leaseId));
  save(); render();
}

// ---------- 續約：延長到期日；新月租（不填＝不變）從原到期日隔天起生效 ----------
function openRenewLease(id){
  const t = data.tenants.find(x => x.id === id), l = currentLease(t);
  if(!canRenew(l)){ alert('這份合約不能續約（已解約、已結束或已完成）。\n\n合約已經結束、房客要回來住，請用「簽新約」。'); return; }
  const from = addDays(l.endDate, 1), cur = rateAt(l, 'rent', l.endDate);
  openModal(`
    <h3>續約・${esc(t.name)}${l.roomId ? `（${esc(roomCode(l.roomId))}）` : ''}</h3>
    <div class="small muted" style="margin-bottom:10px">目前合約 ${esc(l.startDate)} ～ ${esc(l.endDate)}${isHoldover(l) ? `（<span class="warn">已到期，續住中</span>）` : ''}，月租 ${money(cur)}。
      續約後從 ${esc(from)} 起接著算，同一份合約、同一個房間。新月租、繳費週期、水電收費方式都從 ${esc(from)} 起生效，房租期別也從那天重新起算。</div>
    <div class="form">
      <label>新的到期日<input type="date" id="rn_end" value="${esc(addDays(addMonths(from, 12), -1))}" min="${esc(from)}"></label>
      <label>新月租（不填＝不變）<input type="number" min="0" id="rn_rent" placeholder="${esc(cur)}"></label>
      <label>繳費週期<select id="rn_payCycle">${Object.entries(PAY_CYCLE).map(([k,v]) => `<option value="${k}" ${(l.payCycle || 'month') === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label>水電費收費方式<select id="rn_utilMode">${Object.entries(UTIL_MODE).map(([k,v]) => `<option value="${k}" ${(l.utilMode || 'monthly') === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label class="full">備註<input id="rn_note" placeholder="例如：續約一年，月租調為 8,000"></label>
    </div>
    <div class="form-actions">
      <button class="btn" data-act="closeModal">取消</button>
      <button class="btn primary" data-act="doRenewLease" data-id="${t.id}">確定續約</button>
    </div>`);
}
function doRenewLease(id){
  const t = data.tenants.find(x => x.id === id), l = currentLease(t);
  const end = $('#rn_end').value, rent = $('#rn_rent').value.trim(), note = $('#rn_note').value.trim(), from = addDays(l.endDate, 1);
  const cyc = $('#rn_payCycle').value, um = $('#rn_utilMode').value;
  if(!end){ alert('請填新的到期日'); return; }
  if(end <= l.endDate){ alert(`新的到期日要晚於目前的到期日 ${l.endDate}`); return; }
  if(rent !== '' && !(Number(rent) >= 0)){ alert('新月租要是數字'); return; }
  const later = leaseUtilChanges(l).find(e => e.from >= from);          // 續約起算日之後已經有「變更收費方式」：先後順序會亂掉
  if(um !== (l.utilMode || 'monthly') && later){ alert(`${later.from} 起已經有一次變更水電收費方式（改成${UTIL_MODE[later.utilMode]}），在續約起算日 ${from} 之後。\n\n請續約時不改水電收費方式，或先到「調整房租／單價／收費方式」刪除那次變更。`); return; }
  const apply = () => {
    const oldEnd = l.endDate;
    l.endDate = end;
    if(rent !== ''){
      data.leaseRateChanges = data.leaseRateChanges.filter(c => !(c.leaseId === l.id && c.kind === 'rent' && c.from === from));
      data.leaseRateChanges.push({ id:'c' + Date.now(), leaseId:l.id, kind:'rent', from, rate:Number(rent) });
    }
    const rec = { id:'rn' + Date.now(), leaseId:l.id, kind:'renew', date: today(), fromEnd: oldEnd, toEnd: end, rent: rent === '' ? '' : Number(rent), note };
    // 繳費週期、水電收費方式有改：記下改之前的值（續約前的期別照舊），合約上改成新的
    if(cyc !== (l.payCycle || 'month')){ rec.prevPayCycle = l.payCycle || 'month'; rec.payCycle = cyc; l.payCycle = cyc; }
    if(um !== (l.utilMode || 'monthly')){ rec.prevUtilMode = l.utilMode || 'monthly'; rec.utilMode = um; l.utilMode = um; }
    data.leaseEvents.push(rec);
  };
  const x = overlapAfter(t, l, apply);                // 延長後和這間房下一份合約重疊
  if(x){ alert(`不能續約到 ${end}：${overlapText(x, l)}`); return; }
  // 續住了一段才續約、又調了月租 → 續住那幾期會用新月租重算，先列出影響
  const imp = dueImpact(t, apply);
  if(imp && !confirm(`續約從 ${from} 起算，會改到「已經到期」的帳：\n\n${imp}\n\n確定續約嗎？`)) return;
  apply();
  save(); closeModal(); render();
}

// ---------- 更正：起租日、到期日打錯時使用（要寫原因、先看影響）----------
// lid：哪一份合約（換房後的舊合約也能更正）；沒給用目前的合約
function openCorrectLease(id, lid){
  const t = data.tenants.find(x => x.id === id), l = terminateTarget(t, lid);
  if(!l || !l.id){ alert('這位房客沒有合約'); return; }
  if(l.completedAt){ alert('這份合約已經完成，要更正請先「取消完成」'); return; }
  openModal(`
    <h3>更正合約・${esc(t.name)}${l.roomId ? `（${esc(roomCode(l.roomId))}）` : ''}</h3>
    <div class="small muted" style="margin-bottom:10px"><b>只在打錯時使用。</b>延長合約請用「續約」，提前結束請用「解約」。更正會留下紀錄，存檔前會先列出會改到哪些帳。</div>
    <div class="form">
      <label>起租日<input type="date" id="cr_start" value="${esc(l.startDate)}"></label>
      <label>到期日<input type="date" id="cr_end" value="${esc(l.endDate)}"></label>
      <label>押金金額<input type="number" min="0" id="cr_deposit" value="${esc(l.deposit)}"></label>
      <label class="full"><span>更正原因 <span class="req">*</span></span><input id="cr_reason" placeholder="例如：起租日打錯，合約上是 6/1"></label>
    </div>
    <div class="form-actions">
      <button class="btn" data-act="closeModal">取消</button>
      <button class="btn primary" data-act="doCorrectLease" data-id="${t.id}" data-lease="${l.id}">確定更正</button>
    </div>`);
}
function doCorrectLease(id, lid){
  const t = data.tenants.find(x => x.id === id), l = terminateTarget(t, lid);
  if(l.completedAt){ alert('這份合約已經完成，要更正請先「取消完成」'); return; }
  const start = $('#cr_start').value, end = $('#cr_end').value, reason = $('#cr_reason').value.trim();
  const depRaw = $('#cr_deposit').value.trim(), dep = depRaw === '' ? '' : Number(depRaw), depOld = l.deposit ?? '';
  const depChanged = String(dep) !== String(depOld);
  if(dep !== '' && !(dep >= 0)){ alert('押金要是 0 以上的數字'); return; }
  if(!reason){ alert('請填更正原因'); return; }
  if(!start){ alert('起租日不能空白'); return; }
  if(end && end <= start){ alert('到期日要晚於起租日'); return; }
  if(start === l.startDate && end === (l.endDate || '') && !depChanged){ alert('沒有改變任何內容'); return; }
  // 合約期間內的解約：更正後解約日要還在合約期間裡（要改解約日請用「修改解約日」）
  const tm = l.terminatedAt, inTerm = tm && tm >= (l.startDate || '') && tm <= (l.endDate || '9999-12-31');
  if(inTerm && end && tm > end){ alert(`到期日不能早於解約日 ${tm}。\n\n要改解約日請用「修改解約日」。`); return; }
  if(inTerm && start > tm){ alert(`起租日不能晚於解約日 ${tm}。`); return; }
  const what = [start !== l.startDate ? `起租日 ${l.startDate}→${start}` : '', end !== (l.endDate || '') ? `到期日 ${l.endDate || '—'}→${end || '—'}` : '',
                depChanged ? `押金 ${money(depOld)}→${money(dep)}` : ''].filter(Boolean).join('、');
  const apply = () => {
    const first = leaseStays(l)[0];
    if(first && first.moveIn === l.startDate) first.moveIn = start;   // 入住日是照起租日填的 → 一起改
    l.startDate = start; l.endDate = end;
    if(depChanged) l.deposit = dep;
    data.leaseEvents.push({ id:'cr' + Date.now(), leaseId:l.id, kind:'correct', date: today(), what, reason });
  };
  const x = overlapAfter(t, l, apply);                // 更正後和其他合約期間重疊 → 不能更正
  if(x){ alert(`不能更正：${overlapText(x, { ...l, startDate: start })}`); return; }
  if(depChanged){                                    // 押金改得比已經收的還少 → 多收的押金會變成一般收款，請用退款處理
    const paid = depositPaidOf(l.id);
    if(dep !== '' && dep < paid){ alert(`這份合約已經收了押金 ${money(paid)}，押金不能改得比這個少。\n\n如果真的多收了，請先在帳款用退款處理，或修改那筆收款的「押金」。`); return; }
  }
  const fixAdj = askShiftedAdjust(shiftedAdjust(t, l, apply));   // 最後一期改過自訂金額、期間變了 → 問要不要保留
  const applyAll = () => { apply(); fixAdj(l); };
  const imp = dueImpact(t, applyAll);
  if(!confirm(`更正：${what}\n原因：${reason}\n\n` + (imp ? `會改到「已經到期」的帳：\n\n${imp}\n\n` : '不會改到已經到期的帳。\n\n') + '確定更正嗎？')) return;
  applyAll();
  save(); closeModal(); render();
}

// ---------- 簽約／簽新約：沒有合約，或上一份已解約／結束（換房、解約後再回來）----------
//   條件預設帶入上一份合約；房間可以先不選（放入房間時決定）
function openSignLease(id){
  const t = data.tenants.find(x => x.id === id), prev = currentLease(t) || {};
  if(!canSignNew(t)){ alert('目前的合約還在：要延長請用「續約」；要換房請先「解約」再簽新約'); return; }
  const prevEnd = prev.terminatedAt || prev.endDate || '';
  const start = prevEnd ? addDays(prevEnd, 1) : today();
  const opt = (obj, val) => Object.entries(obj).map(([k,v]) => `<option value="${k}" ${val===k?'selected':''}>${v}</option>`).join('');
  const rooms = signRoomOptions(t, start, addDays(addMonths(start, 12), -1), '');
  openModal(`
    <h3>${prev.id ? '簽新約' : '簽約'}・${esc(t.name)}</h3>
    <div class="small muted" style="margin-bottom:10px">${prev.id ? `上一份合約：${esc(roomCode(prev.roomId) || '—')} ${esc(prev.startDate)} ～ ${esc(prevEnd)}。條件先帶入上一份，有變的再改。` : '填好合約條件；房間可以先不選，放入房間時再決定。'}</div>
    <div class="form">
      <label>房間<select id="sg_room"><option value="">放入房間時再決定</option>${rooms}</select></label>
      <div class="full small" id="sg_hint">${signRoomHint(t, start, addDays(addMonths(start, 12), -1))}</div>
      <label>起租日<input type="date" id="sg_startDate" value="${esc(start)}"></label>
      <label>到期日<input type="date" id="sg_endDate" value="${esc(addDays(addMonths(start, 12), -1))}"></label>
      <label>月租金<input type="number" min="0" id="sg_rent" value="${esc(prev.id ? rateAt(prev, 'rent', prevEnd || today()) : '')}"></label>
      <label>繳費週期<select id="sg_payCycle">${opt(PAY_CYCLE, prev.payCycle || 'month')}</select></label>
      <label>押金金額<input type="number" min="0" id="sg_deposit" value="${esc(prev.deposit ?? '')}"></label>
      <label>電費（一度幾元）<input type="number" min="0" step="0.1" id="sg_elecRate" value="${esc(prev.id ? rateAt(prev, 'elec', prevEnd || today()) : '')}"></label>
      <label>水費（一度幾元）<input type="number" min="0" step="0.1" id="sg_waterRate" value="${esc(prev.id ? rateAt(prev, 'water', prevEnd || today()) : '')}"></label>
      <label>水電費收費方式<select id="sg_utilMode">${opt(UTIL_MODE, prev.utilMode || 'monthly')}</select></label>
    </div>
    ${prev.id && !prev.completedAt ? '<div class="small muted" style="margin-top:8px">上一份合約的押金、欠款照舊在帳款處理（先退押金結清，新合約的押金重新收）。</div>' : ''}
    <div class="form-actions">
      <button class="btn" data-act="closeModal">取消</button>
      <button class="btn primary" data-act="doSignLease" data-id="${t.id}">確定簽約</button>
    </div>`);
}
// 簽約視窗的房間選單：依起租日、到期日決定能不能選（和別人的合約期間重疊就不能選）
//   目前有別人合約的房間，註明他的合約到哪天（約定解約的，解約日之後就可以先簽下一位）
function signRoomOptions(t, start, end, sel){
  return roomList().map(no => {
    const x = start ? leaseOverlap({ id:'__new', tenantId:t.id, roomId:no, startDate:start, endDate:end }, true) : null;
    const h = x ? x.lease : roomHolder(no, t.id), span = h && leaseSpan(h);
    const note = h && span ? `（${esc((tenantOfLease(h) || {}).name || '')} 的合約${span.to ? '到 ' + esc(span.to) : isHoldover(h) ? '續住中，請先解約' : '沒有到期日'}）` : '';
    return `<option value="${esc(no)}" ${x ? 'disabled' : ''} ${sel === no && !x ? 'selected' : ''}>${esc(roomCode(no))}${note}</option>`;
  }).join('');
}
// 簽約視窗的提示：快空出來的房間（約定解約、或起租日後 SIGN_SOON_MONTHS 個月內到期），起租日改到那天之後就能選（附按鈕直接改）
//   其他灰色的房間（別人的合約還很久）不提示：選單裡已經註明合約到哪天（6d 修正：以前只要有灰色的房間就提示，補登房客時很干擾）
const SIGN_SOON_MONTHS = 2;
function signRoomHint(t, start, end){
  if(!start) return '';
  const later = [], held = [], soon = addMonths(start, SIGN_SOON_MONTHS);
  roomList().forEach(no => {
    const x = leaseOverlap({ id:'__new', tenantId:t.id, roomId:no, startDate:start, endDate:end }, true);
    if(!x) return;
    const who = esc((tenantOfLease(x.lease) || {}).name || '其他房客');
    if(x.span.to && x.span.to >= start && (x.lease.terminatedAt || x.span.to <= soon)){ const from = addDays(x.span.to, 1);
      later.push(`${esc(roomCode(no))}：${who} 的合約到 ${esc(x.span.to)}，起租日改成 ${from} 以後就可以選 <button class="btn sm" data-act="signPickRoom" data-room="${no}" data-start="${from}">改成 ${md(from)} 起、選 ${esc(roomCode(no))}</button>`); }
    else held.push(no);
  });
  if(!later.length) return '';
  return `<div class="hint-box" style="margin-top:4px">這幾間房快空出來了（現在是灰色），可以先簽下一位房客：<br>${later.join('<br>')}</div>`;
}
// 按提示的按鈕：起租日改成那間房空出來的隔天（到期日跟著往後一年），選好那間房
function signPickRoom(no, start){
  const oldStart = $('#sg_startDate').value, oldEnd = $('#sg_endDate').value;
  $('#sg_startDate').value = start;
  if(!oldEnd || oldEnd === addDays(addMonths(oldStart, 12), -1) || oldEnd <= start) $('#sg_endDate').value = addDays(addMonths(start, 12), -1);
  updateSignRooms(); $('#sg_room').value = no;
}
// 簽約視窗改了起租日、到期日 → 房間選單跟著更新
function updateSignRooms(){
  const t = data.tenants.find(x => x.id === $('[data-act="doSignLease"]').dataset.id), sel = $('#sg_room').value;
  $('#sg_room').innerHTML = '<option value="">放入房間時再決定</option>' + signRoomOptions(t, $('#sg_startDate').value, $('#sg_endDate').value, sel);
  $('#sg_hint').innerHTML = signRoomHint(t, $('#sg_startDate').value, $('#sg_endDate').value);
}
function doSignLease(id){
  const t = data.tenants.find(x => x.id === id), v = k => $('#sg_' + k).value.trim(), num = k => v(k) === '' ? '' : Number(v(k));
  if(!canSignNew(t)){ alert('目前的合約還在，不能再簽'); return; }
  const rec = { roomId: v('room'), startDate: v('startDate'), endDate: v('endDate'), rent: num('rent'), payCycle: v('payCycle'),
                deposit: num('deposit'), elecRate: num('elecRate'), waterRate: num('waterRate'), utilMode: v('utilMode') };
  if(rec.rent === ''){ alert('請填月租金'); return; }
  const why = newLeaseBlock(t, rec);
  if(why){ alert(why); return; }
  data.leases.push({ id: 'L' + Date.now(), tenantId: t.id, ...rec, rentAdjust: {} });
  save(); closeModal(); render();
}
