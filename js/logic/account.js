/* =========================================================
   計算：應收項目、收款沖銷（押金與一般分開）、結清檢查、修改影響試算
   ========================================================= */
// 修改前先試算：這次修改會不會改到「已經到期」的帳？會的話列出差異，回傳文字；不會回傳 ''
//   change() 直接改 t、合約、入住紀錄，試算完會原地還原（物件還是同一個，呼叫的地方拿著的參照不會失效）
// 試算：先套用 change()（直接改 t、合約、入住紀錄），執行 fn() 取得結果，再原地還原
//   物件還是同一個，呼叫的地方拿著的參照不會失效
function trialChange(t, change, fn){
  const keep = list => (list || []).map(o => [o, JSON.stringify(o)]);
  const snapT = JSON.stringify(t);
  // 會被試算改到的表：入住紀錄、租約、租約調價、續約／更正（第 2 階段起是獨立的表）
  const lists = ['stays', 'leases', 'leaseRateChanges', 'leaseEvents'].map(k => ({ k, arr: data[k], kept: keep(data[k]) }));
  change();
  try{ return fn(); }
  finally{
    Object.keys(t).forEach(k => delete t[k]); Object.assign(t, JSON.parse(snapT));
    lists.forEach(({ k, arr, kept }) => {
      if(!arr) return;
      data[k] = arr; arr.length = 0;
      kept.forEach(([o, j]) => { Object.keys(o).forEach(x => delete o[x]); Object.assign(o, JSON.parse(j)); arr.push(o); });
    });
  }
}
// 改日期後，改過自訂金額的那一期期間變了（例如解約日改了，最後一期從 11/01～11/15 變成 11/01～11/20）
//   回傳 [{ old: 原本那期, neu: 同一天起算的新一期 }]，讓畫面問要不要把自訂金額搬過去
function shiftedAdjust(t, l, change){
  const before = rentPeriods(l).filter(p => p.adjusted);
  if(!before.length) return [];
  const after = trialChange(t, change, () => rentPeriods(l));
  return before.filter(p => !after.some(q => q.key === p.key))
    .map(p => ({ old: p, neu: after.find(q => q.from === p.from && q.partial && !q.adjusted) })).filter(x => x.neu);
}
// 改合約前檢查：改完會不會和其他合約期間重疊（同一位房客、同一間房）。回傳 leaseOverlap 的結果或 null
const overlapAfter = (t, l, change) => trialChange(t, change, () => leaseOverlap(l));
function dueImpact(t, change){
  const now = today();
  const pick = a => a.items.filter(i => i.due <= now);
  const adjusted = () => leasesOf(t.id).flatMap(l => rentPeriods(l).filter(p => p.adjusted));   // 改成自訂金額的期別
  // 已收款的應收不會自動改：這次修改會新增哪幾筆「合約變更待確認」
  const keptKey = x => x.row.id + '|' + (x.want ? x.want.amount + '|' + x.want.dueDate : '-');
  const before = accountOf(t), b = pick(before), adjB = adjusted(), kB = new Set(pendingOf(t).map(keptKey));
  const [after, adjA, kA] = trialChange(t, change, () => [accountOf(t), adjusted(), pendingOf(t)]);
  const a = pick(after), newKept = kA.filter(x => !kB.has(keptKey(x)));
  const lost = adjB.filter(p => !adjA.some(q => q.key === p.key || (q.from === p.from && q.amount === p.amount)));   // 期間變了，自訂金額不再適用
  const key = i => [i.type, i.due, i.amount].join('|');
  if(JSON.stringify(b.map(key)) === JSON.stringify(a.map(key)) && !lost.length && !newKept.length) return '';
  const lines = [];
  lost.forEach(p => lines.push(`房租 ${p.from} ～ ${p.to} 原本的自訂金額 ${money(p.amount)} 會取消，改回按比例的建議金額（期間變了）`));
  // 房租：逐期比較
  const rb = {}, ra = {};
  b.filter(i => i.type === '房租').forEach(i => rb[i.due] = (rb[i.due] || 0) + i.amount);
  a.filter(i => i.type === '房租').forEach(i => ra[i.due] = (ra[i.due] || 0) + i.amount);
  [...new Set([...Object.keys(rb), ...Object.keys(ra)])].sort().forEach(d => {
    if(rb[d] === ra[d]) return;
    lines.push(`房租 ${d} 那期：${d in rb ? money(rb[d]) : '（沒有）'} → ${d in ra ? money(ra[d]) : '（取消）'}`);
  });
  // 其他項目：比較已到期合計
  ['押金','押金扣款','違約金','電費','水費'].forEach(tp => {
    const sb = b.filter(i => i.type === tp).reduce((x,i) => x + i.amount, 0), sa = a.filter(i => i.type === tp).reduce((x,i) => x + i.amount, 0);
    const db = b.filter(i => i.type === tp).map(i => i.due).join(), da = a.filter(i => i.type === tp).map(i => i.due).join();
    if(sb !== sa) lines.push(`${tp}（已到期合計）：${money(sb)} → ${money(sa)}`);
    else if(db !== da) lines.push(`${tp} 的應收日會改變`);
  });
  newKept.forEach(x => lines.push(`已收款、不會自動改：${pendingText(x)}（確定後列在帳款的「合約變更待確認」，由你決定要不要改）`));
  const bal = x => (x >= 0 ? '尚欠 ' : '預收 ') + money(Math.abs(x));
  lines.push(`目前帳款：${bal(before.balance)} → ${bal(after.balance)}`);
  return '・' + lines.join('\n・');
}

