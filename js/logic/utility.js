/* =========================================================
   計算：電表／水表、交接抄表規則、水電計費
   ========================================================= */
/* ---------------------------------------------------------
   交接規則：入住日、退租日當天一定要抄表
     - 房客只收「入住那天的抄表 → 退租那天的抄表」之間的期間，不多收也不少收
     - 交接日前後一天的抄表也算（舊約 11/30 到期、新約 12/01 起，抄一次就好）；兩天都有抄時，以剛好當天的為準
     - 交接那天沒抄表：跨過交接日的那一期兩邊都不收，並一直顯示警告，直到補上抄表
   --------------------------------------------------------- */
// 這個表有抄表（含初始度數）的日期
function meterDates(kind, room){
  const m = meterOf(kind, room), ds = m.readings.map(r => r.date);
  if(m.initial !== '' && m.initial != null && m.initialDate) ds.push(m.initialDate);
  return ds;
}
// 交接日當天（或前／後一天）的抄表日；沒有就回傳 ''
//   dir = -1：入住（可用前一天的抄表）；dir = +1：退租（可用後一天的抄表）
function handoverDate(kind, room, date, dir){
  if(!date || !room) return '';
  const ds = meterDates(kind, room);
  if(ds.includes(date)) return date;
  const alt = addDays(date, dir);
  return ds.includes(alt) ? alt : '';
}
// 房客有沒有這項費用（沒設定單價就不收，也就不用檢查抄表）
// 這份合約有沒有這項費用（沒設定單價就不收，也就不用檢查抄表）
const billsKind = (l, kind) => { if(!l) return false; const base = kind === 'elec' ? l.elecRate : l.waterRate;
  return (base !== '' && base != null) || leaseRateChanges(l).some(c => c.kind === kind); };
// 這一段抄表期間能不能向房客收費（s = 這段入住紀錄）
function chargeableFor(l, r, s, kind){
  const b = stayBounds(l, s);
  if(!r.fromDate) return false;                                  // 沒有起算日，無法判斷
  if(b.from){                                                    // 起算日要在「入住那天的抄表」當天或之後
    const st = handoverDate(kind, s.roomId, b.from, -1) || b.from;
    if(r.fromDate < st) return false;
  }
  if(s.moveOut){                                                 // 抄表日要在「退租那天的抄表」當天或之前
    const en = handoverDate(kind, s.roomId, s.moveOut, +1) || s.moveOut;
    if(r.date > en) return false;
  }
  else if(s.needsCheck && b.to && r.fromDate > b.to) return false; // 舊資料退租日未知：先用到期日（還住著的照常收，不停在到期日）
  return true;
}
// 表有初始度數卻沒填初始日期 → 第一期不知道從哪天開始，無法計費
const meterNoInitDate = (kind, room) => { const m = meterOf(kind, room); return m.initial !== '' && m.initial != null && !m.initialDate; };
// 一段入住缺哪些交接抄表：[{ kind, which:'入住'|'退租'|'初始日期', date }]
function stayMeterIssues(t, s){
  const out = [];
  if(!s || !s.roomId || s.needsCheck) return out;
  const now = today();   // 交接日還沒到，不用警告
  ['elec','water'].forEach(kind => {
    if(!billsKind(leaseOfStay(s) || currentLease(t), kind)) return;
    if(s.moveIn && s.moveIn <= now && !handoverDate(kind, s.roomId, s.moveIn, -1))
      out.push(meterNoInitDate(kind, s.roomId) ? { kind, which:'初始日期', date:s.moveIn, room:s.roomId }
                                               : { kind, which:'入住', date:s.moveIn, room:s.roomId });
    if(s.moveOut && s.moveOut <= now && !handoverDate(kind, s.roomId, s.moveOut, +1)) out.push({ kind, which:'退租', date:s.moveOut, room:s.roomId });
  });
  return out;
}
const issueText = i => `${i.kind === 'elec' ? '⚡ 電表' : '💧 水表'} ${roomCode(i.room)}：` + (i.which === '初始日期'
  ? `有初始度數但沒填「初始日期」，第一期不知道從哪天算起，無法計費（請到${i.kind === 'elec' ? '電表' : '水表'}分頁補初始日期）`
  : `${i.which}日 ${i.date} 沒有抄表`);
