/* =========================================================
   新舊格式互轉（第 1 階段的過渡層）
   ---------------------------------------------------------
   計算和畫面還在用「舊格式」的 data（tenants、leases、maintenance、opex、bills…）；
   存檔時轉成新架構的資料表（js/core/schema.js），讀檔時轉回舊格式。
     toTables(d)    舊格式 data → 新架構資料表
     fromTables(tb) 新架構資料表 → 舊格式 data
   保證不掉資料：每一筆「轉過去再轉回來」，跟原本不一樣的欄位自動記在那一筆的 legacy，轉回來時套回去。
     legacy 裡剩下的東西＝還沒搬到正式欄位的內容（例如租金單期調整 rentAdjust、收款的「其中押金」），之後的階段會搬完。
   第 2 階段起，記憶體裡的格式也逐步改成跟資料表一樣的分法（upgradeShape）：
     支出合併（data.expenses）、租約調價／續約／更正（data.leaseRateChanges、data.leaseEvents）、
     物件、房間、銀行帳戶（data.properties、data.rooms、data.bankAccounts）
   第 3 階段：應收明細、沖帳（data.charges、data.allocations）
   還沒用到的新表（使用者、異動紀錄）放在 data.v2。
   ========================================================= */
const DEFAULT_PROPERTY = 'P1', DEFAULT_ACCOUNT = 'BA1';
const roomRowId = code => 'room:' + code;   // 預設房間的編號

// 物件、房間、銀行帳戶：沒有的話建立預設值（第一棟「園後街」、房間清單、收租帳戶）
//   第 1 階段的記憶體格式（放在 data.v2、資料表的欄位名稱）→ 搬出來；舊格式的收款帳號（設定）、期初（data.bank）→ 收款帳戶
function ensureCore(d){
  const v = d.v2 = d.v2 || {};
  const plain = { roomId: () => null, roomCode: () => '' };
  [['properties', 'properties'], ['rooms', 'rooms'], ['bank_accounts', 'bankAccounts']].forEach(([from, to]) => {
    if(Array.isArray(v[from]) && v[from].length && !(Array.isArray(d[to]) && d[to].length))
      d[to] = v[from].map(r => { const { bank, ...st } = r.legacy || {}; return unpackRow(SPEC[to], { ...r, legacy: Object.keys(st).length ? st : null }, plain); });
    delete v[from];
  });
  if(!Array.isArray(d.properties) || !d.properties.length)
    d.properties = [{ id: DEFAULT_PROPERTY, name: '園後街', receivingAccountId: DEFAULT_ACCOUNT }];
  if(!Array.isArray(d.rooms) || !d.rooms.length)
    d.rooms = [...DEFAULT_ROOMS, '公共區域'].map((code, i) => ({ id: roomRowId(code), propertyId: d.properties[0].id, code,
      kind: code === '車庫' ? 'garage' : code === '公共區域' ? 'common' : 'suite', sortOrder: i + 1, active: true }));
  if(!Array.isArray(d.bankAccounts) || !d.bankAccounts.length)
    d.bankAccounts = [{ id: DEFAULT_ACCOUNT, name: '收租帳戶', active: true }];
  // 應收明細、沖帳（第 3 階段起在 data.charges、data.allocations；以前放在 data.v2，一直是空的）
  if(!Array.isArray(d.charges)) d.charges = [];
  if(!Array.isArray(d.allocations)) d.allocations = [];
  if(!Array.isArray(d.expensePayments)) d.expensePayments = [];          // 支出付款、支出沖帳（第 3 階段 3b）
  if(!Array.isArray(d.expenseAllocations)) d.expenseAllocations = [];
  delete v.charges; delete v.payment_allocations;
  ['members', 'audit_log'].forEach(t => { if(!Array.isArray(v[t])) v[t] = []; });
  const P = d.properties[0], A = d.bankAccounts.find(a => a.id === P.receivingAccountId) || d.bankAccounts[0];
  const s = d.settings || {};
  [['bankName', 'bankName'], ['bankAccount', 'accountNo'], ['bankHolder', 'holder']].forEach(([o, n]) => {
    if(has(s, o)){ if(A[n] == null) A[n] = s[o]; delete s[o]; } });
  if(d.bank && typeof d.bank === 'object'){
    if(has(d.bank, 'startDate') && A.openingDate == null) A.openingDate = d.bank.startDate;
    if(has(d.bank, 'openingBalance') && A.openingBalance == null) A.openingBalance = d.bank.openingBalance;
  }
  delete d.bank;
  return d;
}

