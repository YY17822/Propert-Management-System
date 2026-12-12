/* =========================================================
   儲存層：規格＋共用流程
   ---------------------------------------------------------
   其他程式（計算、畫面）只能透過這裡讀寫資料：
     load()        啟動時讀入全部資料，回傳記憶體裡用的 data（非同步）
     save()        改完 data 後呼叫：跟「確定已存進去」的內容比對，只存有變動的幾筆（非同步，不用等）
     Files         上傳的檔案：Files.put(id, blob) / Files.get(id) / Files.del(id)
     StoreState    目前的儲存狀態（畫面依它顯示「已儲存／唯讀／失敗…」），變動時呼叫 onStoreChange()

   換資料庫：寫一個新的實作（例如 storage/supabase.js），在 config.js 把 storage 改成它的名字。
   每個實作要提供（全部是 async，失敗就丟出錯誤）：
     init()                       連線、準備
     listTables()                 有哪些資料表（名字的陣列）
     loadTable(name)              讀一張表：回傳每一筆的陣列（每一筆都有 id；依「新增的順序」）
     rawTable(name)               讀一張表的原始內容（文字），讀不進來時備份用；拿不到回傳 null
     upsert(table, rows, opts)    新增或整筆覆蓋（依 id）
     remove(table, ids, opts)     刪除
     files: { put(id, blob), get(id), del(id) }
   可以另外提供：
     replaceTable(table, rows)    整張表換成 rows（照順序；表讀不進來、資料表清單壞掉時也要能寫）→ 從備份還原用
     onExternalChange(cb)         資料被「別的地方」改了（另一個分頁、另一台裝置）時呼叫 cb()
   多人／多裝置（例如 Supabase）：每筆資料記「最後修改時間」，upsert／remove 時比對；
     如果別人先改了，丟出錯誤並加上 err.conflict = { table, ids }，畫面會讓使用者選「重新載入」或「用我的覆蓋」；
     選覆蓋時會再呼叫一次，opts.force = true。
   ========================================================= */
const STORAGE_ADAPTERS = {};   // 各實作在自己的檔案裡登記：STORAGE_ADAPTERS.local = {...}

// 資料表的中文名稱（通知使用者時用）
const TABLE_LABELS = {
  tenants:'房客', leases:'租約', stays:'入住紀錄', payments:'收款', refunds:'退款', equipment:'設備', maintenance:'維護整修',
  maintTemplates:'維護整修樣板', opex:'管銷', opexTemplates:'管銷樣板', bills:'帳單', bankAdj:'對帳調整',
  recons:'對帳紀錄', notes:'備忘錄', contracts:'合約書', misc:'雜項檔案', meters:'電表／水表', readings:'抄表',
  docs:'設定（收款帳號、銀行期初、提醒、已讀紀錄等）', _tables:'資料表清單', _legacy:'舊格式資料（整包）'
};
const tableLabel = t => (typeof SCHEMA !== 'undefined' && SCHEMA[t] && SCHEMA[t].label) || TABLE_LABELS[t] || t;

// ---------- 記憶體裡的 data ⇄ 資料表 ----------
// 一般資料表：data 裡的陣列，每一筆有 id
const ARRAY_TABLES = ['tenants','leases','stays','payments','refunds','equipment','maintenance','maintTemplates',
                      'opex','opexTemplates','bills','bankAdj','recons','notes','contracts','misc'];
// 電表／水表：data.meters / data.waterMeters 是 { 房號: { initial, initialDate, readings:[...] } }
//   存成兩張表：meters（每個表一筆）、readings（每次抄表一筆）
const METER_STORES = { elec:'meters', water:'waterMeters' };
// 其他（settings、bank、reconCleared、payDepositV …；msgRead 第 3 階段起改記在應收）：存在 docs 表，一個名字一筆 { id:名字, value }