// 待確認的一筆：「房租 2026-12-01 ～ 2026-12-31 $7,500 → 合約算出 $8,000」
function pendingText(x){
  const r = x.row, what = `${KIND_TYPE[r.kind] || '其他'} ${r.periodFrom ? `${r.periodFrom} ～ ${r.periodTo}` : r.dueDate}`;
  if(!x.want) return `${what} ${money(r.amount)} → 合約已不含這筆`;
  return `${what} ${money(r.amount)} → 合約算出 ${money(x.want.amount)}${x.want.dueDate !== r.dueDate ? `（應收日 ${r.dueDate} → ${x.want.dueDate}）` : ''}`
    + (x.want.periodFrom && (x.want.periodFrom !== r.periodFrom || x.want.periodTo !== r.periodTo) ? `（期間改成 ${x.want.periodFrom} ～ ${x.want.periodTo}）` : '');
}
// 某位房客的全部應收項目（所有合約＋所有入住）
//   每一筆帶 leaseId：屬於哪一份合約
function chargesOf(t){ return cached('chg|' + t.id, () => chargesOf_(t)); }
function chargesOf_(t){
  const items = [], refunds = rowsWhere('refunds', 'tenantId', t.id), leases = leasesOf(t.id);
  // 收到的押金：沖到押金那筆的合計（還沒轉換的舊資料：照收款的「其中押金」算）
  const depPaid = data.ledgerV ? Object.fromEntries(leases.map(l => [l.id, depositPaidOf(l.id)])) : moneyFlows(t).depPaid;
  leases.forEach(l => {
    // 押金：起租日應收；退還押金後，這筆就結清（金額變 0，只留紀錄）
    //   還沒起租就解約（取消合約）：只算已經收到的押金（用「退押金」退還或扣款），沒收到的不列應收
    const depRefund = refunds.find(r => r.kind === 'deposit' && r.leaseId === l.id), cancelled = leaseCancelled(l);
    const dep = cancelled ? (depPaid[l.id] || 0) : Number(l.deposit) || 0;
    if(l.startDate && dep) items.push({ type:'押金', deposit:true, leaseId:l.id, due:l.startDate, origAmount:dep,
      refunded: depRefund ? depRefund.date : '', amount: depRefund ? 0 : dep,
      desc: (leases.length > 1 ? `【${roomCode(l.roomId) || '—'}】` : '') + (depRefund ? `押金 ${money(dep)}（${depRefund.date} ${Number(depRefund.transfer) ? `轉到 ${roomCode((leaseById(depRefund.transferTo) || {}).roomId) || '新'} 合約 ${money(depRefund.transfer)}` : '已退還'}／扣抵）` : cancelled ? '押金（取消合約，已收的部分）' : '押金') });
    // 退押金時的扣款（清潔費、損壞賠償…）列成一筆應收
    refunds.filter(r => r.kind === 'deposit' && r.leaseId === l.id && r.deduct > 0)
      .forEach(r => items.push({ type:'押金扣款', leaseId:l.id, refundId:r.id, due:r.date, desc:r.deductNote || '清潔、損壞等', amount:r.deduct }));
    // 解約的違約金
    if(l.terminatedAt && Number(l.terminateFee) > 0)
      items.push({ type:'違約金', leaseId:l.id, due:l.terminateFeeDate || l.terminatedAt, desc:l.terminateNote || '提前解約', amount:Number(l.terminateFee) });
    // 房租：只看合約
    rentPeriods(l).forEach(p => items.push({
      type:'房租', leaseId:l.id, due:p.from, period:p, amount:p.amount,
      desc:(leases.length > 1 ? `【${roomCode(l.roomId) || '—'}】` : '') + `${p.from} ～ ${p.to}（${PAY_CYCLE[p.cycle]||'月繳'}）`
        + (p.holdover ? (isHoldover(l) ? '　租約已到期，續住中' : '　租約到期後續住') : '')
        + (p.partial ? `　不足一期（${p.lenText}）・${p.adjusted ? `自訂金額（建議 ${money(p.suggested)}）` : `按比例（整期 ${money(p.full)}）`}` : '') }));
  });
  // 水電費：每一段入住，用「那間房的表」配上「那段日期」，單價用那段入住所屬合約的單價
  const stays = stayList(t), multiRoom = new Set(stays.map(s => s.roomId)).size > 1, seen = new Set();
  ['elec','water'].forEach(kind => {
    const name = kind === 'elec' ? '電費' : '水費';
    stays.forEach(s => {
      if(!s.roomId) return;
      const l = leaseOfStay(s) || currentLease(t);
      if(!l) return;
      meterRows(meterOf(kind, s.roomId)).forEach(r => {
        if(r.usage == null || r.usage < 0) return;                     // 沒有起算度數或度數異常，不計費
        if(!chargeableFor(l, r, s, kind)) return;                      // 不在這段入住的抄表範圍內（交接規則）
        const key = kind + '|' + s.roomId + '|' + r.id;                // 同一間房住兩段時，同一筆抄表只算一次
        if(seen.has(key)) return; seen.add(key);
        const rate = rateAt(l, kind, r.fromDate);                      // 用這期起算日的單價（調價落在期中，下一期才用新價）
        if(rate === '' || rate == null) return;
        items.push({ type:name, kind, leaseId:l.id, due:utilDueDate(l, r.date, r.fromDate), reading:r, rate, roomId:s.roomId,
          desc:`${multiRoom ? '【' + roomCode(s.roomId) + '】' : ''}${periodText(r)}　${r.usage} 度 × $${rate}`,
          amount: Math.round(r.usage * rate) });
      });
    });
  });
  return items.sort((a,b) => a.due < b.due ? -1 : a.due > b.due ? 1 : 0);
}