// ---------- 欄位轉換 ----------
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const CONV = {
  t:   { to: v => v == null ? null : (typeof v === 'string' ? v : String(v)), from: v => v },          // 文字
  d:   { to: v => v === '' || v == null ? null : v, from: v => v },                                     // 日期：空白 → null
  n:   { to: v => typeof v === 'number' ? v : (v === '' || v == null || !isFinite(Number(v)) ? null : Number(v)), from: v => v },  // 數字
  b:   { to: v => v == null ? null : !!v, from: v => v },                                               // 是／否
  ref: { to: v => v === '' || v == null ? null : String(v), from: v => v },                             // 編號
  l:   { to: v => Array.isArray(v) ? v.map(String) : null, from: v => v },                              // 文字清單
  o:   { to: v => v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length ? v : null, from: v => v },   // 物件（JSON）：空的 {} 不存
  j:   { to: v => v == null ? null : v, from: v => v }                                                  // JSON（陣列、物件照存）
};
// spec：[新欄位, 舊欄位, 轉換]
//   轉換 r＝房號（舊：房號文字，新：房間編號）
//   後面加 0（例如 d0）：舊格式空白時存的是 ''，轉回來時 null → ''
//   r全棟：沒有指定房間＝舊格式的「全棟」
const isRoomConv = c => /^r(0|全棟)?$/.test(c);
function mapTo(spec, o, ctx){
  const row = {};
  for(const [col, key, c] of spec){
    const base = isRoomConv(c) ? 'r' : c.replace(/0$/, '');
    const v = base === 'r' ? ctx.roomId(o[key]) : CONV[base].to(o[key]);
    if(v != null) row[col] = v;
  }
  return row;
}
function mapFrom(spec, row, ctx){
  const o = {};
  for(const [col, key, c] of spec){
    if(row[col] == null){
      if(c === 'o0') o[key] = {};                        // 物件：空的 → {}
      else if(c.endsWith('0')) o[key] = '';
      else if(c === 'r全棟') o[key] = '全棟';
      continue;
    }
    o[key] = isRoomConv(c) ? ctx.roomCode(row[col]) : CONV[c.replace(/0$/, '')].from(row[col]);
  }
  return o;
}
// 不掉資料：比對原本的 o 和轉回來的 back，不一樣的記下來（$absent＝原本沒有這個欄位）
//   skip：由別的表處理的欄位（例如租約的調價紀錄），只記「原本有沒有這個欄位」
function stashOf(o, back, skip = []){
  const st = {};
  for(const k of skip) if(!has(o, k)) (st.$absent = st.$absent || []).push(k);
  for(const k of new Set([...Object.keys(o), ...Object.keys(back)])){
    if(skip.includes(k)) continue;
    if(!has(o, k)){ (st.$absent = st.$absent || []).push(k); continue; }
    if(JSON.stringify(back[k]) !== JSON.stringify(o[k])) st[k] = o[k];
  }
  return Object.keys(st).length ? st : null;
}
function applyStash(o, st){
  if(!st) return o;
  for(const [k, v] of Object.entries(st)) if(k !== '$absent') o[k] = v;
  (st.$absent || []).forEach(k => delete o[k]);
  return o;
}
// 租約異動用哪一組欄位：更正、變更水電收費方式、其他（續約）
const eventSpec = kind => kind === 'correct' ? SPEC.corrections : kind === 'util' ? SPEC.utilChanges : SPEC.renewals;
// 一般的一筆：舊 → 新（含 legacy）
function packRow(spec, o, ctx, extra = {}, skip = []){
  const row = { id: String(o.id), ...extra, ...mapTo(spec, o, ctx) };
  const back = { id: o.id, ...mapFrom(spec, row, ctx) };
  const st = stashOf(o, back, skip);
  if(st) row.legacy = st;
  return row;
}
const unpackRow = (spec, row, ctx) => applyStash({ id: row.id, ...mapFrom(spec, row, ctx) }, row.legacy);