function toTablesV1(d){   // 舊格式（第 1 階段以前）的資料表：轉換舊資料用
  const tb = { meters: [], readings: [], docs: [] };
  ARRAY_TABLES.forEach(t => { tb[t] = (d[t] || []).slice(); });
  Object.entries(METER_STORES).forEach(([kind, store]) => {
    Object.entries(d[store] || {}).forEach(([room, m]) => {
      const { readings, ...rest } = m || {}, meterId = kind + ':' + room;
      // 畫面讀表時會順手建立空的表（meterOf），沒有任何內容的不用存，需要時會再建立
      if((rest.initial === '' || rest.initial == null) && !rest.initialDate && !(readings || []).length && Object.keys(rest).length <= 1) return;
      tb.meters.push({ id: meterId, kind, room, ...rest });
      (readings || []).forEach(r => { const { id, ...rr } = r; tb.readings.push({ id: meterId + '|' + id, meterId, readingId: id, ...rr }); });
    });
  });
  Object.keys(d).forEach(k => {
    if(ARRAY_TABLES.includes(k) || Object.values(METER_STORES).includes(k) || d[k] === undefined) return;
    tb.docs.push({ id: k, value: d[k] });
  });
  return tb;
}
function fromTablesV1(tb){   // 舊格式（第 1 階段以前）的資料表 → data：轉換舊資料用
  const d = {};
  ARRAY_TABLES.forEach(t => { if(tb[t]) d[t] = tb[t]; });
  const meters = { elec: {}, water: {} }, byId = {};
  (tb.meters || []).forEach(row => { const { id, kind, room, ...rest } = row; byId[id] = meters[kind][room] = { ...rest, readings: [] }; });
  (tb.readings || []).forEach(row => { const { id, meterId, readingId, ...rr } = row; if(byId[meterId]) byId[meterId].readings.push({ id: readingId, ...rr }); });
  if((tb.meters || []).length){ d.meters = meters.elec; d.waterMeters = meters.water; }
  (tb.docs || []).forEach(row => { d[row.id] = row.value; });
  return d;
}

// 讀進來之後補齊欄位、做舊資料轉換（每種實作共用）
function normalizeData(d){
  d.tenants = d.tenants || [];
  ['meters','waterMeters','settings','bank'].forEach(k => { d[k] = d[k] || {}; });
  ['payments','equipment','bankAdj','recons','reconCleared','refunds','notes','contracts','misc'].forEach(k => { d[k] = d[k] || []; });
  migrateStays(d); migratePayDeposit(d); migrateLeases(d);   // 舊資料轉換（順序不能換：後面的要用到前面轉好的）
  migrateBillTypes(d);
  upgradeShape(d);                                             // 舊的記憶體格式 → 目前的格式（支出合併、租約調價／續約／更正拆出來）
  if(typeof migrateRoomIds === 'function') migrateRoomIds(d);  // 第 4 階段 4c：記的房號 → 房間編號
  if(typeof migrateLedger === 'function') migrateLedger(d);    // 第 3 階段：產生應收、沖帳（只轉一次），拿掉收款的「其中押金」
  if(typeof migrateMsgRead === 'function') migrateMsgRead(d);  // 第 3 階段：提醒已讀（msgRead）→ 應收的上次提醒時間
  if(typeof migrateExpensePay === 'function') migrateExpensePay(d);   // 第 3 階段 3b：支出的已付金額 → 付款＋沖帳
  if(typeof migrateEquipExpense === 'function') migrateEquipExpense(d);   // 第 4 階段 4b：設備的購入金額 → 設備購置支出＋付款
  if(typeof migrateRecon === 'function') migrateRecon(d);              // 第 3 階段 3c：拿掉逐筆打勾；對帳紀錄、其他收支記上銀行帳戶
  if(typeof migrateProperty === 'function') migrateProperty(d);        // 第 4 階段 4d：房客、支出、樣板、支出付款、設備記上屬於哪一棟
  if(typeof migrateCleanup === 'function') migrateCleanup(d);          // 第 5 階段 5e：租約、入住紀錄整理成正式欄位放得下的樣子
  ['meters','waterMeters'].forEach(k => { const m = d[k]['']; if(m && !(m.readings||[]).length) delete d[k]['']; });
  return d;
}
// 有資料表讀不進來（或備份缺了那張表）：不要用舊資料轉換「重建」入住紀錄、租約
//   舊資料轉換看到「沒有這張表」會以為是舊格式，幫每位房客建一份沒有起租日、月租的空殼 → 帳全部變 $0，下次開啟又被判定損毀
//   missing：缺的表名（_tables 清單壞掉、_legacy 舊格式壞掉時，什麼表都不可信）
function guardMissingTables(d, missing){
  const lost = t => missing.some(m => m === t || m === '_tables' || m === '_legacy');
  if(lost('stays')) d.stays = d.stays || [];
  if(lost('leases')) d.leases = d.leases || [];
  return d;
}
const emptyData = () => ({ tenants: [], meters: {}, waterMeters: {}, payments: [], equipment: [], expenses: [], expenseTemplates: [], leaseRateChanges: [], leaseEvents: [], settings: {}, bills: [], bank: {}, bankAdj: [], recons: [], reconCleared: [],
  refunds: [], notes: [], contracts: [], misc: [], stays: [], leases: [], payDepositV: 1 });

