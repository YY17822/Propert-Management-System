/* =========================================================
   Room 分頁：房間、放入／移出房客
   ========================================================= */
// 舊資料轉入時「退租日未知」的紀錄，可以在 Tenant 卡片補填
function openFixMoveOut(sid){
  const s = data.stays.find(x => x.id === sid), t = data.tenants.find(x => x.id === s.tenantId);
  moveOutModal(`補填退租日・${esc(t.name)}`, `${esc(roomCode(s.roomId))} 這段入住的實際退租日。`,
    'saveFixMoveOut', `data-sid="${s.id}"`, defaultMoveOut(t), s);
}
function saveFixMoveOut(sid){
  const s = data.stays.find(x => x.id === sid), d = readMoveOut(s);
  if(!d) return;
  s.moveOut = d; delete s.needsCheck;
  save(); closeModal(); render(); warnHandover(data.tenants.find(x => x.id === s.tenantId), s);
}
// 房間卡片裡的電費／水費小區塊：最新抄表＋本期用量＋金額（有房客才知道單價）
// 房間卡片的電費／水費：有房客 → 看帳款（房客實際應繳、是否已收、欠幾期）；空房 → 只顯示最新抄表
function roomUtility(kind, no, t, acc){
  const K = METER_KINDS[kind], name = kind === 'elec' ? '電費' : '水費', now = today();
  if(!t){
    const rows = meterRows(meterOf(kind, no)), last = rows[rows.length-1];
    return `<div class="util"><div class="util-h">${K.icon} ${name}</div>
      <div class="small muted">${last ? `空房・最新抄表 ${esc(last.date)}・${last.value} 度` : '尚無抄表紀錄'}</div></div>`;
  }
  const items = acc.items.filter(i => i.kind === kind && i.roomId === no && i.reading);   // 只看這間房的表產生的費用（抄表已刪掉、但已收款留著的應收沒有抄表資料，在帳款明細看）
  if(!items.length){
    const rate = rateAt(leaseOfStay(openStayOf(t.id)) || currentLease(t), kind, now);
    return `<div class="util"><div class="util-h">${K.icon} ${name}</div>
      <div class="small muted">${rate === '' || rate == null ? '房客未設定單價，不計費' : meterNoInitDate(kind, no) ? `<span class="warn">${K.icon === '⚡' ? '電表' : '水表'}沒填「初始日期」，第一期無法計費，請到${K.icon === '⚡' ? '電表' : '水表'}分頁補上</span>`
        : '目前沒有應繳的' + name + '（入住後還沒有完整的抄表期間）'}</div></div>`;
  }
  const last = items[items.length-1];
  const st = last.covered >= last.amount ? '<span class="paid-mark">✓ 已收</span>'
           : last.due > now ? `<span class="small muted">${md(last.due)} 收・未到期</span>`
           : last.covered > 0 ? `<span class="part-mark">已收 ${money(last.covered)}</span>`
           : '<span class="warn">未收</span>';
  const owe = items.filter(i => i.due <= now && i.covered < i.amount);
  const oweSum = owe.reduce((a,i) => a + i.amount - i.covered, 0);
  return `<div class="util">
    <div class="util-h">${K.icon} ${name}<span>${st}</span></div>
    ${meterNoInitDate(kind, no) ? `<div class="warn small">⚠ ${kind === 'elec' ? '電表' : '水表'}沒填「初始日期」，第一期無法計費</div>` : ''}
    <div class="small muted">最近一期 ${periodText(last.reading)}</div>
    <div>${last.reading.usage} 度 × $${last.rate} ＝ <b>${money(last.amount)}</b></div>
    ${owe.length ? `<div class="owe-line">⚠ 欠 ${owe.length} 期，共 <b>${money(oweSum)}</b>
        <span class="small">（${owe.map(i => md(i.reading.date)).join('、')} 抄表）</span></div>`
      : '<div class="small" style="color:#2f8a3a;margin-top:2px">已到期的' + name + '都繳清了</div>'}
  </div>`;
}
// 已到期還沒收的錢，依項目分開：房租 $7,500、電費 $600…
function owedParts(acc){
  const m = {};
  acc.dueItems.forEach(i => { const left = i.amount - i.covered; if(left > 0) m[i.type] = (m[i.type] || 0) + left; });
  return Object.entries(m).map(([k, v]) => `${k} ${money(v)}`).join('、');
}
function renderRoom(){
  const cards = roomList().map(no => {
    // 住在這間的房客，看「這段入住」所屬的合約（換房途中，房客可能已經簽了別間的新約）
    const t = tenantInRoom(no), acc = t ? accountOf(t) : null, stay = t ? openStayOf(t.id) : null;
    const l = t ? (leaseOfStay(stay) || L(t)) : {}, next = t ? currentLease(t) : null, now = today();
    // 沒住人、但有人的合約還沒結束 → 這間房保留給他（暫時沒住，或簽了約還沒入住）
    const hold = !t ? roomHolder(no) : null, holder = hold ? tenantOfLease(hold) : null;
    const holdNotIn = hold && !leaseStays(hold).length;
    const box = t ? `
      <div class="room-box filled">
        <div class="rt-name">👤 ${esc(t.name)} <span class="small muted">${esc(t.phone)}</span></div>
        <dl class="rt-dl">
          <dt>租期</dt><dd>${show(l.startDate)} ～ ${show(l.endDate)}${l.terminatedAt ? `<div class="small warn lease-badge">${esc(l.terminatedAt)} 解約</div>`
            : (a => a ? `<div class="small lease-badge ${a.level === 'expired' ? 'warn' : ''}" style="${a.level === 'soon' ? 'color:#b26a00' : ''}">⚠ ${esc(a.text)}</div>` : '')(leaseAlert(l))}</dd>
          <dt>月租金</dt><dd>${money(rateAt(l, 'rent', today()))}・${termText(l, 'payCycle')}</dd>
        </dl>
        ${l.terminatedAt && l.terminatedAt < now ? `<div class="warn small" style="margin-bottom:6px">⚠ 已在 ${esc(l.terminatedAt)} 解約（過了 ${daysBetween(l.terminatedAt, now)} 天），房客還住著：請移出並抄表</div>`
          : l.terminatedAt === now ? `<div class="small" style="color:#b26a00;margin-bottom:6px">今天是解約日，房客搬走時請移出並抄表</div>` : ''}
        ${next && next.id !== l.id ? `<div class="small muted" style="margin-bottom:6px">已簽新約：${esc(roomCode(next.roomId) || '房間未定')}，${esc(next.startDate)} 起</div>` : ''}
        ${stayMeterIssues(t, openStayOf(t.id)).length ? `<div class="warn small" style="margin-bottom:6px">⚠ 入住日 ${esc(openStayOf(t.id).moveIn)} 沒有抄表</div>` : ''}
        ${(s => canEditMoveIn(s) ? `<div class="small" style="color:#b26a00;margin-bottom:6px">預定 ${esc(s.moveIn)} 入住 <button class="btn sm" data-act="editMoveIn" data-sid="${s.id}">修改</button></div>` : '')(openStayOf(t.id))}
        <button class="btn sm danger" data-act="removeFromRoom" data-room="${no}">移出房客</button>
        ${canTerminate(l) ? `<button class="btn sm" data-act="terminateLease" data-id="${t.id}">解約</button>` : ''}
      </div>`
    : holder && holdNotIn ? `<div class="room-box">
        <div>👤 ${esc(holder.name)} 已簽約</div>
        ${hold.startDate > now ? `<div class="small muted">預定 ${esc(hold.startDate)} 起租（還沒入住）</div>`
          : `<div class="small warn">⚠ 已過起租日 ${daysBetween(hold.startDate, now)} 天，還沒入住（房租照起租日算）</div>`}
        ${holder.roomId ? `<div class="small muted">目前住在 ${esc(roomCode(holder.roomId))}，搬過來時先從 ${esc(roomCode(holder.roomId))} 移出</div>` : ''}
        <button class="btn sm primary" data-act="pickTenant" data-room="${no}">＋ 放入房客</button>
      </div>`
    : holder ? `<div class="room-box">
        <div>👤 ${esc(holder.name)} 的合約中（暫時沒住）</div>
        <div class="small muted">合約 ${esc(hold.startDate)} ～ ${esc(hold.terminatedAt || hold.endDate || '未定')}，房租照合約算，水電不算</div>
        <button class="btn sm primary" data-act="pickTenant" data-room="${no}">＋ 放入房客</button>
      </div>`
    : `<div class="room-box">
        <div>空房</div>
        <button class="btn sm primary" data-act="pickTenant" data-room="${no}">＋ 放入房客</button>
      </div>`;
    return `
    <div class="room">
      <div class="room-title">${isGarage(no) ? '🚗 ' + esc(roomCode(no)) : '🚪 ' + esc(roomCode(no))}
        <span class="chip ${t || holder ? 'on' : ''}">${t ? '出租中' : holder ? (holdNotIn ? '已簽約' : '合約中') : '空房'}</span></div>
      ${box}
      ${roomUtility('elec', no, t, acc)}
      ${roomUtility('water', no, t, acc)}
      ${t ? `<div class="room-foot">
          ${acc.balance > 0 ? `<span>房客目前尚欠合計 <b class="owe-text">${money(acc.balance)}</b>${(p => p ? `<span class="small muted">（${p}）</span>` : '')(owedParts(acc))}</span>`
            : acc.balance < 0 ? `<span>房客預收 <b>${money(-acc.balance)}</b></span>` : '<span style="color:#2f8a3a">✓ 房客帳款已結清</span>'}
          <button class="btn sm" data-act="openAccount" data-id="${t.id}">看帳款</button></div>` : ''}
    </div>`;
  }).join('');
  const used = roomList().filter(tenantInRoom).length;
  return `${roomCheckBanner()}${notYetBanner(false)}${leaseBanner()}
    <div class="toolbar"><h2>Room</h2><span class="muted small">出租中 ${used} / ${roomList().length} 間</span></div>
    <div class="room-grid">${cards}</div>`;
}
// 選擇要放入房間的房客：還沒住在房間、合約還沒結束、合約就是這間房（或合約還沒指定房間）
//   換房要先解約、再重新簽約
function openPickTenant(no){
  const holder = roomHolder(no);
  const free = tenantsHere().filter(t => { const l = currentLease(t);
    return !t.archived && !t.roomId && l && !l.completedAt && !leaseEnded(l) && (!l.roomId || l.roomId === no) && (!holder || holder.tenantId === t.id); });
  openModal(`
    <h3>放入房客・${esc(roomCode(no))}</h3>
    ${free.length ? `
      <div class="small muted" style="margin-bottom:10px">以下是還沒有房間的房客：</div>
      <div class="pick-list">${free.map(t => `
        <button class="pick" data-act="pickForRoom" data-room="${no}" data-id="${t.id}">
          <b>👤 ${esc(t.name)}</b><span class="small muted">${esc(t.phone)}　月租 ${money(L(t).rent)}${L(t).roomId ? '' : '・合約還沒指定房間，放入後就是這間'}</span>
        </button>`).join('')}</div>`
    : `<div class="muted" style="padding:16px 0">沒有可以放入的房客。${holder ? `這間房是「${esc((tenantOfLease(holder) || {}).name || '')}」的合約，只有他可以住進來。` : '請先到「Tenant」新增房客並填好租約（合約是其他房間、或已經住在房間裡的房客不會出現在這裡；換房要先解約再重新簽約）。'}</div>`}
    <div class="form-actions"><button class="btn" data-act="closeModal">取消</button></div>`);
}
// 選好房客 → 填入住日（預設：第一次入住用起租日；換房、再入住用今天）
function pickForRoom(no, id){
  const t = data.tenants.find(t => t.id === id), first = !leaseStays(L(t)).length;
  openModal(`
    <h3>放入房客・${esc(roomCode(no))}</h3>
    <div class="small muted" style="margin-bottom:10px">「${esc(t.name)}」入住 ${esc(roomCode(no))}。入住當天請抄電表、水表，水電費從那天的度數開始算。</div>
    <div class="form"><label>入住日 <input type="date" id="mi_date" value="${esc(first && L(t).startDate ? L(t).startDate : today())}"></label></div>
    <div class="form-actions">
      <button class="btn" data-act="pickTenant" data-room="${esc(no)}">上一步</button>
      <button class="btn primary" data-act="putInRoom" data-room="${esc(no)}" data-id="${t.id}">確定</button>
    </div>`);
}
function openEditMoveIn(sid){
  const s = data.stays.find(x => x.id === sid), t = data.tenants.find(x => x.id === s.tenantId);
  openModal(`
    <h3>修改入住日・${esc(t.name)}</h3>
    <div class="small muted" style="margin-bottom:10px">${esc(roomCode(s.roomId))} 目前預定 ${esc(s.moveIn)} 入住。請填房客實際拿鑰匙、你去抄表的那天。（房租照合約起租日 ${show((leaseOfStay(s) || L(t)).startDate)} 計算，不受影響）</div>
    <div class="form"><label>入住日 <input type="date" id="mi_date" value="${esc(s.moveIn)}"></label></div>
    <div class="form-actions">
      <button class="btn" data-act="closeModal">取消</button>
      <button class="btn primary" data-act="saveMoveIn" data-sid="${s.id}">儲存</button>
    </div>`);
}
function saveMoveIn(sid){
  const s = data.stays.find(x => x.id === sid), t = data.tenants.find(x => x.id === s.tenantId), d = $('#mi_date').value;
  if(!d){ alert('請選擇入住日'); return; }
  if(!canEditMoveIn(s)){ alert('這段已經入住，不能修改入住日'); return; }
  const l = leaseOfStay(s) || L(t);
  const why = moveInLeaseBlock(l, d) || moveInBlock(s.roomId, t.id, d, s.id);
  if(why){ alert(why); return; }
  const early = earlyMoveInText(l, d);
  if(early && !confirm(early)) return;
  s.moveIn = d;
  save(); closeModal(); render(); warnHandover(t, s);
}
function putInRoom(no, id){
  const t = data.tenants.find(t => t.id === id), d = $('#mi_date') ? $('#mi_date').value : today();
  if(!d){ alert('請選擇入住日'); return; }
  const l = currentLease(t);
  if(!l || l.completedAt || leaseEnded(l)){ alert('這位房客沒有有效的合約，請先到 Tenant 填好租約'); return; }
  if(l.roomId && l.roomId !== no){ alert(`「${t.name}」的合約是 ${roomCode(l.roomId)}，只能住進 ${roomCode(l.roomId)}。換房要先解約，再重新簽約。`); return; }
  const why = moveInLeaseBlock(l, d) || moveInBlock(no, id, d);
  if(why){ alert(why); return; }
  const early = earlyMoveInText(l, d);
  if(early && !confirm(early)) return;
  if(!l.roomId) l.roomId = no;        // 合約還沒指定房間：放入的這間就是合約的房間
  t.roomId = no;
  closeStay(id, d);   // 保險：如果還有沒關的舊紀錄，先關掉
  const s = { id:'st' + Date.now(), tenantId:id, leaseId:l.id, roomId:no, moveIn:d, moveOut:'' };
  data.stays.push(s);
  save(); closeModal(); render(); warnHandover(t, s);
}
function moveOutModal(title, desc, act, attrs, value, stay){
  openModal(`
    <h3>${title}</h3>
    <div class="small muted" style="margin-bottom:10px">${desc}<br>退租當天請抄電表、水表，水電費算到那天的度數為止。</div>
    <div class="form">
      <label>退租日 <input type="date" id="mo_date" value="${esc(value)}" max="${today()}" ${stay && stay.moveIn ? `min="${esc(stay.moveIn)}"` : ''}></label>
      <div class="small muted" style="align-self:end">${stay ? `入住日：${show(stay.moveIn)}` : ''}</div>
    </div>
    <div class="form-actions">
      <button class="btn" data-act="closeModal">取消</button>
      <button class="btn danger" data-act="${act}" ${attrs}>確定</button>
    </div>`);
}
// 讀取並檢查視窗裡的退租日，有問題回傳 null
function readMoveOut(stay){
  const d = $('#mo_date').value;
  if(!d){ alert('請選擇退租日'); return null; }
  if(stay && stay.moveIn && d < stay.moveIn){ alert(`退租日不能早於入住日 ${stay.moveIn}`); return null; }
  if(d > today()){ alert('退租日不能晚於今天：房客搬走當天（或之後）再移出。\n\n預先約好搬走的日子，請用「解約」記下解約日。'); return null; }
  return d;
}
function removeFromRoom(no){   // 移出時記下最後住的房間，報表用
  const t = tenantInRoom(no), s = openStayOf(t.id), l = leaseOfStay(s);
  const desc = isHoldover(l)
    ? `「${esc(t.name)}」的租約 ${esc(l.endDate)} 已到期、續住中：移出後<b>房租算到退租日為止</b>（最後一期不足一期按比例，可以在帳款改成自訂金額），水電也算到退租日。`
    : `把「${esc(t.name)}」移出 ${esc(roomCode(no))}：只停止計算水電費，<b>房租照合約繼續算</b>（要停房租請用「解約」）。合約結束前，這間房不能讓其他人住進來。`;
  moveOutModal(`移出房客・${esc(roomCode(no))}`, desc, 'doRemoveFromRoom', `data-room="${esc(no)}"`, defaultMoveOut(t), s);
}
function doRemoveFromRoom(no){
  const t = tenantInRoom(no), s = openStayOf(t.id), d = readMoveOut(s);
  if(!d) return;
  const apply = () => { t.lastRoomId = t.roomId; t.roomId = ''; closeStay(t.id, d); };   // 入住紀錄補上退租日
  const imp = dueImpact(t, apply);                       // 退租日填在過去：可能改到已到期的房租（續住）、水電
  if(imp && !confirm(`確定把「${t.name}」移出，退租日 ${d}？\n\n會改到「已經到期」的帳：\n\n${imp}`)) return;
  apply();
  save(); closeModal(); render(); warnHandover(t, s);
}

