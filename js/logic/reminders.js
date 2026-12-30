/* =========================================================
   計算：繳費提醒、催繳訊息
   ========================================================= */
// 算出某位房客目前的提醒：{ upcoming:{items,total,due}, overdue:{items,total,days} }
function remindersOf(t, acc){
  const st = settingsOf(tenantPid(t)), now = today(), limit = addDays(now, Number(st.remindDaysBefore)||0);
  const open = acc.items.filter(i => i.covered < i.amount);
  const res = {};
  const upItems = open.filter(i => i.due >= now && i.due <= limit);
  if(upItems.length){
    const due = upItems[0].due;                                   // 最近的一個應收日
    const items = open.filter(i => i.due === due);
    res.upcoming = { items, due, total: items.reduce((a,i)=>a+i.amount-i.covered,0) };
  }
  const odItems = open.filter(i => i.due < now && daysBetween(i.due, now) >= Math.max(1, Number(st.overdueDaysAfter)||0));
  if(odItems.length){
    const items = open.filter(i => i.due < now);                  // 催繳時列出所有已過期未付的
    const total = items.reduce((a,i)=>a+i.amount-i.covered,0), credit = creditOf(t);
    // 未沖銷收款（收了錢、還沒沖到應收）先扣掉：夠付清逾期的就不催繳，改標「有未沖銷收款待處理」
    if(credit >= total) res.creditPending = { credit, total };
    else res.overdue = { items, days: daysBetween(items[0].due, now), total: total - credit, credit };
  }
  return res;
}
// 提醒已讀：記在每一筆應收的「上次提醒時間」（reminded_at，第 3 階段起；以前是 data.msgRead）
//   繳費提醒：提醒過就算看過；催繳：要在應收日之後提醒過才算（之前只發過繳費提醒，過期了要再催）
const localDay = ts => { const d = new Date(ts); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const chargeById = id => rowsWhere('charges', 'id', id)[0] || null;
function seenItem(kind, i){
  const c = i.chargeId && chargeById(i.chargeId), at = c && c.remindedAt;
  return !!at && (kind !== 'overdue' || localDay(at) > i.due);
}
function unreadOf(t, rem){
  return ['overdue','upcoming'].filter(k => rem[k] && rem[k].items.some(i => !seenItem(k, i)));
}
// 打開提醒視窗：這次提醒到的應收記下提醒時間（只改資料，存檔由畫面那邊呼叫）
function markRead(t, rem){
  syncLedger();                                                   // 還沒存的應收先放進 data.charges
  const at = new Date().toISOString();
  ['overdue','upcoming'].forEach(k => rem[k] && rem[k].items.forEach(i => { const c = (data.charges || []).find(x => x.id === i.chargeId); if(c) c.remindedAt = at; }));
}
// 舊資料轉換：data.msgRead（每位房客看過的提醒內容）→ 那幾筆應收的提醒時間；轉完拿掉 msgRead（讀檔時執行）
const reminderKeyV1 = (kind, r) => kind + '|' + r.items.map(i => `${i.due}${i.type}${i.amount - i.covered}`).join(',');
function migrateMsgRead(d){
  const read = d.msgRead;
  delete d.msgRead;
  if(!read || typeof read !== 'object' || !Object.keys(read).length || !Array.isArray(d.tenants)) return d;
  const keep = data; data = d;
  try{
    const at = new Date().toISOString(), marks = [];
    withCalcCache(() => d.tenants.forEach(t => {
      const keys = read[t.id] || []; if(!keys.length) return;
      const rem = remindersOf(t, accountOf(t));
      ['overdue','upcoming'].forEach(k => { if(rem[k] && keys.includes(reminderKeyV1(k, rem[k]))) rem[k].items.forEach(i => marks.push(i.chargeId)); });
    }));
    marks.forEach(id => { const c = (d.charges || []).find(x => x.id === id); if(c) c.remindedAt = at; });
  } finally { data = keep; }
  return d;
}
// 水電費明細：同一種、同一間房、同一天要收、期間接在一起的（每季／每半年結算時中間有抄表）併成一行
function utilGroups(items){
  const out = [];
  items.forEach(i => {
    const g = out[out.length - 1], p = g && g[g.length - 1];
    if(i.reading && p && p.reading && p.type === i.type && p.roomId === i.roomId && p.due === i.due && p.reading.date === i.reading.fromDate) g.push(i);
    else out.push([i]);
  });
  return out;
}
// 電費：07/30（1200 度）～12/27（1902 度）；中間換過表的寫「含換表」
function utilText(g){
  const a = g[0].reading, b = g[g.length - 1].reading, swap = g.some(x => x.reading.swapParts || x.reading.swapCut || x.reading.fromValue == null);
  const end = b.swapCut ? b.oldValue : b.value;
  return `${g[0].type}：${md(a.fromDate)}${!swap && a.fromValue != null ? `（${a.fromValue} 度）` : ''}～${md(b.date)}${!swap ? `（${end} 度）` : ''}${swap ? '（含換表）' : ''}`;
}
// 把樣板套上資料
function buildMessage(t, kind, r){
  const st = settingsOf(tenantPid(t));   // 房客那一棟的訊息範本、收款帳戶
  const detail = utilGroups(r.items).map(g => {
    const i = g[0], left = g.reduce((a, x) => a + x.amount - x.covered, 0), covered = g.reduce((a, x) => a + x.covered, 0);
    // 水電、房租後面就有期間，不另寫應收日
    const pre = `・${kind === 'overdue' && !i.reading && i.type !== '房租' ? md(i.due) + ' ' : ''}`, paid = covered > 0 ? `（已收 ${money(covered)}）` : '';
    if(i.reading) return `${pre}${utilText(g)}，合計 ${g.reduce((a, x) => a + x.reading.usage, 0)} 度 ${money(left)}${paid}`;
    const what = i.type !== '房租' ? `${i.type}${i.desc && i.desc !== i.type ? '（' + i.desc + '）' : ''}`
               : `${i.type} ${i.desc.split('（')[0].replace(/ /g,'').replace(/\d{4}-(\d{2})-(\d{2})/g,'$1/$2')}`;
    return `${pre}${what}：${money(left)}${paid}`;
  }).join('\n');
  const ba = receivingAccount(tenantPid(t)), acct = [ba.bankName, ba.accountNo].filter(Boolean).join(' ') + (ba.holder ? `（戶名：${ba.holder}）` : '');
  const detail2 = detail + (r.credit > 0 ? `\n・已收到的 ${money(r.credit)}（已扣除）` : '');
  const map = {
    '{姓名}': t.name, '{房號}': (r => isGarage(r) ? roomCode(r) : r ? roomCode(r) + ' 房' : '您的租約')(lastRoomOf(t)),
    '{應繳日}': r.due ? md(r.due) : md(r.items[0].due), '{明細}': detail2, '{金額}': money(r.total),
    '{逾期天數}': String(r.days ?? 0), '{收款帳號}': acct || '（請到「設定」填寫收款帳號）'
  };
  let text = kind === 'overdue' ? st.tplOverdue : st.tplUpcoming;
  Object.entries(map).forEach(([k,v]) => { text = text.split(k).join(v); });
  return text;
}
// 所有房客中有未讀提醒的人數（顯示在「帳款」分頁標籤）
function unreadCount(){
  return tenantsHere().filter(t => !t.archived && (t.roomId || staysOf(t.id).length || leasesOf(t.id).length)).filter(t => unreadOf(t, remindersOf(t, accountOf(t))).length).length;
}
