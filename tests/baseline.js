// 計算基準：把「目前的計算結果」存成檔案，改結構之後拿來比對，確認數字沒有變
//   node tests/baseline.js save      存基準（tests/baseline/*.json）
//   node tests/baseline.js check     重新計算，跟基準比對，列出不同的地方
//   BASELINE_CODE=<舊版資料夾> node tests/baseline.js save   用「舊版的程式」產生基準
//     基準檔（*.snap.json）很大，不放進 git；要重新產生時，用 git 標籤 baseline-v0（改結構前的程式）：
//       git worktree add ../基準版 baseline-v0
//       BASELINE_CODE=../基準版 node tests/baseline.js save
// 不需要瀏覽器：直接載入計算相關的程式（core、logic、範例資料），在幾個固定的「今天」各算一次
// 測試資料：範例資料＋ tests/baseline/datasets/ 裡的情境資料
//   （情境資料由租約測試產生：DUMP_DATASETS=tests/baseline/datasets node tests/lease.test.js）
//   資料是「改結構前」的格式；改結構後，載入時要經過舊資料轉換（prepareData）
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = process.env.BASELINE_CODE ? path.resolve(process.env.BASELINE_CODE) : path.join(__dirname, '..');   // 計算用哪一版的程式
const DIR = path.join(__dirname, 'baseline');
const TODAYS = ['2026-06-15', '2026-12-06', '2026-12-10', '2027-03-01'];   // 固定的「今天」：起租中、租約測試的今天、現在、跨年後
const DS_DIR = path.join(DIR, 'datasets');

// 依 index.html 的順序，只載入計算需要的檔案
function scriptsFromIndex(){
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const all = [...html.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]);
  return all.filter(f => /^js\/(config|core\/|logic\/|storage\/|sample)/.test(f));
}

function makeContext(todayStr){
  const RealDate = Date;
  const fixed = new RealDate(todayStr + 'T10:00:00').getTime();
  class FixedDate extends RealDate {
    constructor(...a){ if(a.length) super(...a); else super(fixed); }
    static now(){ return fixed; }
  }
  const store = {};
  const ctx = {
    console, Date: FixedDate, Math, JSON, Intl,
    localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    document: { querySelector: () => null, querySelectorAll: () => [], addEventListener(){}, getElementById: () => null },
    alert(){}, confirm: () => true, setTimeout, clearTimeout
  };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for(const f of scriptsFromIndex()) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  // 計算有用到、但寫在畫面檔案裡的常數（例如 REFUND_KINDS）：還沒載入的話，從畫面檔案抓那一行
  for(const [name, f] of [['REFUND_KINDS', 'js/ui/pages/account.js']]){
    if(vm.runInContext(`typeof ${name}`, ctx) !== 'undefined') continue;
    const m = fs.readFileSync(path.join(ROOT, f), 'utf8').match(new RegExp(`^const ${name}\\s*=.*$`, 'm'));
    if(m) vm.runInContext(m[0], ctx);
  }
  return ctx;
}

// 在 context 裡執行：建立範例資料，算出所有要比對的數字
const SNAPSHOT_CODE = `
(() => {
  const raw = __dataset ? JSON.parse(__dataset) : null;
  if(raw) data = raw;
  else { data = migrateLeases(migratePayDeposit(migrateStays(buildSample()))); data.recons = []; }
  // 第 1 階段起：資料先「存成新架構資料表、再讀回來」，跟程式實際開啟時一樣
  if(typeof fromTables === 'function' && typeof SCHEMA !== 'undefined') data = normalizeData(fromTables(JSON.parse(JSON.stringify(toTables(data)))));
  const r2 = n => Math.round(n * 100) / 100;
  const item = i => ({ type: i.type, lease: i.leaseId || '', due: i.due, amount: r2(i.amount), covered: r2(i.covered || 0),
                       desc: i.desc || '', reading: i.reading ? { date: i.reading.date, usage: i.reading.usage } : null });
  const out = { today: today(), tenants: {}, leases: {}, report: {}, bank: {} };
  withCalcCache(() => {
    data.tenants.forEach(t => {
      const a = accountOf(t), rem = remindersOf(t, a);
      out.tenants[t.id] = {
        name: t.name,
        state: typeof tenantState === 'function' ? tenantState(t) : null,
        items: a.items.map(item),
        dueTotal: r2(a.dueTotal), paid: r2(a.paid), balance: r2(a.balance), refunded: r2(a.refunded),
        depHeld: Object.fromEntries(Object.entries(a.depHeld || {}).map(([k, v]) => [k, r2(v)])),
        reminders: Object.fromEntries(Object.entries(rem).map(([k, v]) => [k, { due: v.due || null, days: v.days ?? null, total: r2(v.total), n: v.items.length }])),
        settle: typeof settleStatus === 'function' ? settleStatus(t) : null
      };
      (data.leases || []).filter(l => l.tenantId === t.id).forEach(l => {
        out.leases[l.id] = { settle: leaseSettle(l, a), money: leaseMoney(l, a) };
      });
    });
    ['accrual', 'due', 'cash'].forEach(basis => {
      const sum = {};
      reportEntries(basis).forEach(e => {
        const k = [String(e.date).slice(0, 7), e.kind, (typeof roomCode === 'function' ? roomCode(e.room) : e.room) || ''].join('|');   // 4c 起 room 是房間編號 → 房號
        sum[k] = r2((sum[k] || 0) + Number(e.amount || 0));
      });
      out.report[basis] = Object.fromEntries(Object.keys(sum).sort().map(k => [k, sum[k]]));
    });
    out.bank.flows = bankFlows().map(f => ({ date: f.date, amt: r2(f.amt), src: f.src || f.kind || '', room: f.room || '' }));
    out.bank.balanceToday = r2(bookBalance(today()));
    out.endedLeases = endedLeases().map(l => l.id);
  });
  return JSON.stringify(out);
})()`;

