// 第 5 階段：軟刪除、異動紀錄、備份還原、過渡欄位整理（5a～5e）：node tests/audit.test.js [上一版的資料夾]
//   1. 刪除＝同一筆加上 deleted_at 寫回去；重新開啟看不到、帳一樣；待存清單是空的
//   2. 異動紀錄：新增、修改、刪除各記一筆（表、編號、誰、時間、修改前後）；應收明細不記；編號不重複
//   3. 刪掉的編號又出現（重新加回來）→ 整筆蓋回去、不再是刪除；記「新增」
//   4. 過渡用的 legacy_docs 真的刪掉（不留刪除標記）
//   5. 這台瀏覽器的異動紀錄只留最近 5,000 筆
//   6. 外鍵只看還在的資料：還在的資料指向刪掉的 → 當成損毀（跟以前真的刪掉一樣）；刪掉的資料本身不檢查
//   7. 上一版存的資料 → 新版打開、刪除、再開：正常模式
//   8. 畫面（5b）：全系統設定 → 異動紀錄（最新在前、修改列出欄位、一次 100 筆、依動作／資料／關鍵字篩選）、已刪除的資料；唯讀時也能看
//   9. 備份、還原（5c）：備份 format 2 含刪掉的資料和異動紀錄；還原時目前有、備份沒有的標記刪除；刪除資料、異動紀錄合併不重複；上一版的備份照樣能還原
//  10. 異動紀錄的帳號欄、已刪除的資料的刪除者；關閉視窗：Esc（打注音選字時不算）、點視窗外面（在視窗裡按下拖出去不算）、右上角 ✕
//  11. 過渡欄位整理（5e）：只剩舊資料轉換的記號；單期自訂房租、備忘錄日期、全系統設定（app_settings）在正式欄位；上一版存的資料打開、存了之後搬好
const {JSDOM}=require('jsdom'); const serve=require('./serve'), path=require('path'), fs=require('fs');
let ok=true; const check=(name,cond,extra='')=>{ console.log((cond?'  ✔ ':'  ✘ ')+name, extra); if(!cond) ok=false; };
const PREV=process.argv[2];
(async()=>{
  const S=await serve(path.resolve(__dirname,'..'));
  const boot=async(srv=S, store)=>{ const dom=await JSDOM.fromURL(srv.url('index.html'),{runScripts:'dangerously',resources:'usable',beforeParse(w){
    let c=1790000000000; const RD=w.Date, FIX=new RD(2026,11,10,12,0,0).getTime();   // 今天固定 2026-12-10
    w.Date=class extends RD{ constructor(...a){ if(a.length) super(...a); else super(FIX); } static now(){ return ++c; } };
    w.confirm=()=>true; w.alert=()=>{}; w.indexedDB={open(){return {}}}; w.HTMLElement.prototype.getBoundingClientRect=()=>({top:0});
    for(const [k,v] of Object.entries(store||{})) w.localStorage.setItem(k,v); }});
    await new Promise(r=>dom.window.addEventListener('load',r)); if(dom.window.appReady) await dom.window.appReady; return dom.window; };
  const dump=w=>{ const o={}; for(let i=0;i<w.localStorage.length;i++){ const k=w.localStorage.key(i); o[k]=w.localStorage.getItem(k); } return o; };
  const table=(w,t)=>JSON.parse(w.localStorage.getItem('suite:'+t)||'[]');
  const audit=w=>table(w,'audit_log');
  const nums=w=>w.eval(`withCalcCache(()=>JSON.stringify(data.tenants.map(t=>{ const a=accountOf(t); return [t.id,a.items.reduce((x,i)=>x+i.amount,0),a.paid]; })))`);

  console.log('\n【1】刪除＝標記刪除時間');
  let w=await boot(); w.eval("loadSample()"); await w.eval('flushSave()');
  const pid=w.eval("data.payments.find(p=>p.tenantId==='s1').id");
  const nAlloc=w.eval(`data.allocations.filter(a=>a.paymentId==='${pid}').length`);
  const n0=audit(w).length;
  w.eval(`deletePayment('${pid}','s1')`); await w.eval('flushSave()');
  const tomb=table(w,'payments').find(p=>p.id===pid);
  check('收款那一筆還在表裡，多了 deleted_at；它的沖帳也一樣', !!tomb && !!tomb.deleted_at && table(w,'payment_allocations').filter(a=>a.payment_id===pid).every(a=>a.deleted_at) && table(w,'payment_allocations').filter(a=>a.payment_id===pid).length===nAlloc);
  const after=nums(w);
  let r=await boot(S, dump(w));
  check('重新開啟：正常模式、看不到那筆收款、帳一樣、沒有待存的', r.eval("StoreState.mode")==='normal' && !r.eval(`data.payments.some(p=>p.id==='${pid}')`) && nums(r)===after && r.eval("pendingCount()")===0, r.eval("StoreState.mode"));

  console.log('\n【2】異動紀錄');
  const del=audit(w).slice(n0);
  const dp=del.find(a=>a.table_name==='payments'&&a.row_id===pid);
  check('刪除收款：記一筆 delete（修改前的整筆、誰、時間）；沖帳也記', !!dp && dp.action==='delete' && dp.before && dp.before.amount>0 && !dp.after && dp.changed_by==='local' && !isNaN(Date.parse(dp.changed_at))
    && del.filter(a=>a.table_name==='payment_allocations'&&a.action==='delete').length===nAlloc);
  check('應收明細（程式算的）不記', !audit(w).some(a=>a.table_name==='charges'));
  const n1=audit(w).length;
  w.eval("openTenantForm(data.tenants.find(t=>t.id==='s3')); $('#f_phone').value='0900-000-000'; click=s=>document.querySelector(s).dispatchEvent(new MouseEvent('click',{bubbles:true})); click('[data-act=\"saveTenant\"]')"); await w.eval('flushSave()');
  const up=audit(w).slice(n1);
  check('改房客電話：記一筆 update，修改前後的電話都在', up.length===1 && up[0].action==='update' && up[0].table_name==='tenants' && up[0].before.phone==='0955-888-777' && up[0].after.phone==='0900-000-000', JSON.stringify(up.map(a=>a.table_name+':'+a.action)));
  const n2=audit(w).length;
  w.eval("openAccount('s2'); $('#p_amount').value='1000'; click('[data-act=\"addPayment\"]')"); await w.eval('flushSave()');
  const ins=audit(w).slice(n2);
  check('收一筆款：記 insert（收款＋沖帳）', ins.some(a=>a.table_name==='payments'&&a.action==='insert'&&a.after.amount===1000) && ins.some(a=>a.table_name==='payment_allocations'&&a.action==='insert'));
  check('異動紀錄的編號不重複、符合資料表規格', new Set(audit(w).map(a=>a.id)).size===audit(w).length && w.eval(`validateRows('audit_log', JSON.parse(localStorage.getItem('suite:audit_log'))).length`)===0);
  check('異動紀錄不在 data 裡、存檔不會把它當成要刪的', !w.eval("data.v2.audit_log.length") && w.eval("pendingCount()")===0);

  console.log('\n【3】刪掉的又加回來');
  w.eval(`data.notes.push({id:'nz',title:'測試',content:'x',color:'',pinned:false}); save()`); await w.eval('flushSave()');
  w.eval(`data.notes=data.notes.filter(n=>n.id!=='nz'); save()`); await w.eval('flushSave()');
  check('刪除備忘錄 → 標記刪除', !!(table(w,'notes').find(n=>n.id==='nz')||{}).deleted_at);
  const n3=audit(w).length;
  w.eval(`data.notes.push({id:'nz',title:'測試2',content:'y',color:'',pinned:false}); save()`); await w.eval('flushSave()');
  check('同一個編號加回來 → 整筆蓋回去（沒有 deleted_at）、記 insert', (()=>{ const x=table(w,'notes').find(n=>n.id==='nz'); return x && !x.deleted_at && x.title==='測試2'; })() && audit(w).slice(n3).some(a=>a.row_id==='nz'&&a.action==='insert'));
  r=await boot(S, dump(w));
  check('重新開啟看得到加回來的那筆', r.eval("data.notes.some(n=>n.id==='nz'&&n.title==='測試2')"));

  console.log('\n【4】legacy_docs 真的刪掉');
  w.eval("data.someTestFlag=1; save()"); await w.eval('flushSave()');
  check('（先存進 legacy_docs）', table(w,'legacy_docs').some(x=>x.id==='someTestFlag'));
  w.eval("delete data.someTestFlag; save()"); await w.eval('flushSave()');
  check('拿掉 → legacy_docs 沒有那一筆（不留刪除標記）、不記異動', !table(w,'legacy_docs').some(x=>x.id==='someTestFlag') && !audit(w).some(a=>a.table_name==='legacy_docs'));

  console.log('\n【5】只留最近 5,000 筆');
  await w.eval("(async()=>{ const rows=[...Array(5200)].map((_,i)=>({ id:'fake'+i, table_name:'notes', row_id:'x', action:'update', changed_at:new Date().toISOString() })); await appendAudit(rows); })()");
  const A=audit(w);
  check('超過 5,000 筆 → 留最新的 5,000 筆', A.length===5000 && A[A.length-1].id==='fake5199', A.length);
  r=await boot(S, dump(w));
  check('重新開啟正常', r.eval("StoreState.mode")==='normal');

  console.log('\n【6】外鍵只看還在的資料');
  const st=dump(w), pays=JSON.parse(st['suite:payments']), allocs=JSON.parse(st['suite:payment_allocations']);
  const live=allocs.find(a=>!a.deleted_at), p=pays.find(x=>x.id===live.payment_id);
  p.deleted_at='2026-12-10T00:00:00.000Z';
  r=await boot(S, {...st, 'suite:payments':JSON.stringify(pays)});
  check('還在的沖帳指向刪掉的收款 → 當成損毀（唯讀）', r.eval("StoreState.mode")==='readonly' && r.eval("StoreState.broken.some(b=>b.table==='payment_allocations')"));
  const allocs2=JSON.parse(st['suite:payment_allocations']).map(a=>a.payment_id===p.id?{...a,deleted_at:'2026-12-10T00:00:00.000Z'}:a);
  r=await boot(S, {...st, 'suite:payments':JSON.stringify(pays), 'suite:payment_allocations':JSON.stringify(allocs2)});
  check('收款和它的沖帳都刪掉 → 正常（刪掉的資料不檢查外鍵）', r.eval("StoreState.mode")==='normal', r.eval("JSON.stringify(StoreState.broken.map(b=>b.error))"));

  console.log('\n【7】上一版存的資料');
  if(PREV && fs.existsSync(path.join(PREV,'index.html'))){
    const S0=await serve(path.resolve(PREV));
    const o=await boot(S0); o.eval("loadSample()"); await o.eval('flushSave()');
    const old=nums(o);
    let n=await boot(S, dump(o));
    check('新版打開：正常模式、帳一樣、沒有待存的', n.eval("StoreState.mode")==='normal' && nums(n)===old && n.eval("pendingCount()")===0);
    n.eval("deleteTenant && (data.tenants.push({id:'ZZ',name:'刪掉的人',propertyId:curPid()}), save())"); await n.eval('flushSave()');
    n.eval("deleteTenant('ZZ')"); await n.eval('flushSave()');
    const n2=await boot(S, dump(n));
    check('刪掉一位房客再開：正常模式、看不到、表裡留著刪除標記、異動紀錄有', n2.eval("StoreState.mode")==='normal' && !n2.eval("data.tenants.some(t=>t.id==='ZZ')")
      && !!(table(n2,'tenants').find(t=>t.id==='ZZ')||{}).deleted_at && audit(n2).some(a=>a.row_id==='ZZ'&&a.action==='delete'));
    S0.close();
  } else console.log('  （沒給上一版的資料夾，略過）');

  console.log('\n【8】畫面：異動紀錄、已刪除的資料（5b）');
  w=await boot(); w.eval("loadSample()"); await w.eval('flushSave()');
  w.eval("click=s=>document.querySelector(s).dispatchEvent(new MouseEvent('click',{bubbles:true})); chg=(s,v)=>{ const e=document.querySelector(s); e.value=v; e.dispatchEvent(new Event('change',{bubbles:true})); }");
  const p8=w.eval("data.payments.find(p=>p.tenantId==='s1').id");
  w.eval(`deletePayment('${p8}','s1')`); await w.eval('flushSave()');
  w.eval("openTenantForm(data.tenants.find(t=>t.id==='s3')); $('#f_phone').value='0900-000-000'; click('[data-act=\"saveTenant\"]')"); await w.eval('flushSave()');
  const mtxt=()=>w.document.querySelector('#modalBox').textContent.replace(/\s+/g,' ');
  w.eval("currentPage='settings'; settingsView='system'; render()");
  check('全系統設定有「異動紀錄」卡片、兩個按鈕', !!w.document.querySelector('[data-act="openAudit"][data-v="log"]') && !!w.document.querySelector('[data-act="openAudit"][data-v="deleted"]'));
  w.eval("click('[data-act=\"openAudit\"][data-v=\"log\"]')"); await new Promise(r=>setTimeout(r,50));
  const rows8=()=>w.document.querySelectorAll('#modalBox .audit-table > tbody > tr').length;
  check('異動紀錄：最新的在前面（第一筆是改電話）、修改列出改了哪個欄位', /修改.*房客/.test(w.document.querySelector('#modalBox .audit-table > tbody > tr').textContent.replace(/\s+/g,' ')) && mtxt().includes('電話：0955-888-777 → 0900-000-000'));
  check('一次顯示 100 筆，有「再顯示」', rows8()===100 && !!w.document.querySelector('[data-act="auditMore"]'));
  w.eval("click('[data-act=\"auditMore\"]')");
  check('再顯示 100 筆', rows8()===200 || rows8()===w.eval("auditCache.filter(a=>a.table_name!=='charges').length"));
  w.eval("chg('#auditAction','delete')");
  check('篩選「刪除」：只剩刪除的（收款＋沖帳），刪掉的收款看得到金額', [...w.document.querySelectorAll('#modalBox .audit-table > tbody > tr')].every(r=>r.textContent.includes('刪除')) && mtxt().includes('收款') && mtxt().includes('$7,500'));
  w.eval("chg('#auditAction','all'); chg('#auditTable','tenants')");
  check('篩選資料種類：房客', [...w.document.querySelectorAll('#modalBox .audit-table > tbody > tr > td:nth-child(4)')].every(td=>td.textContent.trim()==='房客'));
  w.eval("chg('#auditTable','all'); chg('#auditQuery','0900-000-000')");
  check('搜尋：電話找到那一筆修改', rows8()===1);
  w.eval("chg('#auditQuery',''); click('[data-act=\"auditView\"][data-v=\"deleted\"]')");
  check('已刪除的資料：刪掉的收款和它的沖帳都在，有刪除時間、可以展開整筆', mtxt().includes('已刪除的資料') && [...w.document.querySelectorAll('#modalBox .audit-table > tbody > tr')].some(r=>r.textContent.includes('收款')&&r.textContent.includes('$7,500'))
    && !!w.document.querySelector('#modalBox .audit-detail') && rows8()===1+w.eval(`JSON.parse(localStorage.getItem('suite:payment_allocations')).filter(a=>a.deleted_at).length`));
  check('不列應收明細', !w.eval("deletedCache.some(x=>x.t==='charges')") && !w.eval("auditCache.some(a=>a.table_name==='charges')"));
  check('查看不會改資料（沒有待存的）', w.eval("pendingCount()")===0);
  // 唯讀也能看
  const st8=dump(w); const r8=await boot(S, {...st8, 'suite:notes':'{壞掉'});
  r8.eval("click=s=>document.querySelector(s).dispatchEvent(new MouseEvent('click',{bubbles:true})); closeModal(); currentPage='settings'; settingsView='system'; render()");
  r8.eval("click('[data-act=\"openAudit\"][data-v=\"deleted\"]')"); await new Promise(r=>setTimeout(r,50));
  check('唯讀時也能看（按鈕不會變灰）', r8.eval("StoreState.mode")==='readonly' && r8.document.querySelector('#modalBox').textContent.includes('已刪除的資料') && r8.document.querySelectorAll('#modalBox .audit-table > tbody > tr').length>0);

  console.log('\n【9】備份新格式、還原（5c）');
  w=await boot(); w.eval("loadSample()"); await w.eval('flushSave()');
  const p9=w.eval("data.payments.find(p=>p.tenantId==='s2').id");
  w.eval(`deletePayment('${p9}','s2')`); await w.eval('flushSave()');
  const bk=JSON.parse(w.eval("JSON.stringify(buildBackup())"));
  check('備份：format 2；有刪掉的收款（deleted_at）、異動紀錄（含那筆刪除）', bk.format===2 && bk.tables.payments.some(p=>p.id===p9&&p.deleted_at) && bk.tables.audit_log.some(a=>a.row_id===p9&&a.action==='delete'));
  check('備份檢查通過（新格式也能還原）', w.eval(`checkBackup(${JSON.stringify(bk)})`)==='');
  // 之後又改了：加一位房客、改一筆
  w.eval("data.tenants.push({id:'ZZ',name:'還原後會刪掉的人',propertyId:curPid()}); data.notes[0].title='改過的標題'; save()"); await w.eval('flushSave()');
  const auditBefore=audit(w).length, bkAudit=bk.tables.audit_log.length;
  w.eval(`pendingRestore={ b:${JSON.stringify(bk)}, name:'備份.json' }; openRestoreConfirm()`);
  check('確認視窗：說明目前有、備份沒有的會標記刪除，備份裡的刪除資料、異動紀錄會合併', /備份裡沒有的 \d+ 筆不會真的刪掉/.test(w.document.querySelector('#modalBox').textContent) && w.document.querySelector('#modalBox').textContent.includes('異動紀錄'));
  await w.eval("doRestore()");
  check('還原後：多出來的房客不見、標題回到備份的、刪掉的收款還是刪掉', !w.eval("data.tenants.some(t=>t.id==='ZZ')") && w.eval("data.notes[0].title")!=='改過的標題' && !w.eval(`data.payments.some(p=>p.id==='${p9}')`));
  check('多出來的房客不是真的刪掉：表裡標記刪除', !!(table(w,'tenants').find(t=>t.id==='ZZ')||{}).deleted_at);
  check('刪掉的收款：表裡還是刪除標記', !!(table(w,'payments').find(p=>p.id===p9)||{}).deleted_at);
  const A9=audit(w);
  const mine9=A9.filter(a=>!bk.tables.audit_log.some(b=>b.id===a.id)).slice(auditBefore-bkAudit);
  check('異動紀錄：目前的＋備份的合併，不重複', new Set(A9.map(a=>a.id)).size===A9.length && bk.tables.audit_log.every(b=>A9.some(a=>a.id===b.id)) && A9.some(a=>a.row_id==='ZZ'&&a.action==='insert'));
  check('還原本身也記在異動紀錄：多出來的房客「刪除」、標題「修改」（改回備份的）', mine9.some(a=>a.row_id==='ZZ'&&a.action==='delete') && mine9.some(a=>a.table_name==='notes'&&a.action==='update'&&a.before.title==='改過的標題'), JSON.stringify(mine9.map(a=>a.table_name+':'+a.action)));
  r=await boot(S, dump(w));
  check('重新開啟：正常模式、沒有待存的、已刪除的資料看得到那位房客', r.eval("StoreState.mode")==='normal' && r.eval("pendingCount()")===0
    && await r.eval("loadDeletedRows().then(x=>x.some(d=>d.t==='tenants'&&d.row.id==='ZZ'))"));
  w.eval(`pendingRestore={ b:${JSON.stringify(bk)}, name:'備份.json' }`); await w.eval("doRestore()");
  check('同一份備份再還原一次：異動紀錄不會變多、資料一樣', audit(w).length===A9.length && !w.eval("data.tenants.some(t=>t.id==='ZZ')"));
  const bk2=JSON.parse(w.eval("JSON.stringify(buildBackup())"));
  check('再備份：刪掉的房客、收款都在備份裡（完整）', bk2.tables.tenants.some(t=>t.id==='ZZ'&&t.deleted_at) && bk2.tables.payments.some(p=>p.id===p9&&p.deleted_at));
  if(PREV && fs.existsSync(path.join(PREV,'index.html'))){
    const S0=await serve(path.resolve(PREV));
    const o=await boot(S0); o.eval("loadSample(); data.tenants.find(t=>t.id==='s1').phone='0911-舊備份'"); await o.eval('flushSave()');
    const oldBk=JSON.parse(o.eval("JSON.stringify(buildBackup())"));
    // 舊格式的備份（5c 以前）：沒有 format、沒有刪掉的資料和異動紀錄；上一版已經是新格式的話，拿掉這幾樣當成舊備份
    delete oldBk.format; delete oldBk.tables.audit_log; Object.keys(oldBk.tables).forEach(t => { oldBk.tables[t] = oldBk.tables[t].filter(r => !r.deleted_at); });
    check('（舊格式的備份：沒有 format、沒有異動紀錄）', oldBk.format===undefined && !oldBk.tables.audit_log);
    w.eval(`pendingRestore={ b:${JSON.stringify(oldBk)}, name:'舊備份.json' }`); await w.eval("doRestore()");
    check('上一版的備份照樣能還原；目前有、備份沒有的標記刪除', w.eval("StoreState.mode")==='normal' && w.eval("data.tenants.find(t=>t.id==='s1').phone")==='0911-舊備份' && !!(table(w,'tenants').find(t=>t.id==='ZZ')||{}).deleted_at);
    const rr=await boot(S, dump(w));
    check('重新開啟：正常模式', rr.eval("StoreState.mode")==='normal' && rr.eval("pendingCount()")===0);
    S0.close();
  }

  console.log('\n【10】異動紀錄的帳號欄；關閉視窗（Esc、點視窗外面、右上角 ✕）');
  w=await boot(); w.eval("loadSample()"); await w.eval('flushSave()');
  w.eval("click=s=>document.querySelector(s).dispatchEvent(new MouseEvent('click',{bubbles:true}))");
  const pz=w.eval("data.payments.find(p=>p.tenantId==='s3').id"); w.eval(`deletePayment('${pz}','s3')`); await w.eval('flushSave()');
  w.eval("openAudit()"); await new Promise(r=>setTimeout(r,50));
  const heads=()=>[...w.document.querySelectorAll('#modalBox .audit-table > thead th')].map(t=>t.textContent).join();
  const col2=()=>[...w.document.querySelectorAll('#modalBox .audit-table > tbody > tr > td:nth-child(2)')].map(td=>td.textContent.trim());
  check('異動紀錄：欄位是 時間、帳號、動作、資料、內容；帳號顯示登入的使用者（本機版：本機使用者）', heads()==='時間,帳號,動作,資料,內容' && col2().length && col2().every(x=>x==='本機使用者'), heads());
  w.eval("auditQuery='本機使用者'; renderAudit()");
  check('可以用帳號搜尋', w.document.querySelectorAll('#modalBox .audit-table > tbody > tr').length>0);
  w.eval("auditQuery=''; auditView='deleted'; renderAudit()");
  check('已刪除的資料：多一欄「刪除者」（從刪除的異動紀錄找）', heads()==='刪除時間,刪除者,資料,內容' && col2().every(x=>x==='本機使用者'), heads());
  check('別的帳號（接資料庫後）：顯示使用者表的名稱和信箱；找不到就顯示帳號', w.eval("data.v2.members=[{id:'u2',user_id:'u2',display_name:'小王',email:'w@x.com',active:true}]; auditUser('u2')")==='小王（w@x.com）' && w.eval("auditUser('u9')")==='u9' && w.eval("auditUser(null)")==='—');
  w.eval("data.v2.members=[]");
  const shown=()=>!w.document.querySelector('#modal').classList.contains('hidden');
  const key=(k,comp)=>w.eval(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'${k}',bubbles:true,isComposing:${!!comp}}))`);
  const press=(downSel,upSel)=>w.eval(`(()=>{ document.querySelector('${downSel}').dispatchEvent(new MouseEvent('mousedown',{bubbles:true})); document.querySelector('${upSel}').dispatchEvent(new MouseEvent('click',{bubbles:true})); })()`);
  check('（視窗開著）', shown());
  key('Escape',true);
  check('打注音選字時按 Esc → 不關', shown());
  key('Escape');
  check('按 Esc → 關掉', !shown());
  w.eval("openAccount('s1')");
  press('#modalBox','#modal');
  check('在視窗裡按下、滑到外面放開 → 不關（拖曳選字）', shown());
  press('#modal','#modal');
  check('點視窗外面的灰色區域 → 關掉', !shown());
  w.eval("openAccount('s1')"); press('#modalBox h3','#modalBox h3');
  check('點視窗裡面 → 不關', shown());
  w.eval("click('.modal-x')");
  check('右上角 ✕ → 關掉', !shown());
  key('Escape');
  check('沒有開視窗時按 Esc 沒事', !shown() && w.eval("currentPage")==='account');

  console.log('\n【11】過渡欄位整理（5e）');
  const legacyLeft=tb=>{ const o={}; Object.entries(tb).forEach(([t,rows])=>rows.forEach(r=>{ if(r.legacy) Object.keys(r.legacy).forEach(k=>{ o[t+'.'+k]=(o[t+'.'+k]||0)+1; }); })); return o; };
  w=await boot(); w.eval("loadSample(); data.settings.noteCompact=true; saveExpCats([...expCatList(),{key:'xc9',label:'裝潢',base:'maint'}]); save()"); await w.eval('flushSave()');
  let tb11=JSON.parse(w.eval("JSON.stringify(dataTables())"));
  check('存成資料表：過渡欄位只剩各棟設定的「貸款利息已補」記號', JSON.stringify(Object.keys(legacyLeft(tb11)))==='["settings.billTypesLoan"]', JSON.stringify(legacyLeft(tb11)));
  check('legacy_docs 只剩 4 個舊資料轉換的記號', tb11.legacy_docs.map(r=>r.id).sort().join()==='equipExpV,expPayV,ledgerV,payDepositV');
  check('全系統設定在 app_settings（一筆）：筆記本顯示、支出大類別', tb11.app_settings.length===1 && tb11.app_settings[0].note_compact===true && tb11.app_settings[0].exp_cats.some(c=>c.label==='裝潢'));
  check('備忘錄的建立、修改日期在正式欄位', tb11.notes.every(n=>n.created_at && n.updated_at));
  check('入住紀錄沒有 migrated', !JSON.stringify(tb11.stays).includes('migrated'));
  // 單期自訂房租
  const key11='2027-05-01|2027-05-15';                    // 單期自訂房租（不足一期的期別才會用到；這裡測存放的位置）
  w.eval(`leaseById('L_s1').rentAdjust['${key11}']=7000; save()`); await w.eval('flushSave()');
  const ls=table(w,'leases').find(l=>l.id==='L_s1');
  check('單期自訂房租 → 租約的 rent_adjust 欄位（不在過渡欄位）', ls.rent_adjust && ls.rent_adjust[key11]===7000 && !ls.legacy, JSON.stringify(ls.rent_adjust));
  check('沒有自訂的租約不存 rent_adjust', table(w,'leases').filter(l=>l.id!=='L_s1').every(l=>l.rent_adjust===undefined));
  const n11=nums(w);
  r=await boot(S, dump(w));
  check('重新開啟：自訂房租還在、帳一樣、全系統設定還在、沒有待存的', r.eval(`leaseById('L_s1').rentAdjust['${key11}']`)===7000 && nums(r)===n11 && r.eval("data.settings.noteCompact")===true
    && r.eval("expCatList().some(c=>c.label==='裝潢')") && r.eval("pendingCount()")===0);
  if(PREV && fs.existsSync(path.join(PREV,'index.html'))){
    const S0=await serve(path.resolve(PREV));
    const o=await boot(S0); o.eval("loadSample(); data.settings.noteCompact=true; leaseById('L_s2').rentAdjust={'x|y':123}; save()"); await o.eval('flushSave()');
    const st=dump(o), old=nums(o);
    check('（上一版存的：租約的自訂房租、入住的 migrated 在過渡欄位；全系統設定在 legacy_docs）', JSON.parse(st['suite:leases']).some(l=>l.legacy&&l.legacy.rentAdjust) && JSON.parse(st['suite:stays']).some(s=>s.legacy&&s.legacy.migrated) && JSON.parse(st['suite:legacy_docs']).some(r=>r.id==='settings'));
    const n=await boot(S, st);
    check('新版打開：正常模式、帳一樣、設定和自訂房租都讀得到', n.eval("StoreState.mode")==='normal' && nums(n)===old && n.eval("data.settings.noteCompact")===true && n.eval("leaseById('L_s2').rentAdjust['x|y']")===123);
    await n.eval('flushSave()');
    const st2=dump(n);
    check('存了之後：過渡欄位搬到正式欄位、legacy_docs 的 settings 拿掉、全系統設定在 app_settings', !JSON.parse(st2['suite:leases']).some(l=>l.legacy) && !JSON.parse(st2['suite:stays']).filter(s=>!s.deleted_at).some(s=>s.legacy)
      && JSON.parse(st2['suite:leases']).find(l=>l.id==='L_s2').rent_adjust['x|y']===123 && !JSON.parse(st2['suite:legacy_docs']).some(r=>r.id==='settings') && JSON.parse(st2['suite:app_settings'])[0].note_compact===true);
    const n2=await boot(S, st2);
    check('再開一次：正常、帳一樣、沒有待存的', n2.eval("StoreState.mode")==='normal' && nums(n2)===old && n2.eval("pendingCount()")===0);
    S0.close();
  }

  console.log(ok?'\n全部通過':'\n有失敗'); S.close();
  process.exitCode = ok ? 0 : 1;
})();