// ---------- 內容檢查：讀得進來，但內容不合理的，也當成損毀 ----------
const FIELD_LABELS = { amount:'金額', payout:'退款金額', value:'度數', meterId:'所屬的表', date:'日期', kind:'種類',
                       room:'房號', tenantId:'房客', roomId:'房間' };
const TABLE_RULES = {
  payments: { num:['amount'], str:['tenantId','date'] },
  refunds:  { num:['payout'], str:['tenantId','date'] },
  readings: { num:['value'],  str:['meterId','date'] },
  meters:   { str:['kind','room'] },
  stays:    { str:['tenantId','roomId'] },
  leases:   { str:['tenantId','startDate'] }
};
// 日期欄位：有填的話一定要是 YYYY-MM-DD、而且是真的有的日子（畫面上都是用日期選擇器輸入，不會有別的格式）
//   程式比日期是直接比文字（'2026-12-01' < '2026-12-15'），格式不對會算錯，所以當成資料損毀
const DATE_FIELDS = {
  tenants: ['archivedAt'], leases: ['startDate','endDate','terminatedAt','completedAt','terminateFeeDate'], stays: ['moveIn','moveOut'],
  payments: ['date'], refunds: ['date'], readings: ['date'], meters: ['initialDate'], bills: ['date','from','to'], opex: ['date'],
  maintenance: ['date'], equipment: ['purchaseDate','scrapDate','warranty'], bankAdj: ['date'], recons: ['date']
};
const DATE_LABELS = { date:'日期', startDate:'起租日', endDate:'到期日', terminatedAt:'解約日', completedAt:'完成合約日', terminateFeeDate:'違約金應收日',
  moveIn:'入住日', moveOut:'退租日', archivedAt:'移到歷史日', initialDate:'初始日期', from:'起日', to:'迄日', purchaseDate:'購入日',
  scrapDate:'報廢日', warranty:'保固到期', fromEnd:'續約前到期日', toEnd:'續約後到期日' };
function isDateStr(v){
  if(typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number), dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}
// 舊格式（第 1 階段以前）資料表的檢查：讀舊格式的資料、舊版本的備份時用
function validateTableV1(name, rows){
  if(!Array.isArray(rows)) return '內容不是資料列表';
  const rule = TABLE_RULES[name] || {}, seen = new Set();
  for(let i = 0; i < rows.length; i++){
    const r = rows[i], at = `第 ${i + 1} 筆`;
    if(!r || typeof r !== 'object' || Array.isArray(r)) return `${at}不是正確的資料`;
    if(r.id == null || r.id === '') return `${at}沒有編號（id）`;
    if(seen.has(r.id)) return `編號重複：${r.id}`;
    seen.add(r.id);
    for(const f of rule.num || []) if(typeof r[f] !== 'number' || !isFinite(r[f])) return `${at}（${r.id}）的${FIELD_LABELS[f] || f}不是數字：${JSON.stringify(r[f])}`;
    for(const f of rule.str || []) if(typeof r[f] !== 'string' || !r[f]) return `${at}（${r.id}）缺少${FIELD_LABELS[f] || f}`;
    if(name === 'readings' && r.swap && (typeof r.oldValue !== 'number' || !isFinite(r.oldValue))) return `${at}（${r.id}）是換表，但舊表最後度數不是數字：${JSON.stringify(r.oldValue)}`;
    if(name === 'meters' && !METER_STORES[r.kind]) return `${at}（${r.id}）的種類不對：${JSON.stringify(r.kind)}`;
    const dateErr = (label, v) => `${at}（${r.id}）的${label}格式不對：「${v}」，要像 2026-12-01`;
    for(const f of DATE_FIELDS[name] || []) if(r[f] != null && r[f] !== '' && !isDateStr(r[f])) return dateErr(DATE_LABELS[f] || f, r[f]);
    if(name === 'leases'){                                 // 合約裡的調價、續約紀錄也有日期
      for(const c of Array.isArray(r.rateChanges) ? r.rateChanges : []) if(!isDateStr(c && c.from)) return dateErr('調價生效日', c && c.from);
      for(const n of Array.isArray(r.renewals) ? r.renewals : []) for(const f of ['fromEnd','toEnd']) if(n && n[f] && !isDateStr(n[f])) return dateErr(DATE_LABELS[f], n[f]);
    }
  }
  return '';
}

