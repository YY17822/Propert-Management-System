// 房間編號（第 4 階段 4c）：node tests/rooms.test.js
//   其他資料記的房間一律是房間編號（data.rooms 的 id），畫面顯示房號；兩棟有同樣的房號也不會混在一起
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const files = [...html.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]).filter(f => /^js\/(config|core\/|logic\/|storage\/|sample)/.test(f));
const RD = Date, fixed = new RD('2026-12-06T10:00:00').getTime();
class FD extends RD { constructor(...a){ if(a.length) super(...a); else super(fixed); } static now(){ return fixed; } }
const ctx = { console, Date: FD, Math, JSON, localStorage: { getItem: () => null, setItem(){} }, document: { querySelector: () => null }, window: { addEventListener(){} } };
vm.createContext(ctx);
files.forEach(f => vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx));
vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/ui/pages/account.js'), 'utf8').match(/^const REFUND_KINDS\s*=.*$/m)[0], ctx);
const run = code => vm.runInContext(code, ctx);
let ok = true; const check = (name, cond, extra = '') => { console.log((cond ? '  ✔ ' : '  ✘ ') + name, extra); if(!cond) ok = false; };

console.log('【1】範例資料：記憶體裡存房間編號');
run(`data = normalizeData(fromTables(JSON.parse(JSON.stringify(toTables(migrateLeases(migratePayDeposit(migrateStays(buildSample()))))))))`);
check('合約、入住、房客記的是房間編號', run(`[...data.leases, ...data.stays].every(x => !x.roomId || roomById(x.roomId)) && data.tenants.every(t => (!t.roomId || roomById(t.roomId)) && (!t.lastRoomId || roomById(t.lastRoomId)))`));
check('支出、設備的位置是房間編號或「全棟」', run(`[...data.expenses, ...data.equipment].every(x => !x.location || x.location === '全棟' || roomById(x.location))`));
check('電表、水表的鍵是房間編號（另外兩個公共表照舊）', run(`[...Object.keys(data.meters), ...Object.keys(data.waterMeters)].every(k => roomById(k) || k === '公共用電' || k === '公共用水')`), run(`Object.keys(data.meters).join()`));
check('顯示用房號：roomCode', run(`roomCode('room:101') === '101' && roomCode('room:車庫') === '車庫' && roomCode('全棟') === '全棟' && roomCode('') === ''`));
check('車庫、公共區域看房間種類', run(`isGarage('room:車庫') && !isGarage('room:101') && isCommonArea('room:公共區域')`));
check('房間清單是編號，可出租的不含公共區域', run(`roomList().every(id => roomById(id)) && !roomList().includes('room:公共區域') && locationList().includes('room:公共區域')`));
check('水電應收的產生來源跟 4c 以前一樣（util|elec:101|…）', run(`data.tenants.flatMap(t => generateCharges(t)).filter(c => c.kind === 'elec').every(c => /^util\\|elec:\\d{3}\\|/.test(c.key) || /^util\\|elec:車庫\\|/.test(c.key))`));

console.log('\n【2】舊資料（記房號）讀進來 → 轉成房間編號');
const old = run(`(() => { const d = JSON.parse(JSON.stringify(data));
  d.leases[0].roomId = '101'; d.stays.forEach(s => { if(s.roomId === 'room:101') s.roomId = '101'; });
  d.expenses.forEach(x => { if(x.location === 'room:102') x.location = '102'; });
  d.meters = Object.fromEntries(Object.entries(d.meters).map(([k, m]) => [roomCode(k), m]));
  d.unknownTest = 1; return JSON.stringify(d); })()`);
ctx.__old = old;
check('房號換成編號；已經是編號的、「全棟」、找不到的房號原樣留著', run(`(() => { const d = migrateRoomIds(JSON.parse(__old));
  d.leases.push({ id: 'Lx', roomId: '999' });
  migrateRoomIds(d);
  return d.leases[0].roomId === 'room:101' && d.stays.every(s => s.roomId !== '101') && !d.expenses.some(x => x.location === '102')
    && d.expenses.some(x => x.location === '全棟') && d.leases.find(l => l.id === 'Lx').roomId === '999'
    && Object.keys(d.meters).every(k => k.startsWith('room:') || k.startsWith('公共')); })()`));
check('轉兩次結果一樣', run(`(() => { const a = migrateRoomIds(JSON.parse(__old)); return JSON.stringify(migrateRoomIds(JSON.parse(JSON.stringify(a)))) === JSON.stringify(a); })()`));

