/* =========================================================
   帳款分頁：應收、收款、退款、合約已結束待結清、尚未入住、解約
   ========================================================= */
// 💬 按鈕：有未讀提醒就顯示紅點（催繳）或橘點（即將到期）
function msgButton(t, acc){
  const rem = remindersOf(t, acc), unread = unreadOf(t, rem);
  const cls = unread.includes('overdue') ? 'bad' : unread.length ? 'soon' : '';
  const tip = unread.includes('overdue') ? '有逾期未付款項，點開看催繳訊息' : unread.length ? '快到繳費日了，點開看提醒訊息' : '產生繳費訊息';
  return `<button class="msg-btn" data-act="openMessage" data-id="${t.id}" title="${tip}">💬${cls ? `<span class="msg-dot ${cls}">${unread.length}</span>` : ''}</button>`;
}
let accountMonth = today().slice(0,7);
function renderAccount(){
  const M = accountMonth, monthStart = M + '-01', now = today();
  // 住在房間的，加上合約中但暫時沒住的（房租照合約算）
  const roomOf = t => t.roomId || L(t).roomId || '';
  const list = tenantsHere().filter(t => !t.archived && (t.roomId || tenantState(t) === 'away'))
                 .sort((a,b) => roomList().indexOf(roomOf(a)) - roomList().indexOf(roomOf(b)));
  let sumDue = 0, sumCovered = 0, sumOwe = 0;

  const cards = list.map(t => {
    const a = accountOf(t);
    const mItems = a.items.filter(i => i.due.slice(0,7) === M);
    const mDue = mItems.reduce((x,i)=>x+i.amount,0), mCovered = mItems.reduce((x,i)=>x+i.covered,0), mLeft = mDue - mCovered;
    const arrears = a.items.filter(i => i.due < monthStart && i.due <= now).reduce((x,i)=>x+(i.amount-i.covered),0);  // 前期欠款
    sumDue += mDue; sumCovered += mCovered; if(a.balance > 0) sumOwe += a.balance;

    // 本月狀態
    let status;
    if(!mItems.length)            status = arrears > 0 ? '' : '<span class="chip">本月無應收</span>';
    else if(mLeft <= 0)           status = '<span class="chip ok">已收齊 ✓</span>';
    else if(mCovered > 0)         status = `<span class="chip part">部分收款</span>`;
    else if(mItems.every(i => i.due > now)) status = '<span class="chip">尚未到期</span>';
    else                          status = '<span class="chip owe">未收</span>';
    if(arrears > 0) status += `<span class="chip owe" style="${status ? 'margin-left:4px' : ''}">前期欠 ${money(arrears)}</span>`;   // 不只看本月：前期還欠就標出來
    const pend = pendingOf(t).length;                                // 合約變更後，已收款的應收沒跟著改 → 等使用者決定
    if(pend) status += `<span class="chip part" style="${status ? 'margin-left:4px' : ''}" title="已收款的應收，合約變更後沒有自動跟著改，點帳款明細決定">合約變更待確認 ${pend}</span>`;
    if(remindersOf(t, a).creditPending) status += `<span class="chip credit" style="${status ? 'margin-left:4px' : ''}" title="收了錢、還沒沖到應收，夠付清逾期的款項，所以不催繳">有未沖銷收款待處理</span>`;
    else if(creditOf(t) > 0 && openCharges(t).length) status += `<span class="chip credit" style="${status ? 'margin-left:4px' : ''}" title="收了錢、還沒沖到應收，點帳款明細按「依序沖銷」">未沖銷 ${money(creditOf(t))}</span>`;   // 一眼看出有錢還沒沖

    const lines = mItems.map((i,k) => `
      <tr><td>${k===0 || mItems[k-1].due !== i.due ? i.due.slice(5).replace('-','/') : ''}</td><td>${i.type}</td>
        <td class="num">${money(i.amount)}</td>
        <td class="mark-cell">${i.covered >= i.amount ? '<span class="paid-mark">✓</span>' : i.covered > 0 ? `<span class="part-mark">已收 ${money(i.covered)}</span>` : ''}</td></tr>`).join('');

    return `
    <div class="person">
      <div class="room-title" style="margin-bottom:4px">
        <span>${isGarage(roomOf(t)) ? '🚗 ' + esc(roomCode(roomOf(t))) : '🚪 ' + esc(roomCode(roomOf(t)))}　<span style="font-weight:600">${esc(t.name)}</span>${t.roomId ? '' : '<span class="tag">暫時沒住</span>'}</span>
        <span class="card-right">${status}${msgButton(t, a)}</span></div>
      <div class="small muted" style="margin-bottom:8px">${termText(L(t), 'payCycle')}・水電${termText(L(t), 'utilMode')}</div>

      <div class="latest-label" style="margin-top:4px">${Number(M.slice(5))} 月要收</div>
      ${mItems.length ? `
        <div class="tbl-wrap"><table class="mtable month-items"><tbody>${lines}</tbody>
          <tfoot><tr><td colspan="2">合計</td><td class="num">${money(mDue)}</td><td></td></tr></tfoot></table></div>
        ${mLeft > 0 && mCovered > 0 ? `<div class="small" style="margin-top:4px">本月還差 <b class="owe-text">${money(mLeft)}</b></div>` : ''}`
      : '<div class="small muted" style="padding:6px 0">這個月沒有應收項目</div>'}

      ${arrears > 0 ? `<div class="arrears">⚠ 另有前期欠款 ${money(arrears)}</div>` : ''}
      <div class="small muted" style="margin-top:8px">累計${a.balance >= 0 ? '尚欠' : '預收'} ${money(Math.abs(a.balance))}・最近收款 ${a.pays[0] ? `${esc(a.pays[0].date)} ${money(a.pays[0].amount)}` : '—'}</div>

      <div class="person-actions">
        <button class="btn sm primary" data-act="openAccount" data-id="${t.id}">明細／收款</button>
      </div>
    </div>`;
  }).join('');

  return `${roomCheckBanner()}${notYetBanner()}${leaseBanner()}
    <div class="toolbar">
      <h2>帳款</h2>
      <div class="month-pick">
        <button class="btn sm" data-act="accountMonth" data-v="-1">‹</button>
        <input type="month" id="accountMonth" value="${M}">
        <button class="btn sm" data-act="accountMonth" data-v="1">›</button>
        ${M !== now.slice(0,7) ? `<button class="btn sm" data-act="accountMonth" data-v="0">回到本月</button>` : ''}
      </div>
    </div>
    ${list.length ? `
      <div class="sum-row four">
        <div>${ymText(M)} 應收<b>${money(sumDue)}</b></div>
        <div>本月已收<b style="color:#2f8a3a">${money(sumCovered)}</b></div>
        <div>本月未收<b class="${sumDue-sumCovered>0?'owe-text':''}">${money(sumDue - sumCovered)}</b></div>
        <div>累計尚欠（至今天）<b class="${sumOwe?'owe-text':''}">${money(sumOwe)}</b></div></div>
      <div class="person-grid">${cards}</div>`
    : `<div class="empty">目前沒有已入住房間的房客。請先到「Room」把房客放入房間。</div>`}
    ${movedOutSection()}
    ${notYetSection()}`;
}
function leaseBanner(){
  const list = tenantsHere().filter(t => !t.archived).map(t => ({ t, a: leaseAlert(currentLease(t)) })).filter(x => x.a)
    .sort((x,y) => L(x.t).endDate.localeCompare(L(y.t).endDate));
  if(!list.length) return '';
  const exp = list.filter(x => x.a.level === 'expired');
  return `<div class="hint-box" style="border-color:${exp.length ? 'var(--bad)' : '#d88a1c'};margin-bottom:12px">
    <b class="${exp.length ? 'warn' : ''}">⚠ 租約到期提醒（${exp.length ? `${exp.length} 位已到期` : ''}${exp.length && list.length > exp.length ? '、' : ''}${list.length > exp.length ? `${list.length - exp.length} 位快到期` : ''}）</b>
    <div class="small">${list.map(x => `${esc(roomCode(x.t.roomId || L(x.t).roomId))} ${esc(x.t.name)}：${esc(x.a.text)}
      <button class="btn sm" data-act="renewLease" data-id="${x.t.id}">續約</button>`).join('<br>')}</div>
    <div class="small muted">已到期還住著的，房租照原本月租繼續算。續約：按「續約」填新的到期日（要漲價就填新月租）；不續住：按「解約」填最後住的那天，再到 Room 移出房客並抄表。</div></div>`;
}
function notYetBanner(withButton = true){
  const list = overdueNotYet();
  return list.length ? `<div class="hint-box" style="border-color:var(--bad);margin-bottom:12px">
    <b class="warn">⚠ ${list.length} 位房客已過起租日，還沒放入房間</b>
    <div class="small">${list.map(t => `${esc(t.name)}（${esc(L(t).startDate)} 起租）`).join('、')}</div>
    <div class="small muted">房租從起租日開始累計，請到「Room」把房客放入房間並填入住日。</div>
    ${withButton ? '<div style="margin-top:6px"><button class="btn sm primary" data-act="go" data-page="room">到 Room 放入房間</button></div>' : ''}</div>` : '';
}
// 帳款頁：合約已結束（解約或到期搬出）、還沒完成的合約，一份合約一張卡
//   換房時舊合約也列在這裡（房客已經住進新房間），可以單獨收款、退押金、完成
//   舊資料已歸檔但帳還沒清的房客，也列在最後
function movedOutSection(){
  const now = today();
  const leases = endedLeases().sort((a,b) => roomList().indexOf(a.roomId) - roomList().indexOf(b.roomId) || (a.startDate || '').localeCompare(b.startDate || ''));
  const oldArchived = tenantsHere().filter(t => t.archived && (() => { const a = accountOf(t); return a.items.reduce((x,i)=>x+i.amount,0) - a.paid !== 0; })());
  if(!leases.length && !oldArchived.length) return '';
  let owe = 0;
  const cards = leases.map(l => {
    const t = tenantOfLease(l), a = accountOf(t), st = leaseSettle(l, a), m = leaseMoney(l, a);
    const stays = leaseStays(l), s = stays[stays.length - 1], later = laterLeaseOf(l), last = isLastOpenLease(l);
    if(m.owe > 0) owe += m.owe;
    const now2 = later ? (t.roomId ? `目前住在 ${esc(roomCode(t.roomId))}（新合約）` : `已簽新約：${esc(roomCode(later.roomId) || '—')}，${esc(later.startDate)} 起`) : '';
    const depText = !m.dep ? '沒有押金' : m.dep.refunded ? `${money(m.dep.origAmount)}・${esc(m.dep.refunded)} 已退還／扣抵`
                  : `${money(m.dep.origAmount)}・已收 ${money(m.dep.covered)}・<span class="warn">還沒退</span>`;
    return `
    <div class="person">
      <div class="room-title" style="margin-bottom:4px">
        <span>${isGarage(l.roomId) ? '🚗 ' + esc(roomCode(l.roomId)) : '🚪 ' + esc(roomCode(l.roomId) || '—')}　<span style="font-weight:600">${esc(t.name)}</span>${later ? '<span class="tag">舊合約</span>' : ''}</span>
        <span class="card-right">${st.ok ? '<span class="chip ok">可以完成 ✓</span>' : '<span class="chip owe">未結清</span>'}${msgButton(t, a)}</span></div>
      <div class="small muted" style="margin-bottom:8px">合約 ${esc(l.startDate)} 起・${l.terminatedAt ? `${esc(l.terminatedAt)} 解約${Number(l.terminateFee) ? `・違約金 ${money(l.terminateFee)}` : ''}` : `${esc(l.endDate || '')} 到期`}・${s ? `搬出 ${s.moveOut ? esc(s.moveOut) : '<span class="warn">未知</span>'}` : '沒有入住過'}${now2 ? `<br>${now2}` : ''}</div>
      <dl class="rt-dl">
        <dt>應收</dt><dd>${money(m.total)}</dd>
        <dt>已收</dt><dd>${money(m.covered)}</dd>
        <dt>尚欠</dt><dd><b class="${m.owe > 0 ? 'owe-text' : ''}">${money(m.owe)}</b></dd>
        <dt>押金</dt><dd>${depText}</dd>
      </dl>
      ${st.ok ? `<div class="small" style="color:#2f8a3a;margin-top:6px">帳都清了，可以按「完成合約」。${last ? '這是最後一份合約，完成後房客會移到歷史房客。' : ''}</div>`
              : `<div class="small" style="margin-top:6px">${st.reasons.map(r => `<div class="warn">・${esc(r)}</div>`).join('')}</div>`}
      <div class="person-actions">
        <button class="btn sm primary" data-act="openAccount" data-id="${t.id}" data-lease="${l.id}">明細／收款／退押金</button>
        <button class="btn sm" data-act="completeLease" data-lease="${l.id}" ${st.ok ? '' : 'disabled title="結清後才能完成合約"'}>完成合約</button>
        ${l.terminatedAt ? `<button class="btn sm" data-act="terminateLease" data-id="${t.id}" data-lease="${l.id}">修改解約日</button>` : ''}
        <button class="btn sm" data-act="correctLease" data-id="${t.id}" data-lease="${l.id}" title="起租日、到期日打錯時使用">更正</button>
        ${l.terminatedAt && !later ? `<button class="btn sm" data-act="undoTerminateLease" data-id="${t.id}" data-lease="${l.id}">撤銷解約</button>` : ''}
      </div>
    </div>`;
  }).join('') + oldArchived.map(t => {
    const a = accountOf(t), net = a.items.reduce((x,i)=>x+i.amount,0) - a.paid;
    if(net > 0) owe += net;
    return `
    <div class="person">
      <div class="room-title" style="margin-bottom:4px">
        <span>🚪 ${esc(roomCode(lastRoomOf(t)) || '—')}　<span style="font-weight:600">${esc(t.name)}</span><span class="tag">已在歷史房客</span></span>
        <span class="card-right"><span class="chip owe">未結清</span>${msgButton(t, a)}</span></div>
      <div class="small muted" style="margin-bottom:8px">${esc(t.archivedAt || '')} 移至歷史（舊資料），帳還沒清</div>
      <dl class="rt-dl"><dt>${net >= 0 ? '尚欠' : '多收'}</dt><dd><b class="${net > 0 ? 'owe-text' : ''}">${money(Math.abs(net))}</b></dd></dl>
      <div class="person-actions"><button class="btn sm primary" data-act="openAccount" data-id="${t.id}">明細／收款／退款</button></div>
    </div>`;
  }).join('');
  const n = leases.length + oldArchived.length;
  return `
    <div class="toolbar" style="margin-top:24px"><h2>合約已結束、待完成</h2>
      <span class="muted small">${n} 份${owe ? `・尚欠合計 <b class="owe-text">${money(owe)}</b>` : ''}</span></div>
    <div class="small muted" style="margin:-6px 0 10px">每份合約各自結清：收齊欠款、退押金後按「完成合約」。房客所有合約都完成、也沒住在房間裡，就會移到歷史房客。</div>
    <div class="person-grid">${cards}</div>`;
}
// ---------- 完成合約：這份合約的帳結束；最後一份完成時，房客移到歷史 ----------
function completeLease(lid){
  const l = leaseById(lid); if(!l) return;
  const t = tenantOfLease(l), st = leaseSettle(l), last = isLastOpenLease(l);
  if(!st.ok){ alert(`${roomCode(l.roomId)} 這份合約還不能完成：\n\n・` + st.reasons.join('\n・')); return; }
  if(!confirm(`確定完成「${t.name}」${l.roomId ? ` ${roomCode(l.roomId)}` : ''} 的合約（${l.startDate} ～ ${l.terminatedAt || l.endDate}）？\n\n`
    + (last ? '這是最後一份合約，完成後房客會移到「歷史房客」（資料都保留，之後可以移回）。'
            : '完成後這份合約就結束了，房客的其他合約照常。'))) return;
  l.completedAt = today();
  if(last){ t.archived = true; t.archivedAt = today(); t.lastRoomId = l.roomId || lastRoomOf(t); t.roomId = ''; }
  save(); closeModal(); render();
}
// 取消完成（按錯時）：合約回到「已結束、待完成」
function undoCompleteLease(lid){
  const l = leaseById(lid); if(!l || !l.completedAt) return;
  const t = tenantOfLease(l);
  if(t.archived){ alert('這位房客在歷史房客裡，請先按「移回目前房客」'); return; }
  if(!confirm(`確定取消完成 ${roomCode(l.roomId)} 的合約（${l.startDate} 起）？合約會回到「合約已結束、待完成」。`)) return;
  delete l.completedAt;
  save(); render();
}
// ---------- 不足一期的房租：調整實際要收的金額 ----------
const findPeriod = (t, key) => { for(const l of leasesOf(t.id)){ const p = rentPeriods(l).find(x => x.key === key); if(p) return { l, p }; } return {}; };
function openRentAdjust(id, key){
  const t = data.tenants.find(x => x.id === id), { p } = findPeriod(t, key);
  openModal(`
    <h3>調整房租金額・${esc(t.name)}</h3>
    <div class="small muted" style="margin-bottom:10px">${esc(p.from)} ～ ${esc(p.to)} 不足一期（只租 ${p.lenText}）。
      整期 ${money(p.full)}，按比例建議收 <b>${money(p.suggested)}</b>。實際要收多少可以自己填（例如提早解約照收整月）。</div>
    <div class="form"><label>實際要收<input type="number" min="0" id="ra_amt" value="${p.amount}"></label>
      <div class="small muted" style="align-self:end">
        <button class="btn sm" data-act="rentAmtFill" data-v="${p.suggested}">填建議 ${money(p.suggested)}</button>
        <button class="btn sm" data-act="rentAmtFill" data-v="${p.full}">填整期 ${money(p.full)}</button></div></div>
    <div class="form-actions">
      <button class="btn" data-act="openAccount" data-id="${t.id}">返回</button>
      <button class="btn primary" data-act="saveRentAmt" data-id="${t.id}" data-key="${esc(key)}">儲存</button>
    </div>`);
}
function saveRentAmt(id, key){
  const t = data.tenants.find(x => x.id === id), { l, p } = findPeriod(t, key), v = $('#ra_amt').value;
  if(v === '' || Number(v) < 0){ alert('請輸入金額'); return; }
  l.rentAdjust = l.rentAdjust || {};
  if(Number(v) === p.suggested) delete l.rentAdjust[key];   // 跟建議一樣就不用另外記
  else l.rentAdjust[key] = Number(v);
  save(); render(); openAccount(id);
}
// ---------- 解約（合約提前結束；還沒入住就解約＝取消入住）----------
//   解約日：房租算到這天為止（最後一期不足一期按比例，可調整）；違約金列成一筆應收
//   押金不在這裡處理：搬出、抄表、點交後，到帳款的「退押金」處理
// 已解約的合約再按一次 → 修改解約日（帶入原本的解約日、違約金、說明，不用先撤銷）
//   lid：哪一份合約（換房後舊合約的卡片傳進來）；沒給用目前的合約
const terminateTarget = (t, lid) => (lid && leaseById(lid)) || currentLease(t);
function openTerminateLease(id, lid){
  const t = data.tenants.find(x => x.id === id), l = terminateTarget(t, lid), edit = canEditTerminate(l);
  if(!canTerminate(l) && !edit){ alert('這位房客沒有可以解約的合約'); return; }
  const s = leaseOpenStay(l), notIn = s && s.moveIn > today(), hold = holdoverTerm(l);
  // 解約日範圍：合約中 → 不能晚於到期日（要延長請續約）；到期後續住 → 不能早於到期日
  const movedIn = leaseMovedInSince(l);                // 已經入住過 → 解約日不能早於起租日（不能當成取消）
  const lim = hold ? `min="${esc(l.endDate)}"` : [movedIn && l.startDate ? `min="${esc(l.startDate)}"` : '', l.endDate ? `max="${esc(l.endDate)}"` : ''].join(' ');
  openModal(`
    <h3>${edit ? '修改解約日' : '解約'}・${esc(t.name)}${l.roomId ? `（${esc(roomCode(l.roomId))}）` : ''}</h3>
    <div class="small muted" style="margin-bottom:10px">合約 ${esc(l.startDate)} ～ ${esc(l.endDate || '未定')}${edit ? `，目前 ${esc(l.terminatedAt)} 解約` : ''}。解約後<b>房租算到解約日為止</b>（最後一期不足一期會按比例，可以在帳款調整）。
      ${hold ? `租約 ${esc(l.endDate)} 到期後續住：續住的房租算到解約日為止，解約日不能早於到期日。` : l.endDate ? `解約日不能晚於到期日 ${esc(l.endDate)}（要延長請用「續約」）。` : ''}
      ${s && !notIn ? `房客還住在 ${esc(roomCode(s.roomId))}：解約日到了請到 Room 移出房客並抄表（水電算到搬出那天）。` : ''}
      ${movedIn ? `房客 ${esc(movedIn)} 已經入住，解約日不能早於起租日 ${esc(l.startDate)}。` : '解約日早於起租日＝取消合約：不收房租，押金只算已經收到的部分。'}
      ${notIn ? `房客預定 ${esc(s.moveIn)} 入住、還沒住進去：解約日在入住日當天或之前的話，會一併取消入住。` : ''}
      押金的扣款、退還，搬出點交後到「帳款」的「退押金」處理。</div>
    <div class="form">
      <label>解約日（最後一天）<input type="date" id="tm_date" value="${esc(edit ? l.terminatedAt : today())}" ${lim}></label>
      <label>違約金（提前解約時）<input type="number" min="0" id="tm_fee" value="${esc(edit ? (l.terminateFee || 0) : 0)}"></label>
      <label class="full">說明<input id="tm_note" value="${esc(edit ? l.terminateNote || '' : '')}" placeholder="例如：提前解約，扣一個月租金當違約金"></label>
    </div>
    <div class="form-actions">
      <button class="btn" data-act="closeModal">返回</button>
      <button class="btn danger" data-act="doTerminateLease" data-id="${t.id}" data-lease="${l.id}">${edit ? '確定修改' : '確定解約'}</button>
    </div>`);
}
// 改日期讓改過自訂金額的那一期期間變了 → 逐期詢問；預設（按確定）改用新的建議金額，按取消保留原本的自訂金額
//   回傳 fn(l)：把選擇寫進合約（保留的搬到新期別；不保留的把舊的刪掉，之後改回原日期也不會又冒出來）
function askShiftedAdjust(pairs){
  const keep = pairs.filter(({ old, neu }) => !confirm(`最後一期原本自訂 ${money(old.amount)}（${old.from} ～ ${old.to}）。\n`
    + `新的最後一期是 ${neu.from} ～ ${neu.to}（${neu.lenText}），按比例建議 ${money(neu.suggested)}。\n\n`
    + `改用新的建議金額 ${money(neu.suggested)}？\n（按「取消」保留原本的自訂金額 ${money(old.amount)}）`));
  return l => {
    l.rentAdjust = l.rentAdjust || {};
    pairs.forEach(({ old }) => { delete l.rentAdjust[old.key]; });
    keep.forEach(({ old, neu }) => { l.rentAdjust[neu.key] = old.amount; });
  };
}
function doTerminateLease(id, lid){
  const t = data.tenants.find(x => x.id === id), l = terminateTarget(t, lid), d = $('#tm_date').value, fee = Number($('#tm_fee').value) || 0;
  if(!d){ alert('請選擇解約日'); return; }
  const edit = canEditTerminate(l), hold = holdoverTerm(l), now = today(), note = $('#tm_note').value.trim();
  if(edit && d === l.terminatedAt && fee === (Number(l.terminateFee) || 0) && note === (l.terminateNote || '')){ closeModal(); return; }
  if(!hold && l.endDate && d > l.endDate){ alert(`解約日不能晚於到期日 ${l.endDate}。\n\n要延長租期請用「續約」。`); return; }
  if(hold && d < l.endDate){ alert(`租約 ${l.endDate} 到期後續住，解約日不能早於到期日 ${l.endDate}。`); return; }
  const movedIn = leaseMovedInSince(l);
  if(movedIn && l.startDate && d < l.startDate){
    alert(`「${t.name}」${movedIn} 已經入住，解約日不能早於起租日 ${l.startDate}（早於起租日會變成整份合約取消）。\n\n請確認日期、年份有沒有打錯。`); return; }
  const s = leaseOpenStay(l), cancelStay = !!(s && s.moveIn > now && d <= s.moveIn);   // 還沒住進去就解約 → 一併取消入住
  const base = () => {
    if(cancelStay){ data.stays = data.stays.filter(x => x.id !== s.id); t.roomId = ''; }
    l.terminatedAt = d; l.terminateFee = fee; l.terminateNote = note;
  };
  if(edit){ const x = overlapAfter(t, l, base);         // 解約日往後改：可能和下一份合約（自己的新約、房間的下一位）重疊
    if(x){ alert(`不能改到 ${d}：${overlapText(x, l, '解約日')}`); return; } }
  const fixAdj = askShiftedAdjust(shiftedAdjust(t, l, base));
  const apply = () => { base(); fixAdj(l); };
  const imp = dueImpact(t, apply);                     // 解約日在過去：已到期的帳會改變，先列出來確認
  const living = !!(s && !cancelStay && d < now);
  const lastOut = leaseLastOut(l), livedAfter = !living && !!lastOut && d < lastOut;   // 已經搬走，但解約日在搬出日之前
  if(imp || living || livedAfter){
    if(!confirm(`確定${edit ? `把解約日改成 ${d}` : `解約，解約日 ${d}`}？`
      + (living ? `\n\n⚠ 「${t.name}」還住在 ${roomCode(s.roomId)}，解約日已經過了：房租只算到 ${d}，之後住的日子不收房租。請盡快到 Room 移出並抄表。` : '')
      + (livedAfter ? `\n\n⚠ 「${t.name}」住到 ${lastOut} 才搬走，解約日 ${d} 比搬出日早：${addDays(d, 1)}～${lastOut} 住的日子不收房租（水電照收到搬出那天）。` : '')
      + (imp ? `\n\n會改到「已經到期」的帳：\n\n${imp}` : ''))) return;
  }
  apply();
  save(); closeModal(); render();
}
function undoTerminateLease(id, lid){
  const t = data.tenants.find(x => x.id === id), l = (lid && leaseById(lid)) || currentLease(t);
  if(l && laterLeaseOf(l)){ alert('這份合約之後已經簽了新合約，不能撤銷解約'); return; }
  if(!l || !l.terminatedAt) return;
  const apply = () => { delete l.terminatedAt; delete l.terminateFee; delete l.terminateNote; };
  const x = overlapAfter(t, l, apply);                // 恢復後和其他合約期間重疊（例如房間已經租給別人）
  if(x){ alert(`不能撤銷解約：恢復後合約會到 ${l.endDate || '未定'}。${overlapText(x, l)}`); return; }
  const imp = dueImpact(t, apply);                     // 解約日在過去：撤銷後那之後的房租會加回來
  if(!confirm(`確定要撤銷「${t.name}」的解約嗎？房租會照合約到期日重新計算，違約金會取消。`
    + (imp ? `\n\n會改到「已經到期」的帳：\n\n${imp}` : ''))) return;
  apply();
  save(); render();
}
// 帳款頁：有起租日、還沒放進房間的房客
function notYetSection(){
  const now = today();
  const list = tenantsHere().filter(t => tenantState(t) === 'notYet' && L(t).startDate).sort((a,b) => L(a).startDate.localeCompare(L(b).startDate));
  if(!list.length) return '';
  const cards = list.map(t => {
    const a = accountOf(t), l = L(t), late = l.startDate <= now;
    return `
    <div class="person">
      <div class="room-title" style="margin-bottom:4px">
        <span>尚未入住　<span style="font-weight:600">${esc(t.name)}</span></span>
        <span class="card-right">${late ? '<span class="chip owe">未放入房間</span>' : '<span class="chip">預定入住</span>'}</span></div>
      <div class="small muted" style="margin-bottom:8px">${esc(l.startDate)} 起租・${l.roomId ? esc(roomCode(l.roomId)) + '・' : ''}月租 ${money(l.rent)}・${PAY_CYCLE[l.payCycle] || '—'}</div>
      ${late ? `<div class="warn small">⚠ 已過起租日 ${daysBetween(l.startDate, now)} 天，還沒放入房間。房租照起租日累計，請到 Room 放入房間。</div>` : ''}
      <div class="small muted" style="margin-top:6px">累計${a.balance >= 0 ? '尚欠' : '預收'} ${money(Math.abs(a.balance))}</div>
      <div class="person-actions">
        ${late ? '<button class="btn sm primary" data-act="go" data-page="room">到 Room 放入房間</button>' : ''}
        <button class="btn sm" data-act="openAccount" data-id="${t.id}">明細／收款</button>
        <button class="btn sm danger" data-act="terminateLease" data-id="${t.id}">解約（不租了）</button>
      </div>
    </div>`;
  }).join('');
  return `
    <div class="toolbar" style="margin-top:24px"><h2>尚未入住房間</h2><span class="muted small">${list.length} 人</span></div>
    <div class="person-grid">${cards}</div>`;
}
// ---------- 退款（明細／收款視窗裡，可展開／收合） ----------
const REFUND_KINDS = { deposit:'退還押金', over:'退還多收的錢', other:'其他退款' };
// 退押金要選是哪一份合約的押金（換房時舊合約先退）；lid = 從哪份合約的卡片點進來
const depOwed = (a, lid) => Math.max(0, a.items.filter(i => !i.deposit && i.leaseId === lid && i.due <= today()).reduce((s,i) => s + i.amount - i.covered, 0));
function refundSection(t, a, lid){
  const refs = (data.refunds || []).filter(r => r.tenantId === t.id).sort((x,y) => y.date.localeCompare(x.date));
  const multi = leasesOf(t.id).length > 1, roomOfLease = id => roomCode((leaseById(id) || {}).roomId) || '—';
  const depOpen = a.items.filter(i => i.deposit && !i.refunded);
  const depWhy = i => depositRefundBlock(leaseById(i.leaseId));                  // 合約還沒結束、還住著 → 不能退押金
  const depOk = depOpen.filter(i => !depWhy(i));
  const depItem = depOk.find(i => i.leaseId === lid) || depOk[0] || depOpen.find(i => i.leaseId === lid) || depOpen[0] || a.items.find(i => i.deposit);
  const depDone = !depItem || !!depItem.refunded;
  const depBlock = !depDone && !depOk.length ? depWhy(depItem) : '';
  const owedExDep = depItem ? depOwed(a, depItem.leaseId) : 0;
  const kindDefault = a.balance < 0 ? 'over' : (!depDone && depOk.length) ? 'deposit' : 'other';   // 有多收的錢就預設「退還多收的錢」
  return `
    <details class="refund-box" ${refs.length ? '' : ''}>
      <summary><span class="section" style="display:inline;border:none;margin:0">退款</span>
        <span class="small muted">${refs.length ? `已有 ${refs.length} 筆退款紀錄` : '退押金、退還多收的錢時再展開'}</span></summary>
      <div class="refund-inner">
        <div class="form" style="margin-top:4px">
          <label>退款種類<select id="r_kind">${Object.entries(REFUND_KINDS).map(([k,v]) =>
            `<option value="${k}" ${k===kindDefault?'selected':''} ${(k==='deposit' && (depDone || !depItem || depBlock)) || (k==='over' && a.balance >= 0) ? 'disabled' : ''}>${v}${k==='deposit' && depDone ? '（已退過）' : k==='deposit' && !depItem ? '（沒有押金）' : k==='deposit' && depBlock ? '（還不能退）' : k==='over' && a.balance >= 0 ? '（目前沒有多收）' : ''}</option>`).join('')}</select></label>
          <label>退款日期<input type="date" id="r_date" value="${today()}" max="${today()}"></label>
        </div>
        ${depBlock ? `<div class="small warn" style="margin-top:6px">押金還不能退：${esc(depBlock)}</div>` : ''}
        <div id="r_depositFields" class="form" style="margin-top:12px;${kindDefault==='deposit'?'':'display:none'}">
          ${multi && depOpen.length ? `<label class="full">哪一份合約的押金<select id="r_lease">${depOpen.map(i => { const l = leaseById(i.leaseId) || {}, why = depWhy(i);
            return `<option value="${i.leaseId}" data-amt="${i.origAmount ?? i.amount}" data-cov="${i.covered}" data-owe="${depOwed(a, i.leaseId)}" ${i === depItem ? 'selected' : ''} ${why ? 'disabled' : ''}>${esc(roomCode(l.roomId) || '—')} 合約（${esc(l.startDate || '')} ～ ${esc(l.terminatedAt || l.endDate || '')}）・押金 ${money(i.origAmount ?? i.amount)}${why ? '（' + esc(why) + '）' : ''}</option>`; }).join('')}</select></label>` : ''}
          <label>押金金額<input type="number" id="r_depAmt" value="${depItem ? (depItem.origAmount ?? depItem.amount) : 0}" readonly></label>
          <label>押金實收<input type="number" id="r_deposit" value="${depItem ? depItem.covered : 0}" readonly></label>
          <label>扣款（清潔、損壞等）<input type="number" min="0" id="r_deduct" value="0"></label>
          <label>扣款說明<input id="r_deductNote" placeholder="例如：清潔費、冷氣遙控器遺失"></label>
          <label>抵扣尚未繳清的帳款<input type="number" min="0" id="r_offset" value="${owedExDep}"></label>
          <label><span id="r_payoutLabel">實際退還金額</span><input type="number" id="r_payout" readonly></label>
          <label class="full" id="r_depToBox" ${depTransferTargets(t, depItem && depItem.leaseId).length ? '' : 'hidden'}>押金怎麼處理<select id="r_depTo">${depToOptions(t, a, depItem && depItem.leaseId)}</select></label>
        </div>
        <div id="r_amountFields" class="form" style="margin-top:12px;${kindDefault==='deposit'?'display:none':''}">
          <label>退款金額<input type="number" min="0" id="r_amount" value="${a.balance < 0 ? -a.balance : ''}"></label>
          <span></span>
        </div>
        <div class="form" style="margin-top:12px">
          <label>方式<select id="r_method">${PAY_METHODS.map(m=>`<option>${m}</option>`).join('')}</select></label>
          <span></span>
          <label class="full">備註<textarea id="r_note" placeholder="例如：退租日 12/31，鑰匙已收回"></textarea></label>
        </div>
        <div id="r_hint" class="small muted" style="margin-top:8px"></div>
        <div style="display:flex;justify-content:flex-end;margin-top:10px">
          <button class="btn sm danger" data-act="addRefund" data-id="${t.id}">－ 記錄退款</button></div>
        ${refs.length ? `<div class="tbl-wrap"><table class="mtable" style="margin-top:12px"><thead><tr><th>日期</th><th>種類</th><th>說明</th><th class="num">退還金額</th><th></th></tr></thead><tbody>
          ${refs.map(r => `<tr><td>${esc(r.date)}</td><td>${REFUND_KINDS[r.kind]}</td>
            <td class="desc">${r.kind === 'deposit' ? `${multi ? `【${esc(roomOfLease(r.leaseId))}】` : ''}押金 ${money(r.deposit)}${r.deduct ? `・扣款 ${money(r.deduct)}${r.deductNote ? '（' + esc(r.deductNote) + '）' : ''}` : ''}${r.offset ? `・抵扣欠款 ${money(r.offset)}` : ''}${Number(r.transfer) ? `・轉成 ${esc(roomOfLease(r.transferTo))} 合約的押金 ${money(r.transfer)}` : ''}・` : ''}${esc(r.method || '')}
              ${r.note ? `<div class="pre">${esc(r.note)}</div>` : ''}</td>
            <td class="num ${Number(r.transfer) ? 'muted' : 'warn'}" style="font-size:14px">${Number(r.transfer) ? `轉 ${money(r.transfer)}` : `－${money(r.payout)}`}</td>
            <td><button class="btn sm danger" data-act="deleteRefund" data-id="${r.id}" data-tenant="${t.id}">刪除</button></td></tr>`).join('')}</tbody></table></div>` : ''}
      </div>
    </details>`;
}
// 押金可以轉到哪幾份合約：同一位房客、比這份晚開始、還沒結束、還沒完成的（換房後的新合約）
function depTransferTargets(t, lid){
  const src = leaseById(lid);
  if(!src) return [];
  return openLeasesOf(t.id).filter(l => l.id !== lid && !leaseEnded(l) && (l.startDate || '') > (src.startDate || ''));
}
function depToOptions(t, a, lid){
  return '<option value="">退給房客（現金、轉帳）</option>' + depTransferTargets(t, lid).map(l => { const d = a.items.find(i => i.deposit && i.leaseId === l.id);
    return `<option value="${l.id}" data-short="${d ? Math.max(0, d.amount - d.covered) : 0}">轉成 ${esc(roomCode(l.roomId) || '—')} 合約的押金（不經過銀行）</option>`; }).join('');
}
// 換選哪份合約的押金：押金金額、實收、抵扣欠款跟著換；可以轉過去的合約也跟著換
function pickRefundLease(){
  const o = $('#r_lease') && $('#r_lease').selectedOptions[0]; if(!o) return;
  $('#r_depAmt').value = o.dataset.amt; $('#r_deposit').value = o.dataset.cov; $('#r_offset').value = o.dataset.owe;
  const t = data.tenants.find(x => x.id === $('[data-act="addRefund"]').dataset.id), targets = depTransferTargets(t, o.value);
  $('#r_depTo').innerHTML = depToOptions(t, accountOf(t), o.value); $('#r_depToBox').hidden = !targets.length;
  updateRefundForm();
}
function updateRefundForm(){
  if(!$('#r_kind') || !$('#r_depositFields')) return;   // 只在退款表單裡動作
  const dep = $('#r_kind').value === 'deposit';
  $('#r_depositFields').style.display = dep ? '' : 'none';
  $('#r_amountFields').style.display = dep ? 'none' : '';
  if(dep){
    const payout = (Number($('#r_deposit').value)||0) - (Number($('#r_deduct').value)||0) - (Number($('#r_offset').value)||0);
    const to = $('#r_depTo') && $('#r_depTo').value ? $('#r_depTo').selectedOptions[0] : null, short = to ? Number(to.dataset.short) || 0 : 0;
    $('#r_payout').value = payout;
    $('#r_payoutLabel').textContent = to ? '轉到新合約的金額' : '實際退還金額';
    $('#r_hint').innerHTML = payout < 0 ? '<span class="warn">扣款＋抵扣超過押金，請確認金額。</span>'
      : '用「押金實收」計算：扣款會列成一筆「押金扣款」應收；扣款和抵扣的錢會在退款日拿去付押金扣款和尚未繳清的帳款；剩下的才是'
        + (to ? `轉到新合約的押金（不經過銀行，對帳流水帳不會多出收款、退款）。新合約押金還差 ${money(short)}${payout > short ? `，<b class="warn">多的 ${money(payout - short)} 會算成預收款</b>（之後可以退還或沖帳）` : ''}。` : '實際退還金額。');
  } else $('#r_hint').textContent = '退款會從「已收」扣掉，例如房客多付的錢退回給他。';
}
function addRefund(id){
  const t = data.tenants.find(x => x.id === id), kind = $('#r_kind').value, date = $('#r_date').value;
  if(!date){ alert('請選擇退款日期'); return; }
  if(date > today()){ alert('退款日期不能晚於今天：錢退出去那天再記。'); return; }
  const base = { id:'rf'+Date.now(), tenantId:id, kind, date, method:$('#r_method').value, note:$('#r_note').value.trim() };
  if(kind === 'deposit'){
    const di = $('#r_lease') ? { leaseId: $('#r_lease').value } : accountOf(data.tenants.find(x => x.id === id)).items.find(i => i.deposit && !i.refunded);
    if(di) base.leaseId = di.leaseId;
  }
  let rec;
  if(kind === 'deposit'){
    const why = depositRefundBlock(leaseById(base.leaseId));
    if(why){ alert('押金還不能退：' + why); return; }
    const deposit = Number($('#r_deposit').value)||0, deduct = Number($('#r_deduct').value)||0, offset = Number($('#r_offset').value)||0;
    const payout = deposit - deduct - offset;
    if(payout < 0){ alert('扣款＋抵扣超過押金，請確認金額'); return; }
    const toId = $('#r_depTo') ? $('#r_depTo').value : '', toL = toId && leaseById(toId);
    if(toId && !depTransferTargets(t, base.leaseId).some(l => l.id === toId)){ alert('押金只能轉到這份合約之後、還沒結束的新合約'); return; }
    const head = `押金實收 ${money(deposit)}${deduct ? `\n扣款 ${money(deduct)}` : ''}${offset ? `\n抵扣欠款 ${money(offset)}` : ''}`;
    if(toL){                                               // 轉到新合約：不經過銀行（payout 0，記在 transfer）
      const short = Number($('#r_depTo').selectedOptions[0].dataset.short) || 0;
      if(!confirm(`確定把押金轉成 ${roomCode(toL.roomId) || '新'} 合約的押金？\n${head}\n轉到新合約 ${money(payout)}（不經過銀行）`
        + (payout > short ? `\n\n新合約押金只差 ${money(short)}，多的 ${money(payout - short)} 會算成預收款。` : ''))) return;
      rec = { ...base, method:'轉押金', deposit, deduct, deductNote:$('#r_deductNote').value.trim(), offset, payout:0, transfer:payout, transferTo:toId };
    }else{
      if(!confirm(`確定記錄退還押金？\n${head}\n實際退還 ${money(payout)}`)) return;
      rec = { ...base, deposit, deduct, deductNote:$('#r_deductNote').value.trim(), offset, payout };
    }
  } else {
    const amt = Number($('#r_amount').value);
    if(!(amt > 0)){ alert('請輸入退款金額'); return; }
    const bal = accountOf(t).balance;                     // 正數＝尚欠，負數＝預收（多收）
    if(kind === 'over'){
      if(bal >= 0){ alert(`「${t.name}」目前${bal > 0 ? `還欠 ${money(bal)}` : '帳款剛好結清'}，沒有多收的錢可以退。\n\n如果是其他原因要退錢，請選「其他退款」。`); return; }
      if(amt > -bal){ alert(`目前多收（預收）${money(-bal)}，退還多收的錢不能超過這個金額。`); return; }
    }
    else if(bal > 0 && !confirm(`「${t.name}」目前還欠 ${money(bal)}，退款 ${money(amt)} 之後會變成尚欠 ${money(bal + amt)}。\n\n確定要退款嗎？`)) return;
    rec = { ...base, payout: amt };
  }
  recordRefund(rec);                                       // 沖帳：扣款、抵扣、轉押金；退還多收的錢不夠時收回沖帳
  save(); render(); openAccount(id, base.leaseId);
  const box = $('.refund-box'); if(box) box.open = true;
}
function deleteRefund(rid, tid){
  const r = data.refunds.find(x => x.id === rid), t = data.tenants.find(x => x.id === tid);
  const change = () => { data.refunds = data.refunds.filter(x => x.id !== rid); dropAllocs({ refundId: rid }); };
  const what = Number(r.transfer) ? `轉押金（${money(r.transfer)} 轉到 ${roomCode((leaseById(r.transferTo) || {}).roomId) || '新'} 合約）` : `${REFUND_KINDS[r.kind]}（${money(r.payout)}）`;
  if(!confirm(`確定刪除 ${r.date} 的${what}？` + moneyChangeText(t, change))) return;
  change();
  save(); render(); openAccount(tid);
  const box = $('.refund-box'); if(box) box.open = true;
}
// 刪除收款、退款前：試算帳款會怎麼變；已結清的（歷史房客、已完成的合約）另外警告
//   change() 直接改 data.payments／data.refunds，試算完原地還原。回傳要接在確認文字後面的說明
function moneyChangeText(t, change){
  const keep = { payments: data.payments, refunds: data.refunds || [], allocations: data.allocations || [] };
  const snap = { payments: keep.payments.slice(), refunds: keep.refunds.slice(), allocations: keep.allocations.map(a => ({ ...a })) };
  // 已完成的合約：欠款、押金有沒有退（刪掉退押金時，金額可能剛好抵銷，但押金會變回沒退）
  const done = () => leasesOf(t.id).filter(l => l.completedAt).map(l => { const m = leaseMoney(l); return m.owe + '|' + !!(m.dep && m.dep.refunded); });
  const depOpen = () => accountOf(t).items.some(i => i.deposit && !i.refunded);
  const net = () => { const a = accountOf(t); return a.items.reduce((x, i) => x + i.amount, 0) - a.paid; };
  const before = accountOf(t).balance, netB = net(), doneB = done(), depB = depOpen();
  change();
  const after = accountOf(t).balance, netA = net(), doneA = done(), depA = depOpen();
  ['payments', 'refunds', 'allocations'].forEach(k => { data[k] = keep[k]; keep[k].length = 0; snap[k].forEach(x => keep[k].push(x)); });
  const bal = x => (x > 0 ? '尚欠 ' : x < 0 ? '預收 ' : '結清 ') + (x ? money(Math.abs(x)) : '');
  let txt = `\n\n帳款：${bal(before)} → ${bal(after)}`;
  const settled = (t.archived && (netA !== netB || depA !== depB)) || doneA.some((o, k) => o !== doneB[k]);
  const effect = [netA !== netB ? `會變成${netA > 0 ? '尚欠 ' + money(netA) : netA < 0 ? '多收 ' + money(-netA) : '結清'}` : '', depA && !depB ? '押金會變成還沒退還' : ''].filter(Boolean).join('、');
  if(settled) txt += `\n\n⚠ 「${t.name}」${t.archived ? '已經結清、移到歷史房客' : '有合約已經結清、完成'}：刪除後帳就對不起來了`
    + `${effect ? '（' + effect + '）' : ''}，會回到「合約已結束、待完成」清單，要再補收或退款。`;
  return txt;
}
// 單一房客的帳務明細＋收款
function openAccount(id, lid){ withCalcCache(() => openAccount_(id, lid)); }
function openAccount_(id, lid){
  const t = data.tenants.find(x => x.id === id), a = accountOf(t), now = today();
  // 同一天收的（例如房租＋電＋水）日期只寫在第一列
  const itemRows = a.items.map((i, k) => {
    const first = k === 0 || a.items[k-1].due !== i.due;
    const mark = i.refunded ? '<span class="small muted">已退</span>'
               : i.covered >= i.amount ? '<span class="paid-mark" title="已收">✓</span>'
               : i.covered > 0 ? `<span class="part-mark">已收 ${money(i.covered)}</span>` : '';
    return `
    <tr class="${i.due > now ? 'future' : ''} ${first ? 'grp-first' : 'grp-rest'} ${i.deposit ? 'dep-row' : ''}"><td>${first ? esc(i.due) : ''}</td><td>${i.type}</td>
      <td class="desc">${esc(i.desc)}${i.pending ? ' <span class="chip part small">合約變更待確認</span>' : ''}</td><td class="num">${i.refunded ? `<s class="muted">${money(i.origAmount)}</s>` : money(i.amount)}</td>
      <td class="mark-cell">${mark}</td>
      <td>${i.period && i.period.partial ? `<button class="btn sm" data-act="editRentAmt" data-id="${t.id}" data-key="${esc(i.period.key)}">調整金額</button>` : ''}
        ${i.due > now && i.covered < i.amount ? '<span class="small muted">未到期</span>' : ''}</td></tr>`; }).join('');
  const payRows = a.pays.map(p => `
    <tr><td>${esc(p.date)}</td><td class="num">${money(p.amount)}</td><td>${esc(p.method)}</td><td class="desc">${show(p.note)}${payAllocText(t, p)}</td>
      <td><button class="btn sm" data-act="editPayAlloc" data-id="${p.id}" data-tenant="${t.id}">沖帳</button>
        <button class="btn sm danger" data-act="deletePayment" data-id="${p.id}" data-tenant="${t.id}">刪除</button></td></tr>`).join('');
  openModal(`
    <h3>${(r => isGarage(r) ? '🚗 ' + esc(roomCode(r)) : '🚪 ' + esc(roomCode(r) || '—'))(lastRoomOf(t))}　${esc(t.name)} 的帳款${t.roomId ? '' : `<span class="tag">${esc(STATE_TAG[tenantState(t)] || '')}</span>`}</h3>
    <div class="sum-row" style="margin:10px 0 4px">
      <div>到期應收<b>${money(a.dueTotal)}</b></div><div>已收${a.refunded ? '<span class="small">（已扣退款）</span>' : ''}<b>${money(a.paid)}</b></div>
      <div>${a.balance >= 0 ? '尚欠' : '預收'}<b class="${a.balance>0?'owe-text':''}">${money(Math.abs(a.balance))}</b></div></div>${(c => c > 0 && openCharges(t).length ? `
    <div class="credit-hint">⚠ 有未沖銷收款 <b>${money(c)}</b>（收了錢、還沒沖到任何應收）
      <button class="btn sm" data-act="settleCredit" data-id="${t.id}">依序沖銷</button></div>` : '')(creditOf(t))}${pendingBox(t)}

    <div class="section">新增收款</div>
    <div class="form pay-form">
      <label>收款日期<input type="date" id="p_date" value="${today()}" max="${today()}"></label>
      <label>金額<input type="number" min="0" id="p_amount" value="" placeholder="${a.balance > 0 ? `實收金額（尚欠 ${money(a.balance)}）` : '實收金額'}"></label>
      <label>方式<select id="p_method">${PAY_METHODS.map(m=>`<option>${m}</option>`).join('')}</select></label>
      <label>備註<input id="p_note" placeholder="例如：轉帳末五碼"></label>
    </div>
    ${payAllocTable(t)}
    <div style="display:flex;justify-content:flex-end;margin-top:10px">
      <button class="btn primary sm" data-act="addPayment" data-id="${t.id}">＋ 記錄收款</button></div>

    ${issuesBox(tenantMeterIssues(t))}
    ${settleDueBox(settleDueIssues().filter(i => i.tenant.id === t.id))}
    <div class="section">應收明細</div>
    ${leasesOf(t.id).filter(l => periodDayNote(l)).map(l => `<div class="small muted" style="margin-bottom:6px">📅 ${leasesOf(t.id).length > 1 ? esc(roomCode(l.roomId) || '—') + ' 合約：' : ''}${esc(periodDayNote(l))}</div>`).join('')}
    ${a.items.length ? `<div class="tbl-wrap"><table class="mtable items"><thead><tr><th>應收日</th><th>項目</th><th>說明</th><th class="num">金額</th><th></th><th></th></tr></thead>
      <tbody>${itemRows}</tbody></table></div>`
      : '<div class="small muted" style="padding:8px 0">沒有應收項目（請確認房客的起租日、月租金、水電單價）</div>'}

    <div class="section">收款紀錄</div>
    ${a.pays.length ? `<div class="tbl-wrap"><table class="mtable"><thead><tr><th>日期</th><th class="num">金額</th><th>方式</th><th>備註</th><th></th></tr></thead>
      <tbody>${payRows}</tbody></table></div>`
      : '<div class="small muted" style="padding:8px 0">還沒有收款紀錄</div>'}

    ${refundSection(t, a, lid)}

    <div class="form-actions"><button class="btn" data-act="closeModal">關閉</button></div>`, true);
  updateRefundForm();
  payTouched = false; payInOrder();                    // 金額不預填（照實收的填）；填了金額才依序沖銷（可以再改）
}
// ---------- 收款沖帳：勾選這筆要沖哪幾筆應收（含押金）；沒勾的錢留著當未沖銷收款 ----------
let payTouched = false;                                  // 使用者自己勾過、改過金額 → 改收款金額時不再自動依序沖銷
function payAllocTable(t, mine = {}){
  const rows = payTargets(t, mine);
  if(!rows.length) return '<div class="small muted" style="margin-top:8px">目前沒有還沒收齊的應收，這筆會留著當未沖銷收款（預收）。</div>';
  return `
    <div class="pay-alloc-h small" style="display:flex;justify-content:space-between;align-items:center;margin-top:10px;gap:8px">
      <span>這筆要沖哪幾筆應收（沒勾的錢留著當未沖銷收款）</span><button class="btn sm" data-act="payInOrder">依序沖銷</button></div>
    <div class="tbl-wrap"><table class="mtable pay-alloc"><thead><tr><th></th><th>應收日</th><th>項目</th><th>說明</th><th class="num">未收</th><th class="num">這筆沖</th></tr></thead><tbody>
    ${rows.map(x => `<tr class="${x.i.due > today() ? 'future' : ''}"><td><input type="checkbox" class="p_chk" data-charge="${esc(x.id)}" ${mine[x.id] ? 'checked' : ''}></td>
      <td>${esc(x.i.due)}</td><td>${esc(x.i.type)}</td><td class="desc">${esc(x.i.desc)}</td><td class="num">${money(x.left)}</td>
      <td class="num"><input type="number" min="0" class="p_use" data-charge="${esc(x.id)}" data-left="${x.left}" data-what="${esc(x.i.type + ' ' + x.i.due)}" value="${mine[x.id] || ''}" style="width:96px"></td></tr>`).join('')}
    </tbody></table></div>
    <div id="p_allocSum" class="small muted" style="margin-top:4px"></div>`;
}
const payRowsUI = () => [...document.querySelectorAll('.p_use')].map(u => ({ u, c: u.closest('tr').querySelector('.p_chk'), left: Number(u.dataset.left) || 0 }));
// 依序沖銷：照收款金額，從最前面（最舊）的應收開始勾
function payInOrder(){
  if(!$('#p_amount')) return;
  let m = Number($('#p_amount').value) || 0;
  payRowsUI().forEach(r => { const use = Math.max(0, Math.min(r.left, m)); m -= use; r.c.checked = use > 0; r.u.value = use > 0 ? use : ''; });
  updatePayAlloc();
}
function updatePayAlloc(){
  const box = $('#p_allocSum'); if(!box) return;
  const amt = Number($('#p_amount').value) || 0, sum = payRowsUI().filter(r => r.c.checked).reduce((a, r) => a + (Number(r.u.value) || 0), 0);
  box.innerHTML = sum > amt ? `<span class="warn">勾選的沖帳合計 ${money(sum)} 超過收款金額 ${money(amt)}</span>`
    : `沖帳合計 ${money(sum)}${amt - sum > 0 ? `・<b class="credit-text">未沖銷 ${money(amt - sum)}</b>（留著當預收，之後可以再沖或退還）` : ''}`;
}
// 勾一筆：沒填金額就填「這筆還沒收的」和「收款還沒分配的」比較少的那個；取消勾選就清掉
function payAllocChanged(el){
  payTouched = true;
  const r = payRowsUI().find(x => x.u === el || x.c === el); if(!r) return;
  if(el === r.c){
    if(r.c.checked && !(Number(r.u.value) > 0)){
      const amt = Number($('#p_amount').value) || 0, used = payRowsUI().filter(x => x !== r && x.c.checked).reduce((a, x) => a + (Number(x.u.value) || 0), 0);
      r.u.value = Math.max(0, Math.min(r.left, amt - used)) || r.left;
    }
    if(!r.c.checked) r.u.value = '';
  } else r.c.checked = Number(r.u.value) > 0;
  updatePayAlloc();
}
// 讀勾選的沖帳；不合理時提示並回傳 null
function readPayPicks(amount){
  const picks = [];
  for(const r of payRowsUI()){
    if(!r.c.checked) continue;
    const use = Number(r.u.value) || 0;
    if(use < 0){ alert('沖帳金額不能是負數'); return null; }
    if(use > r.left){ alert(`「${r.u.dataset.what}」還沒收的只有 ${money(r.left)}，最多沖 ${money(r.left)}。`); return null; }
    if(use > 0) picks.push({ chargeId: r.u.dataset.charge, amount: use });
  }
  const sum = picks.reduce((a, x) => a + x.amount, 0);
  if(sum > amount){ alert(`勾選的沖帳合計 ${money(sum)} 超過收款金額 ${money(amount)}，請調整。`); return null; }
  return picks;
}
function addPayment(id){
  const date = $('#p_date').value, amount = $('#p_amount').value;
  if(!date){ alert('請選擇收款日期'); return; }
  if(date > today()){ alert('收款日期不能晚於今天：錢收到那天再記。'); return; }
  if(amount === '' || Number(amount) <= 0){ alert('請輸入收款金額'); return; }
  if(!payTouched) payInOrder();                          // 沒自己勾過：照收款金額依序沖銷
  const picks = readPayPicks(Number(amount)); if(!picks) return;
  const left = Number(amount) - picks.reduce((a, x) => a + x.amount, 0);
  if(!picks.length && !confirm(`這筆 ${money(amount)} 沒有沖任何應收，會留著當未沖銷收款。\n\n之後可以在帳款按「依序沖銷」，或在收款紀錄按「沖帳」再指定。確定嗎？`)) return;
  const rec = { id:'p'+Date.now(), tenantId:id, date, amount:Number(amount), method:$('#p_method').value, note:$('#p_note').value.trim() };
  const dep = picks.find(x => x.chargeId.startsWith('c:dep|'));
  if(dep) rec.leaseId = dep.chargeId.slice('c:dep|'.length);   // 有沖押金：記下是哪一份合約的押金
  recordPayment(rec, picks);                               // 沒沖掉的 left 留著當未沖銷收款（帳款視窗上方會提示）
  save(); render(); openAccount(id);
}
// 收款紀錄的說明：這筆沖了哪幾筆、還有多少沒沖
function payAllocText(t, p){
  const L = ledgerFor(t), name = new Map(L.charges.map((c, k) => [c.id, `${L.items[k].type} ${md(L.items[k].due)}`]));
  const mine = (data.allocations || []).filter(a => a.paymentId === p.id);
  const used = mine.reduce((a, x) => a + x.amount, 0);
  return `<div class="small muted">${mine.length ? '沖：' + mine.map(a => `${esc(name.get(a.chargeId) || '已刪除的應收')} ${money(a.amount)}`).join('、') : '<span class="credit-text">還沒沖任何應收</span>'}${p.amount - used > 0 && mine.length ? `・<span class="credit-text">未沖銷 ${money(p.amount - used)}</span>` : ''}</div>`;
}
// 重新沖帳：一筆收款要沖哪幾筆（這筆原本沖的可以重新分配）
function openPayAlloc(pid, tid){
  const p = data.payments.find(x => x.id === pid), t = data.tenants.find(x => x.id === tid), mine = {};
  (data.allocations || []).filter(a => a.paymentId === pid).forEach(a => { mine[a.chargeId] = (mine[a.chargeId] || 0) + a.amount; });
  openModal(`
    <h3>重新沖帳：${esc(t.name)} ${esc(p.date)} 收款 ${money(p.amount)}</h3>
    <input type="hidden" id="p_amount" value="${p.amount}">
    ${payAllocTable(t, mine)}
    <div class="form-actions"><button class="btn" data-act="openAccount" data-id="${tid}">返回</button>
      <button class="btn primary" data-act="savePayAlloc" data-id="${pid}" data-tenant="${tid}">存檔</button></div>`);
  payTouched = true; updatePayAlloc();                   // 照原本的沖帳顯示；按「依序沖銷」才重新依序
}
function savePayAlloc(pid, tid){
  const p = data.payments.find(x => x.id === pid), picks = readPayPicks(p.amount); if(!picks) return;
  if(!picks.length && !confirm(`這筆 ${money(p.amount)} 不沖任何應收，會全部留著當未沖銷收款。確定嗎？`)) return;
  reallocatePayment(pid, picks);
  const dep = picks.find(x => x.chargeId.startsWith('c:dep|'));
  if(dep) p.leaseId = dep.chargeId.slice('c:dep|'.length);
  save(); render(); openAccount(tid);
}
function deletePayment(pid, tid){
  const p = data.payments.find(x => x.id === pid), t = data.tenants.find(x => x.id === tid);
  const change = () => { data.payments = data.payments.filter(x => x.id !== pid); dropAllocs({ paymentId: pid }); };
  if(!confirm(`確定刪除 ${p.date} 的收款 ${money(p.amount)}？` + moneyChangeText(t, change))) return;
  change();
  save(); render(); openAccount(tid);
}

