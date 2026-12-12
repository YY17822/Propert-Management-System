/* =========================================================
   儲存層實作：supabase（第 6 階段 6c）
   ---------------------------------------------------------
   資料：Supabase 資料庫的 rental_management（每張表一張資料庫的表，用 supabase/schema.sql 建）
   檔案：Supabase Storage 的 rental-management（不公開；檔名＝檔案編號）
   用登入的身分連線（sbClient()，在 js/auth/supabase.js），資料庫的權限規則決定能讀寫什麼
   跟本機版不同的地方：
     ・刪除：資料庫不讓程式真的刪，改成標記 deleted_at
     ・沒有過渡用的 legacy_docs 表和 legacy 欄位（第 6 階段 6d，noLegacy）：「舊資料轉換做過了」的記號由 storage.js 補上、拿掉；
       還有其他放不進正式欄位的內容 → 不存，顯示原因（不會悄悄丟掉）
     ・異動紀錄：資料庫自己記（trigger），程式寫的不送（serverAudit）
     ・讀回來的每一筆整理成跟本機存的一樣：拿掉空的欄位、資料庫自己加的欄位（seq、建立者…），時間統一格式
   別的裝置（或分頁）同時在用：
     ・別處改了：資料庫的變動記錄（change_log）記下每次寫入是哪個分頁（SB_CLIENT_ID）；
       切回這個視窗、每 15 秒看一次，有別的分頁寫過 → 通知儲存層（沒有沒存的修改就直接讀最新的，不然暫停請使用者重新整理）
     ・連線狀態：每次跟資料庫來回後回報（setConn），畫面的燈號依它顯示；定時檢查也順便確認連線
       沒有分頁識別的（例如在 SQL Editor 直接改）不算：靠下面的存檔前檢查保護
     ・存檔前檢查：記住每一筆「這台上次看到的內容」（known）；寫入前先讀資料庫現在的內容，
       別處改過、而且跟這次要寫的不一樣 → 不寫，丟出衝突（畫面讓使用者選「重新載入」或「用我的覆蓋」）
       一模一樣的不算衝突（例如兩邊依同樣的資料算出同樣的應收）；兩邊都刪掉的也不算
   ========================================================= */
const SB_PAGE = 1000, SB_CHUNK = 500, SB_ID_CHUNK = 200;
const SB_SERVER_COLS = ['seq', 'created_by', 'updated_by'];          // 資料庫自己填的
const SB_KEEP_TIMES = new Set(['notes']);
const SB_READ_ONLY = new Set(['audit_log', 'members']);
const SB_WATCH_MS = 15000;           // 程式只能讀：異動紀錄由資料庫記、使用者名單在 Supabase 後台管理（寫了會被拒絕，所以不送）                              // 這些表的 created_at／updated_at 是資料本身（筆記的建立、修改日）

function sbFail(error, t, what){
  const e = new Error(`${tableLabel(t)}${what}失敗：${sbErrorText(error)}`);
  e.table = t; e.cause = error;
  return e;
}

// 放不進資料庫的內容（6d）：整理後還留在 legacy、legacy_docs 的
function sbNoLegacyError(t, rows){
  const keys = t === 'legacy_docs' ? rows.map(r => r.id) : [...new Set(rows.flatMap(r => Object.keys(r.legacy)))];
  const e = new Error(`${tableLabel(t)}有 ${rows.length} 筆資料放不進資料庫的欄位（${keys.slice(0, 5).join('、')}），沒有存檔。請下載備份，把這個訊息給維護程式的人。`);
  e.table = t; return e;
}

