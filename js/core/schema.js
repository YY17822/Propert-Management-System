/* =========================================================
   資料表規格（新架構）：每張表有哪些欄位、型別、必填、外鍵
   ---------------------------------------------------------
   這份規格是唯一的依據：
     ・存檔前用它檢查每一筆資料（validateRows／validateAll）
     ・之後接 Supabase 時，用它產生建表 SQL
   欄位型別：
     id      編號（目前是文字；接 Supabase 時換成 uuid）
     text    文字            int   整數        num    數字（度數等）
     money   金額（最多小數兩位） date  日期 YYYY-MM-DD   ts   時間（ISO 字串）
     bool    是／否          json  JSON 物件    list   文字清單
     enum    只能是 opts 裡的值      ref  外鍵：to 指向哪張表
   共用欄位（每張表自動加上，不用寫）：id、created_at、updated_at、created_by、updated_by、deleted_at
     prop:true 的表另外有 property_id（屬於哪一棟）
   過渡欄位 legacy（json）：舊格式裡還沒搬到正式欄位的內容，轉回舊格式時用；之後的階段會一一搬完、拿掉
   ========================================================= */
const COMMON_COLS = {
  created_at: { type:'ts' }, updated_at: { type:'ts' },
  created_by: { type:'ref', to:'members' }, updated_by: { type:'ref', to:'members' },
  deleted_at: { type:'ts' },
  legacy:     { type:'json' }                  // 過渡用
};
const CYCLE_OPTS = ['month','quarter','year'], UTIL_OPTS = ['monthly','withRent','quarter','half'];
const SCHEMA = {
  // ---- 物件與房間 ----
  properties: { label:'物件', cols: {
    name:                 { type:'text', req:true },
    address:              { type:'text' },
    receiving_account_id: { type:'ref', to:'bank_accounts' },
    note:                 { type:'text' } } },
  rooms: { label:'房間', prop:true, cols: {
    code:         { type:'text', req:true },
    kind:         { type:'enum', req:true, opts:['suite','garage','common'] },
    sort_order:   { type:'int' },
    default_rent: { type:'money' },
    active:       { type:'bool', req:true },
    note:         { type:'text' } } },
  // ---- 房客與租約 ----
  tenants: { label:'房客', prop:true, cols: {
    name:            { type:'text', req:true },
    phone:           { type:'text' },
    emergency_name:  { type:'text' }, emergency_phone: { type:'text' },
    roommate_name:   { type:'text' }, roommate_phone:  { type:'text' },
    bank_name:       { type:'text' }, bank_account:    { type:'text' },
    archived:        { type:'bool' },              // 歷史房客（使用者按「移至歷史」）
    archived_at:     { type:'date' },              // 移到歷史日
    note:            { type:'text' } } },
  leases: { label:'租約', prop:true, cols: {
    tenant_id:          { type:'ref', to:'tenants', req:true },
    room_id:            { type:'ref', to:'rooms' },
    start_date:         { type:'date', req:true },
    end_date:           { type:'date' },
    rent:               { type:'money' },
    deposit:            { type:'money' },
    pay_cycle:          { type:'enum', opts:CYCLE_OPTS },
    util_mode:          { type:'enum', opts:UTIL_OPTS },
    elec_rate:          { type:'money' },
    water_rate:         { type:'money' },
    terminated_at:      { type:'date' },
    terminate_fee:      { type:'money' },
    terminate_fee_date: { type:'date' },
    terminate_note:     { type:'text' },
    completed_at:       { type:'date' },
    rent_adjust:        { type:'json' } } },        // 單期自訂房租：{ 期別: 金額 }（第 5 階段 5e 從過渡欄位搬過來）
  lease_rate_changes: { label:'租約調價', cols: {
    lease_id:       { type:'ref', to:'leases', req:true },
    kind:           { type:'enum', req:true, opts:['rent','elec','water'] },
    effective_from: { type:'date', req:true },
    rate:           { type:'money', req:true } } },
  lease_events: { label:'租約異動', labels: { effective_from:'生效日' }, cols: {
    lease_id:      { type:'ref', to:'leases', req:true },
    kind:          { type:'enum', req:true, opts:['renew','correct','terminate','util'] },   // util：合約期間變更水電收費方式
    event_date:    { type:'date' },
    effective_from:{ type:'date' },                // util：從哪天起算的抄表期間用新方式
    old_end_date:  { type:'date' }, new_end_date:  { type:'date' },
    new_rent:      { type:'money' },
    old_pay_cycle: { type:'enum', opts:CYCLE_OPTS }, new_pay_cycle: { type:'enum', opts:CYCLE_OPTS },
    old_util_mode: { type:'enum', opts:UTIL_OPTS },  new_util_mode: { type:'enum', opts:UTIL_OPTS },
    what:          { type:'text' }, reason: { type:'text' },
    note:          { type:'text' } } },
  stays: { label:'入住紀錄', prop:true, cols: {
    tenant_id:   { type:'ref', to:'tenants', req:true },
    room_id:     { type:'ref', to:'rooms' },
    lease_id:    { type:'ref', to:'leases' },
    move_in:     { type:'date' },
    move_out:    { type:'date' },
    needs_check: { type:'bool' } } },
  // ---- 水電 ----
  meters: { label:'電表／水表', prop:true, cols: {
    room_id:         { type:'ref', to:'rooms' },
    kind:            { type:'enum', req:true, opts:['elec','water'] },
    meter_no:        { type:'text' },
    initial_reading: { type:'num' },
    initial_date:    { type:'date' },
    active:          { type:'bool', req:true } } },
  meter_readings: { label:'抄表', cols: {
    meter_id:     { type:'ref', to:'meters', req:true },
    reading_date: { type:'date', req:true },
    reading:      { type:'num', req:true },
    is_swap:      { type:'bool', req:true },
    old_reading:  { type:'num' },
    is_settle:    { type:'bool' },                  // 每季、每半年結算：true＝手動勾結算、false＝手動取消；空白＝照預設（結算月的第一筆）
    note:         { type:'text' } } },
  // ---- 收入 ----
  charges: { label:'應收明細', prop:true, cols: {
    gen_key:          { type:'text' },              // 產生來源（rent|租約|期別起日、dep|租約、util|表|抄表…）；手動新增的沒有
    lease_id:         { type:'ref', to:'leases', req:true },
    tenant_id:        { type:'ref', to:'tenants', req:true },
    room_id:          { type:'ref', to:'rooms' },
    kind:             { type:'enum', req:true, opts:['rent','elec','water','deposit','deposit_deduct','penalty','other'] },
    period_from:      { type:'date' }, period_to: { type:'date' },
    due_date:         { type:'date', req:true },
    amount:           { type:'money', req:true },
    original_amount:  { type:'money' },
    adjust_note:      { type:'text' },
    meter_reading_id: { type:'ref', to:'meter_readings' },
    usage:            { type:'num' },
    rate:             { type:'money' },
    reminded_at:      { type:'ts' },
    description:      { type:'text' },
    frozen:           { type:'bool' } } },           // 已收款的應收，合約變更後使用者選「保持不變」：之後不再跟著合約更新、不再列入待確認
  payments: { label:'收款', prop:true, cols: {
    tenant_id:       { type:'ref', to:'tenants', req:true },
    lease_id:        { type:'ref', to:'leases' },
    pay_date:        { type:'date', req:true },
    amount:          { type:'money', req:true },
    method:          { type:'enum', opts:['轉帳','現金','其他'] },
    bank_account_id: { type:'ref', to:'bank_accounts' },
    ref_no:          { type:'text' },
    cleared:         { type:'bool' },
    note:            { type:'text' } } },
  payment_allocations: { label:'沖帳', cols: {
    payment_id: { type:'ref', to:'payments' },
    refund_id:  { type:'ref', to:'refunds' },
    charge_id:  { type:'ref', to:'charges', req:true },
    amount:     { type:'money', req:true } } },
  refunds: { label:'退款', prop:true, cols: {
    tenant_id:            { type:'ref', to:'tenants', req:true },
    lease_id:             { type:'ref', to:'leases' },
    refund_date:          { type:'date', req:true },
    kind:                 { type:'enum', req:true, opts:['deposit','over','other'] },
    deposit_amount:       { type:'money' },
    deduct_amount:        { type:'money' },
    deduct_note:          { type:'text' },
    offset_amount:        { type:'money' },
    transfer_amount:      { type:'money' },
    transfer_to_lease_id: { type:'ref', to:'leases' },
    payout:               { type:'money', req:true },
    method:               { type:'enum', opts:['轉帳','現金','其他','轉押金'] },
    bank_account_id:      { type:'ref', to:'bank_accounts' },
    cleared:              { type:'bool' },
    note:                 { type:'text' } } },
  // ---- 支出 ----
  expenses: { label:'支出', prop:true, cols: {
    category:        { type:'enum', req:true, opts:['maint','opex','bill','equipment'] },
    group_key:       { type:'text' },              // 使用者新增的大類別（4e 之後；category 是它比照的那一類）
    type:            { type:'text' },
    item:            { type:'text' },
    room_id:         { type:'ref', to:'rooms' },
    equipment_id:    { type:'ref', to:'equipment' },
    expense_date:    { type:'date' },
    period_from:     { type:'date' }, period_to: { type:'date' },
    usage:           { type:'num' },
    amount:          { type:'money' },             // 應付金額（第 3 階段起：已付多少由付款沖帳加總算出，不另外存）
    paid:            { type:'money' },             // 過渡：3b 以前存的已付金額。讀檔時轉成付款＋沖帳（migrateExpensePay），轉完就不再寫出
    vendor:          { type:'text' },
    bank_account_id: { type:'ref', to:'bank_accounts' },
    cleared:         { type:'bool' },              // 過渡：第 3 階段起對帳勾稽記在付款（expense_payments）
    note:            { type:'text' } } },
  expense_payments: { label:'支出付款', prop:true, labels: { pay_date:'付款日' }, cols: {
    pay_date:        { type:'date', req:true },
    amount:          { type:'money', req:true },
    method:          { type:'enum', opts:['轉帳','現金','其他'] },
    bank_account_id: { type:'ref', to:'bank_accounts' },
    vendor:          { type:'text' },
    cleared:         { type:'bool' },              // 過渡：對帳勾稽（3c 改成存摺餘額比對後拿掉）
    note:            { type:'text' } } },
  expense_allocations: { label:'支出沖帳', cols: {
    expense_payment_id: { type:'ref', to:'expense_payments', req:true },
    expense_id:         { type:'ref', to:'expenses', req:true },
    amount:             { type:'money', req:true } } },
  expense_templates: { label:'支出樣板', prop:true, cols: {
    name:     { type:'text', req:true },
    category: { type:'enum', req:true, opts:['maint','opex','bill','equipment'] },
    group_key: { type:'text' },                    // 使用者新增的大類別
    type:     { type:'text' },
    item:     { type:'text' },
    room_id:  { type:'ref', to:'rooms' },
    amount:   { type:'money' },
    vendor:   { type:'text' },
    note:     { type:'text' } } },
  equipment: { label:'設備', prop:true, cols: {
    room_id:        { type:'ref', to:'rooms' },
    name:           { type:'text', req:true },
    model:          { type:'text' },
    purchase_date:  { type:'date' },
    price:          { type:'money' },
    warranty_until: { type:'date' },
    status:         { type:'enum', req:true, opts:['inUse','scrapped'] },
    scrap_date:     { type:'date' },
    scrap_reason:   { type:'text' },
    cleared:        { type:'bool' },          // 過渡：設備購置還沒搬到支出前，對帳勾稽記在這裡
    note:           { type:'text' } } },
  // ---- 銀行對帳 ----
  bank_accounts: { label:'銀行帳戶', cols: {
    name:            { type:'text', req:true },
    bank_name:       { type:'text' },
    account_no:      { type:'text' },
    holder:          { type:'text' },
    opening_date:    { type:'date' },
    opening_balance: { type:'money' },
    active:          { type:'bool', req:true } } },
  bank_adjustments: { label:'對帳調整', cols: {
    bank_account_id: { type:'ref', to:'bank_accounts', req:true },
    adj_date:        { type:'date', req:true },
    item:            { type:'text' },
    amount:          { type:'money', req:true },
    reconciliation_id: { type:'ref', to:'reconciliations' },   // 由哪一次對帳補的（對帳時補差額）；手動記的其他收支沒有
    cleared:         { type:'bool' },              // 過渡：3c 起不再逐筆打勾（舊資料讀得進來，存檔時不再寫）
    note:            { type:'text' } } },
  reconciliations: { label:'對帳紀錄', cols: {
    bank_account_id: { type:'ref', to:'bank_accounts', req:true },
    recon_date:      { type:'date', req:true },
    bank_balance:    { type:'money', req:true },
    book_balance:    { type:'money' },             // 對帳當時的帳上餘額（補差額之前）；3c 以前的紀錄沒有
    note:            { type:'text' } } },
  // ---- 筆記與檔案（全部物件共用） ----
  // 全系統設定（第 5 階段 5e；以前放在 legacy_docs 的 settings）：只有一筆（id app）
  app_settings: { label:'全系統設定', cols: {
    note_only_pinned: { type:'bool' },         // 筆記本：只看釘選
    note_compact:     { type:'bool' },         // 筆記本：精簡顯示
    misc_compress:    { type:'bool' },         // 雜項檔案：大照片自動壓縮
    exp_cats:         { type:'json' },         // 支出大類別（名稱、順序、停用、新增的）
    last_backup_at:   { type:'ts' },           // 上次下載備份的時間（資料庫版；第 6 階段 6d 備份提醒）
    backup_remind_days: { type:'int' } } },    // 幾天沒備份就提醒（0＝不提醒；沒設＝7 天）
  notes: { label:'備忘錄', cols: {
    title:   { type:'text' },
    content: { type:'text' },
    color:   { type:'text' },
    pinned:  { type:'bool' } } },
  files: { label:'檔案', cols: {
    category:     { type:'enum', req:true, opts:['contract','misc','photo'] },
    title:        { type:'text' },
    storage_path: { type:'text', req:true },
    file_name:    { type:'text' },
    mime_type:    { type:'text' },
    size:         { type:'int' },
    thumb:        { type:'text' },
    room_id:      { type:'ref', to:'rooms' },
    tenant_id:    { type:'ref', to:'tenants' },
    lease_id:     { type:'ref', to:'leases' },
    equipment_id: { type:'ref', to:'equipment' },
    sign_date:    { type:'date' }, end_date: { type:'date' },
    uploaded_on:  { type:'date' },             // 上傳日（第 6 階段 6d；以前放在 legacy）
    uploaded_ms:  { type:'num' },              // 上傳時間（毫秒，排序用）
    note:         { type:'text' } } },
  // ---- 設定與系統 ----
  settings: { label:'設定', prop:true, cols: {
    remind_days_before: { type:'int' },
    overdue_days_after: { type:'int' },
    lease_remind_days:  { type:'int' },
    tpl_upcoming:       { type:'text' },
    tpl_overdue:        { type:'text' },
    bill_types:         { type:'list' },
    opex_types:         { type:'list' },
    maint_types:        { type:'list' } } },
  members: { label:'使用者', cols: {
    user_id:      { type:'text', req:true },
    display_name: { type:'text', req:true },
    email:        { type:'text', req:true },
    active:       { type:'bool', req:true } } },
  audit_log: { label:'異動紀錄', cols: {
    table_name: { type:'text', req:true },
    row_id:     { type:'text', req:true },
    action:     { type:'enum', req:true, opts:['insert','update','delete'] },
    changed_at: { type:'ts', req:true },
    changed_by: { type:'ref', to:'members' },
    before:     { type:'json' }, after: { type:'json' } } },
  // ---- 過渡用：舊格式的零散資料（提醒已讀、轉換版本等），之後的階段搬完就拿掉 ----
  legacy_docs: { label:'舊格式零散資料（過渡）', cols: {
    value: { type:'json' } } }
};
// 每張表完整的欄位（含共用欄位）
function columnsOf(table){
  const s = SCHEMA[table]; if(!s) return null;
  return { id: { type:'id', req:true }, ...(s.prop ? { property_id: { type:'ref', to:'properties', req:true } } : {}), ...s.cols, ...COMMON_COLS };
}
const SCHEMA_TABLES = Object.keys(SCHEMA);
// 資料庫（Supabase）不放的過渡用東西（第 6 階段 6d 正式版清理）：legacy_docs 表、每張表的 legacy 欄位
//   資料庫從空的開始、只有新版程式寫過，舊資料轉換都做過了；本機版、舊的備份照常用（storage.js 的 stripLegacy／addLegacy）
const DB_TABLES = SCHEMA_TABLES.filter(t => t !== 'legacy_docs');
const dbColumnsOf = t => { const c = columnsOf(t); if(c) delete c.legacy; return c; };
// 寫入的順序：被指向的表先寫（資料庫會檢查外鍵；第 6 階段 6c）
const SCHEMA_ORDER = (() => {
  const out = [], seen = new Set();
  const visit = t => { if(seen.has(t)) return; seen.add(t);
    Object.values(columnsOf(t)).forEach(c => { if(c.type === 'ref' && c.to !== t && SCHEMA[c.to]) visit(c.to); }); out.push(t); };
  SCHEMA_TABLES.forEach(visit);
  return out;
})();
const tableRank = t => { const i = SCHEMA_ORDER.indexOf(t); return i < 0 ? SCHEMA_ORDER.length : i; };

