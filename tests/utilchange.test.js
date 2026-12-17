// 合約期間變更水電收費方式：node tests/utilchange.test.js
//   範例資料的林志豪（201，每月收款，3～9 月水電已付、10 月電費付一部分）
//   1. 生效日早於已收款的那期 → 擋下來，最早可以設的日期＝最後一筆已收款那期起算日的隔天
//   2. 生效日之後的還沒收款的帳：列出應收日怎麼變、已提醒過房客的標出來
//   3. 套用後：起算日在生效日以後的期間用新方式，之前的照舊；畫面文字（目前／之後生效）
//   4. 存進資料表再讀回來，變更紀錄還在  5. 刪除變更 → 改回原本的方式
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const files = [...html.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]).filter(f => /^js\/(config|core\/|logic\/|storage\/|sample)/.test(f));
let pass = 0, fail = 0;
const ok = (c, m) => { if(c) pass++; else { fail++; console.log('✗', m); } };
const RD = Date, fixed = new RD('2026-12-17T10:00:00').getTime();
class FD extends RD { constructor(...a){ if(a.length) super(...a); else super(fixed); } static now(){ return fixed; } }
const ctx = { console, Date: FD, Math, JSON, localStorage: { getItem: () => null, setItem(){} }, document: { querySelector: () => null }, window: { addEventListener(){} } };
vm.createContext(ctx);
files.forEach(f => vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx));
vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/ui/pages/account.js'), 'utf8').match(/^const REFUND_KINDS\s*=.*$/m)[0], ctx);
const run = c => vm.runInContext(c, ctx), J = JSON.stringify;
run(`data = normalizeData(fromTables(JSON.parse(JSON.stringify(toTables(migrateLeases(migratePayDeposit(migrateStays(buildSample()))))))));
  var uT = data.tenants.find(t => t.id === 's3'), uL = data.leases.find(l => l.tenantId === 's3');
  var mk = (from, mode) => ({ id:'uc' + from, leaseId:uL.id, kind:'util', date:'2026-12-17', from, prevUtilMode: uL.utilMode || 'monthly', utilMode: mode, note:'協議' });
  var apply = rec => () => { data.leaseEvents.push(rec); uL.utilMode = rec.utilMode; };
  var util = () => chargesOf_(uT).filter(i => i.type === '電費' || i.type === '水費').map(i => [i.type, i.reading.fromDate, i.due]);`);
const before = run('J(util())'.replace('J(', 'JSON.stringify('));

ok(run('utilChangeMinFrom(uT, uL)') === '2026-10-02', '最早可以設：10 月電費已收一部分 → 10/02');
const early = JSON.parse(run(`JSON.stringify(utilChangeImpact(uT, uL, apply(mk('2026-09-15', 'quarter'))))`));
ok(early.blocked.length === 1 && early.blocked[0].includes('電費 2026-10-01～2026-11-01') && early.blocked[0].includes('已收 $640'), '生效日 9/15：10 月電費已收款 → 擋下 ' + J(early.blocked));
ok(run('JSON.stringify(util())') === before, '試算完原地還原');
const imp = JSON.parse(run(`JSON.stringify(utilChangeImpact(uT, uL, apply(mk('2026-10-02', 'quarter'))))`));
ok(!imp.blocked.length, '生效日 10/02：沒有已收款的會被改到');
ok(imp.lines.length === 2 && imp.lines.every(x => x.includes('2026-11-01～2026-12-01') && x.includes('應收日 2026-12-05 → 2026-12-01')), '列出 11 月水電的應收日變動 ' + J(imp.lines));
// 提醒過房客的標出來
run(`syncLedger(); data.charges.find(c => c.genKey && c.genKey.startsWith('util|elec') && c.periodFrom === '2026-11-01' && c.tenantId === 's3').remindedAt = '2026-12-03T09:00:00.000Z'`);
const imp2 = JSON.parse(run(`JSON.stringify(utilChangeImpact(uT, uL, apply(mk('2026-10-02', 'quarter'))))`));
ok(imp2.lines.some(x => x.startsWith('電費') && x.includes('2026-12-03 已經提醒過房客')) && imp2.lines.some(x => x.startsWith('水費') && !x.includes('提醒過')), '已提醒過房客的那筆標出來');
// 套用
run(`apply(mk('2026-10-02', 'quarter'))()`);
ok(run(`termAt(uL, 'utilMode', '2026-10-01')`) === 'monthly' && run(`termAt(uL, 'utilMode', '2026-10-02')`) === 'quarter', '生效日前照舊、生效日起新方式');
ok(run(`JSON.stringify(util().filter(x => x[1] >= '2026-10-01'))`) === J([['電費','2026-10-01','2026-11-05'],['水費','2026-10-01','2026-11-05'],['電費','2026-11-01','2026-12-01'],['水費','2026-11-01','2026-12-01']]),
  '10/01 起算的照舊 5 號收；11/01 起算的改季結算（12/1 結算當天收） ' + run(`JSON.stringify(util().filter(x => x[1] >= '2026-10-01'))`));
