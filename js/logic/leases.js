/* =========================================================
   計算：租約（合約）
   ---------------------------------------------------------
   房租、押金、合約條件都看租約；房間的移入、移出只管水電
   lease = { id, tenantId, roomId（租的房號）, startDate, endDate,
             rent, payCycle, deposit, elecRate, waterRate, utilMode,
             rentAdjust:{ 期別key: 自訂金額 },   （調價、續約、更正：data.leaseRateChanges、data.leaseEvents）
             terminatedAt 解約日, terminateFee 違約金, terminateNote,
             completedAt 完成合約的日子 }
   入住紀錄 stay.leaseId、押金收款 payment.leaseId、退押金 refund.leaseId 記下屬於哪一份合約
   ========================================================= */
const byStart = (a, b) => (a.startDate || '') < (b.startDate || '') ? -1 : (a.startDate || '') > (b.startDate || '') ? 1 : 0;
const leasesOf = tid => rowsWhere('leases', 'tenantId', tid).sort(byStart);
const leaseById = id => (id != null && rowsWhere('leases', 'id', id)[0]) || null;
const openLeasesOf = tid => leasesOf(tid).filter(l => !l.completedAt);
// 目前的合約：還沒完成的裡面最新的一份；都完成了就是最後一份
const currentLease = t => { if(!t) return null; const all = leasesOf(t.id), open = all.filter(l => !l.completedAt); return open[open.length - 1] || all[all.length - 1] || null; };
const L = t => currentLease(t) || {};          // 畫面取合約欄位用（沒有合約時給空物件）
const leaseStays = l => rowsWhere('stays', 'leaseId', l.id);
const leaseOpenStay = l => leaseStays(l).find(s => !s.moveOut && !s.needsCheck) || null;
const leaseOfStay = s => (s && leaseById(s.leaseId)) || null;
const tenantOfLease = l => data.tenants.find(t => t.id === l.tenantId) || null;

// 續住：租期已滿、沒有解約、房客還住在這份合約的房間 → 房租照原月租繼續算
const isHoldover = l => !!(l && !l.terminatedAt && l.endDate && l.endDate < today() && leaseOpenStay(l));
// 這份合約最後一段入住的退租日（還沒搬出、或沒有入住紀錄 → ''）
const leaseLastOut = l => leaseStays(l).map(s => s.moveOut || '').sort().pop() || '';
// 房租算到哪天：
//   解約 → 解約日；續住中 → 不設終點（算到今天為止開始的期別，再多列下一期）
//   到期後續住、之後搬出 → 退租日（最後一期不足一期按比例）；其他 → 到期日
function leaseRentEnd(l){
  if(l.terminatedAt) return l.terminatedAt;
  if(isHoldover(l)) return '';
  const out = leaseLastOut(l);
  return l.endDate && out > l.endDate ? out : (l.endDate || '');
}
// 還沒起租就解約（取消合約）：不收房租；押金只算已經收到的部分（沒收到的不列應收）
const leaseCancelled = l => !!(l && l.terminatedAt && l.startDate && l.terminatedAt < l.startDate);
// 合約已經結束了嗎（可以結清、完成）：
//   解約 → 解約日（最後一天）已經過了；或今天就是解約日、而且已經搬出（當天就可以結清）
//   沒解約 → 到期日當天或之後、而且已經搬出（自然結束；還住著＝續住）
function leaseEnded(l){
  const now = today();
  if(l.terminatedAt) return l.terminatedAt < now || (l.terminatedAt === now && !leaseOpenStay(l));
  return !!(l.endDate && l.endDate <= now && !leaseOpenStay(l));
}
// 今天是合約最後一天（解約日或到期日）、房客還住著：合約還有效，搬出後才算結束
const leaseLastDayLiving = l => !!(l && (l.terminatedAt || l.endDate) === today() && leaseOpenStay(l));
// completed 已完成／ended 已結束待結清／terminating 已約定解約日／holdover 到期續住／active 合約中
function leaseState(l){
  if(l.completedAt) return 'completed';
  if(leaseEnded(l)) return 'ended';
  if(l.terminatedAt) return 'terminating';
  if(isHoldover(l)) return 'holdover';
  return 'active';
}
const canTerminate = l => !!(l && l.id && !l.terminatedAt && !l.completedAt);
// 這份合約已經入住過（有入住日在今天或之前的入住紀錄）→ 不能取消（解約日不能早於起租日）；回傳最早的入住日
const leaseMovedInSince = l => leaseStays(l).map(s => s.moveIn).filter(d => d && d <= today()).sort()[0] || '';
// 可以修改解約日：已解約、還沒完成
const canEditTerminate = l => !!(l && l.id && l.terminatedAt && !l.completedAt);
// 到期後的解約（解約日不能早於到期日）：續住中；或解約日本來就在到期日之後（續住後解約）；
//   或解約日＝到期日、到期後還住著（約定到期不續約，但多住了幾天）
const holdoverTerm = l => !!(l && l.endDate && (isHoldover(l) || (l.terminatedAt && (l.terminatedAt > l.endDate
  || (l.terminatedAt === l.endDate && l.endDate < today() && leaseOpenStay(l))))));