// ---------- 檢查 ----------
const isDateText = v => {
  if(typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number), dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
};
const TYPE_CHECK = {
  id:    v => typeof v === 'string' && v !== '',
  text:  v => typeof v === 'string',
  int:   v => Number.isInteger(v),
  num:   v => typeof v === 'number' && isFinite(v),
  money: v => typeof v === 'number' && isFinite(v) && Math.abs(Math.round(v * 100) - v * 100) < 1e-6,
  date:  isDateText,
  ts:    v => typeof v === 'string' && !isNaN(Date.parse(v)),
  bool:  v => typeof v === 'boolean',
  json:  v => v !== null && typeof v === 'object',
  list:  v => Array.isArray(v) && v.every(x => typeof x === 'string'),
  enum:  v => typeof v === 'string',
  ref:   v => typeof v === 'string' && v !== ''
};
const TYPE_MSG = { id:'不是正確的編號', text:'不是文字', int:'不是整數', num:'不是數字', money:'不是數字', date:'格式不對，要像 2026-12-01',
  ts:'不是正確的時間', bool:'不是「是／否」', json:'不是正確的內容', list:'不是文字清單', enum:'不是文字', ref:'不是正確的編號' };
// 欄位的中文名稱（錯誤訊息用；沒列到的顯示欄位名稱）
const COL_LABELS = {
  name:'名稱', code:'房號', kind:'種類', tenant_id:'房客', lease_id:'租約', room_id:'房間', meter_id:'所屬的表', payment_id:'收款', charge_id:'應收',
  refund_id:'退款', equipment_id:'設備', bank_account_id:'銀行帳戶', property_id:'物件', receiving_account_id:'收款帳戶', transfer_to_lease_id:'轉入的租約',
  start_date:'起租日', end_date:'到期日', terminated_at:'解約日', completed_at:'完成合約日', terminate_fee_date:'違約金應收日',
  move_in:'入住日', move_out:'退租日', initial_date:'初始日期', reading_date:'抄表日', pay_date:'收款日', refund_date:'退款日',
  expense_date:'日期', period_from:'起日', period_to:'迄日', purchase_date:'購入日', scrap_date:'報廢日', warranty_until:'保固到期',
  adj_date:'日期', recon_date:'對帳日', effective_from:'調價生效日', event_date:'日期', old_end_date:'續約前到期日', new_end_date:'續約後到期日',
  due_date:'應收日', reconciliation_id:'對帳紀錄', book_balance:'帳上餘額', gen_key:'產生來源', frozen:'不跟著合約更新', sign_date:'簽約日', last_backup_at:'上次下載備份', backup_remind_days:'備份提醒天數', uploaded_on:'上傳日', uploaded_ms:'上傳時間（排序用）', opening_date:'期初日', archived_at:'移到歷史日', archived:'歷史房客',
  amount:'金額', payout:'退款金額', rent:'月租', deposit:'押金', rate:'單價', reading:'度數', old_reading:'舊表最後度數', initial_reading:'初始度數',
  price:'價格', paid:'已付（舊）', expense_payment_id:'支出付款', expense_id:'支出', bank_balance:'存摺餘額', opening_balance:'期初餘額', category:'類別', status:'狀態', storage_path:'檔案位置',
  // 異動紀錄的畫面用（第 5 階段 5b）
  method:'方式', note:'備註', phone:'電話', emergency_name:'緊急聯絡人', emergency_phone:'緊急聯絡人電話', roommate_name:'同住人', roommate_phone:'同住人電話',
  bank_name:'銀行', bank_account:'帳號', account_no:'帳號', holder:'戶名', address:'地址', active:'使用中', sort_order:'順序', default_rent:'標準月租',
  pay_cycle:'繳費週期', util_mode:'水電收費方式', elec_rate:'電費單價', water_rate:'水費單價', terminate_fee:'違約金', terminate_note:'解約說明',
  item:'項目', type:'子類別', vendor:'對象／廠商', usage:'用量', title:'標題', content:'內容', color:'顏色', pinned:'釘選', model:'型號', scrap_reason:'報廢原因',
  description:'說明', original_amount:'原本金額', adjust_note:'調整說明', reminded_at:'上次提醒', what:'更正內容', reason:'原因',
  old_pay_cycle:'續約前繳費週期', new_pay_cycle:'續約後繳費週期', old_util_mode:'續約前水電收費', new_util_mode:'續約後水電收費', new_rent:'續約後月租',
  deduct_amount:'押金扣款', deduct_note:'扣款說明', offset_amount:'抵扣欠款', transfer_amount:'轉到新合約', deposit_amount:'押金', is_swap:'換表', is_settle:'結算', needs_check:'待確認',
  remind_days_before:'應收日前幾天提醒', overdue_days_after:'超過幾天催繳', lease_remind_days:'租約到期前幾天提醒', tpl_upcoming:'繳費提醒訊息', tpl_overdue:'催繳訊息',
  bill_types:'帳單類別', opex_types:'管銷類別', maint_types:'維護整修類別', group_key:'大類別', file_name:'檔名', mime_type:'檔案類型', size:'大小', thumb:'縮圖',
  full_name:'名稱', initial:'初始度數'
};
const colLabel = (k, table) => (table && SCHEMA[table] && SCHEMA[table].labels && SCHEMA[table].labels[k]) || COL_LABELS[k] || k;   // 表有自己的名稱（labels）就用它
// 檢查一張表：回傳問題清單（空陣列＝沒問題）
//   all：所有表（檢查外鍵用；沒給就不檢查外鍵）
function validateRows(table, rows, all){
  const cols = columnsOf(table), out = [];
  if(!cols) return [`沒有這張表：${table}`];
  if(!Array.isArray(rows)) return ['內容不是資料列表'];
  const label = SCHEMA[table].label, seen = new Set(), idSets = {};
  // 外鍵只算還在的資料（第 5 階段起刪除＝標記 deleted_at）：跟以前真的刪掉時一樣，還在的資料不能指向刪掉的；刪掉的那幾筆本身不檢查外鍵
  const idsOf = t => idSets[t] || (idSets[t] = new Set(((all && all[t]) || []).filter(r => r && !r.deleted_at).map(r => r && r.id)));
  rows.forEach((r, i) => {
    const at = `第 ${i + 1} 筆${r && r.id ? `（${r.id}）` : ''}`;   // 表名由呼叫的地方加（validateAll、畫面上的提示）
    if(!r || typeof r !== 'object' || Array.isArray(r)){ out.push(`${at}不是正確的資料`); return; }
    if(r.id == null || r.id === ''){ out.push(`${at}沒有編號（id）`); return; }
    if(seen.has(r.id)) out.push(`${at}編號重複`);
    seen.add(r.id);
    for(const k of Object.keys(r)) if(!cols[k]) out.push(`${at}有不認得的欄位 ${k}`);
    for(const [k, c] of Object.entries(cols)){
      const v = r[k];
      if(v == null){ if(c.req) out.push(`${at}缺少${colLabel(k, table)}`); continue; }
      if(!TYPE_CHECK[c.type](v)){
        out.push(c.type === 'date' ? `${at}的${colLabel(k, table)}格式不對：「${v}」，要像 2026-12-01` : `${at}的${colLabel(k, table)}${TYPE_MSG[c.type]}：${JSON.stringify(v).slice(0, 40)}`);
        continue;
      }
      if(c.type === 'enum' && !c.opts.includes(v)) out.push(`${at}的${colLabel(k, table)}不是可用的選項：${JSON.stringify(v)}（可用：${c.opts.join('、')}）`);
      // 外鍵：指向的那張表有給（讀得進來）才檢查；讀不進來的表不知道裡面有什麼，不連帶判定別張表損毀
      if(c.type === 'ref' && all && all[c.to] && c.to !== 'members' && !r.deleted_at && !idsOf(c.to).has(v)) out.push(`${at}的${colLabel(k, table)}指向不存在的${SCHEMA[c.to].label}：${v}`);
    }
  });
  return out;
}
// 指向不存在資料的外鍵：選填的清空，必填的整筆拿掉（像資料庫的 ON DELETE SET NULL／CASCADE）
//   用在「不完整的備份」還原：缺了的表是空的，其他表指向它的編號已經沒有意義
function dropDangling(tb){
  let changed = true;
  while(changed){                                    // 拿掉一筆可能讓別的表又斷掉（例如拿掉抄表 → 應收），重複到沒有變化
    changed = false;
    for(const [t, rows] of Object.entries(tb)){
      const cols = columnsOf(t); if(!cols) continue;
      const keep = [];
      for(const r of rows){
        let drop = false;
        for(const [k, c] of Object.entries(cols)){
          if(c.type !== 'ref' || c.to === 'members' || r[k] == null || !tb[c.to]) continue;
          if(tb[c.to].some(x => x.id === r[k])) continue;
          if(c.req){ drop = true; break; }
          delete r[k]; changed = true;
        }
        if(drop) changed = true; else keep.push(r);
      }
      tb[t] = keep;
    }
  }
  return tb;
}
function validateAll(tb){
  const out = [];
  for(const t of Object.keys(tb)) out.push(...validateRows(t, tb[t], tb).map(x => `${SCHEMA[t] ? SCHEMA[t].label : t}：${x}`));
  return out;
}
