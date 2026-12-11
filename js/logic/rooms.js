/* =========================================================
   房間、物件、收款帳戶（第 2 階段起：從資料表讀，不再寫死在程式裡）
     data.properties  物件（目前只有一棟；第 4 階段加上「目前物件」切換）
     data.rooms       房間：{ id, propertyId, code 房號, kind suite／garage／common, sortOrder, active }
     data.bankAccounts 銀行帳戶：{ id, name, bankName, accountNo, holder, openingDate, openingBalance, active }
   第 4 階段 4c 起：其他資料記的房間一律是「房間編號」（data.rooms 的 id，例如 'room:101'），兩棟可以有同樣的房號
     畫面上顯示房號用 roomCode(編號)；「全棟」不是房間，照舊寫 '全棟'
   ========================================================= */
const roomById = id => (data && data.rooms || []).find(r => r.id === id) || null;
// 顯示用的房號：編號 → 房號；'全棟'、空白照舊；找不到的（舊資料、刪掉的房間）原樣顯示
const roomCode = id => { if(!id) return ''; const r = roomById(id); return r ? r.code : String(id); };
// 房號 → 編號（這一棟的；找不到回傳 ''）。測試、舊資料轉換用
const roomIdOf = code => { if(!code) return ''; if(roomById(code)) return code; const p = currentProperty();
  const r = (data.rooms || []).find(x => x.code === code && (!p || x.propertyId === p.id)) || (data.rooms || []).find(x => x.code === code); return r ? r.id : ''; };
const isGarage = id => (roomById(id) || {}).kind === 'garage';
const isCommonArea = id => (roomById(id) || {}).kind === 'common';
// 電表、水表、水電應收的內部代號（表的編號 elec:101、產生來源 util|elec:101|…）：
//   原本的房間（編號 room:房號）用房號，跟 4c 以前存的資料一樣；之後新增的房間用編號
const meterKey = id => String(id || '').startsWith('room:') ? String(id).slice(5) : String(id || '');
/* ---------------------------------------------------------
   目前物件（第 4 階段 4d）：Room、Tenant、電表、水表、帳款、設備、支出、報表一次只看一棟
     currentPropertyId 是這台裝置的畫面狀態（不存進資料）；找不到（刪掉、換了一份資料）就用第一棟
   --------------------------------------------------------- */
let currentPropertyId = null;
const propertyById = id => ((data && data.properties) || []).find(p => p.id === id) || null;
const currentProperty = () => propertyById(currentPropertyId) || (data && data.properties && data.properties[0]) || null;
const curPid = () => (currentProperty() || {}).id || null;
function roomsOfProperty(pid){
  const p = pid ? propertyById(pid) : currentProperty();
  return (data.rooms || []).filter(r => r.active !== false && (!p || r.propertyId === p.id))
    .slice().sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
}
const roomList = () => roomsOfProperty().filter(r => r.kind !== 'common').map(r => r.id);     // 可以出租的房間（含車庫）：房間編號
const locationList = () => roomsOfProperty().map(r => r.id);                                 // 房間＋公共區域（設備、維護整修的位置）：房間編號
// 公共用電、公共用水（不是房間）的表：第一棟照舊叫「公共用電」「公共用水」（跟以前存的一樣），其他棟後面加 @物件編號
const PUBLIC_METER = { elec: '公共用電', water: '公共用水' };
const publicMeterKey = (kind, pid) => { const ps = (data && data.properties) || [], p = pid || curPid();
  return !ps.length || p === ps[0].id ? PUBLIC_METER[kind] : PUBLIC_METER[kind] + '@' + p; };
const isPublicMeter = id => /^公共用[電水](@|$)/.test(String(id || ''));

/* ---------------------------------------------------------
   每一筆資料屬於哪一棟（第 4 階段 4d）
     自己記 propertyId 的：房客、支出、支出樣板、支出付款、設備（新增時記目前這棟；舊資料開檔時補上，見 migrateProperty）
     跟著房間或房客算的：租約、入住、應收看房間（沒有房間看房客）；收款、退款看房客；電表、水表看房間
     都找不到 → 第一棟
   propertyResolver(d) 回傳各種資料 → 物件編號 的函式（存檔 toTables、畫面篩選共用）
   --------------------------------------------------------- */