// 這間房目前被誰的合約占著（合約還沒結束、也還沒完成）；except = 不算這位房客
function roomHolder(no, exceptTid){
  return (data.leases || []).find(l => l.roomId === no && l.tenantId !== exceptTid && !l.completedAt && !leaseEnded(l)) || null;
}

// ---------- 續約、更正、簽新約的規則 ----------
// 鎖住起租日、到期日：這份合約的房客已經放進過房間（之後只能用續約、解約、更正改）
const leaseLocked = l => !!(l && l.id && leaseStays(l).length);
// 可以續約：合約還在（沒解約、沒完成）
// 可以續約：合約中、續住中（已經自然結束的合約不能續約，要回來住請簽新約）
const canRenew = l => !!(l && l.id && !l.terminatedAt && !l.completedAt && l.endDate && !leaseEnded(l));
// 可以簽新約：沒有合約，或目前的合約已經解約／結束／完成（換房、解約後再回來）
function canSignNew(t){
  const l = currentLease(t);
  return !t.archived && (!l || !!l.completedAt || !!l.terminatedAt || leaseEnded(l));
}
// ---------- 合約期間不能重疊 ----------
//   合約占用的期間：起租日 ～ 房租算到的那天（leaseRentEnd；'' = 沒有終點：續住中、沒有到期日）
//   還沒起租就取消的合約不占期間（回傳 null）
function leaseSpan(l){
  if(!l || !l.startDate || leaseCancelled(l)) return null;
  return { from: l.startDate, to: leaseRentEnd(l) };
}
// 找出和 l（可以是改過、還沒存的合約）期間重疊的其他合約：
//   規則 1 同一位房客的合約不能重疊（會同時收兩份房租）；規則 2 同一間房的合約不能重疊（不管是誰）
//   已完成的合約也算（它的房租還在帳上）。回傳 { lease, span, sameTenant } 或 null
//   roomOnly = true：只看同一間房的其他房客（簽約視窗的房間選單用）
function leaseOverlap(l, roomOnly){
  const a = leaseSpan(l); if(!a) return null;
  const end = s => s.to || '9999-12-31';
  for(const o of data.leases || []){
    if(o.id === l.id) continue;
    const sameTenant = o.tenantId === l.tenantId;
    if(roomOnly && sameTenant) continue;
    if(!sameTenant && !(l.roomId && o.roomId === l.roomId)) continue;
    const b = leaseSpan(o);
    if(b && a.from <= end(b) && b.from <= end(a)) return { lease: o, span: b, sameTenant };
  }
  return null;
}
// 重疊的說明文字：x = leaseOverlap 的結果，l = 正在檢查的合約；endWord：結束日叫什麼（到期日／解約日）
function overlapText(x, l, endWord = '到期日'){
  const o = x.lease, b = x.span, who = (tenantOfLease(o) || {}).name || '其他房客';
  const range = `${b.from} ～ ${b.to || '未定'}`;
  if(x.sameTenant){
    if(!b.to) return `自己的 ${roomCode(o.roomId)} 合約（${b.from} 起）${isHoldover(o) ? '續住中' : '沒有到期日'}，請先解約`;
    return l.startDate > b.from ? `起租日要在上一份合約結束（${b.to}）之後`
                                : `和自己的 ${roomCode(o.roomId) || '—'} 合約（${range}）期間重疊：${endWord}要在 ${b.from} 之前`;
  }
  if(!b.to) return `${roomCode(o.roomId)} 是「${who}」的合約（${b.from} 起，${isHoldover(o) ? '續住中、還沒約定搬出日' : '沒有到期日'}），請先幫他解約`;
  return l.startDate > b.from ? `${roomCode(o.roomId)} 是「${who}」的合約（到 ${b.to}），起租日要在他的合約結束之後`
                              : `${roomCode(o.roomId)} 從 ${b.from} 起是「${who}」的合約（${range}），期間不能重疊`;
}
// 新合約的檢查：日期、不能和其他合約重疊
function newLeaseBlock(t, rec){
  if(!rec.startDate) return '請填起租日';
  if(rec.endDate && rec.endDate <= rec.startDate) return '到期日要晚於起租日';
  const l = { id: '__new', tenantId: t.id, ...rec }, x = leaseOverlap(l);
  return x ? overlapText(x, l) : '';
}