STORAGE_ADAPTERS.supabase = {
  serverAudit: true,
  noLegacy: true,
  known: {},                                         // 表名 → Map(id → 這台上次看到的內容（rowJson）)：存檔前檢查用
  lastSeen: null,                                    // 看過的變動記錄到哪一筆（null＝變動記錄不能用，例如還沒重新執行 schema.sql）
  watchTimer: null,
  async init(){
    const { data: { session } } = await sbClient().auth.getSession();
    if(!session) throw new Error('還沒登入 Supabase');
  },
  // 開啟時：全部的表同時開始讀（一張一張讀要等 28 次來回），loadTable 再拿各自的結果
  prefetch: null,
  async listTables(){
    this.known = {};
    // 先記下變動記錄到哪一筆，再讀資料：讀的時候別處寫的，之後會被發現（反過來就可能漏掉）
    try{
      const { data, error } = await sbClient().from('change_log').select('id').order('id', { ascending: false }).limit(1);
      this.lastSeen = error ? null : ((data && data[0] && data[0].id) || 0);
    }catch(e){ this.lastSeen = null; }
    this.prefetch = {};
    DB_TABLES.forEach(t => { const p = this.fetchAll(t); p.catch(() => {}); this.prefetch[t] = p; });
    return DB_TABLES.slice();
  },
  // 讀一張表的全部（每次最多 1000 筆，分批讀；照新增的順序）
  async fetchAll(t){
    const out = [];
    for(let from = 0; ; from += SB_PAGE){
      const { data, error } = await sbClient().from(t).select('*').order('seq', { ascending: true }).range(from, from + SB_PAGE - 1);
      if(error){ setConn(false, sbErrorText(error)); throw sbFail(error, t, '讀取'); }
      setConn(true);
      out.push(...(data || []));
      if(!data || data.length < SB_PAGE) return out;
    }
  },
  // 資料庫的一筆 → 跟本機存的一樣
  clean(t, r){
    const cols = columnsOf(t) || {}, o = {};
    for(const [k, v] of Object.entries(r)){
      if(v == null || SB_SERVER_COLS.includes(k)) continue;
      if((k === 'created_at' || k === 'updated_at') && !SB_KEEP_TIMES.has(t)) continue;
      const c = cols[k], type = c && c.type;
      if(type === 'ts' && typeof v === 'string'){
        const d = new Date(v), iso = isNaN(d) ? v : d.toISOString();
        // 筆記的建立／修改日存的是日期（2026-03-02）：資料庫存成當天 0 點，讀回來還原成日期
        o[k] = SB_KEEP_TIMES.has(t) && /T00:00:00\.000Z$/.test(iso) ? iso.slice(0, 10) : iso;
      }
      else if((type === 'money' || type === 'num' || type === 'int') && typeof v === 'string' && v !== '' && isFinite(v)) o[k] = Number(v);
      else o[k] = v;
    }
    return o;
  },
  async loadTable(t){
    const p = this.prefetch && this.prefetch[t];
    if(p) delete this.prefetch[t];                   // 只用一次：之後再讀（例如異動紀錄畫面）就重新讀最新的
    const rows = (await (p || this.fetchAll(t))).map(r => this.clean(t, r));
    if(!SB_READ_ONLY.has(t)) this.known[t] = new Map(rows.map(r => [r.id, rowJson(r)]));
    return rows;
  },
  remember(t, rows){ const m = this.known[t] = this.known[t] || new Map(); rows.forEach(r => m.set(r.id, rowJson(this.clean(t, r)))); },
  // 存檔前檢查：別處改過、而且跟這次要寫的不一樣的那幾筆
  async conflicts(t, rows){
    const mine = this.known[t] || new Map(), ids = rows.map(r => r.id), now = new Map();
    for(let i = 0; i < ids.length; i += SB_ID_CHUNK){
      const { data, error } = await sbClient().from(t).select('*').in('id', ids.slice(i, i + SB_ID_CHUNK));
      if(error){ setConn(false, sbErrorText(error)); throw sbFail(error, t, '讀取'); }
      (data || []).forEach(r => now.set(r.id, this.clean(t, r)));
    }
    return rows.filter(r => {
      const cur = now.get(r.id);
      if(!cur) return false;                                         // 資料庫還沒有：新的
      const j = rowJson(cur);
      if(j === mine.get(r.id)) return false;                         // 這台上次看到之後沒人改過
      if(j === rowJson(r)) return false;                             // 別處改成一樣的內容
      if(r.deleted_at && cur.deleted_at) return false;               // 兩邊都刪掉了
      return true;
    }).map(r => r.id);
  },
  async rawTable(t){ try{ return JSON.stringify(await this.fetchAll(t)); }catch(e){ return null; } },
  // 新增或整筆覆蓋：跟本機一樣，這一筆沒有的欄位會被清空
  async upsert(t, rows, opts){
    if(SB_READ_ONLY.has(t) || !rows.length) return;
    if(!DB_TABLES.includes(t)) throw sbNoLegacyError(t, rows);                       // 6d：沒有這張表（legacy_docs）
    const odd = rows.filter(r => r.legacy != null);
    if(odd.length) throw sbNoLegacyError(t, odd);                                     // 6d：沒有 legacy 欄位
    if(!(opts && opts.force)){
      const bad = await this.conflicts(t, rows);
      if(bad.length){
        const e = new Error(`${tableLabel(t)}有 ${bad.length} 筆在別的裝置被修改過`);
        e.conflict = { table: t, ids: bad }; throw e;
      }
    }
    // 每一筆都給齊所有欄位（沒有的給 null）：程式庫只更新「有出現的欄位」，清空的欄位（例如刪掉備註）不給就不會被清掉
    const keys = Object.keys(dbColumnsOf(t) || {}).filter(k => !SB_SERVER_COLS.includes(k));
    const clean = rows.map(r => { const o = {}; keys.forEach(k => { o[k] = r[k] === undefined ? null : r[k]; }); return o; });
    for(let i = 0; i < clean.length; i += SB_CHUNK){
      const { data, error } = await sbClient().from(t).upsert(clean.slice(i, i + SB_CHUNK), { onConflict: 'id', defaultToNull: true }).select('*');
      if(error){ setConn(false, sbErrorText(error)); throw sbFail(error, t, '存檔'); }
      setConn(true);
      this.remember(t, data || []);                  // 存進去的樣子（資料庫補上的欄位也算）＝這台最新看到的
    }
  },
  // 刪除：標記刪除時間（資料庫不讓程式真的刪）
  async remove(t, ids){
    if(SB_READ_ONLY.has(t) || !ids.length) return;
    const at = new Date().toISOString();
    for(let i = 0; i < ids.length; i += SB_ID_CHUNK){
      const part = ids.slice(i, i + SB_ID_CHUNK), q = sbClient().from(t);
      const { data, error } = await q.update({ deleted_at: at }).in('id', part).select('*');
      if(error){ setConn(false, sbErrorText(error)); throw sbFail(error, t, '刪除'); }
      setConn(true);
      this.remember(t, data || []);
    }
  },

  // 別處改了資料：切回這個視窗時、每 30 秒看一次變動記錄
  async checkChanges(){
    if(this.lastSeen == null){                       // 沒有變動記錄：只確認連線
      const { error } = await sbClient().from('properties').select('id').limit(1);
      setConn(!error, error && sbErrorText(error));
      return false;
    }
    let foreign = false;
    for(let page = 0; page < 20; page++){
      const { data, error } = await sbClient().from('change_log').select('id, client').gt('id', this.lastSeen).order('id', { ascending: true }).limit(200);
      setConn(!error, error && sbErrorText(error));
      if(error || !data || !data.length) break;
      this.lastSeen = data[data.length - 1].id;
      if(data.some(r => r.client && r.client !== SB_CLIENT_ID)) foreign = true;
      if(data.length < 200) break;
    }
    return foreign;
  },
  onExternalChange(cb){
    clearInterval(this.watchTimer);
    const check = () => { if(document.visibilityState === 'hidden') return;
      this.checkChanges().then(f => { if(f) cb('change_log'); }).catch(e => setConn(false, sbErrorText(e))); };
    this.watchTimer = setInterval(check, SB_WATCH_MS);
    if(!this.watching){                              // 只加一次（重新登入會再呼叫）
      this.watching = true;
      document.addEventListener('visibilitychange', () => this._check && this._check());
      window.addEventListener('focus', () => this._check && this._check());
      window.addEventListener('offline', () => setConn(false, '這台裝置沒有網路'));
      window.addEventListener('online', () => this._check && this._check());
    }
    this._check = check;
  },

  // 上傳的檔案：Supabase Storage
  files: {
    bucket(){ return sbClient().storage.from(CONFIG.supabase.bucket); },
    async put(id, blob){
      const { error } = await this.bucket().upload(id, blob, { upsert: true, contentType: (blob && blob.type) || 'application/octet-stream' });
      if(error) throw new Error('檔案上傳失敗：' + sbErrorText(error));
    },
    async get(id){
      const { data, error } = await this.bucket().download(id);
      if(error){
        if(/not.?found|404|does not exist/i.test(String(error.message || '') + (error.statusCode || ''))) return undefined;   // 跟本機一樣：沒有就回傳 undefined
        throw new Error('檔案讀取失敗：' + sbErrorText(error));
      }
      return data;
    },
    async del(id){
      const { error } = await this.bucket().remove([id]);
      if(error) throw new Error('檔案刪除失敗：' + sbErrorText(error));
    }
  }
};
