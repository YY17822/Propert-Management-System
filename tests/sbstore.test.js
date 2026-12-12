// 第 6 階段 6c：資料存在 Supabase（js/storage/supabase.js）
//   用假的 Supabase（不連網路）模擬資料庫的行為：回傳全部欄位（沒有的是 null）、欄位順序跟程式不同、JSON 內的順序會變、
//   時間格式不同、檢查外鍵／必填／選項、不能真的刪除、資料庫自己記異動紀錄、每次最多回傳 1000 筆
//   6d 起資料庫沒有 legacy_docs 表、legacy 欄位（跟 supabase/schema.sql 一樣）
//   node tests/sbstore.test.js
const fs = require('fs'), os = require('os'), path = require('path');
const ROOT = path.resolve(__dirname, '..'), TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'suite-sbstore-'));
['index.html', 'css', 'js'].forEach(f => fs.cpSync(path.join(ROOT, f), path.join(TMP, f), { recursive: true }));
fs.writeFileSync(TMP + '/js/vendor/supabase.js', `// 假的 Supabase 資料庫（資料放在 window.__DB，測試程式在不同視窗間共用）
window.supabase = { createClient(url, key, opts){
  const DB = window.__DB, J = v => JSON.parse(JSON.stringify(v));
  const sortObj = v => Array.isArray(v) ? v.map(sortObj) : v && typeof v === 'object' ? Object.keys(v).sort((a, b) => a.length - b.length || (a < b ? -1 : 1)).reduce((o, k) => (o[k] = sortObj(v[k]), o), {}) : v;   // jsonb 的鍵順序
  const pgTs = v => v == null ? v : new Date(v).toISOString().replace('Z', '+00:00');
  const cols = t => dbColumnsOf(t);
  const NOTABLE = t => !DB_TABLES.includes(t) && !['change_log'].includes(t) ? { data: null, error: { code: 'PGRST205', message: "Could not find the table 'rental_management." + t + "' in the schema cache" } } : null;
  const order = t => { const c = cols(t), ks = Object.keys(c); return ['id', 'seq', ...ks.filter(k => k !== 'id')]; };   // 資料庫的欄位順序
  const T = t => DB.tables[t] = DB.tables[t] || [];
  const uid = () => DB.uid;
  const out = (t, r) => { const c = cols(t), o = {}; order(t).forEach(k => { let v = r[k]; if(v === undefined) v = null;
    if(c[k] && c[k].type === 'ts') v = pgTs(v); if(c[k] && c[k].type === 'json' && v) v = sortObj(v); o[k] = v; }); return o; };
  const strip = r => { const o = {}; Object.entries(r).forEach(([k, v]) => { if(v != null && k !== 'seq') o[k] = v; }); return o; };
  const audit = (t, act, b, a) => { if(['charges', 'legacy_docs', 'audit_log'].includes(t)) return;
    T('audit_log').push({ id: 'au' + (++DB.seq), seq: DB.seq, table_name: t, row_id: (a || b).id, action: act, changed_at: new Date().toISOString(), changed_by: uid(),
      before: act === 'insert' ? null : strip(b), after: act === 'delete' ? null : strip(a) }); };
  const META = ['created_at', 'updated_at', 'created_by', 'updated_by'];
  const same = (a, b) => { const x = { ...strip(a) }, y = { ...strip(b) }; META.forEach(k => { delete x[k]; delete y[k]; }); return JSON.stringify(sortObj(x)) === JSON.stringify(sortObj(y)); };
  const check = (t, r) => { const c = cols(t);
    for(const [k, v] of Object.entries(r)){ if(!c[k] && k !== 'seq') return 'column ' + k + ' does not exist'; }
    for(const [k, d] of Object.entries(c)){ const v = r[k];
      if(v == null){ if(d.req && k !== 'id') return 'null value in column "' + k + '" violates not-null constraint'; continue; }
      if(d.type === 'enum' && !d.opts.includes(v)) return 'violates check constraint ' + t + '_' + k + '_check';
      if(d.type === 'ref' && d.to !== 'members' && !T(d.to).some(x => x.id === v)) return 'insert or update on table "' + t + '" violates foreign key constraint ' + t + '_' + k + '_fkey'; }
    return ''; };
  const log = (t, client) => DB.noChangeLog || T('change_log').push({ id: ++DB.logSeq, table_name: t, client: client || null });
  const write = (t, rows, client) => { DB.calls.push(['upsert', t, rows.length]);
    if(NOTABLE(t)) return NOTABLE(t).error ? { error: NOTABLE(t).error } : null;
    if(t === 'audit_log' || t === 'members') return { error: { code: '42501', message: 'permission denied for table ' + t } };
    for(const r0 of J(rows)){
      const r = { ...r0 }, i = T(t).findIndex(x => x.id === r.id), old = i >= 0 ? T(t)[i] : null;
      const err = check(t, r); if(err) return { error: { code: '23503', message: err } };
      if(old){ r.seq = old.seq; r.created_at = old.created_at; r.created_by = old.created_by; }
      else { r.seq = ++DB.seq; r.created_at = r.created_at || new Date().toISOString(); r.created_by = uid(); }
      r.updated_by = uid();
      if(old) T(t)[i] = r; else T(t).push(r);
      if(!old) audit(t, 'insert', null, r);
      else if(!old.deleted_at && r.deleted_at) audit(t, 'delete', old, null);
      else if(old.deleted_at && !r.deleted_at) audit(t, 'insert', null, r);
      else if(!same(old, r)) audit(t, 'update', old, r);
    }
    log(t, client);
    return { error: null }; };
  const thenable = f => ({ then(res, rej){ return Promise.resolve().then(f).then(res, rej); } });
  return {
    auth: {
      async getSession(){ return { data: { session: DB.session } }; },
      onAuthStateChange(){ return { data: { subscription: { unsubscribe(){} } } }; },
      async signInWithPassword(){ return { data: {}, error: { message: 'Invalid login credentials' } }; },
      async signOut(){ DB.session = null; return { error: null }; }
    },
    from(t){
      // 查詢：select(...).in/eq/gt/order/limit/range，upsert(...).select()，update(...).in(...).select()，delete().in(...)
      const q = { _f: [], _order: null, _asc: true, _lim: null, _from: 0, _to: 1e9, _sel: null,
        in(c, ids){ q._f.push(r => ids.includes(r[c])); return q; }, eq(c, v){ q._f.push(r => r[c] === v); return q; },
        gt(c, v){ q._f.push(r => r[c] > v); return q; },
        order(c, o){ q._order = c; q._asc = !(o && o.ascending === false); return q; }, limit(n){ q._lim = n; return q; },
        range(a, b){ q._from = a; q._to = b; return q; },
        select(){ q._sel = true; return q; },
        then(res, rej){ DB.inflight = (DB.inflight || 0) + 1; DB.maxInflight = Math.max(DB.maxInflight || 0, DB.inflight);   // 同時有幾個在讀
          return new Promise(r => setTimeout(r, 3)).then(() => { DB.inflight--; return q._run(); }).then(res, rej); },
        _rows(){ let rows = T(t).slice().sort((a, b) => (q._order === 'id' ? 0 : a.seq - b.seq) || (a.id > b.id ? 1 : -1));
          if(q._order === 'id') rows.sort((a, b) => (a.id - b.id) * (q._asc ? 1 : -1));
          q._f.forEach(f => { rows = rows.filter(f); });
          rows = rows.slice(q._from, Math.min(q._to + 1, q._from + 1000));      // PostgREST 每次最多 1000 筆
          if(q._lim != null) rows = rows.slice(0, q._lim);
          return rows; },
        _run(){
          if(q._op === 'upsert'){ if(!q._o || q._o.onConflict !== 'id') return { error: { message: 'no onConflict' } };
            const r = write(t, q._rows0, q._client); return r.error ? r : { data: q._sel ? q._rows0.map(x => out(t, T(t).find(y => y.id === x.id))) : null, error: null }; }
          if(q._op === 'update'){ DB.calls.push(['update', t]);
            if(t === 'audit_log' || t === 'members') return { error: { code: '42501', message: 'permission denied for table ' + t } };
            const hit = q._rows(); const r = write(t, hit.map(x => ({ ...x, ...q._patch })), q._client);
            return r.error ? r : { data: q._sel ? hit.map(x => out(t, T(t).find(y => y.id === x.id))) : null, error: null }; }
          if(q._op === 'delete'){ DB.calls.push(['delete', t]);
            return { error: { code: '42501', message: 'permission denied for table ' + t } }; }
          DB.calls.push(['select', t]);
          if(NOTABLE(t)) return NOTABLE(t);
          if(t === 'change_log' && DB.noChangeLog) return { data: null, error: { code: 'PGRST205', message: "Could not find the table 'rental_management.change_log'" } };
          return { data: q._rows().map(r => t === 'change_log' ? J(r) : out(t, r)), error: null }; }
      };
      const client = opts.global && opts.global.clientInfo && opts.global.clientInfo.suite;
      return {
        select(){ return q; },
        upsert(rows, o){ Object.assign(q, { _op: 'upsert', _rows0: J(rows), _o: o, _client: client }); return q; },
        update(patch){ Object.assign(q, { _op: 'update', _patch: patch, _client: client }); return q; },
        delete(){ Object.assign(q, { _op: 'delete', _client: client }); return q; }
      };
    },
    storage: { from(b){ DB.bucket = b; return {
      async upload(id, blob, o){ DB.files[id] = blob; DB.calls.push(['upload', id, o && o.upsert]); return { data: { path: id }, error: null }; },
      async download(id){ return id in DB.files ? { data: DB.files[id], error: null } : { data: null, error: { message: 'Object not found', statusCode: '404' } }; },
      async remove(ids){ ids.forEach(id => delete DB.files[id]); return { data: [], error: null }; } }; } }
  };
} };
`);
const { JSDOM, VirtualConsole } = require('jsdom'); const serve = require('./serve');
let pass = 0, fail = 0;
const ok = (c, m) => { if(c) pass++; else { fail++; console.log('✗', m); } };
const DB = { tables: { members: [{ id: 'm1', seq: 1, user_id: 'u1', display_name: '楊先生', email: 'a@b.c', active: true }], change_log: [] }, seq: 1, logSeq: 0, files: {}, calls: [],
  uid: 'u1', session: { user: { id: 'u1', email: 'a@b.c' } } };
