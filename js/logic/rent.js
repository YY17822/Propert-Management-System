/* =========================================================
   計算：單價與房租生效日、房租期別、不足一期、續住、租約到期
   ========================================================= */
// 單價（可調整）：
//   l.elecRate / l.waterRate / l.rent = 起租時的單價、月租
//   調價：data.leaseRateChanges = [{ id, leaseId, kind:'elec'|'water'|'rent', from:'生效日', rate:新單價（房租＝新月租） }]
//   續約、更正：data.leaseEvents = [{ id, leaseId, kind:'renew'|'correct', date, … }]（第 2 階段起不再放在租約裡）
const leaseRateChanges = l => l && l.id ? rowsWhere('leaseRateChanges', 'leaseId', l.id) : [];
const leaseRenewals = l => l && l.id ? rowsWhere('leaseEvents', 'leaseId', l.id).filter(e => e.kind === 'renew') : [];
const leaseCorrections = l => l && l.id ? rowsWhere('leaseEvents', 'leaseId', l.id).filter(e => e.kind === 'correct') : [];
//   合約期間變更水電收費方式：data.leaseEvents kind:'util' { date:記錄日, from:生效日, prevUtilMode, utilMode, note }
const leaseUtilChanges = l => l && l.id ? rowsWhere('leaseEvents', 'leaseId', l.id).filter(e => e.kind === 'util').sort((a,b) => a.from < b.from ? -1 : 1) : [];
//   房租：每一期用「那期第一天」有效的月租；生效日在期中的話，從下一期開始適用
//   電費、水費：用每一期抄表期間「起算日」當天有效的單價
//   （調價日落在抄表期間中間 → 這一期還是舊價，下一次抄表的期間才用新價）
function rateAt(l, kind, date){
  if(!l) return '';
  let rate = kind === 'elec' ? l.elecRate : kind === 'water' ? l.waterRate : l.rent;
  leaseRateChanges(l).filter(c => c.kind === kind && c.from <= date)
    .sort((a,b) => a.from < b.from ? -1 : 1).forEach(c => { rate = c.rate; });
  return rate;
}
// 繳費週期、水電收費方式：續約時可以改，從續約起算日（原到期日隔天）生效；水電收費方式也可以在合約期間變更（指定生效日）
//   l.payCycle／l.utilMode 是最新的設定；每次改都留下改之前的值（續約紀錄的 prevPayCycle／prevUtilMode、變更紀錄的 prevUtilMode）
//   termEvents(l, key) → 變更點 [{ at:生效日, prev, next }]（依生效日）
//   termAt(l, 'payCycle'|'utilMode', 日期) → 那天有效的設定
function termEvents(l, key){
  const prevKey = key === 'payCycle' ? 'prevPayCycle' : 'prevUtilMode';
  const ev = leaseRenewals(l).filter(r => r[prevKey] !== undefined).map(r => ({ at: addDays(r.fromEnd, 1), prev: r[prevKey], next: r[key] }));
  if(key === 'utilMode') leaseUtilChanges(l).forEach(e => ev.push({ at: e.from, prev: e.prevUtilMode, next: e.utilMode, util: e }));
  return ev.sort((a,b) => a.at < b.at ? -1 : a.at > b.at ? 1 : 0);
}
function termAt(l, key, date){
  if(!l) return '';
  const ev = termEvents(l, key);
  if(!ev.length) return l[key];
  let v = ev[0].prev;
  ev.forEach((e, k) => { if(date >= e.at) v = k === ev.length - 1 ? l[key] : e.next; });
  return v;
}
// 畫面顯示：今天有效的設定；之後才生效的改變 → 加註「（某天起 新設定）」
function termText(l, key){
  const dict = key === 'payCycle' ? PAY_CYCLE : UTIL_MODE, now = today(), cur = termAt(l, key, now);
  const next = termEvents(l, key).find(e => e.at > now);
  return (dict[cur] || '—') + (next && next.next !== cur ? `（${next.at} 起${dict[next.next] || ''}）` : '');
}
const rateChangesOf = (l, kind) => leaseRateChanges(l).filter(c => c.kind === kind).sort((a,b) => a.from < b.from ? -1 : 1);