const tenantMeterIssues = t => stayList(t).flatMap(s => stayMeterIssues(t, s));
// 兩種表的設定：清單、資料存放位置、圖示、用量名稱
const METER_KINDS = {
  elec:  { title:'電表', page:'電表', store:'meters',      get list(){ return [...roomList(), publicMeterKey('elec')]; }, icon:'⚡', usageName:'用電',
           label: id => isGarage(id) ? '🚗 ' + roomCode(id) : isPublicMeter(id) ? '💡 公共用電' : '⚡ ' + roomCode(id) },   // id＝房間編號（公共用電、公共用水不是房間）
  water: { title:'水表', page:'水表', store:'waterMeters', get list(){ return [...roomList(), publicMeterKey('water')]; }, icon:'💧', usageName:'用水',
           label: id => isGarage(id) ? '🚗 ' + roomCode(id) : isPublicMeter(id) ? '🚰 公共用水' : '💧 ' + roomCode(id) }
};
// 改表的初始度數或初始日期前，試算會改到哪些房客的水電費（含已歸檔的）
//   change() 直接改表，試算完會還原；回傳 { lines:[...], archived:有沒有歸檔房客 }
function meterChangeImpact(kind, room, change){
  const m = meterOf(kind, room), snap = JSON.stringify(m);
  const who = data.tenants.filter(t => stayList(t).some(s => s.roomId === room));
  const sum = t => chargesOf(t).filter(i => i.kind === kind && i.roomId === room)
    .map(i => `${i.reading.fromDate || '?'}～${i.reading.date}|${i.amount}`);
  const before = who.map(sum);
  change();
  const after = who.map(sum);
  Object.keys(m).forEach(k => delete m[k]); Object.assign(m, JSON.parse(snap));
  const lines = []; let archived = false;
  who.forEach((t, k) => {
    if(JSON.stringify(before[k]) === JSON.stringify(after[k])) return;
    const tot = arr => arr.reduce((a,x) => a + Number(x.split('|')[1]), 0);
    // 已結清：房客已歸檔，或這間房那段入住所屬的合約已經完成（換房後的舊合約）
    const done = t.archived || leasesOf(t.id).some(l => l.completedAt && leaseStays(l).some(s => s.roomId === room));
    if(done) archived = true;
    const nm = kind === 'elec' ? '電費' : '水費', b = tot(before[k]), a = tot(after[k]);
    const per = arr => arr.map(x => x.split('|')[0]).join();   // 計費期間（不含金額）
    lines.push(`${t.name}${t.archived ? '（已歸檔）' : done ? '（合約已完成）' : ''}：` + (b !== a ? `${nm}合計 ${money(b)} → ${money(a)}`
      : per(before[k]) === per(after[k]) ? `${nm}合計不變（${money(b)}），但各期的金額會改變` : `${nm}合計不變，但計費期間的日期會改變`));
  });
  return { lines, archived };
}
function meterOf(kind, id){
  const store = METER_KINDS[kind].store;
  data[store] = data[store] || {};
  if(!data[store][id]) data[store][id] = { initial:'', readings:[] };
  return data[store][id];
}   // 欄位 id 用編號，避免中文

