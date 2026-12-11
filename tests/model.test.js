// 新舊格式互轉測試（第 1 階段）：不需要瀏覽器
//   node tests/model.test.js
// 對範例資料和 tests/baseline/datasets/ 的每一份情境資料：
//   1. 舊格式 → 新架構資料表：每一筆都符合資料表規格（型別、必填、選項、外鍵）
//   2. 再轉回舊格式：跟原本完全一樣（不掉資料）
//   3. 再轉一次新架構：跟第 1 次完全一樣（存檔時不會一直有「變動」）
//   最後列出 legacy 裡還剩哪些欄位（還沒搬到正式欄位的）
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..'), DS = path.join(__dirname, 'baseline', 'datasets');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const files = [...html.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]).filter(f => /^js\/(config|core\/|logic\/|storage\/|sample)/.test(f));
const ctx = { console, Date, Math, JSON, localStorage: { getItem: () => null, setItem(){} }, document: { querySelector: () => null }, window: { addEventListener(){} } };
vm.createContext(ctx);
files.forEach(f => vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f }));
const run = code => vm.runInContext(code, ctx);

// 比對用：鍵排序；電表空殼、reconCleared 順序、v2 不比
const clean = d => {
  d = JSON.parse(JSON.stringify(d));
  delete d.v2;
  ['meters', 'waterMeters'].forEach(k => { for(const r in d[k] || {}){ const m = d[k][r]; if((m.initial === '' || m.initial == null) && !m.initialDate && !(m.readings || []).length && Object.keys(m).length <= 2) delete d[k][r]; } });
  if(Array.isArray(d.reconCleared)) d.reconCleared = [...new Set(d.reconCleared)].sort();
  // 房客的 roomId、lastRoomId 由入住紀錄推算（第 2 階段起不存），另外檢查推算結果
  (d.tenants || []).forEach(t => { delete t.roomId; delete t.lastRoomId; });
  return d;
};
const canon = x => JSON.stringify(x, (k, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);
function firstDiff(a, b, p = ''){
  if(canon(a) === canon(b)) return null;
  if(!a || !b || typeof a !== 'object' || typeof b !== 'object') return `${p}：原本 ${String(JSON.stringify(a)).slice(0, 150)} → 轉回來 ${String(JSON.stringify(b)).slice(0, 150)}`;
  for(const k of new Set([...Object.keys(a), ...Object.keys(b)])){ const r = firstDiff(a[k], b[k], p + '.' + k); if(r) return r; }
  return p;
}

const sets = [['範例資料', run('JSON.stringify(migrateLeases(migratePayDeposit(migrateStays(buildSample()))))')]];
if(fs.existsSync(DS)) fs.readdirSync(DS).sort().forEach(f => sets.push([f, fs.readFileSync(path.join(DS, f), 'utf8')]));
let bad = 0; const legacyKeys = {};
for(const [name, json] of sets){
  ctx.__in = json;
  const r = JSON.parse(run(`(() => {
    let d = typeof upgradeShape === 'function' ? upgradeShape(JSON.parse(__in)) : JSON.parse(__in);   // 第 2 階段起：先換成目前的記憶體格式
    if(typeof migrateRoomIds === 'function') d = migrateRoomIds(d);   // 4c 起：記憶體裡的房間存編號
    if(typeof migrateProperty === 'function') d = migrateProperty(d); // 4d 起：房客、支出、設備…記上屬於哪一棟
    const tb = toTables(JSON.parse(JSON.stringify(d)));
    const problems = validateAll(tb);
    const d2 = fromTables(JSON.parse(JSON.stringify(tb)));
    const tb2 = toTables(JSON.parse(JSON.stringify(d2)));
    const legacy = {};
    Object.entries(tb).forEach(([t, rows]) => rows.forEach(x => x.legacy && Object.keys(x.legacy).forEach(k => { const key = t + '.' + k; legacy[key] = (legacy[key] || 0) + 1; })));
    // 推算的目前房間要跟原本記的一樣
    const roomMismatch = d.tenants.filter(t => (t.roomId || '') !== ((d2.tenants.find(x => x.id === t.id) || {}).roomId || '')).map(t => t.id + ':' + (t.roomId || '') + '→' + (d2.tenants.find(x => x.id === t.id) || {}).roomId);
    if(roomMismatch.length) problems.push('推算的目前房間不同：' + roomMismatch.join('、'));
    return JSON.stringify({ problems, d, d2, same: JSON.stringify(tb) === JSON.stringify(tb2), legacy,
      counts: Object.fromEntries(Object.entries(tb).filter(([t, rows]) => rows.length).map(([t, rows]) => [t, rows.length])) });
  })()`));
  const diff = firstDiff(clean(r.d), clean(r.d2));
  const okRow = !r.problems.length && !diff && r.same;
  if(!okRow){
    bad++;
    console.log(`✘ ${name}`);
    r.problems.slice(0, 5).forEach(x => console.log('    規格：' + x));
    if(diff) console.log('    轉回來不一樣：' + diff);
    if(!r.same) console.log('    第二次轉換結果不同');
  }
  Object.entries(r.legacy).forEach(([k, n]) => legacyKeys[k] = (legacyKeys[k] || 0) + n);
  if(name === '範例資料') console.log('範例資料轉換後：' + Object.entries(r.counts).map(([t, n]) => `${t} ${n}`).join('、'));
}
console.log(`\n${sets.length} 份資料：${bad ? bad + ' 份有問題' : '全部符合規格、轉回來完全一樣'}`);
console.log('legacy 裡還剩的欄位（表.欄位：出現次數）：');
Object.entries(legacyKeys).sort().forEach(([k, n]) => console.log(`  ${k}：${n}`));
process.exit(bad ? 1 : 0);