// ---------- 狀態 ----------
//   mode：normal 正常／readonly 唯讀（有資料表讀不進來）／paused 暫停（資料在別的地方被改了）
const StoreState = {
  mode: 'normal',
  broken: [],          // 讀不進來的表：[{ table, label, error, raw }]
  loadedTables: {},    // 讀得進來的表（原樣，備份用）
  saving: false,
  saveError: null,     // 最近一次存檔失敗的錯誤（存成功就清掉）
  conflict: null,      // { table, label, ids, error }：別人先改了
  lastSavedAt: null,
  conn: null           // 跟資料庫的連線（本機沒有）：{ ok, at, error }；ok＝null 連線中
};
// 實作回報連線狀態（每次跟資料庫來回之後）：有變化才通知畫面
function setConn(ok, error){
  const prev = StoreState.conn;
  StoreState.conn = { ok, at: new Date(), error: ok ? '' : (error || '') };
  if(!prev || prev.ok !== ok || prev.error !== StoreState.conn.error) notifyStore();
}
// 別的地方改了資料：畫面可以決定直接重新讀進來（onExternalData 回傳 true），不行才暫停
let onExternalData = () => false;
let onStoreChange = () => {};                 // 畫面在 status.js 設定
const notifyStore = () => { try{ onStoreChange(); }catch(e){ console.error(e); } };
const canWrite = () => StoreState.mode === 'normal';

// ---------- 讀取：每張表各自讀、各自檢查，一張壞掉不影響其他張 ----------
let storeAdapter = null;
let confirmed = {};     // 確定已存進去的內容：表名 → Map(id → JSON)；save() 跟它比
// 確定已存進去的內容：只記還在的資料（刪掉的、異動紀錄不跟 data 比）
// 比對用的文字：欄位依名稱排序（資料庫讀回來的欄位順序跟程式產生的不同，內容一樣就要算一樣；第 6 階段 6c）
const sortKeys = v => Array.isArray(v) ? v.map(sortKeys)
  : v && typeof v === 'object' ? Object.keys(v).sort().reduce((o, k) => (o[k] = sortKeys(v[k]), o), {}) : v;
const rowJson = r => JSON.stringify(sortKeys(r));
const snapOf = tb => { const s = {}; Object.entries(tb).forEach(([t, rows]) => { if(t === 'audit_log') return; s[t] = new Map(rows.filter(r => !r.deleted_at).map(r => [r.id, rowJson(r)])); }); return s; };
/* ---------------------------------------------------------
   軟刪除、異動紀錄（第 5 階段 5a）
     刪除：資料表不真的刪掉那一筆，改成同一筆加上 deleted_at（刪除時間）；讀檔時看不到（fromTables 只讀還在的）
       同一個編號之後又出現（例如重新產生的應收）＝整筆蓋回去、deleted_at 拿掉
       真的刪掉的只有：過渡用的 legacy_docs、不在資料表規格裡的舊表（第 1 階段以前的格式）
     異動紀錄 audit_log：每次存檔，每一筆新增／修改／刪除記一筆（哪張表、哪一筆、誰、什麼時候、修改前後的整筆內容）
       只新增、不修改；不放進 data（需要時再讀）；應收明細（程式依合約、抄表算出來的）不記
       這台瀏覽器只留最近 AUDIT_KEEP 筆（接資料庫後全部保留）；刪掉的資料本身一直留在原本的表（deleted_at），不受影響
   --------------------------------------------------------- */