// 抄表日期的檢查（新增、編輯共用）：不能重複、要晚於初始日期。回傳原因或 ''
function readingDateBlock(m, date, exceptId){
  if(!date) return '請選擇抄表日期';
  if(m.readings.some(r => r.date === date && r.id !== exceptId)) return '這一天已經有抄表紀錄了';
  if(m.initialDate && date <= m.initialDate) return `抄表日期要晚於初始日期 ${m.initialDate}`;
  return '';
}
// 度數合不合理（新增、編輯共用）：不能比前一筆（第一筆比初始度數）小、不能比後一筆大。回傳說明或 ''
function readingValueWarn(m, date, value, exceptId){
  const others = m.readings.filter(r => r.id !== exceptId).sort((a,b) => a.date < b.date ? -1 : 1);
  const prev = others.filter(r => r.date < date).pop(), next = others.find(r => r.date > date);
  const pv = prev ? prev.value : (m.initial !== '' && m.initial != null ? Number(m.initial) : null);   // 前一筆是換表 → 跟新表起始度數比
  const nv = next ? (next.swap ? Number(next.oldValue) : next.value) : null;                       // 後一筆是換表 → 跟舊表最後度數比
  const out = [];
  if(pv != null && value < pv) out.push(`比前一筆（${prev ? prev.date + (prev.swap ? ' 換表後新表起始' : '') : '初始度數'} ${pv} 度）小`);
  if(nv != null && value > nv) out.push(`比後一筆（${next.date}${next.swap ? ' 換表前舊表最後' : ''} ${nv} 度）大`);
  return out.join('、');
}
// 哪些抄表期間有向房客收費：{ set: 'kind|房號|抄表id', rooms: 'kind|房號'（這個表有收過費）}
//   房間的表有收過費、但某一期沒有向任何房客收 → 空房、交接空檔，房東自己負擔（畫面標出來）
//   pending：每季／每半年還沒結算的期間（等下一次結算抄表一起收）
function billedReadings(){
  const set = new Set(), rooms = new Set(), pending = new Set();
  data.tenants.forEach(t => chargesOf(t).forEach(i => { if(i.reading){ set.add(i.kind + '|' + i.roomId + '|' + i.reading.id); rooms.add(i.kind + '|' + i.roomId); } }));
  data.tenants.forEach(t => utilPeriodsOf(t).forEach(p => { if(!p.due){ pending.add(p.kind + '|' + p.s.roomId + '|' + p.r.id); rooms.add(p.kind + '|' + p.s.roomId); } }));
  return { set, rooms, pending };
}
// 依日期排序後，算出每一筆和「上一筆」的差＝用量（第一筆和初始度數比）
//   每一筆會帶：usage 用量、fromDate 起算日（上一筆日期，第一筆用初始日期）、days 天數
function meterRows(m){ return cached(m, () => meterRows_(m)); }
//   換表（r.swap）：{ date, oldValue 舊表最後度數, value 新表起始度數, note }
//     不切一期：舊表最後一段的用量（oldValue − 上一筆）併到下一次抄表一起算，那一筆帶 swapParts:[舊表, 新表] 用量
//     例外：換表日剛好是房客交接日（入住、退租，含前後一天）→ 換表當天切一期，讓前後兩位房客各付各的
function meterRows_(m){
  const sorted = [...m.readings].sort((a,b)=> a.date<b.date ? -1 : a.date>b.date ? 1 : 0);
  const cuts = swapCutDates(m);
  let prev = m.initial === '' ? null : Number(m.initial);
  let prevDate = m.initialDate || '', carry = 0, swapped = false;
  return sorted.map(r => {
    if(r.swap){
      if(prev == null){ prev = r.value; prevDate = r.date; return {...r, usage:null, fromDate:'', days:null}; }   // 還沒有起算度數：換表當成起算
      const oldUse = Number(r.oldValue) - prev;
      if(cuts.has(r.date)){                                     // 交接日：切一期（舊表用量算到換表這天）
        const fromDate = prevDate, row = {...r, usage: oldUse + carry, fromDate, days: fromDate ? daysBetween(fromDate, r.date) : null, swapCut: true, fromValue: swapped ? null : prev};
        if(swapped) row.swapParts = [carry, oldUse];
        prev = r.value; prevDate = r.date; carry = 0; swapped = false;
        return row;
      }
      carry += oldUse; swapped = true; prev = r.value;          // 不切：舊表用量先記著，起算日不變
      return {...r, usage:null, fromDate:'', days:null, swapOld: oldUse};
    }
    const base = prev==null ? null : r.value - prev;
    const usage = base==null ? null : base + carry;
    const fromDate = prev==null ? '' : prevDate;
    const days = fromDate ? daysBetween(fromDate, r.date) : null;
    const row = {...r, usage, fromDate, days, fromValue: prev == null || swapped ? null : prev};   // fromValue：起算的度數（中間換過表就不寫）
    if(swapped && base != null) row.swapParts = [carry, base];
    prev = r.value; prevDate = r.date; carry = 0; swapped = false;
    return row;
  });
}
// 這個表是哪個房間的：{ kind, room }
function meterLoc(m){
  for(const [kind, K] of Object.entries(METER_KINDS)) for(const [room, x] of Object.entries(data[K.store] || {})) if(x === m) return { kind, room };
  return null;
}
// 換表日剛好是交接日（有人那天入住、退租，或前後一天）→ 要切一期的換表日期
function swapCutDates(m){
  const sw = m.readings.filter(r => r.swap);
  if(!sw.length) return new Set();
  const loc = meterLoc(m);
  if(!loc) return new Set();
  const stays = (data.stays || []).filter(s => s.roomId === loc.room && !s.needsCheck);
  return new Set(sw.map(r => r.date).filter(d => stays.some(s => s.moveIn === d || s.moveIn === addDays(d, 1) || s.moveOut === d || s.moveOut === addDays(d, -1))));
}      // 2026-11-05 → 11/05
// 期間文字：11/05～12/02（27 天）；沒有起算日就寫「起算日未設定」
const periodText = r => (r.fromDate ? `${md(r.fromDate)}～${md(r.date)}（${r.days} 天）` : `?～${md(r.date)}（起算日未設定）`)
  + (r.swapParts ? `，含換表：舊表 ${r.swapParts[0]} 度＋新表 ${r.swapParts[1]} 度` : '');