function snapshot(todayStr, datasetJson){
  const ctx = makeContext(todayStr);
  ctx.__dataset = datasetJson || null;
  // 第 3 階段起應收多了 refundId（押金扣款來自哪筆退款），只是內部標記，不影響金額：比對時不看
  //   3a-4 起應收多了 chargeId（對應哪一筆存起來的應收），同樣不看
  //   4c 起記憶體裡的房間是編號（room:101）：房間欄位（roomId、room、location）換回房號再比；給人看的文字要直接顯示房號，照樣比
  const ROOM_KEYS = ['roomId', 'room', 'location'];
  return JSON.parse(vm.runInContext(SNAPSHOT_CODE, ctx), (k, v) => k === 'refundId' || k === 'chargeId' ? undefined
    : ROOM_KEYS.includes(k) && typeof v === 'string' && v.startsWith('room:') ? v.slice(5) : v);
}

// 比對兩份結果，列出路徑不同的地方
function diff(a, b, p = '', out = []){
  if(typeof a !== typeof b || Array.isArray(a) !== Array.isArray(b) || a === null || b === null || typeof a !== 'object'){
    if(JSON.stringify(a) !== JSON.stringify(b)) out.push(`${p || '(根)'}：基準 ${JSON.stringify(a)} → 現在 ${JSON.stringify(b)}`);
    return out;
  }
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  keys.forEach(k => diff(a[k], b[k], p ? p + '.' + k : k, out));
  return out;
}

// 刻意改變的地方（每一處都要「路徑、基準值、現在的值」完全一樣才算）：tests/baseline/known.json { 測試資料: [差異文字…] }
//   3a-3：現金報表改讀沖帳紀錄 → 換房時舊合約的帳先沖、退還多收的錢從沖帳收回，收款歸到房租／水電的金額不同（總額不變）
//   node tests/baseline.js known   把目前所有的差異記成已知差異（確認過是刻意的改變才執行）
const KNOWN_FILE = path.join(DIR, 'known.json');
const KNOWN = fs.existsSync(KNOWN_FILE) ? JSON.parse(fs.readFileSync(KNOWN_FILE, 'utf8')) : {};
// 刻意拿掉的欄位（不是計算結果）：3a-4 起收款不再記「其中押金」（改成沖到押金那筆的沖帳）
// 刻意加上的欄位（不改計算結果）：抄表期間的起算度數 fromValue（繳費訊息寫「07/30（1200 度）～12/27（1902 度）」用）
const IGNORE = [/\.pays\.\d+\.deposit：基準 [^→]+ → 現在 undefined$/, /\.reading\.fromValue：基準 undefined → 現在 (\d+(\.\d+)?|null)$/];
const mode = process.argv[2] || 'check';
const only = process.argv[3];                       // 只跑名字含這個字的測試資料
const datasets = [['sample', null]].concat(
  fs.existsSync(DS_DIR) ? fs.readdirSync(DS_DIR).filter(f => f.endsWith('.json')).sort()
    .map(f => [f.replace(/\.json$/, ''), fs.readFileSync(path.join(DS_DIR, f), 'utf8')]) : []);
let bad = 0, n = 0;
for(const [name, json] of datasets){
  if(only && !name.includes(only)) continue;
  const file = path.join(DIR, `${name}.snap.json`);
  const now = Object.fromEntries(TODAYS.map(d => [d, snapshot(d, json)]));
  n++;
  if(mode === 'save'){ fs.writeFileSync(file, JSON.stringify(now)); continue; }
  if(mode === 'known'){ const ds = diff(JSON.parse(fs.readFileSync(file, 'utf8')), now); if(ds.length) KNOWN[name] = ds; else delete KNOWN[name]; continue; }
  const base = JSON.parse(fs.readFileSync(file, 'utf8'));
  const ds = diff(base, now).filter(x => !(KNOWN[name] || []).includes(x) && !IGNORE.some(re => re.test(x)));
  if(ds.length){ bad += ds.length; console.log(`✘ ${name}：${ds.length} 處不同`); ds.slice(0, 15).forEach(x => console.log('    ' + x)); }
}
if(mode === 'known'){ fs.writeFileSync(KNOWN_FILE, JSON.stringify(KNOWN, null, 1)); console.log(`記下已知差異：${Object.keys(KNOWN).length} 份測試資料、${Object.values(KNOWN).reduce((a, x) => a + x.length, 0)} 處`); }
else if(mode === 'save') console.log(`存好 ${n} 份測試資料 × ${TODAYS.length} 個日期的基準`);
else { console.log(bad ? `\n有 ${bad} 處不同` : `\n✔ ${n} 份測試資料 × ${TODAYS.length} 個日期，全部和基準一樣`); process.exit(bad ? 1 : 0); }
