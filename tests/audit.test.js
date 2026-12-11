// 軟刪除、異動紀錄（第 5 階段 5a、5b）：node tests/audit.test.js [上一版的資料夾]
//   1. 刪除＝同一筆加上 deleted_at 寫回去；重新開啟看不到、帳一樣；待存清單是空的
//   2. 異動紀錄：新增、修改、刪除各記一筆（表、編號、誰、時間、修改前後）；應收明細不記；編號不重複
//   3. 刪掉的編號又出現（重新加回來）→ 整筆蓋回去、不再是刪除；記「新增」
//   4. 過渡用的 legacy_docs 真的刪掉（不留刪除標記）
//   5. 這台瀏覽器的異動紀錄只留最近 5,000 筆
//   6. 外鍵只看還在的資料：還在的資料指向刪掉的 → 當成損毀（跟以前真的刪掉一樣）；刪掉的資料本身不檢查
//   7. 上一版存的資料 → 新版打開、刪除、再開：正常模式
//   8. 畫面（5b）：全系統設定 → 異動紀錄（最新在前、修改列出欄位、一次 100 筆、依動作／資料／關鍵字篩選）、已刪除的資料；唯讀時也能看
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
  check('篩選資料種類：房客', [...w.document.querySelectorAll('#modalBox .audit-table > tbody > tr > td:nth-child(3)')].every(td=>td.textContent.trim()==='房客'));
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

  console.log(ok?'\n全部通過':'\n有失敗'); S.close();
  process.exitCode = ok ? 0 : 1;
})();