const AUDIT_SKIP = new Set(['charges', 'legacy_docs', 'audit_log']), AUDIT_KEEP = 5000;
// 已存進去、data 裡沒有的部分（備份、還原用；第 5 階段 5c）：各表刪掉的那幾筆（表名 → Map(id → 整筆)）、異動紀錄
const storeExtras = { deleted: {}, audit: [] };
function resetExtras(tb){
  storeExtras.deleted = {};
  Object.entries(tb || {}).forEach(([t, rows]) => { if(t === 'audit_log' || !Array.isArray(rows)) return;
    rows.forEach(r => { if(r && r.deleted_at) (storeExtras.deleted[t] = storeExtras.deleted[t] || new Map()).set(r.id, r); }); });
  storeExtras.audit = Array.isArray(tb && tb.audit_log) ? tb.audit_log.slice() : [];
}
const hardDelete = t => t === 'legacy_docs' || !SCHEMA[t];
// 異動紀錄的編號：隨機（不用時間，跨次開啟也不會重複；也不會動到其他資料用時間取的編號）
const auditId = () => 'au' + ((typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2));
function auditRow(t, id, action, before, after, at){
  const u = (typeof Auth !== 'undefined' && Auth.currentUser && Auth.currentUser()) || {};
  return { id: auditId(), table_name: t, row_id: String(id), action, changed_at: at,
           ...(u.id ? { changed_by: String(u.id) } : {}), ...(before ? { before } : {}), ...(after ? { after } : {}) };
}
const errText = e => (e && (e.name && e.name !== 'Error' ? e.name + '：' : '') + (e.message || String(e))) || '未知的錯誤';

async function load(){
  Object.assign(StoreState, { mode:'normal', broken:[], loadedTables:{}, saving:false, saveError:null, conflict:null, conn: null });
  confirmed = {};
  storeAdapter = STORAGE_ADAPTERS[CONFIG.storage];
  const fail = (table, e, raw) => StoreState.broken.push({ table, label: tableLabel(table), error: errText(e), raw: raw == null ? null : raw });
  if(!storeAdapter){ fail('_tables', new Error('找不到儲存方式：' + CONFIG.storage + '（請檢查 config.js）')); }
  else{
    let names = null;
    try{ await storeAdapter.init(); names = await storeAdapter.listTables(); }
    catch(e){ fail(e.table || '_tables', e, e.raw); }
    const v2 = isV2Tables(names || []);
    for(const t of names || []){
      try{
        const rows = await storeAdapter.loadTable(t);
        if(v2 && !SCHEMA[t]){                              // 新格式：轉換前留下的舊表（應該是空的）不用讀
          if(Array.isArray(rows) && !rows.length) continue;
          throw new Error('不認得的資料表（裡面還有資料）');
        }
        const problem = v2 ? validateRows(t, rows).slice(0, 3).join('；') : validateTableV1(t, rows);
        if(problem) throw new Error(problem);
        StoreState.loadedTables[t] = rows;
      }catch(e){
        let raw = null; try{ raw = await storeAdapter.rawTable(t); }catch(e2){}
        fail(t, e, raw);
      }
    }
    // 新格式：外鍵（指向別張表的編號）也要對得上；對不上的表當成損毀（唯讀），不要讓計算拿到斷掉的資料
    if(v2) for(const [t, rows] of Object.entries(StoreState.loadedTables)){
      const fk = validateRows(t, rows, StoreState.loadedTables).filter(x => x.includes('指向不存在'));
      if(fk.length){ delete StoreState.loadedTables[t]; fail(t, new Error(fk.slice(0, 3).join('；')), JSON.stringify(rows)); }
    }
    if(storeAdapter.onExternalChange) storeAdapter.onExternalChange(() => {
      if(StoreState.mode !== 'normal') return;
      if(onExternalData()) return;                   // 沒有沒存的修改、沒在填表單：直接讀最新的（第 6 階段）
      StoreState.mode = 'paused'; notifyStore();
    });
  }
  const tb = StoreState.loadedTables;
  confirmed = snapOf(tb);
  resetExtras(tb);
  if(StoreState.broken.length) StoreState.mode = 'readonly';     // 有表讀不進來：唯讀，不存任何東西（避免把那張表覆蓋掉）
  notifyStore();
  const empty = !Object.values(tb).some(rows => rows.length);
  if(empty && !StoreState.broken.length) return emptyData();
  const copy = JSON.parse(JSON.stringify(tb));               // 複製一份：畫面改 data 不會動到讀進來的原樣（備份用）
  const d = tablesToData(noLegacy() ? addLegacy(copy) : copy);   // 資料庫版：補上「舊資料轉換做過了」的記號（6d）
  // 舊格式的資料：轉成新架構後馬上存一次（confirmed 是舊格式的內容，存檔時會寫入新表、清空舊表）
  if(!isV2Tables(Object.keys(tb)) && canWrite()) setTimeout(() => { if(data) save(); }, 0);
  return normalizeData(guardMissingTables(d, StoreState.broken.map(b => b.table)));
}
// 資料表 → data：新格式（第 1 階段起）或舊格式都可以
const tablesToData = tb => isV2Tables(Object.keys(tb)) ? fromTables(tb) : fromTablesV1(tb);