function propertyResolver(d){
  const ps = d.properties || [], P = ps.length ? ps[0].id : null, ids = new Set(ps.map(p => p.id));
  const ok = v => v != null && ids.has(v) ? v : null;
  const byId = new Map(), byCode = new Map();
  (d.rooms || []).forEach(r => { byId.set(r.id, r.propertyId); if(!byCode.has(r.code)) byCode.set(r.code, r.propertyId); });
  const room = v => v == null || v === '' ? null : ok(byId.get(v)) || ok(byCode.get(v));      // 房間編號（舊資料的房號也認得）
  const leaseById = new Map((d.leases || []).map(l => [l.id, l]));
  const tCache = new Map(), tenants = new Map((d.tenants || []).map(t => [t.id, t]));
  const tenantId = id => {
    if(tCache.has(id)) return tCache.get(id);
    const t = tenants.get(id); let v = t ? ok(t.propertyId) : null;
    if(!v && t){
      v = room(t.roomId) || room(t.lastRoomId);
      if(!v) for(const l of d.leases || []) if(l.tenantId === id && (v = room(l.roomId))) break;
      if(!v) for(const s of d.stays || []) if(s.tenantId === id && (v = room(s.roomId))) break;
    }
    v = v || P; tCache.set(id, v); return v;
  };
  const exById = new Map((d.expenses || []).map(x => [x.id, x])), eqById = new Map((d.equipment || []).map(e => [e.id, e]));
  const equipment = e => ok(e && e.propertyId) || room(e && e.location) || P;
  const expense = x => ok(x.propertyId) || (x.category === 'equipment' && eqById.has(x.equipmentId) ? equipment(eqById.get(x.equipmentId)) : null) || room(x.location) || P;
  const firstAlloc = new Map();
  (d.expenseAllocations || []).forEach(a => { if(!firstAlloc.has(a.paymentId) && exById.has(a.expenseId)) firstAlloc.set(a.paymentId, exById.get(a.expenseId)); });
  const lease = l => (l && (room(l.roomId) || tenantId(l.tenantId))) || P;
  return {
    first: P, room: v => room(v) || P,
    tenant: t => tenantId(t.id), tenantId,
    lease, stay: s => room(s.roomId) || tenantId(s.tenantId),
    charge: c => room(c.roomId) || (leaseById.has(c.leaseId) ? lease(leaseById.get(c.leaseId)) : tenantId(c.tenantId)),
    payment: p => tenantId(p.tenantId), refund: r => tenantId(r.tenantId),
    expense, template: x => ok(x.propertyId) || room(x.location) || P,
    expensePayment: p => ok(p.propertyId) || (firstAlloc.has(p.id) ? expense(firstAlloc.get(p.id)) : null) || P,
    equipment,
    meter: key => { const m = /^公共用[電水]@(.+)$/.exec(String(key || '')); return room(key) || (m && ok(m[1])) || P; }
  };
}
// 畫面用：目前這份資料的歸屬（同一次畫面更新只建一次）
const propOf = () => cached('propertyResolver', () => propertyResolver(data));
const isHere = pid => { const c = curPid(); return !c || pid === c; };
// 房客、租約屬於哪一棟（房客開檔後都有 propertyId；租約看房間）
const tenantPid = t => t && t.propertyId && propertyById(t.propertyId) ? t.propertyId : propOf().tenantId(t && t.id);
const leasePid = l => { const r = l && roomById(l.roomId); return r && propertyById(r.propertyId) ? r.propertyId : propOf().lease(l); };
const tenantsHere = () => data.tenants.filter(t => isHere(propOf().tenant(t)));
const leasesHere = () => (data.leases || []).filter(l => isHere(propOf().lease(l)));
const equipmentHere = () => (data.equipment || []).filter(e => isHere(propOf().equipment(e)));
const expensePaymentsHere = () => (data.expensePayments || []).filter(p => isHere(propOf().expensePayment(p)));
// 舊資料轉換（讀檔時；4d）：房客、支出、支出樣板、支出付款、設備記上屬於哪一棟（已經有的不動）
//   只有一棟時全部是那一棟；記過的不會再改（之後改房間、改位置也不會跑到別棟）
function migrateProperty(d){
  if(!Array.isArray(d.properties) || !d.properties.length) return d;
  const R = propertyResolver(d);
  (d.tenants || []).forEach(t => { if(!t.propertyId) t.propertyId = R.tenant(t); });
  (d.equipment || []).forEach(e => { if(!e.propertyId) e.propertyId = R.equipment(e); });
  (d.expenses || []).forEach(x => { if(!x.propertyId) x.propertyId = R.expense(x); });
  (d.expenseTemplates || []).forEach(x => { if(!x.propertyId) x.propertyId = R.template(x); });
  (d.expensePayments || []).forEach(p => { if(!p.propertyId) p.propertyId = R.expensePayment(p); });
  return d;
}
// 舊資料轉換（讀檔時；4c）：記的房號 → 房間編號（已經是編號的不動、找不到的房號原樣留著）
//   租約、入住、房客（目前／最後的房間）、應收、支出與樣板的位置、設備位置；電表、水表的鍵
function migrateRoomIds(d){
  const byCode = new Map(), ids = new Set();
  (d.rooms || []).forEach(r => { ids.add(r.id); if(!byCode.has(r.code)) byCode.set(r.code, r.id); });
  const to = v => (v == null || v === '' || v === '全棟' || ids.has(v)) ? v : (byCode.get(v) || v);
  const fix = (list, key) => (list || []).forEach(x => { if(x && x[key] != null) x[key] = to(x[key]); });
  fix(d.leases, 'roomId'); fix(d.stays, 'roomId'); fix(d.tenants, 'roomId'); fix(d.tenants, 'lastRoomId'); fix(d.charges, 'roomId');
  fix(d.expenses, 'location'); fix(d.expenseTemplates, 'location'); fix(d.equipment, 'location');
  ['meters', 'waterMeters'].forEach(k => { const m = d[k]; if(!m || typeof m !== 'object') return;
    Object.keys(m).forEach(code => { const id = to(code); if(id !== code){ if(!m[id]) m[id] = m[code]; delete m[code]; } }); });
  return d;
}
// 某一棟的收款帳戶（催繳訊息的 {收款帳號}、沒指定帳戶的收款）；沒給物件＝目前這棟
function receivingAccount(pid){
  const p = (pid && propertyById(pid)) || currentProperty(), list = data.bankAccounts || [];
  return (p && list.find(a => a.id === p.receivingAccountId)) || list[0] || {};
}