// ---------- 各表的欄位對照 ----------
const SPEC = {
  tenants: [['name','name','t'],['phone','phone','t'],['emergency_name','emergencyName','t'],['emergency_phone','emergencyPhone','t'],
            ['roommate_name','roommateName','t'],['roommate_phone','roommatePhone','t'],['bank_name','bankName','t'],['bank_account','bankAccount','t'],
            ['archived','archived','b'],['archived_at','archivedAt','d'],['note','note','t']],
  leases:  [['tenant_id','tenantId','ref'],['room_id','roomId','r0'],['start_date','startDate','d'],['end_date','endDate','d'],['rent','rent','n'],
            ['deposit','deposit','n0'],['pay_cycle','payCycle','t'],['util_mode','utilMode','t'],['elec_rate','elecRate','n0'],['water_rate','waterRate','n0'],
            ['terminated_at','terminatedAt','d'],['terminate_fee','terminateFee','n'],['terminate_fee_date','terminateFeeDate','d'],
            ['terminate_note','terminateNote','t'],['completed_at','completedAt','d'],['rent_adjust','rentAdjust','o0']],
  rateChanges: [['lease_id','leaseId','ref'],['kind','kind','t'],['effective_from','from','d'],['rate','rate','n']],
  renewals:    [['lease_id','leaseId','ref'],['kind','kind','t'],['event_date','date','d'],['old_end_date','fromEnd','d'],['new_end_date','toEnd','d'],['new_rent','rent','n0'],
                ['old_pay_cycle','prevPayCycle','t'],['new_pay_cycle','payCycle','t'],['old_util_mode','prevUtilMode','t'],['new_util_mode','utilMode','t'],['note','note','t']],
  corrections: [['lease_id','leaseId','ref'],['kind','kind','t'],['event_date','date','d'],['what','what','t'],['reason','reason','t']],
  utilChanges: [['lease_id','leaseId','ref'],['kind','kind','t'],['event_date','date','d'],['effective_from','from','d'],
                ['old_util_mode','prevUtilMode','t'],['new_util_mode','utilMode','t'],['note','note','t']],
  stays:   [['tenant_id','tenantId','ref'],['room_id','roomId','r'],['lease_id','leaseId','ref'],['move_in','moveIn','d'],['move_out','moveOut','d0'],['needs_check','needsCheck','b']],
  meters:  [['initial_reading','initial','n'],['initial_date','initialDate','d']],
  readings:[['reading_date','date','d'],['reading','value','n'],['old_reading','oldValue','n'],['is_settle','settle','b'],['note','note','t']],
  payments:[['tenant_id','tenantId','ref'],['lease_id','leaseId','ref'],['pay_date','date','d'],['amount','amount','n'],['method','method','t'],['note','note','t']],
  refunds: [['tenant_id','tenantId','ref'],['lease_id','leaseId','ref'],['refund_date','date','d'],['kind','kind','t'],['deposit_amount','deposit','n'],
            ['deduct_amount','deduct','n'],['deduct_note','deductNote','t'],['offset_amount','offset','n'],['transfer_amount','transfer','n'],
            ['transfer_to_lease_id','transferTo','ref'],['payout','payout','n'],['method','method','t'],['note','note','t']],
  maintenance: [['category','category','t'],['group_key','group','t'],['type','type','t'],['item','item','t'],['room_id','location','r'],['equipment_id','equipmentId','ref0'],['expense_date','date','d'],
                ['amount','amount','n'],['paid','paid','n'],['vendor','vendor','t'],['note','note','t']],
  opex:    [['category','category','t'],['group_key','group','t'],['type','type','t'],['item','item','t'],['expense_date','date','d'],['amount','amount','n'],['paid','paid','n'],['vendor','vendor','t'],['note','note','t']],
  bills:   [['category','category','t'],['type','type','t'],['room_id','location','r全棟'],['period_from','from','d'],['period_to','to','d'],['expense_date','date','d'],['usage','usage','n0'],
            ['amount','amount','n'],['paid','paid','n'],['vendor','vendor','t'],['note','note','t']],
  maintTemplates: [['category','category','t'],['group_key','group','t'],['name','name','t'],['type','type','t'],['item','item','t'],['room_id','location','r'],['amount','amount','n'],['vendor','vendor','t'],['note','note','t']],
  opexTemplates:  [['category','category','t'],['group_key','group','t'],['name','name','t'],['type','type','t'],['item','item','t'],['amount','amount','n'],['vendor','vendor','t'],['note','note','t']],
  equipment: [['room_id','location','r'],['name','name','t'],['model','model','t'],['purchase_date','purchaseDate','d'],['price','price','n'],
              ['warranty_until','warranty','d0'],['status','status','t'],['scrap_date','scrapDate','d'],['scrap_reason','scrapReason','t'],['note','note','t']],
  bankAdj: [['bank_account_id','bankAccountId','ref'],['adj_date','date','d'],['item','item','t'],['amount','amount','n'],['reconciliation_id','reconId','ref'],['note','note','t']],
  recons:  [['bank_account_id','bankAccountId','ref'],['recon_date','date','d'],['bank_balance','bankBalance','n'],['book_balance','bookBalance','n'],['note','note','t']],
  notes:   [['title','title','t'],['content','content','t'],['color','color','t'],['pinned','pinned','b'],['created_at','createdAt','t'],['updated_at','updatedAt','t']],
  appSettings: [['note_only_pinned','noteOnlyPinned','b'],['note_compact','noteCompact','b'],['misc_compress','miscCompress','b'],['exp_cats','expCats','j'],
                 ['last_backup_at','lastBackupAt','t'],['backup_remind_days','backupRemindDays','n']],
  files:   [['title','title','t'],['storage_path','fileId','t'],['file_name','fileName','t'],['mime_type','fileType','t'],['size','fileSize','n'],
            ['thumb','thumb','t'],['sign_date','signDate','d'],['end_date','endDate','d'],['uploaded_on','uploadedAt','d'],['uploaded_ms','uploadedTs','n'],['note','note','t']],
  settings:[['remind_days_before','remindDaysBefore','n'],['overdue_days_after','overdueDaysAfter','n'],['lease_remind_days','leaseRemindDays','n'],
            ['tpl_upcoming','tplUpcoming','t'],['tpl_overdue','tplOverdue','t'],['bill_types','billTypes','l'],['opex_types','opexTypes','l'],
            ['maint_types','maintTypes','l']],
  properties:   [['name','name','t'],['address','address','t'],['receiving_account_id','receivingAccountId','ref'],['note','note','t']],
  rooms:        [['property_id','propertyId','ref'],['code','code','t'],['kind','kind','t'],['sort_order','sortOrder','n'],['default_rent','defaultRent','n'],
                 ['active','active','b'],['note','note','t']],
  charges:      [['gen_key','genKey','t'],['lease_id','leaseId','ref'],['tenant_id','tenantId','ref'],['room_id','roomId','r'],['kind','kind','t'],
                 ['period_from','periodFrom','d'],['period_to','periodTo','d'],['due_date','dueDate','d'],['amount','amount','n'],
                 ['original_amount','originalAmount','n'],['adjust_note','adjustNote','t'],['meter_reading_id','meterReadingId','ref'],
                 ['usage','usage','n'],['rate','rate','n'],['reminded_at','remindedAt','t'],['description','description','t'],['frozen','frozen','b']],
  expensePayments:    [['pay_date','date','d'],['amount','amount','n'],['method','method','t'],['bank_account_id','bankAccountId','ref'],['vendor','vendor','t'],['note','note','t']],
  expenseAllocations: [['expense_payment_id','paymentId','ref'],['expense_id','expenseId','ref'],['amount','amount','n']],
  allocations:  [['payment_id','paymentId','ref'],['refund_id','refundId','ref'],['charge_id','chargeId','ref'],['amount','amount','n']],
  bankAccounts: [['name','name','t'],['bank_name','bankName','t'],['account_no','accountNo','t'],['holder','holder','t'],
                 ['opening_date','openingDate','d'],['opening_balance','openingBalance','n'],['active','active','b']]
};
// 支出的 paid：3b 以前存的已付金額（過渡）。讀進來給 migrateExpensePay 轉成付款＋沖帳；轉完記憶體裡沒有 paid，存檔時就不會寫出
// 支出、樣板、檔案：舊格式分成好幾張，新架構合成一張，用 category 分（欄位對照依 category）
const EXPENSE_SOURCES = [['maintenance','maint'], ['opex','opex'], ['bills','bill']];
const TEMPLATE_SOURCES = [['maintTemplates','maint'], ['opexTemplates','opex']];
const EXPENSE_SPEC = { maint: 'maintenance', opex: 'opex', bill: 'bills', equipment: 'maintenance' };
const TEMPLATE_SPEC = { maint: 'maintTemplates', opex: 'opexTemplates', bill: 'opexTemplates', equipment: 'maintTemplates' };
// 舊的記憶體格式 → 目前的格式（第 2 階段起）：維護整修、管銷、帳單合成 data.expenses；兩種樣板合成 data.expenseTemplates
// 設定分成這棟、全系統（第 4 階段 4d）：
//   以前全部在 data.settings（資料表 settings 只有第一棟那一筆，畫面偏好放在那一筆的 legacy）
//   → 這棟的設定搬到 data.propertySettings[第一棟]；畫面偏好（SYSTEM_SETTING_KEYS）留在 data.settings
//   讀檔時每一棟的設定那一筆若還帶著畫面偏好（4c 以前存的），也搬到 data.settings；每一棟都有一份設定（可以是空的）
function splitSettings(d){
  const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
  const s = d.settings = isObj(d.settings) ? d.settings : {};
  const ps = d.propertySettings = isObj(d.propertySettings) ? d.propertySettings : {};
  const P = d.properties[0].id;
  Object.keys(s).forEach(k => {
    if(SYSTEM_SETTING_KEYS.includes(k)) return;
    const t = ps[P] = ps[P] || {};
    if(!has(t, k)) t[k] = s[k];
    delete s[k];
  });
  Object.values(ps).forEach(t => SYSTEM_SETTING_KEYS.forEach(k => { if(isObj(t) && has(t, k)){ if(!has(s, k)) s[k] = t[k]; delete t[k]; } }));
  d.properties.forEach(p => { if(!isObj(ps[p.id])) ps[p.id] = { billTypesLoan: 1 }; });   // 新的一棟：類別清單用預設值（已經有「貸款利息」）
  return d;
}
function upgradeShape(d){
  ensureCore(d);
  splitSettings(d);
  if(EXPENSE_SOURCES.some(([src]) => Array.isArray(d[src]))){
    d.expenses = (d.expenses || []).concat(...EXPENSE_SOURCES.map(([src, category]) => (d[src] || []).map(x => ({ id: x.id, category, ...x }))));
    EXPENSE_SOURCES.forEach(([src]) => delete d[src]);
  }
  if(TEMPLATE_SOURCES.some(([src]) => Array.isArray(d[src]))){
    d.expenseTemplates = (d.expenseTemplates || []).concat(...TEMPLATE_SOURCES.map(([src, category]) => (d[src] || []).map(x => ({ id: x.id, category, ...x }))));
    TEMPLATE_SOURCES.forEach(([src]) => delete d[src]);
  }
  if(!Array.isArray(d.expenses)) d.expenses = [];
  if(!Array.isArray(d.expenseTemplates)) d.expenseTemplates = [];
  // 租約裡的調價、續約、更正 → data.leaseRateChanges、data.leaseEvents
  //   編號照舊；只有不同租約用了同一個編號（例如範例資料的 c1）才在前面加上租約編號
  if(!Array.isArray(d.leaseRateChanges)) d.leaseRateChanges = [];
  if(!Array.isArray(d.leaseEvents)) d.leaseEvents = [];
  const seen = {};
  (d.leases || []).forEach(l => ['rateChanges', 'renewals', 'corrections'].forEach(k => (Array.isArray(l[k]) ? l[k] : [])
    .forEach(c => { const g = k === 'rateChanges' ? 'r' : 'e'; seen[g + c.id] = (seen[g + c.id] || 0) + 1; })));
  [...d.leaseRateChanges.map(c => 'r' + c.id), ...d.leaseEvents.map(e => 'e' + e.id)].forEach(k => { seen[k] = (seen[k] || 0) + 1; });
  (d.leases || []).forEach(l => {
    const own = (id, g) => seen[g + id] > 1 && !String(id).startsWith(l.id + '|') ? l.id + '|' + id : id;
    if(Array.isArray(l.rateChanges)) l.rateChanges.forEach(c => d.leaseRateChanges.push({ ...c, id: own(c.id, 'r'), leaseId: l.id }));
    if(Array.isArray(l.renewals)) l.renewals.forEach(n => d.leaseEvents.push({ ...n, id: own(n.id, 'e'), leaseId: l.id, kind: 'renew' }));
    if(Array.isArray(l.corrections)) l.corrections.forEach(c => d.leaseEvents.push({ ...c, id: own(c.id, 'e'), leaseId: l.id, kind: 'correct' }));
    delete l.rateChanges; delete l.renewals; delete l.corrections;
  });
  return d;
}
const FILE_SOURCES = [['contracts','contract'], ['misc','misc']];
// 對帳勾稽（舊：data.reconCleared 編號清單；新：各表的 cleared 欄位）
const CLEARED_TABLES = ['payments', 'refunds', 'expenses', 'expense_payments', 'equipment', 'bank_adjustments'];
// 舊格式裡由上面處理掉的頂層欄位；其他頂層欄位（提醒已讀、轉換版本…）放 legacy_docs
const HANDLED_KEYS = ['tenants','leases','leaseRateChanges','leaseEvents','stays','payments','refunds','expenses','expenseTemplates',
  'equipment','bankAdj','recons','notes','contracts','misc','meters','waterMeters','settings','bank','reconCleared','v2',
  'properties','rooms','bankAccounts','charges','allocations','expensePayments','expenseAllocations','propertySettings'];
