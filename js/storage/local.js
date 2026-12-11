/* =========================================================
   儲存層實作：local（瀏覽器）
     資料：localStorage，每張資料表存一個項目（suite:表名），資料表清單存在 suite:_tables
     檔案：IndexedDB（suiteDemo2Files）
   第一次開啟時，若有舊格式（整包存在 suiteDemo2）的資料，會自動轉成資料表（舊的那包保留不刪）
   另一個分頁改了資料時（瀏覽器的 storage 事件），通知儲存層暫停
   ========================================================= */
const LOCAL_PREFIX = 'suite:', LOCAL_INDEX = 'suite:_tables', LOCAL_LEGACY_KEY = 'suiteDemo2';

STORAGE_ADAPTERS.local = {
  cache: {},                                             // 表名 → 陣列（跟 localStorage 同步）
  key: t => LOCAL_PREFIX + t,
  readIndex(){
    const raw = localStorage.getItem(LOCAL_INDEX);
    if(raw == null) return [];
    let idx;
    try{ idx = JSON.parse(raw); }catch(e){ const err = new Error('資料表清單損毀：' + e.message); err.table = '_tables'; err.raw = raw; throw err; }
    if(!Array.isArray(idx) || idx.some(t => typeof t !== 'string')){ const err = new Error('資料表清單內容不對'); err.table = '_tables'; err.raw = raw; throw err; }
    return idx;
  },
  write(t, rows){
    localStorage.setItem(this.key(t), JSON.stringify(rows));
    const idx = this.readIndex();
    if(!idx.includes(t)){ idx.push(t); localStorage.setItem(LOCAL_INDEX, JSON.stringify(idx)); }
    this.cache[t] = rows;
  },

  async init(){
    // 舊格式轉換：還沒有資料表、但有舊的整包資料
    if(localStorage.getItem(LOCAL_INDEX) == null){
      const old = localStorage.getItem(LOCAL_LEGACY_KEY);
      if(old){
        let d;
        try{ d = JSON.parse(old); }catch(e){ const err = new Error('舊格式資料損毀：' + e.message); err.table = '_legacy'; err.raw = old; throw err; }
        // 先做完所有舊資料轉換再存成資料表（不然會存出一張空的租約表，之後就不會再轉換了）
        const tb = toTables(normalizeData(d));
        Object.entries(tb).forEach(([t, rows]) => this.write(t, rows));
      }
    }
  },
  async listTables(){ return this.readIndex(); },
  async loadTable(t){
    const raw = localStorage.getItem(this.key(t));
    if(raw == null) throw new Error('找不到這張表（清單上有，但內容不見了）');
    const rows = JSON.parse(raw);
    this.cache[t] = rows;
    return rows;
  },
  async rawTable(t){ return t === '_tables' ? localStorage.getItem(LOCAL_INDEX) : localStorage.getItem(this.key(t)); },
  async upsert(t, rows){
    const arr = (this.cache[t] || []).slice();
    rows.forEach(r => { const i = arr.findIndex(x => x.id === r.id); if(i >= 0) arr[i] = r; else arr.push(r); });
    this.write(t, arr);
  },
  // 接在最後、只留最近 keep 筆（異動紀錄用；第 5 階段 5a）
  async append(t, rows, keep){
    let arr = this.cache[t];
    if(!arr){ try{ arr = JSON.parse(localStorage.getItem(this.key(t)) || '[]'); }catch(e){ arr = []; } }
    arr = arr.concat(rows);
    if(keep && arr.length > keep) arr = arr.slice(arr.length - keep);
    this.write(t, arr);
  },
  // 整張表換掉（從備份還原用）：資料表清單壞掉也照樣寫，並把清單修好
  async replaceTable(t, rows){
    localStorage.setItem(this.key(t), JSON.stringify(rows));
    let idx; try{ idx = this.readIndex(); }catch(e){ idx = []; }
    if(!idx.includes(t)){ idx.push(t); localStorage.setItem(LOCAL_INDEX, JSON.stringify(idx)); }
    this.cache[t] = rows;
  },
  async remove(t, ids){
    const gone = new Set(ids);
    this.write(t, (this.cache[t] || []).filter(x => !gone.has(x.id)));
  },
  // 另一個分頁改了 suite: 開頭的資料（同一個分頁自己寫入不會觸發）
  onExternalChange(cb){
    window.addEventListener('storage', e => { if(e.key == null || e.key.startsWith(LOCAL_PREFIX)) cb(e.key); });
  },

  // 上傳的檔案：IndexedDB
  files: {
    db: null,
    open(){
      if(this.db) return Promise.resolve(this.db);
      return new Promise((res, rej) => {
        const r = indexedDB.open('suiteDemo2Files', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('files');
        r.onsuccess = () => { this.db = r.result; res(this.db); };
        r.onerror = () => rej(r.error);
      });
    },
    async put(id, blob){ const db = await this.open(); return new Promise((res, rej) => { const tx = db.transaction('files','readwrite'); tx.objectStore('files').put(blob, id); tx.oncomplete = res; tx.onerror = () => rej(tx.error); }); },
    async get(id){ const db = await this.open(); return new Promise((res, rej) => { const q = db.transaction('files').objectStore('files').get(id); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); },
    async del(id){ const db = await this.open(); return new Promise((res, rej) => { const tx = db.transaction('files','readwrite'); tx.objectStore('files').delete(id); tx.oncomplete = res; tx.onerror = () => rej(tx.error); }); }
  }
};
