/* =========================================================
   備份與匯出（設定分頁）
   ---------------------------------------------------------
   匯出備份（JSON）：每一張資料表原封不動（附版本號、匯出時間），之後可以用來還原
   匯出 Excel：給人看的。算好的帳（帳款總覽、應收明細、每月收支）＋每一張原始資料表
     程式打不開時也能查帳；不拿來還原（Excel 容易改到格式，例如日期、0 開頭的帳號）
   從備份還原：選 JSON 備份檔，確認後取代目前的資料（檔案最後面）
   上傳的檔案（合約書、照片）只匯出清單，不含檔案本身
   Excel 用 ExcelJS（js/vendor/exceljs.min.js，MIT 授權），按下匯出時才載入
   ========================================================= */
const EXCELJS_SRC = 'js/vendor/exceljs.min.js';
function loadExcelJS(){
  if(window.ExcelJS) return Promise.resolve();
  return new Promise((ok, bad) => {
    const s = document.createElement('script');
    s.src = EXCELJS_SRC; s.onload = () => ok(); s.onerror = () => bad(new Error('載入 Excel 元件失敗（' + EXCELJS_SRC + '）'));
    document.head.appendChild(s);
  });
}
const stampName = () => { const d = new Date(), p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`; };
function downloadBlob(blob, name){
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// 原始資料表的工作表名稱：資料表的中文名稱（Excel 的工作表名稱最多 31 字，不能有 : \ / ? * [ ]）
// 原始資料表跟整理過的工作表同名（例如「應收明細」）時，後面加「（原始資料）」
const SUMMARY_SHEETS = ['說明', '帳款總覽', '應收明細', '每月收支（權責）', '每月收支（現金）'];
const exportSheetName = t => { const n = String(tableLabel(t)).replace(/[:\\/?*\[\]]/g, '／'); return (SUMMARY_SHEETS.includes(n) ? n + '（原始資料）' : n).slice(0, 31); };
// 欄位的中文名稱：資料表規格的 COL_LABELS 之外，再補幾個
const EXPORT_COL_LABELS = { id:'編號', legacy:'過渡資料（舊格式）', title:'標題', phone:'電話', note:'備註', method:'方式', type:'子類別',
  item:'項目', vendor:'廠商', pay_cycle:'繳費週期', util_mode:'水電收費方式', elec_rate:'電費單價', water_rate:'水費單價', is_swap:'換表',
  cleared:'已勾稽', active:'使用中', content:'內容', model:'型號', scrap_reason:'報廢原因', usage:'度數', file_name:'檔名' };
const cellValue = v => v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : v;

// 寫一張表：第一列標題（粗體、凍結）、金額欄千分位、欄寬依內容
function addSheet(wb, name, headers, rows, moneyCols = []){
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.addRow(headers).font = { bold: true };
  rows.forEach(r => ws.addRow(r));
  headers.forEach((h, k) => {
    const col = ws.getColumn(k + 1), len = Math.max(String(h).length * 2, ...rows.slice(0, 300).map(r => String(r[k] ?? '').length));
    col.width = Math.min(50, Math.max(8, len + 2));
    if(moneyCols.includes(k)) col.numFmt = '#,##0';
  });
  return ws;
}
/* ---------------------------------------------------------
   依物件匯出（第 5 階段 5d）：pids＝要匯出哪幾棟（沒給＝全部）
     帳款總覽、應收明細、每月收支只算那幾棟；好幾棟時帳款加「物件」欄、每月收支每棟一張＋合計
     原始資料表：有物件欄的表只留那幾棟；跟著合約、電表、收款、支出付款的子表（調價、續約、抄表、沖帳）跟著留
       銀行帳戶、對帳、筆記本、檔案是全部物件共用的，照樣全部匯出
   --------------------------------------------------------- */
const allPids = () => (data.properties || []).map(p => p.id);
const PARENT_OF = { lease_rate_changes: [['lease_id', 'leases']], lease_events: [['lease_id', 'leases']], meter_readings: [['meter_id', 'meters']],
  payment_allocations: [['payment_id', 'payments'], ['refund_id', 'refunds']], expense_allocations: [['expense_payment_id', 'expense_payments']] };
function tablesOfProps(tables, pids){
  if(allPids().every(id => pids.includes(id))) return tables;   // 全部物件：不用篩
  const out = {};
  Object.entries(tables).forEach(([t, rows]) => {
    if(t === 'properties') out[t] = rows.filter(r => pids.includes(r.id));
    else if(SCHEMA[t] && SCHEMA[t].prop) out[t] = rows.filter(r => pids.includes(r.property_id));
    else if(!PARENT_OF[t]) out[t] = rows;
  });
  Object.entries(PARENT_OF).forEach(([t, refs]) => {
    if(!tables[t]) return;
    const ok = refs.map(([k, p]) => [k, new Set((out[p] || []).map(r => r.id))]);
    out[t] = tables[t].filter(r => ok.some(([k, ids]) => r[k] != null && ids.has(r[k])));
  });
  return Object.fromEntries(Object.keys(tables).map(t => [t, out[t] || []]));   // 照原本的表順序
}
// 每月收支（某一種看法）：月份 × 房租、水電、其他收入、支出各類；pids：哪幾棟（沒給＝全部物件合計）
function monthRows(basis, pids){
  const list = reportEntries(basis, pids || allPids()).filter(
    e => e.date && e.date <= today()), byM = {};
  list.forEach(e => { const m = e.date.slice(0, 7); (byM[m] = byM[m] || []).push(e); });
  return Object.keys(byM).sort().map(m => {
    const s = f => Math.round(byM[m].filter(f).reduce((a, e) => a + e.amount, 0));
    const rent = s(e => e.kind === 'rent'), util = s(e => e.kind === 'util'), other = s(e => e.kind === 'other' || e.kind === 'prepaid');
    const exp = expKinds().map(([k]) => s(e => e.kind === k)), inc = rent + util + other, out = exp.reduce((a, x) => a + x, 0);
    return [m, rent, util, other, inc, ...exp, out, inc - out];
  });
}
function buildExportWorkbook(pids){
  pids = pids && pids.length ? pids : allPids();
  return withCalcCache(() => {
    const wb = new ExcelJS.Workbook(); wb.creator = '園後街套房管理'; wb.created = new Date();
    const R = propOf(), multi = pids.length > 1, pName = id => (propertyById(id) || {}).name || id;
    const someProps = allPids().length > 1;                                    // 有好幾棟：說明寫匯出了哪幾棟
    const tenants = data.tenants.filter(t => pids.includes(R.tenant(t)));
    const tables = tablesOfProps(dataTables(), pids);   // 原始資料：新架構的資料表（跟備份一樣），只留這幾棟的
    const sheetOrder = SCHEMA_TABLES.filter(t => (tables[t] || []).length || !['charges','payment_allocations','members','audit_log','legacy_docs'].includes(t));
    // 說明
    addSheet(wb, '說明', ['項目', '內容'], [
      ['匯出時間', new Date().toLocaleString()], ['程式版本', 'v' + APP_VERSION],
      ...(someProps ? [['物件', pids.map(pName).join('、') + (multi ? '（帳款總覽、應收明細有「物件」欄；每月收支有合計和每棟各一張）' : '')]] : []),
      ['用途', '給人看的帳務資料。要還原到程式，請用「匯出備份（JSON）」的檔案。'],
      ['帳款總覽、應收明細', '依匯出當天計算：「到期」＝應收日在今天或之前'],
      ['每月收支', '權責（按月攤提）、現金（實收實付）兩種看法，算到今天為止'],
      ['其他工作表', '程式裡每一張原始資料表；有好幾個值的欄位（例如續約紀錄）以文字（JSON）呈現'],
      ['上傳的檔案', '合約書、雜項檔案只有清單，不含檔案本身，請另外保存原檔'],
      ...sheetOrder.map(t => ['資料表：' + exportSheetName(t), (tables[t] || []).length + ' 筆'])
    ]);
    // 帳款總覽
    const stateText = t => t.archived ? '歷史房客' : t.roomId ? '住在 ' + roomCode(t.roomId) : (STATE_TAG[tenantState(t)] || '');
    const pc = t => multi ? [pName(R.tenant(t))] : [], ph = multi ? ['物件'] : [], sh = k => multi ? k + 1 : k;   // 好幾棟：最前面加「物件」欄
    addSheet(wb, '帳款總覽', [...ph, '房號', '姓名', '狀態', '到期應收', '已收（已扣退款）', '尚欠', '預收', '押金', '押金已收', '押金已退還'],
      tenants.map(t => { const a = accountOf(t), dep = a.items.filter(i => i.deposit);
        return [...pc(t), roomCode(lastRoomOf(t)), t.name, stateText(t), a.dueTotal, a.paid, Math.max(0, a.balance), Math.max(0, -a.balance),
                dep.reduce((x, i) => x + (i.origAmount ?? i.amount), 0), dep.reduce((x, i) => x + (i.refunded ? i.origAmount : i.covered), 0),
                dep.filter(i => i.refunded).map(i => i.refunded).join('、')]; }), [3,4,5,6,7,8].map(sh));
    // 應收明細
    const now = today();
    addSheet(wb, '應收明細', [...ph, '房客', '房號', '應收日', '項目', '說明', '金額', '已收', '未收', '已到期'],
      tenants.flatMap(t => accountOf(t).items.map(i => [...pc(t), t.name, roomCode((leaseById(i.leaseId) || {}).roomId || lastRoomOf(t)), i.due, i.type, i.desc,
        i.amount, i.covered, i.amount - i.covered, i.due <= now ? '是' : ''])), [5,6,7].map(sh));
    // 每月收支
    const mh = ['月份', '房租', '水電收入', '其他收入', '收入合計', ...expKinds().map(([, n]) => n), '支出合計', '淨額'];
    const mcols = mh.map((_, k) => k).slice(1);
    const mhCash = mh.map(h => h === '其他收入' ? '其他收入／預收' : h);
    addSheet(wb, '每月收支（權責）', mh, monthRows('accrual', pids), mcols);             // 好幾棟：這張是合計
    addSheet(wb, '每月收支（現金）', mhCash, monthRows('cash', pids), mcols);
    if(multi) pids.forEach(id => {                                                   // 每棟各一張
      const nm = String(pName(id)).replace(/[:\\/?*\[\]]/g, '／');
      addSheet(wb, ('權責－' + nm).slice(0, 31), mh, monthRows('accrual', [id]), mcols);
      addSheet(wb, ('現金－' + nm).slice(0, 31), mhCash, monthRows('cash', [id]), mcols);
    });
    // 原始資料表
    sheetOrder.forEach(t => {
      const rows = tables[t] || [];
      const keys = [...new Set(rows.flatMap(r => Object.keys(r)))];
      addSheet(wb, exportSheetName(t), keys.map(k => { const lb = EXPORT_COL_LABELS[k] || (colLabel(k, t) !== k ? colLabel(k, t) : ''); return lb ? `${lb}（${k}）` : k; }), rows.map(r => keys.map(k => cellValue(r[k]))));
    });
    return wb;
  });
}
function exportJson(){
  const name = downloadBackup();
  alert(`已下載「${name}」。\n\n這是完整的備份，之後可以用來還原。建議電腦和雲端硬碟各存一份。`);
}
// 匯出 Excel：有好幾棟時先選「目前這棟」或「全部物件」
function exportExcel(){
  if((data.properties || []).length < 2) return exportExcelOf(allPids());
  const p = currentProperty();
  openModal(`
    <h3>匯出 Excel</h3>
    <div class="small muted" style="margin:4px 0 12px">要匯出哪些物件？銀行帳戶、對帳、筆記本是全部物件共用的，兩種都會完整匯出。</div>
    <div class="exp-pick" style="display:grid;gap:8px">
      <button class="btn" data-act="exportExcelScope" data-v="current">🏠 目前這棟：${esc(p.name)}</button>
      <button class="btn" data-act="exportExcelScope" data-v="all">🌐 全部物件（${data.properties.map(x => esc(x.name)).join('、')}）：帳款加「物件」欄，每月收支有合計和每棟各一張</button>
    </div>
    <div class="form-actions"><button class="btn" data-act="closeModal">取消</button></div>`);
}
async function exportExcelOf(pids){
  closeModal();
  try{
    await loadExcelJS();
    const tag = (data.properties || []).length < 2 ? '' : pids.length > 1 ? '全部物件_' : String((propertyById(pids[0]) || {}).name || '').replace(/[\\/:*?"<>|]/g, '') + '_';
    const wb = buildExportWorkbook(pids), buf = await wb.xlsx.writeBuffer(), name = `套房管理_匯出_${tag}${stampName()}.xlsx`;
    downloadBlob(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), name);
  }catch(e){ console.error(e); alert('匯出 Excel 失敗：' + (e.message || e) + '\n\n可以先用「匯出備份（JSON）」保存資料。'); }
}

// ---------- 從備份還原 ----------
//   選「匯出備份（JSON）」的檔案 → 檢查（跟開啟程式時同一套資料檢查）→ 列出備份和目前的筆數讓使用者確認
//   → 用備份取代目前的資料、存檔（不同的覆蓋）；舊版本的備份會照常做舊資料轉換
//   第 5 階段 5c 起：不真的刪資料。目前有、備份裡沒有的 → 標記刪除（在「已刪除的資料」查得到）；
//     備份裡刪掉的、目前已經刪掉的都留著；異動紀錄兩邊合併（同一筆只留一次，依時間排）
let pendingRestore = null;
const RESTORE_TABLES = SCHEMA_TABLES.filter(t => !['members','audit_log','legacy_docs'].includes(t));
// 能不能還原：唯讀（有資料讀不進來）時正是最需要還原的時候，可以；另一個分頁改過、跟其他裝置衝突時先處理那邊
const restoreBlock = () => StoreState.mode === 'paused' ? '這份資料在另一個分頁被修改過，請先按「重新整理」再還原。'
  : StoreState.conflict ? '有資料跟其他裝置的修改衝突，請先處理畫面上方的提示再還原。' : '';
function pickRestoreFile(){
  const why = restoreBlock();
  if(why){ alert(why); return; }
  // 選檔的欄位按下去時才建立（設定頁、讀取失敗的提示都可以按）；選好後由 app.js 的 change 事件交給 readRestoreFile
  let inp = $('#restoreFile');
  if(!inp){ inp = document.createElement('input'); inp.type = 'file'; inp.id = 'restoreFile'; inp.accept = '.json,application/json'; inp.hidden = true; document.body.appendChild(inp); }
  inp.click();
}
const readFileText = file => new Promise((ok, bad) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = () => bad(fr.error); fr.readAsText(file); });
// 檢查備份檔：回傳不能用的原因；可以用回傳 ''
function checkBackup(b){
  if(!b || typeof b !== 'object' || !b.tables || typeof b.tables !== 'object' || Array.isArray(b.tables))
    return '找不到資料表，可能不是這個程式「匯出備份（JSON）」的檔案';
  if(b.app && b.app !== '園後街套房管理') return `這是「${b.app}」的備份`;
  // 資料庫版（6d）：只能還原資料庫版下載的備份（本機版、舊版程式的備份可能還要做舊資料轉換，不要帶進資料庫）
  if(noLegacy() && b.storage !== 'supabase')
    return '這份備份不是從資料庫版（登入後的程式）下載的，不能還原到資料庫。\n請改用登入後在「設定 → 匯出備份（JSON）」下載的備份。';
  if(isV2Tables(Object.keys(b.tables))){
    for(const [t, rows] of Object.entries(b.tables)){
      if(!SCHEMA[t]){ if(Array.isArray(rows) && !rows.length) continue; return `不認得的資料表：${t}`; }
      const p = validateRows(t, rows, b.tables); if(p.length) return `${tableLabel(t)}：${p.slice(0, 3).join('；')}`;
    }
  }else for(const [t, rows] of Object.entries(b.tables)){ const p = validateTableV1(t, rows); if(p) return `${tableLabel(t)}：${p}`; }
  if(!Object.values(b.tables).some(rows => Array.isArray(rows) && rows.length)) return '備份裡沒有任何資料';
  return '';
}
// 備份缺了哪幾張表：備份當時讀不進來的（唯讀時下載的備份）；有租約的版本（v56 起）卻沒有入住紀錄、租約表
const missingTablesOf = b => [...new Set([...(b.broken || []).map(x => x.table),
  ...(Number(b.version) >= 56 ? ['stays', 'leases'].filter(t => !(t in b.tables)) : [])])];
async function readRestoreFile(file){
  if(!file) return;
  let b;
  try{ b = JSON.parse(await readFileText(file)); }
  catch(e){ alert(`「${file.name}」不是正確的備份檔（讀不懂內容）。`); return; }
  const why = checkBackup(b);
  if(why){ alert(`不能用「${file.name}」還原：\n\n${why}`); return; }
  pendingRestore = { b, name: file.name };
  openRestoreConfirm();
}
const MISSING_EFFECT = { leases:'所有房客都會沒有合約：房租、押金都不會計算', stays:'所有房客都會沒有入住紀錄：水電費不會計算',
                         payments:'收款紀錄全部不見：每個人都會變成全部未收', readings:'抄表紀錄全部不見：水電費不會計算' };
function openRestoreConfirm(){
  const { b, name } = pendingRestore, brokenNow = new Set(StoreState.broken.map(x => x.table));
  // 筆數用新架構的資料表列出（舊格式的備份先轉換）
  const cur = dataTables(), bt = isV2Tables(Object.keys(b.tables)) ? b.tables : toTables(normalizeData(fromTablesV1(JSON.parse(JSON.stringify(b.tables)))));
  const n = (tb, t) => (tb[t] || []).filter(r => !r.deleted_at).length;   // 只算還在的（刪掉的另外說明）
  const gone = RESTORE_TABLES.reduce((a, t) => { const ids = new Set((bt[t] || []).filter(r => !r.deleted_at).map(r => r.id)); return a + (cur[t] || []).filter(r => !ids.has(r.id)).length; }, 0);
  const bDeleted = RESTORE_TABLES.reduce((a, t) => a + (bt[t] || []).filter(r => r.deleted_at).length, 0), bAudit = (bt.audit_log || []).length;
  const rows = RESTORE_TABLES.filter(t => n(bt, t) || n(cur, t) || brokenNow.has(t)).map(t => {
    const bn = n(bt, t), cn = n(cur, t), bad = brokenNow.has(t);
    return `<tr><td>${esc(tableLabel(t))}</td><td class="num">${bn}</td><td class="num">${bad ? '<span class="warn">讀不進來</span>' : cn}</td>
      <td class="small ${!bad && bn < cn ? 'warn' : 'muted'}">${bad || bn === cn ? '' : bn < cn ? `少 ${cn - bn} 筆` : `多 ${bn - cn} 筆`}</td></tr>`; }).join('');
  const when = b.exportedAt ? new Date(b.exportedAt).toLocaleString() : '（沒有記錄）';
  const missing = missingTablesOf(b);
  openModal(`
    <h3>從備份還原</h3>
    <div class="small" style="margin-bottom:8px;line-height:1.7">檔案：${esc(name)}<br>備份時間：${esc(when)}　程式版本：${b.version ? 'v' + esc(b.version) : '（沒有記錄）'}</div>
    <div class="hint-box" style="border-color:var(--bad);margin-bottom:10px"><b class="warn">目前的資料會整個被備份的內容取代</b>：備份之後新增、修改的資料都會不見。
      還原前建議先按「匯出目前的備份」留一份。</div>
    ${brokenNow.size ? `<div class="small" style="margin-bottom:8px">目前有資料讀不進來（${esc(brokenLabels())}）：還原會連這幾張一起用備份的內容覆蓋。</div>` : ''}
    ${missing.length ? `<div class="hint-box" style="border-color:var(--bad);margin-bottom:10px"><b class="warn">⚠ 這份備份不完整，缺了：${esc(missing.map(tableLabel).join('、'))}</b>
      （備份當時這些資料讀不進來）。還原後這些資料會是空的${missing.filter(t => MISSING_EFFECT[t]).length ? '：' + esc(missing.filter(t => MISSING_EFFECT[t]).map(t => MISSING_EFFECT[t]).join('；')) : ''}。
      <br>建議改用更早、完整的備份。</div>` : ''}
    ${b.version > APP_VERSION ? `<div class="warn small" style="margin-bottom:8px">⚠ 這份備份來自比較新的程式版本（v${esc(b.version)}，目前 v${APP_VERSION}），有些資料可能用不到。</div>` : ''}
    <div class="tbl-wrap"><table class="mtable"><thead><tr><th>資料</th><th class="num">備份</th><th class="num">目前</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="small" style="margin-top:8px;line-height:1.7">${gone ? `目前有、備份裡沒有的 ${gone} 筆不會真的刪掉：標記為刪除，之後在「設定 → 全系統設定 → 已刪除的資料」查得到。<br>` : ''}${bDeleted || bAudit ? `備份裡還有${bDeleted ? `已刪除的資料 ${bDeleted} 筆` : ''}${bDeleted && bAudit ? '、' : ''}${bAudit ? `異動紀錄 ${bAudit} 筆` : ''}，會跟目前的合併保留。` : ''}</div>
    <div class="small muted" style="margin-top:8px">上傳的合約書、照片不在備份裡：這台電腦原本就有的檔案照常可以打開，沒有的只剩清單。</div>
    <div class="form-actions">
      <button class="btn" data-act="closeModal">取消</button>
      <button class="btn" data-act="exportJson">⬇ 匯出目前的備份</button>
      <button class="btn danger" data-act="doRestore">確定還原</button>
    </div>`, true);
}
// 還原要寫進去的內容：tb＝備份轉換好的資料（都是還在的）
//   各表再加上：備份裡刪掉的、目前已經刪掉的、目前有但備份沒有的（現在標記刪除）；同一個編號以還在的為準
//   異動紀錄：目前的＋備份的，同一筆只留一次、依時間排；再加上這次還原造成的新增／修改／刪除（跟還原前比）；只留最近 AUDIT_KEEP 筆
function restoreMerge(tb, bt){
  const at = new Date().toISOString(), out = {}, v2 = isV2Tables(Object.keys(bt || {})), mine = [];
  const names = new Set([...Object.keys(tb), ...Object.keys(storeExtras.deleted), ...Object.keys(confirmed)]);
  names.forEach(t => {
    if(t === 'audit_log') return;
    const alive = tb[t] || [];
    if(!SCHEMA[t] || t === 'legacy_docs'){ out[t] = alive; return; }   // 過渡用的、舊格式的表：照舊整張取代
    const ids = new Set(alive.map(r => r.id)), tombs = new Map();
    const add = r => { if(r && r.id != null && !ids.has(r.id) && !tombs.has(r.id)) tombs.set(r.id, r); };
    if(v2) (bt[t] || []).forEach(r => { if(r && r.deleted_at) add(r); });
    if(storeExtras.deleted[t]) storeExtras.deleted[t].forEach(add);
    if(confirmed[t]) confirmed[t].forEach(j => add({ ...JSON.parse(j), deleted_at: at }));
    out[t] = [...alive, ...tombs.values()];
    if(!AUDIT_SKIP.has(t)){                                          // 這次還原造成的變動
      const prev = confirmed[t] || new Map();
      alive.forEach(r => { const j = prev.get(r.id), s = rowJson(r);
        if(!j) mine.push(auditRow(t, r.id, 'insert', null, r, at)); else if(j !== s) mine.push(auditRow(t, r.id, 'update', JSON.parse(j), r, at)); });
      prev.forEach((j, id) => { if(!ids.has(id)) mine.push(auditRow(t, id, 'delete', JSON.parse(j), null, at)); });
    }
  });
  const seen = new Set();
  out.audit_log = [...storeExtras.audit, ...(v2 && Array.isArray(bt.audit_log) ? bt.audit_log : [])]
    .filter(a => a && a.id && !seen.has(a.id) && seen.add(a.id))
    .sort((a, b) => String(a.changed_at).localeCompare(String(b.changed_at))).concat(mine).slice(-AUDIT_KEEP);
  return out;
}
async function doRestore(){
  if(!pendingRestore) return;
  const block = restoreBlock();
  if(block){ alert(block); return; }
  const { b, name } = pendingRestore, missing = missingTablesOf(b);
  if(!confirm('最後確認：目前的資料會整個被備份的內容取代' + (missing.length ? `（這份備份缺了${missing.map(tableLabel).join('、')}，還原後會是空的）` : '') + '，確定還原？')) return;
  // 跟開啟程式時一樣：缺的表不要用舊資料轉換重建；舊版本的備份照常做舊資料轉換
  //   資料庫版的備份（legacyFree）沒有「舊資料轉換做過了」的記號：先補上，不然會重複轉換（6d）
  const src = JSON.parse(JSON.stringify(b.tables));
  let d = normalizeData(guardMissingTables(tablesToData(b.legacyFree ? addLegacy(src) : src), missing));
  let tb = tablesOf(d);
  // 不完整的備份：缺了的表是空的，其他表指向它的編號清掉（必填的整筆拿掉），不然存了會被判定損毀
  if(missing.length){ tb = dropDangling(tb); const c = JSON.parse(JSON.stringify(tb)); d = normalizeData(fromTables(noLegacy() ? addLegacy(c) : c)); tb = tablesOf(d); }
  tb = restoreMerge(tb, b.tables);               // 加上刪掉的資料、合併異動紀錄（5c）
  const problems = validateAll(tb);              // 寫進去之前再檢查一次：存了會被判定損毀的，就不要存（避免把自己鎖進唯讀）
  if(problems.length){ alert(`這份備份轉換後的資料不正確，沒有還原（目前的資料沒有被修改）：\n\n${problems.slice(0, 3).join('\n')}`); return; }
  pendingRestore = null;
  data = d;
  closeModal(); currentPage = 'settings';
  await replaceAllTables(tb);                    // 整張表取代已存的資料（保留備份的順序；讀不進來的表也一起覆蓋）
  if(StoreState.saveError){ render(); renderStatus();
    alert('已經換成備份的資料，但存檔失敗，系統會自動重試。請看畫面上方的提示，存好之前不要關閉頁面。'); return; }
  data = await load();                           // 重新讀一次、重新檢查：確定真的存好了（唯讀也會在這裡解除）
  render(); renderStatus();
  if(StoreState.broken.length) alert(`已寫入備份的資料，但重新讀取時還是有資料讀不進來（${brokenLabels()}），請下載備份並回報問題。`);
  else alert(`已從「${name}」還原。`);
}