// 水電費什麼時候收（不用結算的方式）：跟房租一起收 → 抄表後的下一期房租；舊的每月收款（MONTHLY_SETTLE_FROM 以前的抄表）→ 抄表後的下一個 5 號
//   收費方式用這期抄表「起算日」有效的設定（跟單價一樣；續約可以改，續約前用的度數照舊方式收）
function utilDueDate(l, readingDate, fromDate){
  if(l && termAt(l, 'utilMode', fromDate || readingDate) === 'withRent'){
    const next = rentPeriods(l).find(p => p.from >= readingDate);
    if(next) return next.from;
  }
  const [y,m,d] = readingDate.split('-').map(Number);
  return d <= 5 ? `${y}-${String(m).padStart(2,'0')}-05` : addMonths(`${y}-${String(m).padStart(2,'0')}-05`, 1);
}

/* ---------------------------------------------------------
   每月、每季、每半年結算（水電收費方式 monthly／quarter／half）
     不訂幾號：結算月（每月：每個月；季：3、6、9、12 月；半年：6、12 月）抄的第一筆，預設就是「結算」
     每月收款：MONTHLY_SETTLE_FROM 以前的抄表照舊（下一個 5 號收、每筆都收），算成 'monthly5'
     可以手動取消（r.settle = false）或補勾（r.settle = true）；沒設定＝照預設
     中間有空去抄的表照樣算用量、照各段起算日的單價計價，但不另外收：累積到下一次結算抄表一起收（應收日＝結算那天）
     退租那天的抄表一律結算；續約改回每月／跟房租 → 改回後的第一筆抄表把之前還沒結算的一起收
     還沒結算的期間先不產生應收（抄表頁標「待結算」）
     第一次結算：入住後遇到的第一個結算月（例：4 月入住、每季 → 6 月收 4～6 月）
   --------------------------------------------------------- */
