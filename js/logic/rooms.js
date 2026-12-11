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
const currentProperty = () => (data && data.properties && data.properties[0]) || null;
function roomsOfProperty(){
  const p = currentProperty();
  return (data.rooms || []).filter(r => r.active !== false && (!p || r.propertyId === p.id))
    .slice().sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
}
const roomList = () => roomsOfProperty().filter(r => r.kind !== 'common').map(r => r.id);     // 可以出租的房間（含車庫）：房間編號
const locationList = () => roomsOfProperty().map(r => r.id);                                 // 房間＋公共區域（設備、維護整修的位置）：房間編號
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
// 這一棟的收款帳戶（催繳訊息的 {收款帳號}、對帳）
function receivingAccount(){
  const p = currentProperty(), list = data.bankAccounts || [];
  return (p && list.find(a => a.id === p.receivingAccountId)) || list[0] || {};
}
