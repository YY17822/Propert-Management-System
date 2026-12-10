/* =========================================================
   新舊格式互轉（第 1 階段的過渡層）
   ---------------------------------------------------------
   計算和畫面還在用「舊格式」的 data（tenants、leases、maintenance、opex、bills…）；
   存檔時轉成新架構的資料表（js/core/schema.js），讀檔時轉回舊格式。
     toTables(d)    舊格式 data → 新架構資料表
     fromTables(tb) 新架構資料表 → 舊格式 data
   保證不掉資料：每一筆「轉過去再轉回來」，跟原本不一樣的欄位自動記在那一筆的 legacy，轉回來時套回去。
     legacy 裡剩下的東西＝還沒搬到正式欄位的內容（例如租金單期調整 rentAdjust、收款的「其中押金」），之後的階段會搬完。
   新架構才有的表（物件、房間、銀行帳戶、應收、沖帳、使用者、異動紀錄）放在 data.v2，舊的計算不會用到。
   ========================================================= */
const DEFAULT_PROPERTY = 'P1', DEFAULT_ACCOUNT = 'BA1';
const roomRowId = code => 'room:' + code;

// 新架構才有的表：沒有的話建立預設值（第一棟「園後街」、房間清單、收租帳戶）
function ensureV2(d){
  const v = d.v2 = d.v2 || {};
  if(!Array.isArray(v.properties) || !v.properties.length)
    v.properties = [{ id: DEFAULT_PROPERTY, name: '園後街', receiving_account_id: DEFAULT_ACCOUNT }];
  if(!Array.isArray(v.rooms) || !v.rooms.length)
    v.rooms = [...ROOMS, '公共區域'].map((code, i) => ({ id: roomRowId(code), property_id: DEFAULT_PROPERTY, code,
      kind: code === '車庫' ? 'garage' : code === '公共區域' ? 'common' : 'suite', sort_order: i + 1, active: true }));
  if(!Array.isArray(v.bank_accounts) || !v.bank_accounts.length)
    v.bank_accounts = [{ id: DEFAULT_ACCOUNT, name: '收租帳戶', active: true }];
  ['charges', 'payment_allocations', 'members', 'audit_log'].forEach(t => { if(!Array.isArray(v[t])) v[t] = []; });
  return v;
}