const APP_SETTINGS_ID = 'app';   // 全系統設定只有一筆

// 房間的轉換（4c 起記憶體裡也是房間編號）：存檔時記憶體的值 → 房間編號（舊資料還是房號的也認得）；讀檔時照原樣
function modelCtx(rooms){
  const byCode = new Map(), ids = new Set();
  (rooms || []).forEach(r => { ids.add(r.id); if(!byCode.has(r.code)) byCode.set(r.code, r.id); });
  return { roomId: v => !v ? null : ids.has(v) ? v : (byCode.get(v) || null), roomCode: id => id || '' };
}

// ---------- 舊格式 data → 新架構資料表 ----------
function toTables(d){
  upgradeShape(d);
  const ctx = modelCtx(d.rooms), R = propertyResolver(d);
  const A = d.bankAccounts.find(a => a.id === d.properties[0].receivingAccountId) || d.bankAccounts[0];
  // 每一筆屬於哪一棟（第 4 階段 4d）：自己記 propertyId 的（房客、支出、樣板、支出付款、設備）拿出來放 property_id；其他的跟著房間、房客算
  const own = pid => ({ property_id: pid });
  const packOwned = (spec, x, pid, extra = {}) => { const { propertyId, ...rest } = x; return packRow(spec, rest, ctx, { ...own(pid), ...extra }); };
  const cleared = new Set(d.reconCleared || []);
  const clr = id => cleared.has(id) ? { cleared: true } : {};
  const tb = {};
  SCHEMA_TABLES.forEach(t => tb[t] = []);
  tb.properties = d.properties.map(x => packRow(SPEC.properties, x, ctx));
  tb.rooms = d.rooms.map(x => packRow(SPEC.rooms, x, ctx));
  tb.bank_accounts = d.bankAccounts.map(x => packRow(SPEC.bankAccounts, x, ctx));
  tb.members = d.v2.members.map(r => ({ ...r }));
  delete tb.audit_log;                                   // 異動紀錄不在 data 裡，存檔時另外接在最後（第 5 階段 5a）
  tb.charges = d.charges.map(x => packRow(SPEC.charges, x, ctx, own(R.charge(x))));
  tb.payment_allocations = d.allocations.map(x => packRow(SPEC.allocations, x, ctx));
  // 設定：每一棟一筆（收款帳號在銀行帳戶）；全系統的設定（畫面偏好）放 legacy_docs 的 settings
  tb.settings = d.properties.map(p => {
    const s = d.propertySettings[p.id] || {};
    const row = { id: 'S-' + p.id, ...own(p.id), ...mapTo(SPEC.settings, s, ctx) };
    const st = stashOf(s, mapFrom(SPEC.settings, row, ctx));
    if(st) row.legacy = st;
    return row;
  });
  // 房客目前住哪間（roomId）、最後住的房間（lastRoomId）由入住紀錄推算，不存（讀檔時再算出來）
  tb.tenants = (d.tenants || []).map(t => { const { roomId, lastRoomId, ...rest } = t; return packOwned(SPEC.tenants, rest, R.tenant(t)); });
  // 租約＋調價、續約、更正
  tb.leases = (d.leases || []).map(l => packRow(SPEC.leases, l, ctx, own(R.lease(l))));
  tb.lease_rate_changes = d.leaseRateChanges.map(c => packRow(SPEC.rateChanges, c, ctx));
  tb.lease_events = d.leaseEvents.map(e => packRow(eventSpec(e.kind), e, ctx));
  tb.stays = (d.stays || []).map(x => packRow(SPEC.stays, x, ctx, own(R.stay(x))));
  // 電表、水表、抄表（沒有任何內容的表不存，需要時畫面會再建立）
  [['elec', d.meters], ['water', d.waterMeters]].forEach(([kind, store]) => {
    // 依房間順序存（4c 起鍵是房間編號，不像房號會自動照數字排；不在房間清單的表排最後）
    const order = id => { const i = (d.rooms || []).findIndex(r => r.id === id); return i < 0 ? Infinity : i; };
    Object.entries(store || {}).map((e, i) => [e, order(ctx.roomId(e[0])), i]).sort((a, b) => a[1] - b[1] || a[2] - b[2]).map(x => x[0]).forEach(([code, m]) => {
      m = m || {};
      const { readings, ...rest } = m;
      if((rest.initial === '' || rest.initial == null) && !rest.initialDate && !(readings || []).length && Object.keys(rest).length <= 1) return;
      const id = kind + ':' + meterKey(ctx.roomId(code) || code), room = ctx.roomId(code);   // 表的編號：elec:房號（4c 以前的房間）
      const row = { id, ...own(R.meter(room || code)), ...(room ? { room_id: room } : {}), kind, active: true, ...mapTo(SPEC.meters, m, ctx) };
      const st = stashOf(m, mapFrom(SPEC.meters, row, ctx), ['readings']) || {};
      if(!room) st.$code = code;                                   // 房號不在房間清單裡：記下原本的房號
      if(Object.keys(st).length) row.legacy = st;
      tb.meters.push(row);
      (readings || []).forEach(r => {
        const rr = { id: id + '|' + r.id, meter_id: id, is_swap: !!r.swap, ...mapTo(SPEC.readings, r, ctx) };
        const back = { id: r.id, ...mapFrom(SPEC.readings, rr, ctx), ...(rr.is_swap ? { swap: true } : {}) };
        const st2 = stashOf(r, back);
        if(st2) rr.legacy = st2;
        tb.meter_readings.push(rr);
      });
    });
  });
  tb.payments = (d.payments || []).map(x => packRow(SPEC.payments, x, ctx, { ...own(R.payment(x)), ...clr(x.id) }));
  tb.refunds = (d.refunds || []).map(x => packRow(SPEC.refunds, x, ctx, { ...own(R.refund(x)), ...clr(x.id) }));
  tb.expenses = d.expenses.map(x => packOwned(SPEC[EXPENSE_SPEC[x.category] || 'maintenance'], x, R.expense(x), clr(x.id)));
  tb.expense_payments = d.expensePayments.map(x => packOwned(SPEC.expensePayments, x, R.expensePayment(x), clr(x.id)));
  tb.expense_allocations = d.expenseAllocations.map(x => packRow(SPEC.expenseAllocations, x, ctx));
  tb.expense_templates = d.expenseTemplates.map(x => packOwned(SPEC[TEMPLATE_SPEC[x.category] || 'maintTemplates'], x, R.template(x)));
  tb.equipment = (d.equipment || []).map(x => packOwned(SPEC.equipment, x, R.equipment(x), clr(x.id)));
  tb.bank_adjustments = (d.bankAdj || []).map(x => packRow(SPEC.bankAdj, x, ctx, { bank_account_id: A.id, ...clr(x.id) }));
  tb.reconciliations = (d.recons || []).map(x => packRow(SPEC.recons, x, ctx, { bank_account_id: A.id }));
  tb.notes = (d.notes || []).map(x => packRow(SPEC.notes, x, ctx));
  FILE_SOURCES.forEach(([src, category]) => (d[src] || []).forEach(x => {
    const row = packRow(SPEC.files, x, ctx, { category });
    if(row.storage_path == null){ row.storage_path = row.id; row.legacy = { ...(row.legacy || {}), $noFileId: true }; }
    tb.files.push(row);
  }));
  // 其他頂層欄位（提醒已讀、轉換版本…）
  Object.keys(d).forEach(k => {
    if(HANDLED_KEYS.includes(k) || d[k] === undefined) return;
    tb.legacy_docs.push({ id: k, value: { v: d[k] } });
  });
  // 全系統設定（5e 起是正式的表 app_settings，一筆；以前放 legacy_docs 的 settings）
  if(d.settings && Object.keys(d.settings).length){
    const s = d.settings, row = { id: APP_SETTINGS_ID, ...mapTo(SPEC.appSettings, s, ctx) }, st = stashOf(s, mapFrom(SPEC.appSettings, row, ctx));
    if(st) row.legacy = st;
    tb.app_settings = [row];
  }
  return tb;
}