// Room 分頁最上方：解約日已過還沒移出、住的房間和合約對不上
function roomCheckBanner(){
  const due = moveOutDue(), bad = roomMismatch();
  if(!due.length && !bad.length) return '';
  return `<div class="hint-box" style="border-color:var(--bad);margin-bottom:12px">
    ${due.length ? `<b class="warn">⚠ ${due.length} 位房客已過解約日，還住在房間裡</b>
      <div class="small">${due.map(x => `${esc(roomCode(x.s.roomId))} ${esc(x.t.name)}：${esc(x.l.terminatedAt)} 解約，已過 ${x.days} 天
        <button class="btn sm" data-act="removeFromRoom" data-room="${esc(x.s.roomId)}">移出房客</button>`).join('<br>')}</div>
      <div class="small muted">房租已經算到解約日為止；水電會算到移出那天的抄表，請盡快移出並抄表。如果其實還要續住，先「撤銷解約」再「續約」。</div>` : ''}
    ${bad.length ? `<b class="warn" style="display:block;margin-top:${due.length ? 8 : 0}px">⚠ ${bad.length} 筆入住和合約對不上</b>
      <div class="small">${bad.map(x => `${esc(x.t.name)} 住在 ${esc(roomCode(x.s.roomId))}，${x.l ? `但合約是 ${esc(roomCode(x.l.roomId))}` : '但找不到這段入住的合約'}`).join('<br>')}</div>
      <div class="small muted">可能是舊資料造成的。請把房客移出，確認合約房號後再放入正確的房間。</div>` : ''}
  </div>`;
}