// ---------- 欄位轉換 ----------
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const CONV = {
  t:   { to: v => v == null ? null : (typeof v === 'string' ? v : String(v)), from: v => v },          // 文字
  d:   { to: v => v === '' || v == null ? null : v, from: v => v },                                     // 日期：空白 → null
  n:   { to: v => typeof v === 'number' ? v : (v === '' || v == null || !isFinite(Number(v)) ? null : Number(v)), from: v => v },  // 數字
  b:   { to: v => v == null ? null : !!v, from: v => v },                                               // 是／否
  ref: { to: v => v === '' || v == null ? null : String(v), from: v => v },                             // 編號
  l:   { to: v => Array.isArray(v) ? v.map(String) : null, from: v => v }                               // 文字清單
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
      if(c.endsWith('0')) o[key] = '';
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
            ['roommate_name','roommateName','t'],['roommate_phone','roommatePhone','t'],['bank_name','bankName','t'],['bank_account','bankAccount','t'],['note','note','t']],
  leases:  [['tenant_id','tenantId','ref'],['room_id','roomId','r0'],['start_date','startDate','d'],['end_date','endDate','d'],['rent','rent','n'],
            ['deposit','deposit','n0'],['pay_cycle','payCycle','t'],['util_mode','utilMode','t'],['elec_rate','elecRate','n0'],['water_rate','waterRate','n0'],
            ['terminated_at','terminatedAt','d'],['terminate_fee','terminateFee','n'],['terminate_fee_date','terminateFeeDate','d'],
            ['terminate_note','terminateNote','t'],['completed_at','completedAt','d']],
  rateChanges: [['kind','kind','t'],['effective_from','from','d'],['rate','rate','n']],
  renewals:    [['event_date','date','d'],['old_end_date','fromEnd','d'],['new_end_date','toEnd','d'],['new_rent','rent','n0'],
                ['old_pay_cycle','prevPayCycle','t'],['new_pay_cycle','payCycle','t'],['old_util_mode','prevUtilMode','t'],['new_util_mode','utilMode','t'],['note','note','t']],
  corrections: [['event_date','date','d'],['what','what','t'],['reason','reason','t']],
  stays:   [['tenant_id','tenantId','ref'],['room_id','roomId','r'],['lease_id','leaseId','ref'],['move_in','moveIn','d'],['move_out','moveOut','d0'],['needs_check','needsCheck','b']],
  meters:  [['initial_reading','initial','n'],['initial_date','initialDate','d']],
  readings:[['reading_date','date','d'],['reading','value','n'],['old_reading','oldValue','n'],['note','note','t']],
  payments:[['tenant_id','tenantId','ref'],['lease_id','leaseId','ref'],['pay_date','date','d'],['amount','amount','n'],['method','method','t'],['note','note','t']],
  refunds: [['tenant_id','tenantId','ref'],['lease_id','leaseId','ref'],['refund_date','date','d'],['kind','kind','t'],['deposit_amount','deposit','n'],
            ['deduct_amount','deduct','n'],['deduct_note','deductNote','t'],['offset_amount','offset','n'],['transfer_amount','transfer','n'],
            ['transfer_to_lease_id','transferTo','ref'],['payout','payout','n'],['method','method','t'],['note','note','t']],
  maintenance: [['type','type','t'],['item','item','t'],['room_id','location','r'],['equipment_id','equipmentId','ref0'],['expense_date','date','d'],
                ['amount','amount','n'],['paid','paid','n'],['vendor','vendor','t'],['note','note','t']],
  opex:    [['type','type','t'],['item','item','t'],['expense_date','date','d'],['amount','amount','n'],['paid','paid','n'],['vendor','vendor','t'],['note','note','t']],
  bills:   [['type','type','t'],['room_id','location','r全棟'],['period_from','from','d'],['period_to','to','d'],['expense_date','date','d'],['usage','usage','n0'],
            ['amount','amount','n'],['paid','paid','n'],['vendor','vendor','t'],['note','note','t']],
  maintTemplates: [['name','name','t'],['type','type','t'],['item','item','t'],['room_id','location','r'],['amount','amount','n'],['vendor','vendor','t'],['note','note','t']],
  opexTemplates:  [['name','name','t'],['type','type','t'],['item','item','t'],['amount','amount','n'],['vendor','vendor','t'],['note','note','t']],
  equipment: [['room_id','location','r'],['name','name','t'],['model','model','t'],['purchase_date','purchaseDate','d'],['price','price','n'],
              ['warranty_until','warranty','d0'],['status','status','t'],['scrap_date','scrapDate','d'],['scrap_reason','scrapReason','t'],['note','note','t']],
  bankAdj: [['adj_date','date','d'],['item','item','t'],['amount','amount','n'],['note','note','t']],
  recons:  [['recon_date','date','d'],['bank_balance','bankBalance','n'],['note','note','t']],
  notes:   [['title','title','t'],['content','content','t'],['color','color','t'],['pinned','pinned','b']],
  files:   [['title','title','t'],['storage_path','fileId','t'],['file_name','fileName','t'],['mime_type','fileType','t'],['size','fileSize','n'],
            ['thumb','thumb','t'],['sign_date','signDate','d'],['end_date','endDate','d'],['note','note','t']],
  settings:[['remind_days_before','remindDaysBefore','n'],['overdue_days_after','overdueDaysAfter','n'],['lease_remind_days','leaseRemindDays','n'],
            ['tpl_upcoming','tplUpcoming','t'],['tpl_overdue','tplOverdue','t'],['bill_types','billTypes','l'],['opex_types','opexTypes','l']],
  account: [['bank_name','bankName','t'],['account_no','bankAccount','t'],['holder','bankHolder','t']],
  bank:    [['opening_date','startDate','d'],['opening_balance','openingBalance','n']]
};
// 支出、樣板、檔案：舊格式分成好幾張，新架構合成一張，用 category 分
const EXPENSE_SOURCES = [['maintenance','maint'], ['opex','opex'], ['bills','bill']];
const TEMPLATE_SOURCES = [['maintTemplates','maint'], ['opexTemplates','opex']];
const FILE_SOURCES = [['contracts','contract'], ['misc','misc']];
// 對帳勾稽（舊：data.reconCleared 編號清單；新：各表的 cleared 欄位）
const CLEARED_TABLES = ['payments', 'refunds', 'expenses', 'equipment', 'bank_adjustments'];
// 舊格式裡由上面處理掉的頂層欄位；其他頂層欄位（提醒已讀、轉換版本…）放 legacy_docs
const HANDLED_KEYS = ['tenants','leases','stays','payments','refunds','maintenance','opex','bills','maintTemplates','opexTemplates',
  'equipment','bankAdj','recons','notes','contracts','misc','meters','waterMeters','settings','bank','reconCleared','v2'];

function modelCtx(v2){
  const byCode = new Map(), byId = new Map();
  (v2.rooms || []).forEach(r => { byCode.set(r.code, r.id); byId.set(r.id, r.code); });
  return { roomId: code => (code && byCode.get(code)) || null, roomCode: id => byId.get(id) || '' };
}