ok(run(`termText(uL, 'utilMode')`) === UTIL('quarter'), '目前的收費方式：' + run(`termText(uL, 'utilMode')`));
function UTIL(k){ return run(`UTIL_MODE['${k}']`); }
// 存進資料表再讀回來
const back = run(`(() => { const d2 = normalizeData(fromTables(JSON.parse(JSON.stringify(toTables(data))))); const e = d2.leaseEvents.find(e => e.kind === 'util');
  return JSON.stringify([e.from, e.date, e.prevUtilMode, e.utilMode, e.note, d2.leases.find(l => l.id === uL.id).utilMode]); })()`);
ok(back === J(['2026-10-02','2026-12-17','monthly','quarter','協議','quarter']), '變更紀錄存檔後還在 ' + back);
// 之後才生效的變更 → 畫面註明
run(`var rec2 = mk('2027-01-10', 'monthly'); rec2.prevUtilMode = 'quarter'; apply(rec2)()`);
ok(run(`termText(uL, 'utilMode')`) === UTIL('quarter') + `（2027-01-10 起${UTIL('monthly')}）`, '之後生效的變更註明日期 ' + run(`termText(uL, 'utilMode')`));
// 刪除最後一次 → 改回
run(`data.leaseEvents = data.leaseEvents.filter(e => e.id !== rec2.id); uL.utilMode = rec2.prevUtilMode`);
ok(run(`termText(uL, 'utilMode')`) === UTIL('quarter'), '刪除之後改回');
run(`data.leaseEvents = data.leaseEvents.filter(e => e.kind !== 'util'); uL.utilMode = 'monthly'`);
ok(run('JSON.stringify(util())') === before, '都刪掉 → 跟原本一樣');

// 生效日＝起租日：整份合約改（陳怡君 102，8/1 起租、水電跟房租一起收；已收款的照樣擋）
run(`var vT = data.tenants.find(t => t.id === 's2'), vL = data.leases.find(l => l.tenantId === 's2');
  var r2 = { id:'ucv', leaseId:vL.id, kind:'util', date:'2026-12-17', from:vL.startDate, prevUtilMode:vL.utilMode, utilMode:'half', note:'' };`);
ok(run(`termAt(vL, 'utilMode', vL.startDate)`) === 'withRent' && run(`trialChange(vT, () => { data.leaseEvents.push(r2); vL.utilMode = 'half'; }, () => termAt(vL, 'utilMode', vL.startDate))`) === 'half', '生效日設起租日 → 從起租就用新方式');
ok(run(`JSON.stringify(utilChangeImpact(vT, vL, () => { data.leaseEvents.push(r2); vL.utilMode = 'half'; }).blocked)`) === '[]', '陳怡君的水電還沒收款 → 可以從起租日整份改');
ok(run(`utilChangeImpact(uT, uL, apply(mk(uL.startDate, 'half'))).blocked.length`) > 0, '林志豪已收過水電 → 生效日設起租日照樣擋下');

console.log(`utilchange.test：${pass} 項通過${fail ? `，${fail} 項失敗` : ''}`);
if(fail) process.exitCode = 1;