/* ---------------------------------------------------------
   正式版（第 6 階段 6d）：資料庫不放過渡用的 legacy_docs 表、各表的 legacy 欄位（adapter 有 noLegacy）
     資料庫從空的開始、只有新版程式寫過 → 舊資料轉換全部做過了：
       讀進來：補上「轉換做過了」的記號（addLegacy），舊資料轉換（normalizeData）看到就不會再做
       存檔、備份：拿掉這些記號（stripLegacy）
     拿掉以後還有東西（例如 legacy 裡有放不進正式欄位的內容）：不拿掉，交給 adapter 擋下來
       （存檔失敗、畫面顯示原因），不會悄悄丟掉資料
   --------------------------------------------------------- */
const DONE_FLAGS = ['payDepositV', 'ledgerV', 'expPayV', 'equipExpV'];
const noLegacy = () => !!(storeAdapter && storeAdapter.noLegacy);
function stripLegacy(tb){
  if(Array.isArray(tb.legacy_docs)){
    const rest = tb.legacy_docs.filter(r => !(r && DONE_FLAGS.includes(r.id) && r.value && r.value.v === 1 && Object.keys(r).length === 2));
    if(rest.length) tb.legacy_docs = rest; else delete tb.legacy_docs;
  }
  (tb.settings || []).forEach(r => {
    if(!r || !r.legacy || r.legacy.billTypesLoan !== 1) return;
    const { billTypesLoan, ...st } = r.legacy;
    if(Object.keys(st).length) r.legacy = st; else delete r.legacy;
  });
  return tb;
}
function addLegacy(tb){
  tb.legacy_docs = DONE_FLAGS.map(id => ({ id, value: { v: 1 } }));
  (tb.settings || []).forEach(r => { if(r) r.legacy = { ...(r.legacy || {}), billTypesLoan: 1 }; });
  return tb;
}
// data → 要存的資料表（資料庫版拿掉過渡用的記號）
const tablesOf = d => { const tb = toTables(d); return noLegacy() ? stripLegacy(tb) : tb; };

// 目前的 data → 資料表（存檔、待存清單、備份都用這個）
//   第 3 階段起：應收明細、沖帳由程式產生，轉換前先更新（syncLedger）
function dataTables(){
  if(typeof syncLedger === 'function') syncLedger();
  return tablesOf(data);
}
// ---------- 存檔：待存清單＋自動重試 ----------
//   永遠拿「目前的 data」跟「確定已存進去的內容」比對 → 失敗的修改會一直留在待存清單，存成功才算數
const SAVE_RETRY_MS = 5000;
let flushPromise = null, flushing = false, flushAgain = false, retryTimer = null, forceNext = false;

function pendingOps(tbIn){
  if(!data) return { ops: [], count: 0, byTable: {} };
  const tb = tbIn || dataTables(), ops = [], byTable = {};
  let count = 0;
  const names = new Set([...Object.keys(tb), ...Object.keys(confirmed)]);
  names.forEach(t => {
    const prev = confirmed[t] || new Map(), rows = tb[t] || [], cur = new Set(), up = [];
    rows.forEach(r => {
      if(cur.has(r.id)) console.warn('資料表 ' + t + ' 有重複的 id：' + r.id);
      cur.add(r.id);
      const j = rowJson(r);
      if(prev.get(r.id) !== j) up.push({ row: r, json: j });
    });
    const gone = [...prev.keys()].filter(id => !cur.has(id));
    if(gone.length) ops.push({ op:'remove', t, ids: gone });
    if(up.length) ops.push({ op:'upsert', t, items: up });
    const n = gone.length + up.length;
    if(n){ byTable[t] = n; count += n; }
  });
  ops.sort((a, b) => tableRank(a.t) - tableRank(b.t));     // 被指向的表先寫（資料庫會檢查外鍵）
  return { ops, count, byTable };
}
const pendingCount = () => pendingOps().count;

