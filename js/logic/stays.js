/* =========================================================
   計算：入住紀錄（水電費依這個算）、房客狀態、入住規則
   ========================================================= */
const staysOf = tid => rowsWhere('stays', 'tenantId', tid)
  .sort((a,b) => (a.moveIn || '') < (b.moveIn || '') ? -1 : 1);
const openStayOf = tid => rowsWhere('stays', 'tenantId', tid).find(s => !s.moveOut && !s.needsCheck) || null;
// 移出房間／移至歷史時，把這位房客還開著的入住紀錄補上退租日
function closeStay(tid, date){
  const s = openStayOf(tid);
  if(s) s.moveOut = date;
  return s;
}
// 目前住在某房間的房客（沒有就回傳 null）
const tenantInRoom = no => data.tenants.find(t => !t.archived && t.roomId === no) || null;
// 房客的每一段入住（水電費依這個計算）
//   沒有入住紀錄、但目前有房間的（理論上不會發生）→ 用目前房間當成一段，跟舊算法一樣
function stayList(t){
  const list = staysOf(t.id);
  if(!list.length && t.roomId) return [{ id:'', tenantId:t.id, roomId:t.roomId, moveIn:'', moveOut:'' }];
  return list;
}
// 一段入住的計費期間：入住日（沒填用合約起租日）～ 實際退租日（還住著用合約到期日）
const stayBounds = (l, s) => ({ from: s.moveIn || (l && l.startDate) || '', to: s.moveOut || (l && l.endDate) || '' });
// 入住日檢查：不能早於自己上一段的退租日，也不能和這間房其他房客的入住期間重疊
//   合約規則：只能住進自己合約的房間；別人合約還沒結束的房間不能住（就算那人目前沒住在裡面）
function moveInBlock(no, id, d, exceptSid){
  const holder = roomHolder(no, id);
  if(holder){ const o = tenantOfLease(holder);
    return `${roomCode(no)} 還是「${o ? o.name : '其他房客'}」的合約（${holder.startDate} ～ ${holder.terminatedAt || holder.endDate || '未定'}），合約結束前不能讓其他人住進去`; }
  const last = staysOf(id).filter(s => s.moveOut && s.id !== exceptSid).pop();
  if(last && d < last.moveOut) return `入住日不能早於上一段的退租日 ${last.moveOut}`;
  const clash = (data.stays || []).find(s => s.roomId === no && s.tenantId !== id && !s.needsCheck && (!s.moveOut || s.moveOut > d) && (s.moveIn || '') <= d);
  if(clash){ const o = data.tenants.find(x => x.id === clash.tenantId);
    return `${roomCode(no)} 在 ${d} 還是「${o ? o.name : '其他房客'}」的入住期間（退租日 ${clash.moveOut || '未填'}），入住日要在他退租當天或之後`; }
  return '';
}
// 修改入住日：只限入住日還沒到的那段（已經入住的，度數已經從那天開始算，不能改）
const canEditMoveIn = s => s && !s.moveOut && !s.needsCheck && s.moveIn > today();
// ---------- 退租日：移出房客、移至歷史、補填舊資料的退租日共用 ----------
// 預設：解約日已經過了 → 用解約日；否則用今天（到期續住中也是今天，不用到期日）
function defaultMoveOut(t){ const l = leaseOfStay(openStayOf(t.id)) || L(t), now = today(), end = l.terminatedAt; return end && end < now ? end : now; }
// 房客狀態：
//   archived 歷史／living 住在房間／movedOut 合約都結束了、等結清／away 合約中但目前沒住在房間／notYet 合約中、還沒入住過／none 沒有合約
function tenantState(t){
  if(t.archived) return 'archived';
  if(t.roomId) return 'living';
  const open = openLeasesOf(t.id);
  if(!open.length) return leasesOf(t.id).length ? 'movedOut' : 'none';
  const going = open.filter(l => !leaseEnded(l));
  if(!going.length) return 'movedOut';
  return going.some(l => leaseStays(l).length) ? 'away' : 'notYet';
}
const lastStayOf = t => { const l = staysOf(t.id); return l[l.length - 1] || null; };
const lastRoomOf = t => t.roomId || (lastStayOf(t) || {}).roomId || t.lastRoomId || '';
// 某一天房客屬於哪間房（換房後，舊的收款、退款、違約金要算在當時的房間）：
//   那天住的房間 → 那天有效的合約的房間 → 那天之前最後開始的合約（還沒有就用第一份）→ 最後住的房間
function roomAt(t, date){
  if(!t) return '';
  const s = staysOf(t.id).find(x => x.roomId && !x.needsCheck && (x.moveIn || '') <= date && (!x.moveOut || x.moveOut >= date));
  if(s) return s.roomId;
  const ls = leasesOf(t.id).filter(l => l.roomId && l.startDate);
  const cur = ls.find(l => { const sp = leaseSpan(l); return sp && sp.from <= date && (!sp.to || sp.to >= date); });
  const prev = cur || ls.filter(l => l.startDate <= date).pop() || ls[0];
  return (prev && prev.roomId) || lastRoomOf(t);
}

