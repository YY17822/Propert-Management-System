/* =========================================================
   儲存層實作：supabase（第 6 階段 6c）
   ---------------------------------------------------------
   資料：Supabase 資料庫的 rental_management（每張表一張資料庫的表，用 supabase/schema.sql 建）
   檔案：Supabase Storage 的 rental-management（不公開；檔名＝檔案編號）
   用登入的身分連線（sbClient()，在 js/auth/supabase.js），資料庫的權限規則決定能讀寫什麼
   跟本機版不同的地方：
     ・刪除：資料庫不讓程式真的刪（只有 legacy_docs 可以），其他表改成標記 deleted_at
     ・異動紀錄：資料庫自己記（trigger），程式寫的不送（serverAudit）
     ・讀回來的每一筆整理成跟本機存的一樣：拿掉空的欄位、資料庫自己加的欄位（seq、建立者…），時間統一格式
   還沒做：別的裝置改了資料時通知這邊（目前是各自存自己改的那幾筆，同一筆後存的蓋掉先存的）
   ========================================================= */
const SB_PAGE = 1000, SB_CHUNK = 500, SB_ID_CHUNK = 200;
const SB_SERVER_COLS = ['seq', 'created_by', 'updated_by'];          // 資料庫自己填的
const SB_KEEP_TIMES = new Set(['notes']);
const SB_READ_ONLY = new Set(['audit_log', 'members']);           // 程式只能讀：異動紀錄由資料庫記、使用者名單在 Supabase 後台管理（寫了會被拒絕，所以不送）                              // 這些表的 created_at／updated_at 是資料本身（筆記的建立、修改日）

function sbFail(error, t, what){
  const e = new Error(`${tableLabel(t)}${what}失敗：${sbErrorText(error)}`);
  e.table = t; e.cause = error;
  return e;
}

STORAGE_ADAPTERS.supabase = {
  serverAudit: true,
  async init(){
    const { data: { session } } = await sbClient().auth.getSession();
    if(!session) throw new Error('還沒登入 Supabase');
  },
  // 開啟時：全部的表同時開始讀（一張一張讀要等 28 次來回），loadTable 再拿各自的結果
  prefetch: null,
  async listTables(){
    this.prefetch = {};
    SCHEMA_TABLES.forEach(t => { const p = this.fetchAll(t); p.catch(() => {}); this.prefetch[t] = p; });
    return SCHEMA_TABLES.slice();
  },
  // 讀一張表的全部（每次最多 1000 筆，分批讀；照新增的順序）
  async fetchAll(t){
    const out = [];
    for(let from = 0; ; from += SB_PAGE){
      const { data, error } = await sbClient().from(t).select('*').order('seq', { ascending: true }).range(from, from + SB_PAGE - 1);
      if(error) throw sbFail(error, t, '讀取');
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
    return (await (p || this.fetchAll(t))).map(r => this.clean(t, r));
  },
  async rawTable(t){ try{ return JSON.stringify(await this.fetchAll(t)); }catch(e){ return null; } },
  // 新增或整筆覆蓋：跟本機一樣，這一筆沒有的欄位會被清空
  async upsert(t, rows){
    if(SB_READ_ONLY.has(t) || !rows.length) return;
    // 每一筆都給齊所有欄位（沒有的給 null）：程式庫只更新「有出現的欄位」，清空的欄位（例如刪掉備註）不給就不會被清掉
    const keys = Object.keys(columnsOf(t) || {}).filter(k => !SB_SERVER_COLS.includes(k));
    const clean = rows.map(r => { const o = {}; keys.forEach(k => { o[k] = r[k] === undefined ? null : r[k]; }); return o; });
    for(let i = 0; i < clean.length; i += SB_CHUNK){
      const { error } = await sbClient().from(t).upsert(clean.slice(i, i + SB_CHUNK), { onConflict: 'id', defaultToNull: true });
      if(error) throw sbFail(error, t, '存檔');
    }
  },
  // 刪除：legacy_docs 真的刪；其他表標記刪除時間（資料庫不讓程式真的刪）
  async remove(t, ids){
    if(SB_READ_ONLY.has(t) || !ids.length) return;
    const at = new Date().toISOString();
    for(let i = 0; i < ids.length; i += SB_ID_CHUNK){
      const part = ids.slice(i, i + SB_ID_CHUNK), q = sbClient().from(t);
      const { error } = t === 'legacy_docs' ? await q.delete().in('id', part) : await q.update({ deleted_at: at }).in('id', part);
      if(error) throw sbFail(error, t, '刪除');
    }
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
