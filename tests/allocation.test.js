// 沖帳（第 3 階段 3a-4）：node tests/allocation.test.js
//   用範例資料的王小明（s1，101 房），「今天」固定 2026-12-10：
//   1. 收款依序沖：先沖最舊的、沖完還有剩 → 未沖銷收款
//   2. 之後新產生的應收（抄表）不會自動用未沖銷收款沖；按「依序沖銷」才沖
//   3. 解約 → 已收款的期別不自動改，列成「合約變更待確認」；保持不變（frozen）不再列出；
//      改成新的 → 拿掉，沖帳一起拿掉，錢變成未沖銷收款（帳款淨額不變）
//   4. 刪掉收款 → 它的沖帳一起拿掉；沖帳都指向存在的應收、收款
//   5. 退還多收的錢超過未沖銷收款 → 從最後沖的收回
//   6. 舊資料的提醒已讀（msgRead）→ 那幾筆應收的上次提醒時間（reminded_at），轉完拿掉 msgRead
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const files = [...html.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]).filter(f => /^js\/(config|core\/|logic\/|storage\/|sample)/.test(f));
const RD = Date, fixed = new RD('2026-12-10T10:00:00').getTime();
class FD extends RD { constructor(...a){ if(a.length) super(...a); else super(fixed); } static now(){ return fixed; } }
const ctx = { console, Date: FD, Math, JSON, localStorage: { getItem: () => null, setItem(){} }, document: { querySelector: () => null }, window: { addEventListener(){} } };
vm.createContext(ctx);
files.forEach(f => vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f }));
vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/ui/pages/account.js'), 'utf8').match(/^const REFUND_KINDS\s*=.*$/m)[0], ctx);
const run = c => vm.runInContext(c, ctx);
let fail = 0;
const check = (name, ok, info) => { console.log(`  ${ok ? '✔' : '✘'} ${name}${ok || info === undefined ? '' : '　' + info}`); if(!ok) fail++; };

run(`data = normalizeData(fromTables(JSON.parse(JSON.stringify(toTables(migrateLeases(migratePayDeposit(migrateStays(buildSample()))))))));
  var T = () => data.tenants.find(t => t.id === 's1'), A = () => accountOf(T());
  var open = () => A().items.filter(i => !i.deposit && i.covered < i.amount).reduce((x, i) => x + i.amount - i.covered, 0);
  var fk = () => { const c = new Set(data.charges.map(x => x.id)), p = new Set(data.payments.map(x => x.id)), r = new Set(data.refunds.map(x => x.id));
    return data.allocations.every(a => c.has(a.chargeId) && (a.paymentId ? p.has(a.paymentId) : r.has(a.refundId)) && a.amount > 0); };`);

console.log('\n【1】收款依序沖，沖完還有剩 → 未沖銷收款');
const bal0 = run('A().balance'), open0 = run('open()'), credit0 = run('creditOf(T())');
check('一開始：沒有未沖銷收款', credit0 === 0, credit0);
const big = open0 + 5000;
run(`recordPayment({ id:'pX', tenantId:'s1', date:'2026-12-10', amount:${big}, method:'轉帳' }); syncLedger()`);
check('所有還沒收齊的應收（含還沒到期的）都沖齊', run('open()') === 0, run('open()'));
check('剩下的 5,000 是未沖銷收款', run('creditOf(T())') === 5000, run('creditOf(T())'));
check('帳款淨額少了收款金額', run('A().balance') === bal0 - big, run('A().balance'));
check('最舊的應收先沖（第一筆有沖帳的應收日 ≤ 最後一筆）', run(`(() => { const ids = data.allocations.filter(a => a.paymentId === 'pX').map(a => a.chargeId);
  const due = ids.map(id => data.charges.find(c => c.id === id).dueDate); return due.join() === [...due].sort().join(); })()`));

console.log('\n【2】新產生的應收不會自動沖；按「依序沖銷」才沖');
run(`(() => { const m = data.meters['room:101'], last = m.readings.slice().sort((a, b) => a.date < b.date ? -1 : 1).pop();
  m.readings.push({ id:'rNew', date:'2026-12-10', value: last.value + 100 }); syncLedger(); })()`);
const util = run(`JSON.stringify(A().items.find(i => i.reading && i.reading.id === 'rNew' && i.kind === 'elec') || null)`);
const ui = JSON.parse(util);
check('抄表後多一筆電費應收', !!ui && ui.amount > 0, util);
check('沒有自動用未沖銷收款沖', ui && ui.covered === 0, ui && ui.covered);
check('未沖銷收款還是 5,000', run('creditOf(T())') === 5000);
const used = run('settleCredit(T())');
const ui2 = JSON.parse(run(`JSON.stringify(A().items.find(i => i.reading && i.reading.id === 'rNew' && i.kind === 'elec'))`));
check('依序沖銷 → 電費沖齊，未沖銷收款少了電費的金額', ui2.covered === ui2.amount && run('creditOf(T())') === 5000 - ui2.amount && used === ui2.amount, `${ui2.covered}/${ui2.amount}，剩 ${run('creditOf(T())')}`);