// ---------- 舊格式 data → 新架構資料表 ----------
function toTables(d){
  const v2 = ensureV2(d), ctx = modelCtx(v2), P = v2.properties[0].id;
  const A = (v2.properties[0].receiving_account_id && v2.bank_accounts.find(a => a.id === v2.properties[0].receiving_account_id)) || v2.bank_accounts[0];
  const prop = { property_id: P };
  const cleared = new Set(d.reconCleared || []);
  const clr = id => cleared.has(id) ? { cleared: true } : {};
  const tb = {};
  SCHEMA_TABLES.forEach(t => tb[t] = []);
  tb.properties = v2.properties.map(r => ({ ...r }));
  tb.rooms = v2.rooms.map(r => ({ ...r }));
  ['charges', 'payment_allocations', 'members', 'audit_log'].forEach(t => tb[t] = v2[t].map(r => ({ ...r })));
  // 銀行帳戶：收款帳號（舊：設定）、期初（舊：bank）
  const s = d.settings || {}, b = d.bank || {};
  tb.bank_accounts = v2.bank_accounts.map(a => {
    if(a.id !== A.id) return { ...a };
    const row = { id: a.id, name: a.name, active: a.active, ...mapTo(SPEC.account, s, ctx), ...mapTo(SPEC.bank, b, ctx) };
    const st = stashOf(b, mapFrom(SPEC.bank, row, ctx));
    if(st) row.legacy = { bank: st };
    return row;
  });
  // 設定（收款帳號已經放到銀行帳戶）
  {
    const row = { id: 'S-' + P, ...prop, ...mapTo(SPEC.settings, s, ctx) };
    const back = { ...mapFrom(SPEC.settings, row, ctx), ...mapFrom(SPEC.account, tb.bank_accounts.find(a => a.id === A.id), ctx) };
    const st = stashOf(s, back);
    if(st) row.legacy = st;
    tb.settings = [row];
  }
  tb.tenants = (d.tenants || []).map(t => packRow(SPEC.tenants, t, ctx, prop));
  // 租約＋調價、續約、更正
  (d.leases || []).forEach(l => {
    tb.leases.push(packRow(SPEC.leases, l, ctx, prop, ['rateChanges', 'renewals', 'corrections']));
    (l.rateChanges || []).forEach(c => tb.lease_rate_changes.push(packChild(SPEC.rateChanges, c, l.id, ctx)));
    (l.renewals || []).forEach(n => tb.lease_events.push(packChild(SPEC.renewals, n, l.id, ctx, { kind: 'renew' })));
    (l.corrections || []).forEach(c => tb.lease_events.push(packChild(SPEC.corrections, c, l.id, ctx, { kind: 'correct' })));
  });
  tb.stays = (d.stays || []).map(x => packRow(SPEC.stays, x, ctx, prop));
  // 電表、水表、抄表（沒有任何內容的表不存，需要時畫面會再建立）
  [['elec', d.meters], ['water', d.waterMeters]].forEach(([kind, store]) => {
    Object.entries(store || {}).forEach(([code, m]) => {
      m = m || {};
      const { readings, ...rest } = m;
      if((rest.initial === '' || rest.initial == null) && !rest.initialDate && !(readings || []).length && Object.keys(rest).length <= 1) return;
      const id = kind + ':' + code, room = ctx.roomId(code);
      const row = { id, ...prop, ...(room ? { room_id: room } : {}), kind, active: true, ...mapTo(SPEC.meters, m, ctx) };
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
  tb.payments = (d.payments || []).map(x => packRow(SPEC.payments, x, ctx, { ...prop, ...clr(x.id) }));
  tb.refunds = (d.refunds || []).map(x => packRow(SPEC.refunds, x, ctx, { ...prop, ...clr(x.id) }));
  EXPENSE_SOURCES.forEach(([src, category]) => (d[src] || []).forEach(x =>
    tb.expenses.push(packRow(SPEC[src], x, ctx, { ...prop, category, ...clr(x.id) }))));
  TEMPLATE_SOURCES.forEach(([src, category]) => (d[src] || []).forEach(x =>
    tb.expense_templates.push(packRow(SPEC[src], x, ctx, { ...prop, category }))));
  tb.equipment = (d.equipment || []).map(x => packRow(SPEC.equipment, x, ctx, { ...prop, ...clr(x.id) }));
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
  return tb;
}
// 子資料（調價、續約、更正）：編號加上租約編號，避免不同租約的編號重複
function packChild(spec, o, leaseId, ctx, extra = {}){
  const row = { id: leaseId + '|' + o.id, lease_id: leaseId, ...extra, ...mapTo(spec, o, ctx) };
  const st = stashOf(o, { id: o.id, ...mapFrom(spec, row, ctx) });
  if(st) row.legacy = st;
  return row;
}
const unpackChild = (spec, row, ctx) => applyStash({ id: row.id.slice(row.lease_id.length + 1), ...mapFrom(spec, row, ctx) }, row.legacy);

// ---------- 新架構資料表 → 舊格式 data ----------
function fromTables(tb){
  const T = t => (tb[t] || []).filter(r => !r.deleted_at);
  const v2 = { properties: T('properties'), rooms: T('rooms'), bank_accounts: T('bank_accounts'),
               charges: T('charges'), payment_allocations: T('payment_allocations'), members: T('members'), audit_log: tb.audit_log || [] };
  const d = { v2 };
  ensureV2(d);
  const ctx = modelCtx(v2), P = v2.properties[0];
  const A = v2.bank_accounts.find(a => a.id === P.receiving_account_id) || v2.bank_accounts[0];
  // 收款帳戶的帳號、期初：舊畫面在「設定」裡改，以 d.settings、d.bank 為準；data.v2 裡只留名稱等其他欄位（避免兩份不一致）
  v2.bank_accounts = v2.bank_accounts.map(a => { if(a.id !== A.id) return a;
    const { bank_name, account_no, holder, opening_date, opening_balance, legacy, ...rest } = a; return rest; });
  const cleared = [];
  const note = (row, x) => { if(row.cleared) cleared.push(row.id); return x; };
  // 設定、期初
  const sRow = T('settings')[0];
  d.settings = applyStash({ ...(sRow ? mapFrom(SPEC.settings, sRow, ctx) : {}), ...mapFrom(SPEC.account, A, ctx) }, sRow && sRow.legacy);
  d.bank = applyStash(mapFrom(SPEC.bank, A, ctx), A.legacy && A.legacy.bank);
  d.tenants = T('tenants').map(r => unpackRow(SPEC.tenants, r, ctx));
  // 租約＋調價、續約、更正
  const byLease = (t, kind) => { const m = new Map(); T(t).filter(r => !kind || r.kind === kind).forEach(r => { if(!m.has(r.lease_id)) m.set(r.lease_id, []); m.get(r.lease_id).push(r); }); return m; };
  const rc = byLease('lease_rate_changes'), rn = byLease('lease_events', 'renew'), co = byLease('lease_events', 'correct');
  d.leases = T('leases').map(r => {
    const l = { id: r.id, ...mapFrom(SPEC.leases, r, ctx),
      rateChanges: (rc.get(r.id) || []).map(x => unpackChild(SPEC.rateChanges, x, ctx)),
      renewals: (rn.get(r.id) || []).map(x => unpackChild(SPEC.renewals, x, ctx)),
      corrections: (co.get(r.id) || []).map(x => unpackChild(SPEC.corrections, x, ctx)) };
    return applyStash(l, r.legacy);
  });
  d.stays = T('stays').map(r => unpackRow(SPEC.stays, r, ctx));
  // 電表、水表、抄表
  d.meters = {}; d.waterMeters = {};
  const readingsOf = new Map();
  T('meter_readings').forEach(r => { if(!readingsOf.has(r.meter_id)) readingsOf.set(r.meter_id, []); readingsOf.get(r.meter_id).push(r); });
  T('meters').forEach(r => {
    const code = (r.legacy && r.legacy.$code) || ctx.roomCode(r.room_id);
    const { $code, ...st } = r.legacy || {};
    const m = applyStash({ ...mapFrom(SPEC.meters, r, ctx),
      readings: (readingsOf.get(r.id) || []).map(x => applyStash({ id: x.id.slice(r.id.length + 1), ...mapFrom(SPEC.readings, x, ctx), ...(x.is_swap ? { swap: true } : {}) }, x.legacy)) }, st);
    (r.kind === 'water' ? d.waterMeters : d.meters)[code] = m;
  });
  d.payments = T('payments').map(r => note(r, unpackRow(SPEC.payments, r, ctx)));
  d.refunds = T('refunds').map(r => note(r, unpackRow(SPEC.refunds, r, ctx)));
  EXPENSE_SOURCES.forEach(([src, category]) => { d[src] = T('expenses').filter(r => r.category === category).map(r => note(r, unpackRow(SPEC[src], r, ctx))); });
  TEMPLATE_SOURCES.forEach(([src, category]) => { d[src] = T('expense_templates').filter(r => r.category === category).map(r => unpackRow(SPEC[src], r, ctx)); });
  d.equipment = T('equipment').map(r => note(r, unpackRow(SPEC.equipment, r, ctx)));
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
  return d;
}
const isV2Tables = names => names.includes('properties') || names.includes('legacy_docs');
