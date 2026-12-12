// 第 6 階段 6c：資料存在 Supabase（js/storage/supabase.js）
//   用假的 Supabase（不連網路）模擬資料庫的行為：回傳全部欄位（沒有的是 null）、欄位順序跟程式不同、JSON 內的順序會變、
//   時間格式不同、檢查外鍵／必填／選項、不能真的刪除（legacy_docs 除外）、資料庫自己記異動紀錄、每次最多回傳 1000 筆
//   node tests/sbstore.test.js
const fs = require('fs'), os = require('os'), path = require('path');
const ROOT = path.resolve(__dirname, '..'), TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'suite-sbstore-'));
['index.html', 'css', 'js'].forEach(f => fs.cpSync(path.join(ROOT, f), path.join(TMP, f), { recursive: true }));
fs.writeFileSync(TMP + '/js/vendor/supabase.js', `// 假的 Supabase 資料庫（資料放在 window.__DB，測試程式在不同視窗間共用）
window.supabase = { createClient(url, key, opts){
  const DB = window.__DB, J = v => JSON.parse(JSON.stringify(v));
  const sortObj = v => Array.isArray(v) ? v.map(sortObj) : v && typeof v === 'object' ? Object.keys(v).sort((a, b) => a.length - b.length || (a < b ? -1 : 1)).reduce((o, k) => (o[k] = sortObj(v[k]), o), {}) : v;   // jsonb 的鍵順序
  const pgTs = v => v == null ? v : new Date(v).toISOString().replace('Z', '+00:00');
  const cols = t => columnsOf(t);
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
  const write = (t, rows) => { DB.calls.push(['upsert', t, rows.length]);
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
    return { error: null }; };
  const thenable = f => ({ then(res, rej){ return Promise.resolve().then(f).then(res, rej); } });
  return {
    auth: {
      async getSession(){ return { data: { session: DB.session } }; },
      onAuthStateChange(){ return { data: { subscription: { unsubscribe(){} } } }; },
      async signInWithPassword(){ return { data: {}, error: { message: 'Invalid login credentials' } }; },
      async signOut(){ DB.session = null; return { error: null }; }
    },
    from(t){ return {
      select(){ const q = { _from: 0, _to: 1e9, _eq: null,
        order(){ return q; }, range(a, b){ q._from = a; q._to = b; return q; },
        eq(c, v){ q._eq = [c, v]; return q; },
        then(res, rej){ DB.inflight = (DB.inflight || 0) + 1; DB.maxInflight = Math.max(DB.maxInflight || 0, DB.inflight);   // 同時有幾個在讀
          return new Promise(r => setTimeout(r, 3)).then(() => { DB.inflight--;
          DB.calls.push(['select', t]);
          let rows = T(t).slice().sort((a, b) => a.seq - b.seq);
          if(q._eq) rows = rows.filter(r => r[q._eq[0]] === q._eq[1]);
          rows = rows.slice(q._from, Math.min(q._to + 1, q._from + 1000));      // PostgREST 每次最多 1000 筆
          return { data: rows.map(r => out(t, r)), error: null }; }).then(res, rej); } };
        return q; },
      upsert(rows, o){ return thenable(() => { if(!o || o.onConflict !== 'id') return { error: { message: 'no onConflict' } }; return write(t, rows); }); },
      update(patch){ return { in(c, ids){ return thenable(() => { DB.calls.push(['update', t, ids.length]);
        if(t === 'audit_log' || t === 'members') return { error: { code: '42501', message: 'permission denied for table ' + t } };
        return write(t, T(t).filter(r => ids.includes(r.id)).map(r => ({ ...r, ...patch }))); }); } }; },
      delete(){ return { in(c, ids){ return thenable(() => { DB.calls.push(['delete', t, ids.length]);
        if(t !== 'legacy_docs') return { error: { code: '42501', message: 'permission denied for table ' + t } };
        DB.tables[t] = T(t).filter(r => !ids.includes(r.id)); return { error: null }; }); } }; }
    }; },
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
const DB = { tables: { members: [{ id: 'm1', seq: 1, user_id: 'u1', display_name: '楊先生', email: 'a@b.c', active: true }] }, seq: 1, files: {}, calls: [],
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
  w.eval(`(() => { const c = sbClient(), f = window.__origFrom = c.from; c.from = t => { const q = f.call(c, t); q.upsert = () => Promise.resolve({ error: { message: 'Failed to fetch' } }); return q; }; })()`);
  w.eval('save()'); await w.eval('flushSave()');
  ok(/連不到資料庫/.test(w.eval('StoreState.saveError && StoreState.saveError.message') || ''), '【10】顯示原因：' + w.eval('StoreState.saveError && StoreState.saveError.message'));
  ok(w.eval('pendingCount()') > 0, '【10】修改還在待存清單');
  w.eval(`sbClient().from = window.__origFrom`);
  await w.eval('retrySaveNow()');
  ok(!w.eval('StoreState.saveError') && w.eval('pendingCount()') === 0, '【10】恢復後存進去：' + w.eval('StoreState.saveError && StoreState.saveError.message'));
  ok(DB.tables.tenants.find(r => r.id === w.eval('data.tenants[0].id')).note === '測試失敗', '【10】資料庫是新的內容');

  // 【11】改回本機：本機的資料不受影響
  w = await open('?auth=local');
  ok(w.eval('CONFIG.storage') === 'local' && !w.document.querySelector('#login_email'), '【11】改回本機');

  const js = errs.filter(e => !/Not implemented/.test(e));
  ok(js.length === 0, 'JS 錯誤：' + js.slice(0, 3).join(' / '));
  console.log(`sbstore.test：${pass} 項通過${fail ? `，${fail} 項失敗` : ''}`);
  if(fail) process.exitCode = 1;
  S.close();
})().catch(e => { console.error(e); process.exitCode = 1; });