// 押金能不能退：合約已解約或已結束（解約日、到期日已到；或還沒起租就取消），而且已經搬出這份合約的房間
//   回傳不能退的原因；可以退回傳 ''（要提早退：先把解約日設在搬走那天，再全額退押金）
function depositRefundBlock(l){
  if(!l) return '';
  if(!leaseEnded(l) && !leaseLastDayLiving(l)) return l.terminatedAt ? `${l.terminatedAt} 才解約，解約日到了才能退押金（要提早退：用「修改解約日」改成搬走那天）`
    : isHoldover(l) ? `租約已到期、續住中，請先解約、搬出點交後再退押金`
    : `合約${l.endDate ? '到 ' + l.endDate + ' ' : ''}還沒結束，要提前結束請先「解約」`;
  const s = leaseOpenStay(l);
  if(s) return `還住在 ${roomCode(s.roomId)}，搬出點交後才能退押金`;
  return '';
}
// 入住日的合約檢查：不能晚於合約最後一天（解約日，沒解約看到期日）。回傳原因或 ''
function moveInLeaseBlock(l, d){
  const last = l && (l.terminatedAt || l.endDate);
  return last && d > last ? `入住日不能晚於合約最後一天 ${last}${l.terminatedAt ? '（解約日）' : '（到期日）'}` : '';
}
// 入住日早於起租日：回傳要確認的文字（提早入住那幾天不收房租、水電從入住日算）；沒有提早回傳 ''
function earlyMoveInText(l, d){
  if(!l || !l.startDate || d >= l.startDate) return '';
  return `入住日 ${d} 比合約起租日 ${l.startDate} 早 ${daysBetween(d, l.startDate)} 天：\n\n・這幾天不收房租（房租照起租日計算）\n・水電從入住日的抄表開始算\n\n如果提早入住要收房租，請先把合約起租日改成入住日。確定提早入住嗎？`;
}

// ---------- 房間和合約的檢查（Room 分頁用）----------
// 解約日已過、房客還住在那份合約的房間 → 要移出並抄表（解約日當天還可以住）
function moveOutDue(){
  const now = today();
  return (data.stays || []).filter(s => !s.moveOut && !s.needsCheck).map(s => ({ s, l: leaseOfStay(s), t: data.tenants.find(x => x.id === s.tenantId) }))
    .filter(x => x.l && x.t && !x.t.archived && x.l.terminatedAt && x.l.terminatedAt < now)
    .map(x => ({ ...x, days: daysBetween(x.l.terminatedAt, now) }));
}
// 住的房間和合約的房號對不上（資料異常）
function roomMismatch(){
  return (data.stays || []).filter(s => !s.moveOut && !s.needsCheck).map(s => ({ s, l: leaseOfStay(s), t: data.tenants.find(x => x.id === s.tenantId) }))
    .filter(x => x.t && !x.t.archived && (!x.l || (x.l.roomId && x.l.roomId !== x.s.roomId)));
}
