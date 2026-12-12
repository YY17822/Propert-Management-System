/* =========================================================
   異動紀錄、已刪除的資料（第 5 階段 5b）：設定分頁 → 全系統設定 → 「異動紀錄」
     異動紀錄：每次存檔記下的新增／修改／刪除（audit_log，最新的在前面）；修改列出改了哪些欄位；可以展開看整筆
     已刪除的資料：各表裡標了 deleted_at 的那幾筆（不受異動紀錄只留 5,000 筆的限制）
     只是查看，不會改資料（唯讀時也可以看）；應收明細是程式算出來的，不列
   ========================================================= */
let auditView = 'log', auditAction = 'all', auditTable = 'all', auditQuery = '', auditLimit = 100;
let auditCache = null, deletedCache = null;
const AUDIT_ACTIONS = { insert: '新增', update: '修改', delete: '刪除' };
const AUDIT_ACTION_COLORS = { insert: ['#3b7a37','#e0f0dc'], update: ['#2b6a99','#dcebf6'], delete: ['#b2452e','#f8e0d9'] };
const auditChip = a => { const [fg, bg] = AUDIT_ACTION_COLORS[a] || ['#6e6458','#ebe5dc']; return `<span class="type-chip" style="color:${fg};background:${bg}">${AUDIT_ACTIONS[a] || esc(a)}</span>`; };
// 時間：本地時間 YYYY-MM-DD HH:MM
const auditTime = iso => { const d = new Date(iso); if(isNaN(d)) return esc(iso || ''); const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
// 誰做的：登入帳號的名稱（有信箱加信箱）；目前登入的人、使用者表（members）都找不到就顯示帳號本身
//   本機版不用登入，都是「本機使用者」；接資料庫（第 6 階段）後是每個人自己的帳號
function auditUser(id){
  if(id == null || id === '') return '—';
  const cur = (typeof Auth !== 'undefined' && Auth.currentUser && Auth.currentUser()) || null;
  if(cur && String(cur.id) === String(id)) return cur.name + (cur.email ? `（${cur.email}）` : '');
  const m = ((data && data.v2 && data.v2.members) || []).find(x => x.id === id || x.user_id === id);
  return m ? (m.display_name || m.email || id) + (m.display_name && m.email ? `（${m.email}）` : '') : String(id);
}
// 欄位值顯示：房間 → 房號、房客 → 姓名、物件 → 名稱；空白、清單、JSON 也讀得懂
function auditValue(k, v){
  if(v == null || v === '') return '（空白）';
  if(k === 'room_id') return esc(roomCode(v));
  if(k === 'tenant_id'){ const t = (data.tenants || []).find(x => x.id === v); return esc(t ? t.name : v); }
  if(k === 'property_id'){ const p = propertyById(v); return esc(p ? p.name : v); }
  if(typeof v === 'boolean') return v ? '是' : '否';
  if(Array.isArray(v)) return esc(v.join('、'));
  if(typeof v === 'object') return `<span class="small muted">${esc(JSON.stringify(v).slice(0, 120))}</span>`;
  if(typeof v === 'number' && /amount|rent|deposit|price|balance|payout|deduct|offset|transfer|fee/.test(k)) return money(v);
  return esc(String(v));
}
// 一筆資料的簡短說明：日期、房號、房客、名稱／項目、金額
function auditSummary(row){
  if(!row || typeof row !== 'object') return '';
  const parts = [];
  const dk = ['pay_date','refund_date','expense_date','reading_date','move_in','start_date','adj_date','recon_date','event_date','effective_from','purchase_date','sign_date','due_date'].find(k => row[k]);
  if(dk) parts.push(row[dk]);
  if(row.room_id) parts.push(roomCode(row.room_id));
  if(row.tenant_id){ const t = (data.tenants || []).find(x => x.id === row.tenant_id); if(t) parts.push(t.name); }
  ['name','code','title','item','type','description','file_name'].forEach(k => { if(row[k]) parts.push(String(row[k])); });
  if(row.amount != null) parts.push(money(row.amount));
  if(row.reading != null) parts.push(row.reading + ' 度');
  return esc([...new Set(parts)].slice(0, 5).join('・'));
}
// 修改：改了哪些欄位（舊 → 新）
const AUDIT_HIDE = ['id', 'deleted_at', 'created_at', 'updated_at', 'created_by', 'updated_by'];
function auditDiff(t, b, a){
  const keys = [...new Set([...Object.keys(b || {}), ...Object.keys(a || {})])].filter(k => !AUDIT_HIDE.includes(k));
  return keys.filter(k => JSON.stringify((b || {})[k]) !== JSON.stringify((a || {})[k]))
    .map(k => `<div class="small">${esc(k === 'legacy' ? '其他（過渡欄位）' : colLabel(k, t))}：${auditValue(k, (b || {})[k])} → ${auditValue(k, (a || {})[k])}</div>`).join('');
}
// 整筆內容（展開看）
//   資料庫記的（Supabase）會帶建立者、修改者（登入帳號的內部編號）、建立／修改時間：跟「帳號」「時間」欄重複，不列
//   （備忘錄的建立、修改日期是它自己的欄位，照列）
const AUDIT_META = ['created_by', 'updated_by', 'created_at', 'updated_at'];
const auditShowKey = (t, k) => k !== 'id' && !(AUDIT_META.includes(k) && !(t === 'notes' && (k === 'created_at' || k === 'updated_at')));
function auditDetail(t, row){
  if(!row) return '';
  const rows = Object.entries(row).filter(([k]) => auditShowKey(t, k)).map(([k, v]) => `<tr><td class="small muted">${esc(k === 'legacy' ? '其他（過渡欄位）' : colLabel(k, t))}</td><td class="small">${auditValue(k, v)}</td></tr>`).join('');
  return `<details class="audit-detail"><summary class="small">整筆內容</summary><table class="mtable">${rows}<tr><td class="small muted">編號</td><td class="small">${esc(row.id)}</td></tr></table></details>`;
}
// 讀已刪除的資料（各表裡 deleted_at 有值的；不含應收明細）
//   各表同時讀（Supabase 一張一張讀要等二十幾次來回，打開要好幾秒）
async function loadDeletedRows(){
  const out = [], ts = SCHEMA_TABLES.filter(t => t !== 'audit_log' && t !== 'legacy_docs' && t !== 'charges');
  const all = await Promise.all(ts.map(t => Promise.resolve().then(() => storeAdapter.loadTable(t)).catch(() => null)));
  ts.forEach((t, i) => (all[i] || []).forEach(r => { if(r && r.deleted_at) out.push({ t, row: r }); }));
  return out.sort((a, b) => String(b.row.deleted_at).localeCompare(String(a.row.deleted_at)));
}
// 打開：先讀（非同步），讀完畫出來
async function openAudit(){
  openModal('<h3>異動紀錄</h3><div class="small muted">讀取中…</div>', true);
  auditLimit = 100;
  [auditCache, deletedCache] = await Promise.all([loadAudit(), loadDeletedRows()]);
  renderAudit();
}
const auditMatch = (q, ...xs) => !q || xs.some(x => String(x || '').toLowerCase().includes(q));
function renderAudit(){
  const multi = (data.properties || []).length > 1, q = auditQuery.trim().toLowerCase();
  const pName = row => { const p = row && row.property_id && propertyById(row.property_id); return p ? p.name : ''; };
  const log = (auditCache || []).filter(a => a && a.table_name !== 'charges').slice().reverse();
  const tablesIn = [...new Set((auditView === 'log' ? log.map(a => a.table_name) : (deletedCache || []).map(x => x.t)))].sort((a, b) => SCHEMA_TABLES.indexOf(a) - SCHEMA_TABLES.indexOf(b));
  if(auditTable !== 'all' && !tablesIn.includes(auditTable)) auditTable = 'all';
  let body = '', total = 0;
  if(auditView === 'log'){
    const list = log.filter(a => (auditAction === 'all' || a.action === auditAction) && (auditTable === 'all' || a.table_name === auditTable)
      && auditMatch(q, tableLabel(a.table_name), a.row_id, auditUser(a.changed_by), auditSummary(a.after || a.before), JSON.stringify(a.before || ''), JSON.stringify(a.after || '')));
    total = list.length;
    body = list.length ? `<div class="tbl-wrap"><table class="mtable audit-table"><thead><tr><th>時間</th><th>帳號</th><th>動作</th><th>資料</th>${multi ? '<th>物件</th>' : ''}<th>內容</th></tr></thead><tbody>
      ${list.slice(0, auditLimit).map(a => { const row = a.after || a.before;
        return `<tr><td class="nowrap small">${auditTime(a.changed_at)}</td><td class="small audit-user">${esc(auditUser(a.changed_by))}</td><td>${auditChip(a.action)}</td><td class="nowrap">${esc(tableLabel(a.table_name))}</td>${multi ? `<td class="small">${esc(pName(row))}</td>` : ''}
        <td><div>${auditSummary(row) || `<span class="muted">${esc(a.row_id)}</span>`}</div>${a.action === 'update' ? auditDiff(a.table_name, a.before, a.after) : ''}${auditDetail(a.table_name, row)}</td></tr>`; }).join('')}
      </tbody></table></div>` : '<div class="small muted" style="padding:8px 0">沒有符合的紀錄</div>';
  }else{
    const delBy = new Map();                                       // 表|編號 → 最後一次刪除的帳號
    (auditCache || []).forEach(a => { if(a && a.action === 'delete') delBy.set(a.table_name + '|' + a.row_id, a.changed_by); });
    const who = x => { const k = x.t + '|' + x.row.id; return delBy.has(k) ? auditUser(delBy.get(k)) : '—'; };
    const list = (deletedCache || []).filter(x => (auditTable === 'all' || x.t === auditTable) && auditMatch(q, tableLabel(x.t), x.row.id, auditSummary(x.row), JSON.stringify(x.row)));
    total = list.length;
    body = list.length ? `<div class="tbl-wrap"><table class="mtable audit-table"><thead><tr><th>刪除時間</th><th>刪除者</th><th>資料</th>${multi ? '<th>物件</th>' : ''}<th>內容</th></tr></thead><tbody>
      ${list.slice(0, auditLimit).map(x => `<tr><td class="nowrap small">${auditTime(x.row.deleted_at)}</td><td class="small audit-user">${esc(who(x))}</td><td class="nowrap">${esc(tableLabel(x.t))}</td>${multi ? `<td class="small">${esc(pName(x.row))}</td>` : ''}
        <td><div>${auditSummary(x.row) || `<span class="muted">${esc(x.row.id)}</span>`}</div>${auditDetail(x.t, x.row)}</td></tr>`).join('')}
      </tbody></table></div>` : '<div class="small muted" style="padding:8px 0">沒有已刪除的資料</div>';
  }
  openModal(`
    <h3>異動紀錄</h3>
    <div class="seg" style="margin:6px 0 10px">
      <button class="${auditView === 'log' ? 'on' : ''}" data-act="auditView" data-v="log">異動紀錄 <span class="small">${log.length}</span></button>
      <button class="${auditView === 'deleted' ? 'on' : ''}" data-act="auditView" data-v="deleted">已刪除的資料 <span class="small">${(deletedCache || []).length}</span></button></div>
    <div class="filter-bar">
      ${auditView === 'log' ? `<select id="auditAction" class="tool-select"><option value="all">全部動作</option>${Object.entries(AUDIT_ACTIONS).map(([k, n]) => `<option value="${k}" ${auditAction === k ? 'selected' : ''}>${n}</option>`).join('')}</select>` : ''}
      <select id="auditTable" class="tool-select"><option value="all">全部資料</option>${tablesIn.map(t => `<option value="${esc(t)}" ${auditTable === t ? 'selected' : ''}>${esc(tableLabel(t))}</option>`).join('')}</select>
      <input id="auditQuery" class="tool-select" placeholder="搜尋（姓名、項目、金額…）" value="${esc(auditQuery)}" style="flex:1;min-width:140px">
      <span class="small muted">${total} 筆</span>
    </div>
    ${body}
    ${total > auditLimit ? `<div class="form-actions" style="justify-content:center"><button class="btn sm" data-act="auditMore">再顯示 100 筆（還有 ${total - auditLimit} 筆）</button></div>` : ''}
    <div class="small muted" style="margin-top:8px">${auditView === 'log'
      ? '每次存檔記下的新增、修改、刪除（最新的在前面），「帳號」是做這個操作的登入帳號。這台瀏覽器只留最近 5,000 筆；應收明細是程式依合約、抄表算出來的，不記。'
      : '刪除的資料不會真的消失，標了刪除時間留在原本的地方（不受異動紀錄筆數的限制）。應收明細是程式算出來的，不列。'}</div>
    <div class="form-actions"><button class="btn" data-act="closeModal">關閉</button></div>`, true);
}
// 設定分頁（全系統設定）的卡片
function auditCard(){
  return `<div class="person">
        <div class="section" style="margin-top:0">異動紀錄</div>
        <div class="small muted">誰在什麼時候新增、修改、刪除了哪一筆資料；刪除的資料不會真的消失，也查得到。</div>
        <div class="form-actions" style="justify-content:flex-start;margin-top:8px">
          <button class="btn" data-act="openAudit" data-v="log">🕘 查看異動紀錄</button>
          <button class="btn" data-act="openAudit" data-v="deleted">🗑 已刪除的資料</button></div>
      </div>`;
}