function save(){
  if(!storeAdapter || !data) return Promise.resolve();
  if(!canWrite() || StoreState.conflict){ notifyStore(); return Promise.resolve(); }   // 唯讀／暫停／有衝突：一律不寫入（最後一道防線）
  return flushSave(true);
}
// start = true：開始存；沒給：只等目前這一輪存完（測試、登出、匯出前用）
function flushSave(start){
  if(!start) return flushPromise || Promise.resolve();
  // 正在存：記下「存完再存一輪」。用獨立的旗標判斷（沒東西要存時這一輪會當場結束，不能用 flushPromise 判斷）
  if(flushing){ flushAgain = true; return flushPromise; }
  flushing = true;
  clearTimeout(retryTimer);
  StoreState.saving = true;
  flushPromise = (async () => {
    try{
      do{
        flushAgain = false;
        const tb = dataTables();
        const problems = validateAll(tb);                    // 存檔前依資料表規格檢查：不符合的不存（程式有錯才會發生）
        if(problems.length){ const e = new Error('資料不符合資料表規格，這次沒有存檔：' + problems.slice(0, 3).join('；')); e.schema = problems; throw e; }
        const { ops } = pendingOps(tb);                      // 這一輪要存的（先算好，存的時候 data 再變也不影響）
        const opts = { force: forceNext }, at = new Date().toISOString(), audit = [];
        const was = (t, id) => { const j = confirmed[t] && confirmed[t].get(id); return j ? JSON.parse(j) : null; };
        for(const o of ops.filter(o => o.op === 'remove')){
          if(hardDelete(o.t)) await storeAdapter.remove(o.t, o.ids, opts);
          else{                                                                           // 軟刪除：同一筆加上刪除時間
            const tombs = o.ids.map(id => ({ ...was(o.t, id), deleted_at: at }));
            await storeAdapter.upsert(o.t, tombs, opts);
            const m = storeExtras.deleted[o.t] = storeExtras.deleted[o.t] || new Map(); tombs.forEach(r => m.set(r.id, r));
          }
          if(!AUDIT_SKIP.has(o.t) && SCHEMA[o.t]) o.ids.forEach(id => audit.push(auditRow(o.t, id, 'delete', was(o.t, id), null, at)));
          o.ids.forEach(id => confirmed[o.t] && confirmed[o.t].delete(id));
        }
        for(const o of ops.filter(o => o.op === 'upsert')){
          await storeAdapter.upsert(o.t, o.items.map(x => x.row), opts);
          if(storeExtras.deleted[o.t]) o.items.forEach(x => storeExtras.deleted[o.t].delete(x.row.id));   // 刪掉的又加回來
          if(!AUDIT_SKIP.has(o.t) && SCHEMA[o.t]) o.items.forEach(x => { const b = was(o.t, x.row.id); audit.push(auditRow(o.t, x.row.id, b ? 'update' : 'insert', b, x.row, at)); });
          confirmed[o.t] = confirmed[o.t] || new Map();
          o.items.forEach(x => confirmed[o.t].set(x.row.id, x.json));
        }
        if(audit.length) await appendAudit(audit);
        forceNext = false;
      }while(flushAgain && canWrite());
      StoreState.saveError = null;
      if(!pendingOps().count) StoreState.lastSavedAt = new Date();
    }catch(e){
      console.error(e);
      if(e && e.conflict){
        StoreState.conflict = { table: e.conflict.table, label: tableLabel(e.conflict.table), ids: e.conflict.ids || [], error: errText(e) };
      }else if(e && e.schema){
        StoreState.saveError = e;                            // 規格不符：重試也一樣，不自動重試
      }else{
        StoreState.saveError = e;
        retryTimer = setTimeout(() => { if(canWrite() && !StoreState.conflict) flushSave(true); }, SAVE_RETRY_MS);   // 每隔幾秒自動重試
      }
    }finally{
      StoreState.saving = false; flushing = false;
      notifyStore();
    }
  })();
  notifyStore();
  return flushPromise;
}
const retrySaveNow = () => { if(canWrite() && !StoreState.conflict) return flushSave(true); return Promise.resolve(); };
// 異動紀錄：接在最後（實作有 append 就用，沒有就用 upsert）
async function appendAudit(rows){
  if(storeAdapter.serverAudit){ storeExtras.audit = storeExtras.audit.concat(rows).slice(-AUDIT_KEEP); return; }   // 資料庫自己記（Supabase）：只留在這次開啟的備份用
  if(storeAdapter.append) await storeAdapter.append('audit_log', rows, AUDIT_KEEP);
  else await storeAdapter.upsert('audit_log', rows, {});
  storeExtras.audit = storeExtras.audit.concat(rows).slice(-AUDIT_KEEP);
}
// 讀異動紀錄（畫面用；不在 data 裡）
async function loadAudit(){
  try{ return (await storeAdapter.loadTable('audit_log')) || []; }catch(e){ return []; }
}
// 衝突：用我的覆蓋
function resolveConflictOverwrite(){ StoreState.conflict = null; forceNext = true; return flushSave(true); }