const isPeriodicMode = mode => !!SETTLE_MONTHS[mode];
const utilModeAt = (l, r) => {                                                           // 跟單價一樣看這期起算日
  const m = termAt(l, 'utilMode', r.fromDate || r.date) || 'monthly';
  return m === 'monthly' && r.date < MONTHLY_SETTLE_FROM ? 'monthly5' : m;
};
const notSwapOnly = x => !(x.swap && !x.swapCut);                                        // 換表不切期的那筆不算一次抄表
// 預設是不是結算：結算月的第一筆抄表（rows＝meterRows 的結果）
function settleAuto(rows, r, mode){
  if(!isPeriodicMode(mode) || !notSwapOnly(r)) return false;
  const ym = r.date.slice(0, 7);
  if(!SETTLE_MONTHS[mode].includes(Number(ym.slice(5)))) return false;
  const first = rows.find(x => x.date.slice(0, 7) === ym && notSwapOnly(x));
  return !!first && first.id === r.id;
}
// 實際是不是結算（手動設定優先）
function isSettleRow(rows, r, mode){
  if(!notSwapOnly(r)) return false;
  if(r.settle === true || r.settle === false) return r.settle;
  return settleAuto(rows, r, mode);
}
// 一段入住的退租抄表日（沒有退租或還沒抄 → ''）
const stayEndReading = (kind, s) => s.moveOut ? (handoverDate(kind, s.roomId, s.moveOut, +1) || s.moveOut) : '';
// 一筆抄表期間的水電應收日；每季／每半年還沒結算 → ''（先不收）
function utilDueOf(l, s, kind, rows, r){
  if(!isPeriodicMode(utilModeAt(l, r))) return utilDueDate(l, r.date, r.fromDate);
  const en = stayEndReading(kind, s);
  for(const x of rows){
    if(x.date < r.date || !notSwapOnly(x)) continue;
    if(en && x.date > en) break;
    if(en && x.date === en) return x.date;                                         // 退租：一律結算
    const mx = utilModeAt(l, x);
    if(!isPeriodicMode(mx)) return utilDueDate(l, x.date, x.fromDate);             // 續約改回每月／跟房租：跟著那一筆一起收
    if(isSettleRow(rows, x, mx)) return x.date;
  }
  return '';
}
// 一位房客每一段可以收水電費的抄表期間：[{ kind, s, l, r, rate, due }]（due＝''：還沒結算）
//   每一段入住，用「那間房的表」配上「那段日期」，單價用那段入住所屬合約、這期起算日的單價
function utilPeriodsOf(t){ return cached('utilp|' + t.id, () => utilPeriodsOf_(t)); }
function utilPeriodsOf_(t){
  const out = [], stays = stayList(t), seen = new Set();
  ['elec','water'].forEach(kind => {
    stays.forEach(s => {
      if(!s.roomId) return;
      const l = leaseOfStay(s) || currentLease(t);
      if(!l) return;
      const rows = meterRows(meterOf(kind, s.roomId));
      rows.forEach(r => {
        if(r.usage == null || r.usage < 0) return;                     // 沒有起算度數或度數異常，不計費
        if(!chargeableFor(l, r, s, kind)) return;                      // 不在這段入住的抄表範圍內（交接規則）
        const key = kind + '|' + s.roomId + '|' + r.id;                // 同一間房住兩段時，同一筆抄表只算一次
        if(seen.has(key)) return; seen.add(key);
        const rate = rateAt(l, kind, r.fromDate);                      // 用這期起算日的單價（調價落在期中，下一期才用新價）
        if(rate === '' || rate == null) return;
        out.push({ kind, s, l, r, rate, due: utilDueOf(l, s, kind, rows, r) });
      });
    });
  });
  return out;
}
// 抄表頁：這筆抄表要不要顯示「結算」（這間房當時的房客是每月／每季／每半年結算才有）
//   回傳 null（不適用）或 { mode, out:退租那筆, auto:預設, eff:實際 }
function settleInfo(kind, room, r){
  if(!notSwapOnly(r)) return null;
  const s = (data.stays || []).filter(s => s.roomId === room && !s.needsCheck && s.moveIn && s.moveIn < r.date && (!s.moveOut || addDays(s.moveOut, 1) >= r.date))
    .sort((a, b) => a.moveIn < b.moveIn ? 1 : -1)[0];                // 這筆抄表結束的那一段（入住當天的抄表算前一位）
  const l = s && leaseOfStay(s);
  if(!l || !billsKind(l, kind)) return null;
  const mode = utilModeAt(l, r);
  if(!isPeriodicMode(mode)) return null;
  const rows = meterRows(meterOf(kind, room)), out = stayEndReading(kind, s) === r.date;
  return { mode, out, auto: settleAuto(rows, r, mode), eff: out || isSettleRow(rows, r, mode) };
}
// 最近一個結算月的第一天（含這個月）：例 2026-12-15、每季 → 2026-12-01；2027-01-10 → 2026-12-01
function lastSettleMonth(mode, date){
  let y = Number(date.slice(0, 4)), m = Number(date.slice(5, 7));
  const ms = SETTLE_MONTHS[mode], hit = ms.filter(x => x <= m).pop();
  if(hit) m = hit; else { y -= 1; m = ms[ms.length - 1]; }
  return `${y}-${String(m).padStart(2, '0')}-01`;
}
// 結算月到了還沒抄結算的表：[{ kind, room, month:'2026-12', late:已經過了那個月, tenant }]
//   只看目前住著、入住在那個結算月之前的房客（那個月才入住的，下一個結算月才開始）
function settleDueIssues(){
  const now = today(), out = [], rooms = new Set(roomList());
  (data.stays || []).forEach(s => {
    if(s.needsCheck || !s.roomId || !rooms.has(s.roomId) || !s.moveIn || s.moveIn > now || (s.moveOut && s.moveOut <= now)) return;
    const t = (data.tenants || []).find(x => x.id === s.tenantId), l = leaseOfStay(s);
    if(!t || t.archived || !l) return;
    const mode = termAt(l, 'utilMode', now);
    if(!isPeriodicMode(mode)) return;
    const start = lastSettleMonth(mode, now);
    if(s.moveIn >= start) return;
    ['elec','water'].forEach(kind => {
      if(!billsKind(l, kind)) return;
      const rows = meterRows(meterOf(kind, s.roomId));
      if(rows.some(x => x.date >= start && notSwapOnly(x) && (m => !isPeriodicMode(m) || isSettleRow(rows, x, m))(utilModeAt(l, x)))) return;   // 舊規則的抄表每筆都算結算
      out.push({ kind, room: s.roomId, month: start.slice(0, 7), late: now.slice(0, 7) > start.slice(0, 7), tenant: t });
    });
  });
  return out;
}
const settleIssueText = i => `${i.kind === 'elec' ? '⚡ 電表' : '💧 水表'} ${roomCode(i.room)}（${i.tenant.name}）：${Number(i.month.slice(5))} 月`
  + (i.late ? '的結算還沒抄表（補抄一筆，或在之後的抄表按「改成結算」）' : '要結算，還沒抄表');