console.log('\n【3】解約 → 已收款的期別不自動改，列成「合約變更待確認」，逐筆決定');
const bal3 = run('A().balance'), credit3 = run('creditOf(T())');
const laterN = run(`A().items.filter(i => i.type === '房租' && i.due > '2027-01-31').length`);
const later = run(`A().items.filter(i => i.type === '房租' && i.due > '2027-01-31').reduce((x, i) => x + i.covered, 0)`);
check('2027/2 以後的房租原本已沖帳', later > 0, later);
run(`data.leases.find(l => l.id === 'L_s1').terminatedAt = '2027-01-31'; syncLedger()`);
check('已收款的房租不會自動拿掉', run(`A().items.filter(i => i.type === '房租' && i.due > '2027-01-31').length`) === laterN);
check('全部列入待確認（合約已不含這筆）', run(`pendingOf(T()).length`) === laterN && run(`pendingOf(T()).every(x => x.want === null)`), run(`pendingOf(T()).length`));
check('帳上標示待確認', run(`A().items.filter(i => i.pending && i.pending.removed).length`) === laterN);
check('未沖銷收款不變（還沒決定）', run('creditOf(T())') === credit3);
const firstId = run(`pendingOf(T())[0].row.id`), firstPaid = run(`pendingOf(T())[0].paid`);
run(`keepPending(T(), '${firstId}'); syncLedger()`);
check('第一筆「保持不變」→ 不再列出、還在帳上', run(`pendingOf(T()).length`) === laterN - 1 && run(`data.charges.some(c => c.id === '${firstId}' && c.frozen)`));
run(`pendingOf(T()).map(x => x.row.id).forEach(id => applyPending(T(), id))`);
check('其他「改成新的」→ 拿掉，沖帳一起拿掉，錢變成未沖銷收款', run(`pendingOf(T()).length`) === 0
  && run(`A().items.filter(i => i.type === '房租' && i.due > '2027-01-31').length`) === 1
  && run('creditOf(T())') === credit3 + later - firstPaid, `${credit3} + ${later} - ${firstPaid} → ${run('creditOf(T())')}`);
check('帳款淨額：還沒到期的拿掉，到期的不變', run('A().balance') === bal3, `${bal3} → ${run('A().balance')}`);
check('沖帳都指向存在的應收、收款', run('fk()'));
run(`data.charges.find(c => c.id === '${firstId}').frozen = false; applyPending(T(), '${firstId}')`);   // 後面的測試：回到合約的樣子

console.log('\n【4】刪掉收款 → 它的沖帳一起拿掉');
run(`data.payments = data.payments.filter(p => p.id !== 'pX'); dropAllocs({ paymentId:'pX' }); syncLedger()`);
check('沒有 pX 的沖帳', run(`data.allocations.some(a => a.paymentId === 'pX')`) === false);
check('未沖銷收款回到 0', run('creditOf(T())') === 0, run('creditOf(T())'));
check('沖帳都指向存在的應收、收款', run('fk()'));

console.log('\n【5】退還多收的錢超過未沖銷收款 → 從最後沖的收回');
run(`recordPayment({ id:'pY', tenantId:'s1', date:'2026-12-10', amount:${run('open()') + 1000}, method:'轉帳' }); syncLedger()`);
check('收款後未沖銷收款 1,000', run('creditOf(T())') === 1000, run('creditOf(T())'));
const lastDue = run(`(() => { const its = A().items.filter(i => !i.deposit && i.covered > 0); return its[its.length - 1].due; })()`);
run(`recordRefund({ id:'rfY', tenantId:'s1', kind:'over', date:'2026-12-10', payout:3000 }); syncLedger()`);
check('未沖銷收款用完（0）', run('creditOf(T())') === 0, run('creditOf(T())'));
check('不夠的 2,000 從最後一期收回', run(`A().items.filter(i => !i.deposit && i.covered < i.amount).reduce((x, i) => x + i.amount - i.covered, 0)`) === 2000
  && run(`A().items.find(i => i.due === '${lastDue}' && !i.deposit && i.covered < i.amount) !== undefined`));
check('沖帳都指向存在的應收、收款', run('fk()'));
check('存成資料表符合規格', run('validateAll(toTables(JSON.parse(JSON.stringify(data)))).length') === 0, run('validateAll(toTables(JSON.parse(JSON.stringify(data)))).slice(0,2).join("；")'));

console.log('\n【6】舊資料的提醒已讀（msgRead）→ 應收的上次提醒時間');
run(`data = normalizeData(fromTables(JSON.parse(JSON.stringify(toTables(migrateLeases(migratePayDeposit(migrateStays(buildSample()))))))))`);
const od6 = run(`JSON.stringify(remindersOf(T(), A()).overdue || null)`);
check('範例資料：王小明有催繳', od6 !== 'null');
run(`data.charges.forEach(c => { delete c.remindedAt; });
  data.msgRead = { s1: [reminderKeyV1('overdue', remindersOf(T(), A()).overdue)], s2: ['overdue|不會對上的舊內容'] }; migrateMsgRead(data)`);
check('看過的催繳 → 那幾筆應收記下提醒時間、不再是未讀', run(`remindersOf(T(), A()).overdue.items.every(i => data.charges.find(c => c.id === i.chargeId).remindedAt)`)
  && !run(`unreadOf(T(), remindersOf(T(), A())).includes('overdue')`));
check('對不上的（內容已經變了）→ 不記，照樣未讀', run(`(() => { const t = data.tenants.find(x => x.id === 's2'), r = remindersOf(t, accountOf(t)); return !r.overdue || unreadOf(t, r).includes('overdue'); })()`));
check('轉完拿掉 msgRead；存成資料表符合規格、legacy_docs 沒有 msgRead', run('data.msgRead') === undefined
  && run(`(() => { const tb = toTables(JSON.parse(JSON.stringify(data))); return validateAll(tb).length === 0 && !tb.legacy_docs.some(r => r.id === 'msgRead'); })()`));

console.log(fail ? `\n有 ${fail} 項失敗` : '\n全部通過');
process.exit(fail ? 1 : 0);