// （3a-4 起只給舊資料轉換用：還沒轉換的資料，照收款的「其中押金」算出押金和一般收款）
// 押金和房租、水電費分開沖銷：
//   押金池：每份合約各一個；收款裡註明的「其中押金」進那份合約的押金池（最多到押金金額，超過的算一般收款）
//   一般池：其他收款，依應收日先後沖房租、水電費、押金扣款、違約金（不分合約）
//   退押金那天：那份合約的押金池扣掉實際退還的錢，剩下的（扣款＋抵扣欠款）轉進一般池
//   回傳 { depHeld:{ 合約id: 押金池餘額 }, depPaid:{ 合約id: 收到的押金合計（不扣退還）},
//          depOfPay:{ 收款id: 實際算進押金的金額 }, depLeaseOfPay:{ 收款id: 算進哪份合約 },
//          depInto:{ 退款id: { to:新合約id, amount:轉進新合約押金的金額 } }, events:[{date, amount, src, id}] 一般池的進出（依日期）}
function moneyFlows(t){ return cached('flow|' + t.id, () => moneyFlows_(t)); }
function moneyFlows_(t){
  const leases = leasesOf(t.id), room = {}, held = {}, paid = {}, events = [], depOfPay = {}, depLeaseOfPay = {}, depInto = {};
  leases.forEach(l => { room[l.id] = (l.startDate && Number(l.deposit)) || 0; held[l.id] = 0; paid[l.id] = 0; });
  const depTarget = p => (p.leaseId && p.leaseId in room) ? p.leaseId : (leases.find(l => room[l.id] > 0) || {}).id;
  rowsWhere('payments', 'tenantId', t.id).sort((a,b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0).forEach(p => {
    const lid = Number(p.deposit) ? depTarget(p) : null;
    const dp = lid ? Math.max(0, Math.min(Number(p.deposit) || 0, p.amount, room[lid])) : 0;
    if(lid){ room[lid] -= dp; held[lid] += dp; paid[lid] += dp; depOfPay[p.id] = dp; depLeaseOfPay[p.id] = lid; }
    if(p.amount - dp) events.push({ date:p.date, amount:p.amount - dp, src:'pay', id:p.id });
  });
  rowsWhere('refunds', 'tenantId', t.id).sort((a,b) => a.date < b.date ? -1 : 1).forEach(r => {
    if(r.kind === 'deposit'){
      // 押金轉到新合約（換房沿用押金，不經過銀行）：r.transfer 金額進新合約的押金池（最多到新合約還沒收的押金，多的算一般收款）
      const lid = r.leaseId in held ? r.leaseId : (leases[0] || {}).id, tr = Number(r.transfer) || 0, to = r.transferTo in held ? r.transferTo : null;
      events.push({ date:r.date, amount: (held[lid] || 0) - (Number(r.payout) || 0) - tr, src:'deposit', id:r.id });
      if(lid) held[lid] = 0;
      if(tr){
        const into = to ? Math.max(0, Math.min(tr, room[to])) : 0;
        if(into){ room[to] -= into; held[to] += into; paid[to] += into; depInto[r.id] = { to, amount: into }; }
        if(tr - into) events.push({ date:r.date, amount: tr - into, src:'deposit', id:r.id });
      }
    }
    else events.push({ date:r.date, amount: -(Number(r.payout) || 0), src:'refund', id:r.id });
  });
  events.sort((a,b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
  return { depHeld: held, depPaid: paid, depOfPay, depLeaseOfPay, depInto, events };
}
// 帳務總覽：已到期應收、已收、尚欠、還沒到期的
function accountOf(t){ return cached('acc|' + t.id, () => accountOf_(t)); }
function accountOf_(t){
  const L = ledgerFor(t), items = L.items, now = today();
  const pays = rowsWhere('payments', 'tenantId', t.id).sort((a,b) => a.date < b.date ? 1 : -1);
  const dueItems = items.filter(i => i.due <= now), upcoming = items.filter(i => i.due > now);
  const refunds = rowsWhere('refunds', 'tenantId', t.id);
  const refunded = refunds.reduce((a,r)=>a+(Number(r.payout)||0),0);
  const dueTotal = dueItems.reduce((a,i)=>a+i.amount,0), paid = pays.reduce((a,p)=>a+p.amount,0) - refunded;   // 已收＝收款－退款
  // 每一筆已收多少（covered）＝沖帳合計（第 3 階段起讀應收和沖帳，見 ledgerFor）
  //   押金：已退還（或轉到新合約）的那筆不再算「收著」，covered＝0（金額也是 0）
  //   depHeld：每份合約目前收著的押金
  const depHeld = {};
  leasesOf(t.id).forEach(l => depHeld[l.id] = 0);
  items.forEach((i, k) => {
    const got = L.paid[L.charges[k].id] || 0;
    i.covered = Math.max(0, Math.min(i.amount, got));
    if(i.deposit && !i.refunded) depHeld[i.leaseId] = got;
  });
  return { items, dueItems, upcoming, pays, refunds, refunded, dueTotal, paid, balance: dueTotal - paid,
           nextDue: upcoming[0] || null, depHeld };
}

// 一份合約能不能「完成」：合約結束了、搬出了、交接有抄表、這份合約的帳都收齊、押金處理了
//   最後一份還沒完成的合約：房客整體多收的錢也要先退掉
function leaseSettle(l, acc){
  const t = tenantOfLease(l), a = acc || accountOf(t), reasons = [];
  if(!leaseEnded(l) && !leaseLastDayLiving(l)) reasons.push(l.terminatedAt ? `${l.terminatedAt} 才解約` : l.endDate ? `合約到 ${l.endDate} 才到期（要提前結束請用「解約」）` : '合約沒有到期日，請用「解約」');
  const os = leaseOpenStay(l);
  if(os) reasons.push(`還住在 ${roomCode(os.roomId)}，請先到 Room 移出房客並抄表`);
  if(leaseStays(l).some(s => s.needsCheck)) reasons.push('有一段入住的退租日未知，請到 Tenant 補填');
  const iss = leaseStays(l).flatMap(s => stayMeterIssues(t, s));
  if(iss.length) reasons.push('交接日沒有抄表，最後一期水電費還算不出來（' + iss.map(issueText).join('、') + '）');
  const mine = a.items.filter(i => i.leaseId === l.id && !i.deposit);
  const owe = mine.reduce((x,i) => x + i.amount - i.covered, 0);
  if(owe > 0){
    const notDue = mine.filter(i => i.due > today()).reduce((x,i) => x + i.amount - i.covered, 0);
    reasons.push(`尚欠 ${money(owe)}${notDue > 0 ? `（其中 ${money(notDue)} 還沒到期）` : ''}`);
  }
  const dep = a.items.find(i => i.deposit && i.leaseId === l.id);
  if(dep && !dep.refunded) reasons.push(`押金 ${money(dep.origAmount)} 還沒退還（或扣抵）`);
  let net = 0;
  if(openLeasesOf(t.id).filter(x => x.id !== l.id).length === 0){
    net = a.items.reduce((x,i) => x + i.amount, 0) - a.paid;
    if(net < 0) reasons.push(`多收 ${money(-net)}，要退還房客`);
  }
  return { ok: !reasons.length, reasons, owe, net };
}
// 一份合約自己的帳：房租、水電、違約金、押金扣款（不含押金）的應收、已收、尚欠；押金收了多少、退了沒
function leaseMoney(l, acc){
  const t = tenantOfLease(l), a = acc || accountOf(t), now = today();
  const mine = a.items.filter(i => i.leaseId === l.id && !i.deposit);
  const total = mine.reduce((x,i) => x + i.amount, 0), covered = mine.reduce((x,i) => x + i.covered, 0);
  const oweDue = mine.filter(i => i.due <= now).reduce((x,i) => x + i.amount - i.covered, 0);
  const dep = a.items.find(i => i.deposit && i.leaseId === l.id) || null;
  return { total, covered, owe: total - covered, oweDue, dep };
}
// 合約已結束、還沒完成的（帳款分頁「合約已結束、待完成」列這些；換房時舊合約也在這裡）
const endedLeases = () => (data.leases || []).filter(l => !l.completedAt && leaseEnded(l))
  .filter(l => { const t = tenantOfLease(l); return t && !t.archived; });
// 同一位房客在這份合約之後簽的合約（換房後的新合約）
const laterLeaseOf = l => leasesOf(l.tenantId).find(x => x.id !== l.id && (x.startDate || '') > (l.startDate || '')) || null;
// 完成這份合約後，房客會不會移到歷史：這是最後一份還沒完成的合約、也沒住在房間裡
const isLastOpenLease = l => { const t = tenantOfLease(l); return !!t && !t.roomId && openLeasesOf(t.id).every(x => x.id === l.id); };

// 房客整體能不能移到歷史：所有還沒完成的合約都能完成、也不住在房間裡。回傳 { ok, reasons:[...], net, acc }
function settleStatus(t){
  const a = accountOf(t), reasons = [];
  const net = a.items.reduce((x,i) => x + i.amount, 0) - a.paid;
  if(t.roomId) reasons.push(`還住在 ${roomCode(t.roomId)}，請先到 Room 移出房客並填退租日`);
  const open = openLeasesOf(t.id);
  open.forEach(l => leaseSettle(l, a).reasons.forEach(r => {
    const txt = (open.length > 1 ? `【${roomCode(l.roomId) || '—'} 合約】` : '') + r;
    if(!reasons.includes(txt) && !(t.roomId && r.startsWith('還住在'))) reasons.push(txt);
  }));
  if(!open.length && net < 0) reasons.push(`多收 ${money(-net)}，要退還房客`);
  return { ok: !reasons.length, reasons, net, acc: a };
}
// 已過起租日、還沒放進房間的房客
const overdueNotYet = () => data.tenants.filter(t => tenantState(t) === 'notYet' && L(t).startDate && L(t).startDate <= today());