// ---------- 還原：用備份整個取代已存的資料 ----------
//   每張表先清空、再照備份裡的順序寫入（一般存檔只寫有變的那幾筆，刪掉又加回來的會排到最後，順序就跟備份不同了）
//   不管別的裝置有沒有改過（force）；中途失敗：記憶體裡已經是備份的內容，之後照常自動重試存檔
//   唯讀時（有表讀不進來）也可以：讀不進來的表不知道裡面有哪幾筆，所以用實作的 replaceTable 整張覆蓋
async function replaceAllTables(tb){
  await flushSave();                                     // 等目前這一輪存完
  const broken = StoreState.broken.map(b => b.table).filter(t => !t.startsWith('_'));
  const names = [...new Set([...Object.keys(confirmed), ...Object.keys(tb), ...broken])].sort((a, b) => tableRank(a) - tableRank(b));   // 被指向的表先寫
  try{
    for(const t of names){
      if(t === 'audit_log' && storeAdapter.serverAudit){ storeExtras.audit = (tb[t] || []).slice(); continue; }   // 資料庫的異動紀錄不能改：照常由資料庫記這次還原
      const rows = tb[t] || [];
      const alive = t === 'audit_log' ? null : new Map(rows.filter(r => !r.deleted_at).map(r => [r.id, rowJson(r)]));   // 確定已存的：只記還在的（5c）
      if(storeAdapter.replaceTable){ await storeAdapter.replaceTable(t, rows); if(alive) confirmed[t] = alive; continue; }
      const old = [...(confirmed[t] || new Map()).keys()];
      if(old.length){ await storeAdapter.remove(t, old, { force: true }); confirmed[t] = new Map(); }
      if(rows.length){ await storeAdapter.upsert(t, rows, { force: true }); if(alive) confirmed[t] = alive; }
    }
    StoreState.saveError = null; StoreState.conflict = null; StoreState.lastSavedAt = new Date();
  }catch(e){
    console.error(e); StoreState.saveError = e;
    retryTimer = setTimeout(() => { if(canWrite() && !StoreState.conflict) flushSave(true); }, SAVE_RETRY_MS);
  }
  notifyStore();
}

// ---------- 備份：讀得到的資料＋讀不進來那幾張表的原始內容 ----------
//   第 5 階段 5c 起（format 2）：tables 除了目前的資料，還有各表刪掉的那幾筆（deleted_at）、異動紀錄 audit_log → 一份完整的資料
//   舊的備份（沒有 format）照樣可以還原（從備份還原會自動轉換）
const BACKUP_FORMAT = 2;
function backupTables(){
  const tb = dataTables();
  Object.entries(storeExtras.deleted).forEach(([t, m]) => {
    if(!SCHEMA[t] || !m.size) return;
    const alive = new Set((tb[t] || []).map(r => r.id));
    tb[t] = [...(tb[t] || []), ...[...m.values()].filter(r => !alive.has(r.id))];   // 刪掉後還沒存進去就加回來的，以 data 為準
  });
  tb.audit_log = storeExtras.audit.slice();
  return tb;
}
function buildBackup(){
  return {
    app: '園後街套房管理', format: BACKUP_FORMAT, version: APP_VERSION, storage: CONFIG.storage, exportedAt: new Date().toISOString(),
    ...(noLegacy() ? { legacyFree: true } : {}),          // 資料庫版的備份：沒有過渡用的記號，還原時補上（6d）
    note: StoreState.broken.length ? '有資料表讀不進來：tables 是讀得到的資料，broken 是讀不進來那幾張表的原始內容'
      : '目前畫面上的資料（含還沒存進去的修改）＋刪掉的資料（deleted_at）＋異動紀錄（audit_log）',
    tables: StoreState.mode === 'readonly' || !data ? StoreState.loadedTables : backupTables(),
    broken: StoreState.broken.map(b => ({ table: b.table, label: b.label, error: b.error, raw: b.raw }))
  };
}

// ---------- 上傳的檔案 ----------
const Files = {
  put: (id, blob) => storeAdapter.files.put(id, blob),
  get: id => storeAdapter.files.get(id),
  del: id => storeAdapter.files.del(id)
};