// ---------- 新架構資料表 → 舊格式 data ----------
function fromTables(tb){
  const T = t => (tb[t] || []).filter(r => !r.deleted_at);
  const ctx = modelCtx(T('rooms'));
  const d = { v2: { members: T('members'), audit_log: [] } };   // 異動紀錄不讀進 data（第 5 階段 5a）
  // 物件、房間、銀行帳戶（第 1 階段存的銀行帳戶 legacy.bank 是當時舊格式的期初，已經不用）
  d.properties = T('properties').map(r => unpackRow(SPEC.properties, r, ctx));
  d.rooms = T('rooms').map(r => unpackRow(SPEC.rooms, r, ctx));
  d.bankAccounts = T('bank_accounts').map(r => { const { bank, ...st } = r.legacy || {}; return unpackRow(SPEC.bankAccounts, { ...r, legacy: Object.keys(st).length ? st : null }, ctx); });
  ensureCore(d);
  const A = d.bankAccounts.find(a => a.id === d.properties[0].receivingAccountId) || d.bankAccounts[0];
  const cleared = [];
  const note = (row, x) => { if(row.cleared) cleared.push(row.id); return x; };
  // 設定：每一棟一筆 → data.propertySettings；全系統的設定在 legacy_docs 的 settings（下面）
  const owned = (r, o) => { if(r.property_id) o.propertyId = r.property_id; return o; };   // 自己記 propertyId 的表
  d.propertySettings = {};
  T('settings').forEach(r => { d.propertySettings[r.property_id || d.properties[0].id] = applyStash(mapFrom(SPEC.settings, r, ctx), r.legacy); });
  d.tenants = T('tenants').map(r => owned(r, unpackRow(SPEC.tenants, r, ctx)));
  // 租約、調價、續約、更正
  const CHILD_KEYS = ['rateChanges', 'renewals', 'corrections'];   // 第 1 階段記在 $absent 的這幾個欄位，第 2 階段起不在租約裡了
  d.leases = T('leases').map(r => {
    let st = r.legacy;
    if(st && st.$absent){ const ab = st.$absent.filter(k => !CHILD_KEYS.includes(k)); st = { ...st }; if(ab.length) st.$absent = ab; else delete st.$absent; }
    return unpackRow(SPEC.leases, { ...r, legacy: st && Object.keys(st).length ? st : null }, ctx);
  });
  d.leaseRateChanges = T('lease_rate_changes').map(r => unpackRow(SPEC.rateChanges, r, ctx));
  d.leaseEvents = T('lease_events').map(r => unpackRow(eventSpec(r.kind), r, ctx));
  d.stays = T('stays').map(r => unpackRow(SPEC.stays, r, ctx));
  // 房客目前住哪間：還沒退租的入住紀錄（第一筆）；畫面程式還在讀 t.roomId，讀檔時算好放上去
  const openRoom = new Map();
  d.stays.forEach(s => { if(!s.moveOut && !s.needsCheck && !openRoom.has(s.tenantId)) openRoom.set(s.tenantId, s.roomId || ''); });
  d.tenants.forEach(t => { const { roomId, lastRoomId, ...rest } = t; Object.keys(t).forEach(k => delete t[k]); Object.assign(t, rest, { roomId: openRoom.get(rest.id) || '' }); });
  // 電表、水表、抄表
  d.meters = {}; d.waterMeters = {};
  const readingsOf = new Map();
  T('meter_readings').forEach(r => { if(!readingsOf.has(r.meter_id)) readingsOf.set(r.meter_id, []); readingsOf.get(r.meter_id).push(r); });
  T('meters').forEach(r => {
    const code = (r.legacy && r.legacy.$code) || r.room_id;          // 記憶體裡用房間編號當鍵（4c 起）
    const { $code, ...st } = r.legacy || {};
    const m = applyStash({ ...mapFrom(SPEC.meters, r, ctx),
      readings: (readingsOf.get(r.id) || []).map(x => applyStash({ id: x.id.slice(r.id.length + 1), ...mapFrom(SPEC.readings, x, ctx), ...(x.is_swap ? { swap: true } : {}) }, x.legacy)) }, st);
    (r.kind === 'water' ? d.waterMeters : d.meters)[code] = m;
  });
  d.charges = T('charges').map(r => unpackRow(SPEC.charges, r, ctx));
  d.allocations = T('payment_allocations').map(r => unpackRow(SPEC.allocations, r, ctx));
  d.payments = T('payments').map(r => note(r, unpackRow(SPEC.payments, r, ctx)));
  d.refunds = T('refunds').map(r => note(r, unpackRow(SPEC.refunds, r, ctx)));
  d.expenses = T('expenses').map(r => note(r, owned(r, unpackRow(SPEC[EXPENSE_SPEC[r.category] || 'maintenance'], r, ctx))));
  d.expensePayments = T('expense_payments').map(r => note(r, owned(r, unpackRow(SPEC.expensePayments, r, ctx))));
  d.expenseAllocations = T('expense_allocations').map(r => unpackRow(SPEC.expenseAllocations, r, ctx));
  d.expenseTemplates = T('expense_templates').map(r => owned(r, unpackRow(SPEC[TEMPLATE_SPEC[r.category] || 'maintTemplates'], r, ctx)));
  d.equipment = T('equipment').map(r => note(r, owned(r, unpackRow(SPEC.equipment, r, ctx))));
  d.bankAdj = T('bank_adjustments').map(r => note(r, unpackRow(SPEC.bankAdj, r, ctx)));
  d.recons = T('reconciliations').map(r => unpackRow(SPEC.recons, r, ctx));
  d.notes = T('notes').map(r => unpackRow(SPEC.notes, r, ctx));
  FILE_SOURCES.forEach(([src, category]) => { d[src] = T('files').filter(r => r.category === category).map(r => {
    const { $noFileId, ...st } = r.legacy || {};
    const o = applyStash({ id: r.id, ...mapFrom(SPEC.files, r, ctx) }, st);
    if($noFileId) delete o.fileId;
    return o;
  }); });
  d.reconCleared = cleared;
  T('legacy_docs').forEach(r => { d[r.id] = r.value ? r.value.v : undefined; });
  if(!d.settings || typeof d.settings !== 'object') d.settings = {};
  const aRow = T('app_settings')[0];                    // 全系統設定（5e 起）；舊的 legacy_docs settings 也讀（上面），有的話以這張為準
  if(aRow) Object.assign(d.settings, applyStash(mapFrom(SPEC.appSettings, aRow, ctx), aRow.legacy));
  return d;
}
const isV2Tables = names => names.includes('properties') || names.includes('legacy_docs');
