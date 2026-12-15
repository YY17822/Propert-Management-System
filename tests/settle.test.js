// 水電每季、每半年結算：node tests/settle.test.js
//   範例資料的林志豪（201，3/1 起租、每月 1 號抄表）改成每季／每半年結算，檢查：
//   1. 結算月（季：3/6/9/12；半年：6/12）的第一筆抄表＝結算，之前還沒結算的期間一起收（應收日＝結算那天）
//   2. 手動取消結算、補勾結算  3. 退租那筆一律結算、之後不收  4. 每月、跟房租一起收不受影響
//   5. 結算月還沒抄表的提醒（那個月才入住的不提醒）  6. 存進資料表再讀回來，結算的設定還在
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const files = [...html.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]).filter(f => /^js\/(config|core\/|logic\/|storage\/|sample)/.test(f));
let pass = 0, fail = 0;
const ok = (c, m) => { if(c) pass++; else { fail++; console.log('✗', m); } };
function load(d){
  const RD = Date, fixed = new RD(d + 'T10:00:00').getTime();
  class FD extends RD { constructor(...a){ if(a.length) super(...a); else super(fixed); } static now(){ return fixed; } }
  const ctx = { console, Date: FD, Math, JSON, localStorage: { getItem: () => null, setItem(){} }, document: { querySelector: () => null }, window: { addEventListener(){} } };
  vm.createContext(ctx);
  files.forEach(f => vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx));
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/ui/pages/account.js'), 'utf8').match(/^const REFUND_KINDS\s*=.*$/m)[0], ctx);
  return code => vm.runInContext(code, ctx);
}
// 林志豪的電費：[[期間起, 期間迄, 應收日]]
const SETUP = `data = normalizeData(fromTables(JSON.parse(JSON.stringify(toTables(migrateLeases(migratePayDeposit(migrateStays(buildSample()))))))));
  var xT = data.tenants.find(t => t.id === 's3'), xL = data.leases.find(l => l.tenantId === 's3'), xS = data.stays.find(s => s.tenantId === 's3'), xM = meterOf('elec', xS.roomId);
  var elec = () => chargesOf_(xT).filter(i => i.type === '電費').map(i => [i.reading.fromDate.slice(5), i.reading.date.slice(5), i.due.slice(5)]);
  var rid = d => xM.readings.find(r => r.date === '2026-' + d).id;`;
const J = x => JSON.stringify(x);
let run = load('2026-12-15');
run(SETUP);
const monthly = run('JSON.stringify(elec())');
run(`xL.utilMode = 'quarter'`);
ok(J(JSON.parse(run('JSON.stringify(elec())'))) === J([['03-01','04-01','06-01'],['04-01','05-01','06-01'],['05-01','06-01','06-01'],
  ['06-01','07-01','09-01'],['07-01','08-01','09-01'],['08-01','09-01','09-01'],['09-01','10-01','12-01'],['10-01','11-01','12-01'],['11-01','12-01','12-01']]),
  '每季：6/1、9/1、12/1 結算，各收前三期 ' + run('JSON.stringify(elec())'));
ok(Number(run(`chargesOf_(xT).filter(i => i.type === '電費').reduce((a, i) => a + i.amount, 0)`)) > 0, '金額照各期用量×單價');
run(`xL.utilMode = 'half'`);
ok(run('JSON.stringify(elec().map(x => x[2]))') === J(['06-01','06-01','06-01','12-01','12-01','12-01','12-01','12-01','12-01']), '每半年：6/1、12/1 結算');
run(`xL.utilMode = 'quarter'; xM.readings.find(r => r.id === rid('06-01')).settle = false`);
ok(run('JSON.stringify(elec().map(x => x[2]))') === J(['09-01','09-01','09-01','09-01','09-01','09-01','12-01','12-01','12-01']), '取消 6/1 結算 → 併到 9/1');
run(`xM.readings.find(r => r.id === rid('08-01')).settle = true`);
ok(run('JSON.stringify(elec().map(x => x[2]))') === J(['08-01','08-01','08-01','08-01','08-01','09-01','12-01','12-01','12-01']), '補勾 8/1 結算');
run(`xM.readings.forEach(r => delete r.settle)`);
// 12 月抄兩次：只有第一筆是預設結算
run(`xM.readings.push({ id:'x1', date:'2026-12-10', value: xM.readings.find(r => r.date === '2026-12-01').value + 30 })`);
ok(!run(`JSON.stringify(elec())`).includes('12-10'), '同月第二筆不是結算，先不收');
ok(run(`billedReadings().pending.has('elec|' + xS.roomId + '|x1')`) === true, '抄表頁標「待結算」');
ok(run(`settleInfo('elec', xS.roomId, meterRows(xM).find(r => r.id === 'x1')).eff`) === false && run(`settleInfo('elec', xS.roomId, meterRows(xM).find(r => r.date === '2026-12-01')).eff`) === true, '抄表頁的結算標記');
run(`xM.readings = xM.readings.filter(r => r.id !== 'x1')`);
// 退租：11/1 退租 → 10、11 月那兩期 11/1 收，12/1 那期不收
run(`xS.moveOut = '2026-11-01'`);
ok(run('JSON.stringify(elec().slice(-2))') === J([['09-01','10-01','11-01'],['10-01','11-01','11-01']]), '退租那筆一律結算、之後不收 ' + run('JSON.stringify(elec().slice(-2))'));
run(`delete xS.moveOut`);
// 提醒：12/15 還沒抄 12 月 → 提醒
run(`xM.readings = xM.readings.filter(r => r.date !== '2026-12-01')`);
ok(run(`JSON.stringify(settleDueIssues().filter(i => i.tenant.id === 's3').map(i => [i.kind, i.month, i.late]))`) === J([['elec','2026-12',false]]), '12 月結算還沒抄電表 → 提醒（水表有抄，不提醒）');
ok(run('elec().length') === 6 && run('JSON.stringify(elec().slice(-1)[0])') === J(['08-01','09-01','09-01']), '還沒結算的 9/1～11/1 兩期先不收');
// 存進資料表再讀回來
run(`xM.readings.find(r => r.date === '2026-11-01').settle = true`);
const back = run(`(() => { const d2 = normalizeData(fromTables(JSON.parse(JSON.stringify(toTables(data))))); const m2 = d2.meters[xS.roomId] || Object.values(d2.meters).find(x => x.readings.some(r => r.id === rid('11-01')));
  return JSON.stringify(m2.readings.filter(r => r.settle !== undefined).map(r => [r.date, r.settle])); })()`);
