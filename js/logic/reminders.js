/* =========================================================
   計算：繳費提醒、催繳訊息
   ========================================================= */
// 算出某位房客目前的提醒：{ upcoming:{items,total,due}, overdue:{items,total,days} }
function remindersOf(t, acc){
  const st = settingsOf(), now = today(), limit = addDays(now, Number(st.remindDaysBefore)||0);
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
    res.overdue = { items, days: daysBetween(items[0].due, now), total: items.reduce((a,i)=>a+i.amount-i.covered,0) };
  }
  return res;
}
const reminderKey = (kind, r) => kind + '|' + r.items.map(i => `${i.due}${i.type}${i.amount - i.covered}`).join(',');
function unreadOf(t, rem){
  const read = (data.msgRead || {})[t.id] || [];
  return ['overdue','upcoming'].filter(k => rem[k] && !read.includes(reminderKey(k, rem[k])));
}
function markRead(t, rem){
  data.msgRead = data.msgRead || {};
  data.msgRead[t.id] = ['overdue','upcoming'].filter(k => rem[k]).map(k => reminderKey(k, rem[k]));   // 只改資料，存檔由畫面那邊呼叫
}
// 把樣板套上資料
function buildMessage(t, kind, r){
  const st = settingsOf();
  const detail = r.items.map(i => {
    const left = i.amount - i.covered;
    const what = i.reading ? `${i.type} ${md(i.reading.fromDate)}～${md(i.reading.date)} ${i.reading.usage} 度`
               : i.type !== '房租' ? `${i.type}${i.desc && i.desc !== i.type ? '（' + i.desc + '）' : ''}`
               : `${i.type} ${i.desc.split('（')[0].replace(/ /g,'').replace(/\d{4}-(\d{2})-(\d{2})/g,'$1/$2')}`;
    return `・${kind === 'overdue' ? md(i.due) + ' ' : ''}${what}：${money(left)}${i.covered > 0 ? `（已收 ${money(i.covered)}）` : ''}`;
  }).join('\n');
  const ba = receivingAccount(), acct = [ba.bankName, ba.accountNo].filter(Boolean).join(' ') + (ba.holder ? `（戶名：${ba.holder}）` : '');
  const map = {
    '{姓名}': t.name, '{房號}': (r => r === '車庫' ? '車庫' : r ? r + ' 房' : '您的租約')(lastRoomOf(t)),
    '{應繳日}': r.due ? md(r.due) : md(r.items[0].due), '{明細}': detail, '{金額}': money(r.total),
    '{逾期天數}': String(r.days ?? 0), '{收款帳號}': acct || '（請到「設定」填寫收款帳號）'
  };
  let text = kind === 'overdue' ? st.tplOverdue : st.tplUpcoming;
  Object.entries(map).forEach(([k,v]) => { text = text.split(k).join(v); });
  return text;
}
// 所有房客中有未讀提醒的人數（顯示在「帳款」分頁標籤）
function unreadCount(){
  return data.tenants.filter(t => !t.archived && (t.roomId || staysOf(t.id).length || leasesOf(t.id).length)).filter(t => unreadOf(t, remindersOf(t, accountOf(t))).length).length;
}