// 合約變更待確認：已收款的應收，合約（抄表）改了之後沒有自動跟著改 → 逐筆選「改成新的」或「保持不變」
function pendingBox(t){
  const list = pendingOf(t);
  if(!list.length) return '';
  return `
    <div class="section">合約變更待確認</div>
    <div class="small muted" style="margin-bottom:6px">這幾筆已經收過款，合約（或抄表）改了之後沒有自動跟著改。「改成新的」：已收超過新金額的部分（或拿掉的那筆已收的錢）會變成未沖銷收款，可以退還或沖到別的帳；「保持不變」：照原本的金額，之後不再跟著合約更新。</div>
    <div class="tbl-wrap"><table class="mtable pending"><thead><tr><th>應收日</th><th>項目</th><th class="num">目前</th><th class="num">合約算出</th><th class="num">已收</th><th></th></tr></thead><tbody>
    ${list.map(x => { const r = x.row; return `<tr><td>${esc(r.dueDate)}</td><td class="desc">${esc(KIND_TYPE[r.kind] || '其他')} ${esc(r.periodFrom ? md(r.periodFrom) + '～' + md(r.periodTo) : r.description || '')}</td>
      <td class="num">${money(r.amount)}</td><td class="num">${x.want ? money(x.want.amount) + (x.want.dueDate !== r.dueDate ? `<div class="small muted">應收日 ${esc(x.want.dueDate)}</div>` : '') : '<span class="warn">合約已不含這筆</span>'}</td>
      <td class="num">${money(x.paid)}</td>
      <td><button class="btn sm" data-act="applyPending" data-id="${t.id}" data-charge="${esc(r.id)}">改成新的</button>
        <button class="btn sm" data-act="keepPending" data-id="${t.id}" data-charge="${esc(r.id)}">保持不變</button></td></tr>`; }).join('')}
    </tbody></table></div>
    ${list.length > 1 ? `<div style="display:flex;justify-content:flex-end;margin-top:6px"><button class="btn sm" data-act="applyAllPending" data-id="${t.id}">全部改成新的</button></div>` : ''}`;
}
// 改成新的（一筆或全部）：先說明會變成未沖銷收款的金額
function doApplyPending(tid, chargeId){
  const t = data.tenants.find(x => x.id === tid), list = pendingOf(t).filter(x => !chargeId || x.row.id === chargeId);
  if(!list.length) return;
  const freed = list.reduce((a, x) => a + Math.max(0, x.paid - (x.want ? x.want.amount : 0)), 0);
  if(!confirm(`改成合約現在算的：\n\n・${list.map(pendingText).join('\n・')}`
    + (freed > 0 ? `\n\n已收的錢有 ${money(freed)} 會變成未沖銷收款（可以退還，或沖到別的帳）。` : '') + '\n\n確定嗎？')) return;
  list.forEach(x => applyPending(t, x.row.id));
  save(); render(); openAccount(tid);
}
function doKeepPending(tid, chargeId){
  const t = data.tenants.find(x => x.id === tid);
  keepPending(t, chargeId);
  save(); render(); openAccount(tid);
}