/* ---------------------------------------------------------
   合約期間變更水電收費方式（data.leaseEvents kind:'util'）
     從生效日起算的抄表期間用新方式；起算日在生效日之前的照舊
     已收款（含部分收款）的水電費不能被改到 → 擋下來，告訴使用者最早可以設哪天
     還沒收款的可以改：先列出每一筆會怎麼變（應收日、先拿掉等結算、新開出），已提醒過房客的標出來
   --------------------------------------------------------- */
// 試算變更的影響：{ lines:[會變的帳], blocked:[已收款、會被改到的帳] }
//   比的是「變更前、變更後算出來的」（不是存著的那筆）：已收款、本來就在「合約變更待確認」的帳，這次沒改到就不算
function utilChangeImpact(t, l, change){
  const L = ledgerFor(t), before = new Map();
  L.charges.forEach(row => { if((row.kind === 'elec' || row.kind === 'water') && row.leaseId === l.id && row.genKey) before.set(row.genKey, row); });
  const mine = list => new Map(list.filter(c => (c.kind === 'elec' || c.kind === 'water') && c.leaseId === l.id).map(c => [c.key, c]));
  const was = mine(generateCharges(t)), wants = mine(trialChange(t, change, () => generateCharges(t)));
  const what = c => `${KIND_TYPE[c.kind]} ${c.periodFrom || '?'}～${c.periodTo || '?'} ${money(c.amount)}`;
  const lines = [], blocked = [];
  before.forEach((row, key) => {
    const w = wants.get(key), v = was.get(key), paid = L.paid[row.id] || 0;
    if(v && w && v.dueDate === w.dueDate && v.amount === w.amount) return;                  // 這次沒改到
    if(!v && !w) return;
    let line;
    if(!w) line = `${what(row)}：先拿掉，等下一次結算抄表一起收`;
    else if(w.dueDate !== row.dueDate || w.amount !== row.amount)
      line = `${what(row)}：${w.dueDate !== row.dueDate ? `應收日 ${row.dueDate} → ${w.dueDate}` : ''}${w.amount !== row.amount ? `${w.dueDate !== row.dueDate ? '，' : ''}金額 → ${money(w.amount)}` : ''}`;
    else return;
    if(paid > 0){ blocked.push(`${what(row)}（已收 ${money(paid)}）`); return; }
    lines.push(line + (row.remindedAt ? `（⚠ ${localDay(row.remindedAt)} 已經提醒過房客，改了要跟房客說明）` : ''));
  });
  wants.forEach((w, key) => { if(!before.has(key) && !was.has(key)) lines.push(`${what(w)}：新開出，應收日 ${w.dueDate}`); });
  return { lines, blocked };
}
// 生效日最早可以設哪天：這份合約已收款的水電費，最晚那一期起算日的隔天（沒有 → 起租日隔天）
function utilChangeMinFrom(t, l){
  const L = ledgerFor(t);
  const last = L.charges.filter(r => (r.kind === 'elec' || r.kind === 'water') && r.leaseId === l.id && (L.paid[r.id] || 0) > 0 && r.periodFrom)
    .map(r => r.periodFrom).sort().pop();
  return addDays(last || l.startDate, 1);
}