console.log('\n【3】第二棟有同樣的房號 101：不會跟第一棟的 101 混在一起');
run(`(() => {
  data.properties.push({ id: 'prop:b', name: '第二棟' });
  data.rooms.push({ id: 'room:b101', propertyId: 'prop:b', code: '101', kind: 'suite', sortOrder: 1, active: true });
  data.tenants.push({ id: 'B1', name: '第二棟房客' });
  data.leases.push({ id: 'L_B1', tenantId: 'B1', roomId: 'room:b101', startDate: '2026-10-01', endDate: '2027-09-30', rent: 9000, payCycle: 'month', deposit: 18000, elecRate: 6, waterRate: 20, utilMode: 'monthly', rentAdjust: {} });
  data.stays.push({ id: 'st_B1', tenantId: 'B1', leaseId: 'L_B1', roomId: 'room:b101', moveIn: '2026-10-01', moveOut: '' });
  data.tenants.find(t => t.id === 'B1').roomId = 'room:b101';
  data.meters['room:b101'] = { initial: 100, initialDate: '2026-10-01', readings: [{ id: 'b1', date: '2026-11-01', value: 200 }, { id: 'b2', date: '2026-12-01', value: 260 }] };
  data.waterMeters['room:b101'] = { initial: 10, initialDate: '2026-10-01', readings: [{ id: 'bw1', date: '2026-11-01', value: 15 }] };
  data.expenses.push({ id: 'xb', category: 'maint', date: '2026-11-10', location: 'room:b101', type: '維修', item: '水龍頭', amount: 800 });
})()`);
check('兩間都顯示房號 101，編號不同', run(`roomCode('room:b101') === '101' && roomCode('room:101') === '101'`));
check('房號 → 編號：目前這一棟的優先', run(`roomIdOf('101') === 'room:101'`));
check('目前這一棟的房間清單不含第二棟的 101', run(`!roomList().includes('room:b101') && roomList().includes('room:101')`));
const sA = run(`JSON.stringify(generateCharges(data.tenants.find(t => t.id === 's1')).filter(c => c.kind === 'elec').map(c => c.amount))`);
const keysB = JSON.parse(run(`JSON.stringify(generateCharges(data.tenants.find(t => t.id === 'B1')).map(c => c.key))`));
check('第二棟房客的電費用自己那顆表（100 → 200 → 260 度，每度 6 元）', run(`JSON.stringify(generateCharges(data.tenants.find(t => t.id === 'B1')).filter(c => c.kind === 'elec').map(c => c.amount))`) === '[600,360]',
  run(`JSON.stringify(generateCharges(data.tenants.find(t => t.id === 'B1')).filter(c => c.kind === 'elec').map(c => c.amount))`));
const keysAll = JSON.parse(run(`JSON.stringify(data.tenants.flatMap(t => generateCharges(t).map(c => c.key)))`));
check('應收的產生來源全部不重複（兩間 101 的水電分得開）', new Set(keysAll).size === keysAll.length && keysB.some(k => k.includes('elec:b101')), keysB.filter(k => k.startsWith('util')).slice(0, 2).join(' '));
check('第一棟 101 的電費沒變', run(`JSON.stringify(generateCharges(data.tenants.find(t => t.id === 's1')).filter(c => c.kind === 'elec').map(c => c.amount))`) === sA);
const rt = JSON.parse(run(`(() => { const tb = toTables(JSON.parse(JSON.stringify(data))); const d2 = fromTables(JSON.parse(JSON.stringify(tb)));
  return JSON.stringify({ meterIds: tb.meters.map(m => m.id), problems: validateAll(tb), legacy: tb.meters.filter(m => m.legacy).map(m => m.id),
    m101: d2.meters['room:101'].readings.length, mb101: d2.meters['room:b101'].readings.length, mbInit: d2.meters['room:b101'].initial,
    lease: d2.leases.find(l => l.id === 'L_B1').roomId, stay: d2.stays.find(s => s.id === 'st_B1').roomId, x: d2.expenses.find(x => x.id === 'xb').location,
    same: JSON.stringify(toTables(JSON.parse(JSON.stringify(d2)))) === JSON.stringify(tb) }); })()`));
check('存成資料表：表的編號不重複、符合規格', new Set(rt.meterIds).size === rt.meterIds.length && !rt.problems.length && !rt.legacy.length, rt.problems.slice(0, 2).join('；'));
check('讀回來：兩顆 101 電表各自的抄表都在', rt.m101 === run(`data.meters['room:101'].readings.length`) && rt.mb101 === 2 && rt.mbInit === 100);
check('讀回來：合約、入住、支出位置還是第二棟的 101', rt.lease === 'room:b101' && rt.stay === 'room:b101' && rt.x === 'room:b101');
check('再存一次完全一樣', rt.same);
// 4d 起報表只算目前這棟：第一棟看不到第二棟 101 的維修；切到第二棟才看得到，而且看不到第一棟的 101
check('報表各位置：兩間 101 分開算（4d 起各棟分開）', run(`(() => { const has = () => reportEntries('accrual').some(x => x.room === 'room:b101' && x.kind === 'maint' && x.amount === 800);
  const a = !has(); currentPropertyId = 'prop:b'; const b = has() && !reportEntries('accrual').some(x => x.room === 'room:101'); currentPropertyId = null; return a && b; })()`));

console.log(ok ? '\n全部通過' : '\n有失敗');
process.exit(ok ? 0 : 1);