// 房租期別（一份合約）：每 1／3／12 個月一期，期初收款；算到 leaseRentEnd 為止
//   起算點：起租日；每次續約從原到期日隔天重新起算；到期後續住也從到期日隔天起算（續住一律按月、原月租）
//   （例：年繳 6/1～11/30、續約到明年 11/30 → 6/1～11/30 一期（不足一期）、12/1 起重新一年一期，新月租從 12/1 生效）
//   房租只看合約：房客有沒有住在房間裡（移入、移出）不影響房租
function rentPeriods(l){ return l && l.id ? cached('rent|' + l.id, () => rentPeriods_(l)) : rentPeriods_(l); }
function rentPeriods_(l){
  if(!l || !l.startDate || l.rent === '' || l.rent == null) return [];
  const out = [], end = leaseRentEnd(l), hold = isHoldover(l), now = today();
  const anchors = [...new Set([l.startDate, ...leaseRenewals(l).map(r => r.fromEnd ? addDays(r.fromEnd, 1) : ''), l.endDate ? addDays(l.endDate, 1) : '']
    .filter(d => d && d >= l.startDate))].sort();
  for(let k = 0; k < anchors.length; k++){
    const a = anchors[k], segEnd = anchors[k + 1] ? addDays(anchors[k + 1], -1) : '';   // 這一段的最後一天（'' = 到合約結束）
    const stop = segEnd && (!end || segEnd < end) ? segEnd : end;                       // 這一段算到哪天（'' = 沒有終點）
    // 這一段的繳費週期（續約可以改）；到期後還沒續約的那段（續住）一律按月收，續約後照續約條件追溯重算
    const cycle = l.endDate && a > l.endDate ? 'month' : (termAt(l, 'payCycle', a) || 'month'), n = CYCLE_MONTHS[cycle] || 1;
    if(end && a > end) break;
    for(let i = 0; i < 600; i++){
      const from = addMonths(a, i*n);
      if(stop && from > stop) break;
      if(hold && from > now && out.some(p => p.from > now)) break;   // 續住：產生到今天為止開始的期別，再多列下一期（還沒到期，讓「即將到期」提醒出現）
      const natEnd = addDays(addMonths(a, (i+1)*n), -1);             // 整期應該結束的日子
      const to = stop && natEnd > stop ? stop : natEnd;
      const r = rateAt(l, 'rent', from);                              // 這期第一天有效的月租（續約調整不會改到過去的期別）
      const full = (r === '' || r == null ? 0 : Number(r)) * n;
      // 不足一期（到期日、解約日、續約日落在期中）：建議金額＝整月 × 月租 ＋ 零頭天數按那個月的天數比例
      //   例：年繳只租 6 個月 → 6 × 月租；月繳 12/15～12/31 → 17/31 × 月租。可以在帳款明細改成實際要收的金額
      const partial = to < natEnd, monthly = full / n;
      let months = 0;
      while(months < n && addDays(addMonths(from, months + 1), -1) <= to) months++;
      const remFrom = addMonths(from, months), remDays = remFrom <= to ? daysBetween(remFrom, to) + 1 : 0;
      const remMonthDays = daysBetween(remFrom, addDays(addMonths(from, months + 1), -1)) + 1;
      const suggested = partial ? Math.round(monthly * months + monthly * remDays / remMonthDays) : full;
      const lenText = (months ? `${months} 個月` : '') + (remDays ? `${months ? '又 ' : ''}${remDays}/${remMonthDays} 天` : '');
      const key = from + '|' + to, ov = (l.rentAdjust || {})[key];
      const adjusted = partial && ov != null && ov !== '';
      out.push({ from, to, amount: adjusted ? Number(ov) : suggested, rent: Number(r) || 0, leaseId: l.id,
                 full, partial, suggested, lenText, key, adjusted, cycle, months: n, holdover: !!l.endDate && from > l.endDate });
      if(out.length > 1 && from > addMonths(today(), 24)) return out;   // 只算到兩年後，避免無限長
    }
  }
  return out;
}
// 起租日（或續約起算日）是 29～31 號：每期從每月那一天起算，沒有那一天的月份用月底
//   → 每期的起訖日看起來不規則（例：1/31～2/27、2/28～3/30），金額還是整期。回傳說明文字（不用說明回傳 ''）
function periodDayNote(l){
  if(!l || !l.startDate) return '';
  const days = [...new Set([l.startDate, ...leaseRenewals(l).map(r => r.fromEnd ? addDays(r.fromEnd, 1) : '')]
    .filter(Boolean).map(d => Number(d.slice(8))))].filter(d => d >= 29).sort();
  return days.map(d => `${d} 號起算：每期從每月 ${d} 號開始，沒有 ${d} 號的月份用月底，所以每期的起訖日看起來不規則（金額都是整期）`).join('；');
}
// 租約到期提醒：已到期還住著（續住中，請盡快續約）；或在 N 天內到期（N 在設定分頁）
function leaseAlert(l){
  if(!l || !l.endDate || l.terminatedAt || l.completedAt) return null;
  const now = today(), left = daysBetween(now, l.endDate), within = Number(settingsOf(leasePid(l)).leaseRemindDays) || 0;
  if(left < 0) return isHoldover(l) ? { level:'expired', text:`租約 ${l.endDate} 已到期 ${-left} 天，續住中，請盡快續約` } : null;
  if(left <= within) return { level:'soon', text: left === 0 ? `租約今天（${l.endDate}）到期` : `租約 ${l.endDate} 到期，剩 ${left} 天` };
  return null;
}