ok(back === J([['2026-11-01', true]]), '結算設定存檔後還在 ' + back);
ok(run(`JSON.stringify(settleDueIssues().filter(i => i.tenant.id === 's3' && i.kind === 'elec').length)`) === '1', '11/1 補勾結算不算 12 月的結算，還是提醒');
ok(run('JSON.stringify(elec().slice(-2).map(x => x[2]))') === J(['11-01','11-01']), '補勾 11/1 結算 → 10、11 月那兩期 11/1 收');

// 跨年：2027-01-10 還沒抄 12 月結算 → 提醒「已過」
run = load('2027-01-10'); run(SETUP);
run(`xL.utilMode = 'quarter'; xM.readings = xM.readings.filter(r => r.date !== '2026-12-01')`);
ok(run(`JSON.stringify(settleDueIssues().filter(i => i.tenant.id === 's3' && i.kind === 'elec').map(i => [i.month, i.late]))`) === J([['2026-12', true]]), '1 月還沒抄 12 月結算 → 提醒已過');
// 那個月才入住：不提醒（4 月入住、季收 → 6 月才第一次結算）
run = load('2026-12-15'); run(SETUP);
run(`xL.utilMode = 'quarter'; xS.moveIn = '2026-12-03'; xM.readings = xM.readings.filter(r => r.date !== '2026-12-01')`);
ok(run(`JSON.stringify(settleDueIssues().filter(i => i.tenant.id === 's3'))`) === '[]', '12 月才入住，12 月不提醒');
// 每月收款的房客不受影響
run = load('2026-12-15'); run(SETUP);
ok(run('JSON.stringify(elec())') === monthly, '每月 5 號收款：結果不變');
ok(run(`JSON.stringify(settleDueIssues())`) === '[]', '範例資料（沒有季收、半年收）不會有結算提醒');
ok(run(`settleInfo('elec', xS.roomId, meterRows(xM)[0])`) === null, '每月收款的抄表不顯示結算');

// 每月結算（MONTHLY_SETTLE_FROM 起）：王小明（101，每月收款）
run = load('2027-03-15'); run(SETUP);
run(`var T1 = data.tenants.find(t => t.id === 's1'), S1 = data.stays.find(s => s.tenantId === 's1'), M1 = meterOf('elec', S1.roomId);
  var last = M1.readings.find(r => r.date === '2026-12-01').value;
  [['2027-01-03',100],['2027-02-02',200],['2027-02-20',260],['2027-03-04',300]].forEach(([d, v], k) => M1.readings.push({ id:'m' + k, date:d, value:last + v }));
  var e1 = () => chargesOf_(T1).filter(i => i.type === '電費').map(i => [i.reading.fromDate.slice(2), i.reading.date.slice(2), i.due.slice(2)]);`);
ok(run('JSON.stringify(e1().slice(-6))') === J([['26-10-01','26-11-01','26-11-05'],['26-11-01','26-12-01','26-12-05'],['26-12-01','27-01-03','27-01-03'],
  ['27-01-03','27-02-02','27-02-02'],['27-02-02','27-02-20','27-03-04'],['27-02-20','27-03-04','27-03-04']]),
  '每月結算：12/16 以前的抄表照舊 5 號收；之後抄表當天收，同月第二筆併到下個月 ' + run('JSON.stringify(e1().slice(-6))'));
ok(run(`settleInfo('elec', S1.roomId, meterRows(M1).find(r => r.date === '2026-12-01'))`) === null, '12/16 以前的抄表不顯示結算');
ok(run(`settleInfo('elec', S1.roomId, meterRows(M1).find(r => r.id === 'm2')).eff`) === false, '同月第二筆：改成結算的按鈕');
run(`M1.readings.find(r => r.id === 'm1').settle = false`);
ok(run('JSON.stringify(e1().slice(-3).map(x => x[2]))') === J(['27-03-04','27-03-04','27-03-04']), '每月也能取消結算 → 併到下一筆');
run(`M1.readings.find(r => r.id === 'm1').settle = undefined; delete M1.readings.find(r => r.id === 'm1').settle; M1.readings = M1.readings.filter(r => r.id !== 'm3')`);
ok(run(`JSON.stringify(settleDueIssues().filter(i => i.tenant.id === 's1' && i.kind === 'elec').map(i => i.month))`) === J(['2027-03']), '每月結算：3 月還沒抄 → 提醒');

console.log(`settle.test：${pass} 項通過${fail ? `，${fail} 項失敗` : ''}`);
if(fail) process.exitCode = 1;