(async () => {
  const S = await serve(TMP), errs = [], alerts = [];
  const open = async (q) => {
    const vc = new VirtualConsole(); vc.on('jsdomError', e => errs.push(String(e.message || e)));
    const dom = await JSDOM.fromURL(S.url('index.html' + (q == null ? '?auth=supabase' : q)), { runScripts: 'dangerously', resources: 'usable', virtualConsole: vc,
      beforeParse(w){ w.__DB = DB; w.confirm = () => true; w.alert = m => alerts.push(String(m)); w.indexedDB = { open(){ return {}; } };
        w.HTMLElement.prototype.getBoundingClientRect = () => ({ top: 0 }); } });
    await new Promise(r => dom.window.addEventListener('load', r));
    await dom.window.appReady; await dom.window.eval('flushSave()'); return dom.window;
  };
  const alive = t => (DB.tables[t] || []).filter(r => !r.deleted_at);
  const txt = (w, s) => { const e = w.document.querySelector(s); return e ? e.textContent.replace(/\s+/g, ' ').trim() : ''; };
  // 程式的資料（比對用）：每張表依編號排、欄位排序
  //   使用者名單不比（在 Supabase 後台管理；測試用範例資料取代 data 時名單會是空的）
const DB_TABLESOK = () => Object.values(DB.tables).every(rows => rows.every(r => !('legacy' in r)));
const snap = w => JSON.parse(w.eval(`JSON.stringify(Object.fromEntries(Object.entries(dataTables()).filter(([t]) => t !== 'members').map(([t, rows]) => [t, rows.map(r => rowJson(r)).sort()])))`));

  // 【1】空的資料庫：可以開啟，沒有「載入範例資料」
  let w = await open();
  ok(w.eval('CONFIG.storage') === 'supabase' && w.eval('CONFIG.auth') === 'supabase', '【1】試用開關：登入和資料都用 Supabase');
  ok(!w.eval('StoreState.broken.length') && w.eval('StoreState.mode') === 'normal', '【1】正常模式：' + JSON.stringify(w.eval('StoreState.broken')));
  ok(/楊先生/.test(txt(w, '#userChip')), '【1】已登入');
  w.eval("currentPage='tenant';render()");
  ok(!w.document.querySelector('[data-act="loadSample"]'), '【1】沒有「載入範例資料」按鈕');
  w.eval('loadSample()');
  ok(alerts.some(a => /不能載入範例資料/.test(a)) && !alive('tenants').length, '【1】直接呼叫也擋下，資料庫沒有假資料');
  let threw = false; try{ w.eval('addSampleProperty()'); }catch(e){ threw = true; }
  ok(threw, '【1】範例物件也擋下');

  // 【2】一次存進一大批（測試才用範例資料）：被指向的表要先存，不然資料庫會拒絕
  w.eval("CONFIG.storage='local'; loadSample(); CONFIG.storage='supabase'");
  await w.eval('flushSave()');
  ok(!w.eval('StoreState.saveError'), '【2】存檔成功：' + (w.eval('StoreState.saveError && StoreState.saveError.message') || ''));
  const before = snap(w), cnt = Object.fromEntries(Object.entries(before).map(([t, r]) => [t, r.length]));
  ok(Object.entries(cnt).every(([t, n]) => alive(t).length === n), '【2】每張表筆數一樣：' + JSON.stringify(Object.entries(cnt).filter(([t, n]) => alive(t).length !== n)));
  ok(alive('tenants').length > 0 && alive('charges').length > 0, '【2】有房客、應收');
  ok(!DB.calls.some(c => c[1] === 'audit_log' && c[0] !== 'select'), '【2】程式沒有寫異動紀錄（資料庫自己記）');
  ok((DB.tables.audit_log || []).length > 0 && DB.tables.audit_log.every(a => a.changed_by === 'u1'), '【2】資料庫記了異動紀錄，記的是登入的帳號');
  ok(!(DB.tables.audit_log || []).some(a => a.table_name === 'charges'), '【2】應收不記異動');

  // 【3】重新開啟：讀回來跟存進去的一樣，而且不會因為欄位順序、時間格式不同就全部重存
  DB.calls.length = 0; DB.maxInflight = 0;
  w = await open();
  ok(DB.maxInflight >= 20, '【3】開啟時各表同時讀（最多同時 ' + DB.maxInflight + ' 個）');
  ok(DB.calls.filter(c => c[0] === 'select').length === new Set(DB.calls.filter(c => c[0] === 'select').map(c => c[1])).size + 1, '【3】每張表只讀一次（＋登入查名單）');
  ok(!w.eval('StoreState.broken.length'), '【3】讀得進來：' + JSON.stringify(w.eval('StoreState.broken.map(b => b.table + b.error)')));
  { const now = snap(w), diff = Object.keys({ ...now, ...before }).filter(t => JSON.stringify(now[t]) !== JSON.stringify(before[t]));
    ok(!diff.length, '【3】讀回來的資料一樣：' + diff.map(t => { const a = new Set(before[t] || []), b2 = new Set(now[t] || []);
      return t + ' 少了 ' + [...a].filter(x => !b2.has(x)).slice(0, 1) + ' 多了 ' + [...b2].filter(x => !a.has(x)).slice(0, 1); }).join(' | ')); }
  ok(w.eval('pendingCount()') === 0, '【3】沒有要重存的（' + w.eval('pendingCount()') + ' 筆：' + JSON.stringify(w.eval('pendingOps().byTable')) + '）');
  ok(!DB.calls.some(c => c[0] !== 'select'), '【3】開啟時沒有寫入任何東西');
  ok(w.eval('data.notes.length') > 0 && w.eval('data.notes.every(n => /^\\d{4}-\\d{2}-\\d{2}$/.test(n.updatedAt))'), '【3】筆記的日期還是日期（不會變成時間）：' + w.eval('data.notes.map(n => n.updatedAt).join()'));

  // 【4】修改：清空欄位、刪除
  const t0 = w.eval('data.tenants.find(t => t.phone).id');
  w.eval(`delete data.tenants.find(t => t.id === '${t0}').phone`);   // 這一筆不再有電話欄位
  const p0 = w.eval('data.payments[0].id');
  w.eval(`data.payments = data.payments.filter(p => p.id !== '${p0}')`);
  w.eval('save()'); await w.eval('flushSave()');
  ok(!w.eval('StoreState.saveError'), '【4】存檔成功：' + (w.eval('StoreState.saveError && StoreState.saveError.message') || ''));
  const tRow = DB.tables.tenants.find(r => r.id === t0);
  ok(tRow.phone == null, '【4】拿掉的電話在資料庫也清掉了（不是留著舊的）：' + JSON.stringify(tRow.phone));
  const pRow = DB.tables.payments.find(r => r.id === p0);
  ok(pRow && pRow.deleted_at, '【4】刪除＝標記刪除時間（資料還在）');
  ok(!DB.calls.some(c => c[0] === 'delete'), '【4】沒有真的刪除');
  ok(DB.tables.audit_log.some(a => a.row_id === p0 && a.action === 'delete'), '【4】資料庫記了刪除');
  ok(DB.tables.audit_log.some(a => a.row_id === t0 && a.action === 'update' && a.before.phone && !('phone' in a.after)), '【4】資料庫記了修改（前後內容）');
  const n4 = DB.tables.audit_log.length;
  w.eval('save()'); await w.eval('flushSave()');
  ok(DB.tables.audit_log.length === n4, '【4】沒改就不會多記');

  // 【5】異動紀錄畫面：讀資料庫的、顯示帳號名稱
  const au = await w.eval('loadAudit()');
  ok(au.length === DB.tables.audit_log.length && au.every(a => !('seq' in a)), '【5】讀得到資料庫的異動紀錄');
  ok(w.eval(`auditUser('u1')`).startsWith('楊先生'), '【5】帳號顯示名稱：' + w.eval(`auditUser('u1')`));
  { const a = au.find(x => x.after && x.after.created_by && x.table_name !== 'notes');
    const html = a ? w.eval(`auditDetail(${JSON.stringify(a.table_name)}, ${JSON.stringify(a.after)})`) : '';
    ok(!!a && !/created_by|updated_by|created_at|updated_at|建立者|修改者/.test(html) && html.includes('整筆內容'), '【5】整筆內容不列建立者、修改者、建立／修改時間'); }
  ok(/建立|created_at/.test(w.eval(`auditDetail('notes', { id: 'n1', title: 'x', created_at: '2026-03-02', created_by: 'u1' })`)) && !/u1/.test(w.eval(`auditDetail('notes', { id: 'n1', title: 'x', created_at: '2026-03-02', created_by: 'u1' })`)), '【5】備忘錄的建立日期照列、建立者不列');
  DB.maxInflight = 0; await w.eval('loadDeletedRows()');
  ok(DB.maxInflight >= 20, '【5】已刪除的資料各表同時讀（最多同時 ' + DB.maxInflight + ' 個）');

  // 【6】重新開啟：刪掉的不見、改的還在
  const after4 = snap(w);
  w = await open();
  ok(JSON.stringify(snap(w)) === JSON.stringify(after4) && w.eval('pendingCount()') === 0, '【6】重新開啟一樣、沒有要重存的');
  ok(!w.eval(`data.payments.some(p => p.id === '${p0}')`), '【6】刪掉的收款不見了');
  ok(w.eval(`!data.tenants.find(t => t.id === '${t0}').phone`), '【6】清掉的電話是空的');

  // 【7】從備份還原（同一份資料）：照順序寫入不會被外鍵擋下，資料一樣
  DB.calls.length = 0;
  w.eval(`pendingRestore = { b: JSON.parse(JSON.stringify(buildBackup())), name: 'x.json' }`);
  await w.eval('doRestore()'); await w.eval('flushSave()');
  ok(!w.eval('StoreState.saveError'), '【7】還原成功：' + (w.eval('StoreState.saveError && StoreState.saveError.message') || ''));
  ok(!DB.calls.some(c => c[1] === 'audit_log' && c[0] !== 'select'), '【7】還原時程式沒有寫異動紀錄');
  w = await open();
  ok(JSON.stringify(snap(w)) === JSON.stringify(after4) && w.eval('pendingCount()') === 0, '【7】還原後重新開啟一樣');

  // 【8】檔案：Storage
  await w.eval(`Files.put('f_test', new Blob(['hello'], { type: 'text/plain' }))`);
  ok(DB.bucket === 'rental-management' && DB.files.f_test, '【8】上傳到 rental-management');
  ok((await w.eval(`Files.get('f_test')`)) === DB.files.f_test, '【8】讀得回來');
  await w.eval(`Files.del('f_test')`);
  ok((await w.eval(`Files.get('f_test')`)) === undefined, '【8】刪掉後讀不到（跟本機一樣回傳 undefined）');

  // 【9】超過 1000 筆：分批讀完
  const base = (DB.tables.notes || []).length;
  for(let i = 0; i < 2345; i++) DB.tables.notes = [...(DB.tables.notes || []), { id: 'nn' + i, seq: ++DB.seq, title: 'n' + i, created_at: '2026-01-01T00:00:00Z' }];
  const rows = await w.eval(`STORAGE_ADAPTERS.supabase.loadTable('notes')`);
  ok(rows.length === base + 2345 && rows[rows.length - 1].id === 'nn2344', '【9】2345 筆分批讀完、照順序：' + rows.length);
  DB.tables.notes = DB.tables.notes.filter(r => !/^nn/.test(r.id));

  // 【10】連不到／被拒絕：顯示原因、自動重試，資料不會不見
  w.eval(`data.tenants[0].note = '測試失敗'`);
  w.eval(`(() => { const c = sbClient(), f = window.__origFrom = c.from; c.from = t => { const q = f.call(c, t); q.upsert = () => ({ select: () => Promise.resolve({ error: { message: 'Failed to fetch' } }) }); return q; }; })()`);
  w.eval('save()'); await w.eval('flushSave()');
  ok(/連不到資料庫/.test(w.eval('StoreState.saveError && StoreState.saveError.message') || ''), '【10】顯示原因：' + w.eval('StoreState.saveError && StoreState.saveError.message'));
  ok(w.eval('pendingCount()') > 0, '【10】修改還在待存清單');
  w.eval(`sbClient().from = window.__origFrom`);
  await w.eval('retrySaveNow()');
  ok(!w.eval('StoreState.saveError') && w.eval('pendingCount()') === 0, '【10】恢復後存進去：' + w.eval('StoreState.saveError && StoreState.saveError.message'));
  ok(DB.tables.tenants.find(r => r.id === w.eval('data.tenants[0].id')).note === '測試失敗', '【10】資料庫是新的內容');

  // 【12】兩台裝置（分頁）同時使用
  const saveOf = async x => { x.eval('save()'); await x.eval('flushSave()'); };
  const focus = async x => { x.dispatchEvent(new x.Event('focus')); await new Promise(r => setTimeout(r, 80)); };
  const dbRow = (t, id) => DB.tables[t].find(r => r.id === id);
  let A = await open(), B = await open();
  ok(A.eval('SB_CLIENT_ID') !== B.eval('SB_CLIENT_ID'), '【12】每個分頁有自己的識別');
  const k0 = A.eval('data.tenants[0].id');
  A.eval(`data.tenants[0].note = 'A改的'`); await saveOf(A);
  ok(DB.tables.change_log.slice(-1)[0].client === A.eval('SB_CLIENT_ID'), '【12】變動記錄記的是 A 的識別');
  await focus(A);
  ok(A.eval('StoreState.mode') === 'normal', '【12】自己存的不會讓自己暫停');
  B.eval("currentPage='tenant';render()");
  await focus(B); await B.eval('flushSave()');
  ok(B.eval('StoreState.mode') === 'normal' && B.eval(`data.tenants.find(t => t.id === '${k0}').note`) === 'A改的', '【12】A 改了 → B 切回視窗時自動讀進最新的：' + B.eval('StoreState.mode'));
  ok(B.eval('currentPage') === 'tenant' && !!B.eval('StoreState.remoteAt'), '【12】畫面停在原本那一頁、記下載入時間');
  ok(B.eval('connLight()[0]') === 'green' && /別的裝置的修改/.test(B.eval('connLight()[2]')), '【12】綠燈，滑過去看得到「已載入別的裝置的修改」');
  // B 正在填表單：不自動讀（避免填到一半被換掉），改成暫停
  A.eval(`data.tenants[0].note = 'A又改'`); await saveOf(A);
  B.eval(`openModal('<div>填表單中</div>')`);
  await focus(B);
  ok(B.eval('StoreState.mode') === 'paused', '【12】開著表單 → 暫停：' + B.eval('StoreState.mode'));
  ok(/別的裝置/.test(B.eval('statusChip()[2]')), '【12】提示「別的裝置」：' + B.eval('statusChip()[2]'));
  ok(B.eval('connLight()[0]') === 'yellow', '【12】暫停時黃燈');
  B.eval(`data.tenants[0].note = 'B想改'`); B.eval('save()'); await B.eval('flushSave()');
  ok(dbRow('tenants', k0).note === 'A又改', '【12】暫停時 B 不會存');
  // 有沒存的修改：也不自動讀
  let B2 = await open();
  A.eval(`data.tenants[0].note = 'A第三次'`); await saveOf(A);
  B2.eval(`data.tenants[data.tenants.length - 1].note = 'B2還沒存'`);   // 改了但還沒呼叫存檔
  await focus(B2);
  ok(B2.eval('StoreState.mode') === 'paused' && B2.eval('pendingCount()') > 0, '【12】有沒存的修改 → 暫停（不會把修改洗掉）');
  // 存檔前檢查：還沒發現（沒切回視窗）就改了同一筆
  let C = await open(); A = await open();
  const k1 = A.eval('data.tenants[1].id');
  A.eval(`data.tenants[1].phone = '0911-000-AAA'`); await saveOf(A);
  C.eval(`data.tenants[1].phone = '0922-000-CCC'`); await saveOf(C);
  ok(C.eval('StoreState.conflict && StoreState.conflict.table') === 'tenants' && C.eval('StoreState.conflict.ids.includes(' + JSON.stringify(k1) + ')'), '【12】同一筆被別處改過 → 衝突：' + JSON.stringify(C.eval('StoreState.conflict')));
  ok(dbRow('tenants', k1).phone === '0911-000-AAA', '【12】衝突時不會蓋掉 A 的');
  ok(/別的裝置/.test(C.eval('StoreState.conflict.error')), '【12】說明：' + C.eval('StoreState.conflict.error'));
  await C.eval('resolveConflictOverwrite()');
  ok(!C.eval('StoreState.conflict') && dbRow('tenants', k1).phone === '0922-000-CCC', '【12】選「用我的覆蓋」→ 存進去');
  C.eval(`data.tenants[1].phone = '0922-000-CC2'`); await saveOf(C);
  ok(!C.eval('StoreState.conflict') && dbRow('tenants', k1).phone === '0922-000-CC2', '【12】覆蓋之後再改：不會又說衝突');
  // 改成一樣的內容、兩邊都刪掉、改不同筆：不算衝突
  let D = await open(); A = await open();
  A.eval(`data.tenants[2].note = '一樣'`); await saveOf(A);
  D.eval(`data.tenants[2].note = '一樣'`); await saveOf(D);
  ok(!D.eval('StoreState.conflict') && !D.eval('StoreState.saveError'), '【12】兩邊改成一樣：不算衝突');
  let E = await open(); A = await open();
  const pp = A.eval('data.payments[0].id');
  A.eval(`data.payments = data.payments.filter(p => p.id !== '${pp}')`); await saveOf(A);
  E.eval(`data.payments = data.payments.filter(p => p.id !== '${pp}')`); await saveOf(E);
  ok(!E.eval('StoreState.conflict') && !E.eval('StoreState.saveError'), '【12】兩邊都刪同一筆：不算衝突：' + JSON.stringify(E.eval('StoreState.conflict')));
  let G = await open(); A = await open();
  A.eval(`data.tenants[3].note = 'A的'`); await saveOf(A);
  G.eval(`data.tenants[4].note = 'G的'`); await saveOf(G);
  ok(!G.eval('StoreState.conflict') && !G.eval('StoreState.saveError'), '【12】改不同筆：不算衝突');
  // 沒有分頁識別的變動（例如在 SQL Editor 直接改）：不暫停
  let F = await open();
  DB.tables.change_log.push({ id: ++DB.logSeq, table_name: 'rooms', client: null });
  await focus(F);
  ok(F.eval('StoreState.mode') === 'normal', '【12】沒有識別的變動不暫停');
  // 變動記錄不能用（還沒重新執行 schema.sql）：照常使用，只是不會提醒
  DB.noChangeLog = true;
  let H = await open();
  ok(H.eval('StoreState.mode') === 'normal' && !H.eval('StoreState.broken.length') && H.eval('STORAGE_ADAPTERS.supabase.lastSeen') === null, '【12】沒有變動記錄也能開（只是不會提醒）');
  H.eval(`data.tenants[0].note = 'H改'`); await saveOf(H); await focus(H);
  ok(!H.eval('StoreState.saveError') && H.eval('StoreState.mode') === 'normal', '【12】沒有變動記錄也能存');
  DB.noChangeLog = false;

  // 【13】連線燈號
  let L = await open();
  ok(L.eval('connLight()[0]') === 'green' && L.eval('connLight()[1]') === '已連線', '【13】正常：綠燈「已連線」');
  ok(L.document.querySelector('#connLight.green') && /已連線/.test(L.document.querySelector('#connLight').textContent), '【13】右上角有燈號');
  L.eval(`(() => { const c = sbClient(), f = window.__of = c.from; c.from = t => { const q = f.call(c, t); const bad = { then(r, j){ return Promise.resolve({ data: null, error: { message: 'Failed to fetch' } }).then(r, j); } };
    ['order', 'gt', 'limit', 'in', 'eq', 'range', 'select'].forEach(k => { bad[k] = () => bad; }); q.select = () => bad; return q; }; })()`);
  await focus(L);
  ok(L.eval('connLight()[0]') === 'red' && /連線中斷/.test(L.eval('connLight()[1]')), '【13】連不到：紅燈「連線中斷」：' + L.eval('connLight()'));
  L.eval(`sbClient().from = window.__of`);
  await focus(L);
  ok(L.eval('connLight()[0]') === 'green', '【13】恢復：綠燈');
  L.dispatchEvent(new L.Event('offline'));
  ok(L.eval('connLight()[0]') === 'red' && /沒有網路/.test(L.eval('connLight()[2]')), '【13】裝置沒網路：紅燈');


  // 【14】正式版清理（6d）：資料庫沒有 legacy_docs、legacy；記號由程式補上、拿掉；放不進去的擋下；備份、還原
  let Z = await open();
  ok(!('legacy_docs' in DB.tables) && DB_TABLESOK(), '【14】資料庫沒有 legacy_docs、每一筆都沒有 legacy');
  ok(!DB.calls.some(c => c[1] === 'legacy_docs'), '【14】程式沒有讀寫 legacy_docs');
  ok(Z.eval(`['payDepositV','ledgerV','expPayV','equipExpV'].every(k => data[k] === 1) && Object.values(data.propertySettings).every(s => s.billTypesLoan === 1)`), '【14】讀進來補上「轉換做過了」的記號（不會重複轉換）');
  ok(Z.eval('pendingCount()') === 0 && !('legacy_docs' in Z.eval('dataTables()')), '【14】要存的資料沒有記號、沒有待存');
  const nCharges = alive('charges').length, nAlloc = alive('payment_allocations').length;
  // 檔案的上傳日：正式欄位
  Z.eval(`data.misc.push({ id: 'mz1', title: '', note: '', fileId: 'fz1', fileName: 'a.jpg', fileType: 'image/jpeg', fileSize: 10, uploadedAt: '2026-12-12', uploadedTs: 1797090000123 })`);
  await saveOf(Z);
  const fz = alive('files').find(r => r.id === 'mz1');
  ok(!Z.eval('StoreState.saveError') && fz && fz.uploaded_on === '2026-12-12' && fz.uploaded_ms === 1797090000123 && !('legacy' in fz), '【14】上傳日存在 uploaded_on、uploaded_ms：' + JSON.stringify(fz));
  Z = await open();
  ok(Z.eval(`JSON.stringify(data.misc.find(m => m.id === 'mz1'))`) === JSON.stringify({ id: 'mz1', title: '', fileId: 'fz1', fileName: 'a.jpg', fileType: 'image/jpeg', fileSize: 10, uploadedAt: '2026-12-12', uploadedTs: 1797090000123, note: '' })
    || Z.eval(`(m => m.uploadedAt === '2026-12-12' && m.uploadedTs === 1797090000123)(data.misc.find(m => m.id === 'mz1'))`), '【14】重新開啟讀得回上傳日');
  ok(Z.eval('pendingCount()') === 0, '【14】重新開啟沒有待存');
  // 放不進正式欄位的：不存、顯示原因；拿掉後照常存
  Z.eval(`data.tenants[0].weird = 'x'; data.tenants[0].name = '改名'`);
  await saveOf(Z);
  ok(/放不進資料庫/.test(Z.eval('StoreState.saveError && StoreState.saveError.message') || '') && alive('tenants').every(r => r.name !== '改名'), '【14】有放不進的欄位：不存、說明原因：' + Z.eval('StoreState.saveError && StoreState.saveError.message'));
  Z.eval(`delete data.tenants[0].weird`); await saveOf(Z);
  ok(!Z.eval('StoreState.saveError') && alive('tenants').some(r => r.name === '改名'), '【14】拿掉後照常存');
  Z.eval(`data.someNewV = 1`); await saveOf(Z);
  ok(/放不進資料庫/.test(Z.eval('StoreState.saveError && StoreState.saveError.message') || '') && !('legacy_docs' in DB.tables), '【14】多出來的頂層資料（以前放 legacy_docs）也擋下');
  Z.eval(`delete data.someNewV`); await saveOf(Z);
  ok(!Z.eval('StoreState.saveError'), '【14】拿掉後恢復');
  // 備份：沒有記號、標記 legacyFree；還原回資料庫不會重複轉換
  const bk = Z.eval('JSON.stringify(buildBackup())'), BK = JSON.parse(bk);
  ok(BK.legacyFree === true && BK.storage === 'supabase' && !('legacy_docs' in BK.tables) && Object.values(BK.tables).every(rows => rows.every(r => !('legacy' in r))), '【14】備份標記 legacyFree、沒有過渡用的記號');
  const snapZ = snap(Z);
  Z.eval(`pendingRestore = { b: ${bk}, name: 'db.json' }`); await Z.eval('doRestore()'); await Z.eval('flushSave()');
  ok(!Z.eval('StoreState.saveError') && JSON.stringify(snap(Z)) === JSON.stringify(snapZ) && alive('charges').length === nCharges && alive('payment_allocations').length === nAlloc, '【14】還原資料庫版的備份：資料一樣、應收沖帳沒有重複轉換');
  // 本機版、舊版的備份：不能還原到資料庫
  const localB = JSON.parse(bk); localB.storage = 'local'; delete localB.legacyFree;
  ok(/不是從資料庫版/.test(Z.eval(`checkBackup(${JSON.stringify(localB)})`)), '【14】本機版的備份不能還原到資料庫');
  // 資料庫版的備份還原到本機（開發用）：補上記號，不會重複轉換
  const LW = await open('?auth=local');
  LW.eval(`pendingRestore = { b: ${bk}, name: 'db.json' }`); await LW.eval('doRestore()'); await LW.eval('flushSave()');
  ok(LW.eval('CONFIG.storage') === 'local' && !LW.eval('StoreState.saveError') && LW.eval(`JSON.stringify(Object.fromEntries(Object.entries(stripLegacy(dataTables())).filter(([t]) => t !== 'members').map(([t, rows]) => [t, rows.map(r => rowJson(r)).sort()])))`) === JSON.stringify(snapZ),
    '【14】資料庫版的備份可以還原到本機，資料一樣');

  // 【15】備份提醒（6d）：資料庫版超過設定的天數沒下載備份 → 上方黃色提醒；時間記在資料庫，哪台下載都算
  const clk = (x, sel) => x.document.querySelector(sel).click();
  const chgv = (x, sel, v) => { const e = x.document.querySelector(sel); e.value = v; e.dispatchEvent(new x.Event('change', { bubbles: true })); };
  let K = await open();
  K.URL.createObjectURL = () => 'blob:x'; K.URL.revokeObjectURL = () => {};
  const bar = x => txt(x, '#statusBar');
  K.eval(`delete data.settings.lastBackupAt; delete data.settings.backupRemindDays`); await saveOf(K); K.eval('renderStatus()');
  ok(/還沒有下載過備份/.test(bar(K)) && K.document.querySelector('#statusBar .notice-warn [data-act="backup"]'), '【15】從沒備份過：上方出現黃色提醒、有「下載備份」');
  clk(K, '#statusBar [data-act="backup"]'); await K.eval('flushSave()');
  const ab = () => (alive('app_settings')[0] || {});
  ok(!bar(K) && K.eval('!!data.settings.lastBackupAt') && Date.now() - Date.parse(ab().last_backup_at) < 60000, '【15】按了下載備份：提醒消失、時間存進資料庫：' + ab().last_backup_at);
  const old8 = new Date(Date.now() - 8.2 * 86400000).toISOString();
  K.eval(`data.settings.lastBackupAt = '${old8}'`); await saveOf(K);
  let K2 = await open();
  ok(/已經 8 天沒有下載備份/.test(bar(K2)), '【15】8 天前備份過（別的裝置打開也看得到）：提醒「已經 8 天」：' + bar(K2).slice(0, 30));
  clk(K2, '#statusBar [data-act="snoozeBackup"]');
  ok(!bar(K2) && K2.localStorage.getItem('ui:backupSnooze') === K2.eval('today()'), '【15】明天再提醒：今天這台不再出現');
  K2.localStorage.removeItem('ui:backupSnooze'); K2.eval('renderStatus()');
  K2.eval(`currentPage='settings'; settingsView='system'; render()`);
  ok(/上次下載備份：.*8 天前/.test(txt(K2, '#view')) && K2.document.querySelector('#backupRemind').value === '7', '【15】設定頁顯示上次下載備份、預設 7 天');
  chgv(K2, '#backupRemind', '14'); await K2.eval('flushSave()');
  ok(!bar(K2) && ab().backup_remind_days === 14, '【15】改成 14 天：8 天前的不提醒、存進資料庫');
  chgv(K2, '#backupRemind', '0'); K2.eval(`data.settings.lastBackupAt = '${new Date(Date.now() - 99 * 86400000).toISOString()}'`); await saveOf(K2); K2.eval('renderStatus()');
  ok(!bar(K2) && ab().backup_remind_days === 0, '【15】選「不提醒」：再久也不提醒');
  chgv(K2, '#backupRemind', '7'); await K2.eval('flushSave()'); K2.eval('renderStatus()');
  ok(/已經 99 天/.test(bar(K2)), '【15】改回 7 天：又出現提醒');
  K2.eval(`StoreState.mode = 'readonly'; renderStatus()`);
  ok(!/沒有下載備份/.test(bar(K2)), '【15】唯讀時不出現備份提醒（上方是唯讀的說明）');

  // 【11】改回本機：本機的資料不受影響
  w = await open('?auth=local');
  ok(w.eval('CONFIG.storage') === 'local' && !w.document.querySelector('#login_email'), '【11】改回本機');
  ok(w.eval('connLight()[0]') === 'off' && w.eval('connLight()[1]') === '本機', '【11】本機：灰燈「本機」');
  w.eval(`loadSample(); currentPage='settings'; settingsView='system'; render(); renderStatus()`);
  ok(!w.document.querySelector('#backupRemind') && !/沒有下載備份/.test(txt(w, '#statusBar')), '【15】本機版沒有備份提醒');

  const js = errs.filter(e => !/Not implemented/.test(e));
  ok(js.length === 0, 'JS 錯誤：' + js.slice(0, 3).join(' / '));
  console.log(`sbstore.test：${pass} 項通過${fail ? `，${fail} 項失敗` : ''}`);
  if(fail) process.exitCode = 1;
  S.close(); process.exit(process.exitCode || 0);   // 頁面上有定時檢查（每 30 秒），不關掉不會結束
})().catch(e => { console.error(e); process.exitCode = 1; });
