// 防呆測試：資料讀不進來、存檔失敗、唯讀模式、其他分頁改過資料、其他裝置改過（衝突）
//   node tests/resilience.test.js
const {JSDOM,VirtualConsole}=require('jsdom'); const serve=require('./serve'), path=require('path');
const ROOT=path.resolve(__dirname,'..');
let ok=true; const check=(name,cond,extra='')=>{ console.log((cond?'  ✔ ':'  ✘ ')+name, extra); if(!cond) ok=false; };
async function boot(url, store={}, hook){
  const errs=[], alerts=[]; const vc=new VirtualConsole(); vc.on('jsdomError',e=>errs.push(String(e.message||e)));
  const dom=await JSDOM.fromURL(url,{runScripts:'dangerously',resources:'usable',virtualConsole:vc,pretendToBeVisual:true,beforeParse(w){
    let c=1790000000000; w.Date.now=()=>++c; w.confirm=()=>true; w.alert=m=>alerts.push(m); w.indexedDB={open(){return {}}};
    w.HTMLElement.prototype.getBoundingClientRect=()=>({top:0}); w.URL.createObjectURL=()=>'blob:x'; w.URL.revokeObjectURL=()=>{};
    for(const [k,v] of Object.entries(store)) w.localStorage.setItem(k,v); if(hook) hook(w); }});
  await new Promise(r=>{ if(dom.window.document.readyState==='complete') r(); else dom.window.addEventListener('load',r); });
  await dom.window.appReady; const w=dom.window;
  w.eval("var click=s=>document.querySelector(s).dispatchEvent(new MouseEvent('click',{bubbles:true}));");
  return {w, errs, alerts, q:s=>w.document.querySelector(s), txt:s=>{const e=w.document.querySelector(s); return e?e.textContent.replace(/\s+/g,' ').trim():''}};
}
const dump=w=>{ const o={}; for(let i=0;i<w.localStorage.length;i++){ const k=w.localStorage.key(i); o[k]=w.localStorage.getItem(k);} return o; };
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
  const S=await serve(ROOT), URL_=S.url('index.html');
  // 準備：範例資料存好
  const A=await boot(URL_); A.w.eval('loadSample()'); await A.w.eval('flushSave()'); const good=dump(A.w);
  const tenantsBefore=JSON.parse(good['suite:tenants']).map(t=>t.name);

  console.log('\n【0】表頭');
  check('沒有「⚙ 設定」連結，點左上角店名進入設定分頁', !A.q('#settingsLink') && (A.w.eval("click('#brandLink')"), A.w.eval('currentPage')==='settings') && A.q('#brandLink').classList.contains('active'));
  check('右上角顯示「✓ 已儲存」', A.txt('#saveStatus')==='✓ 已儲存', A.txt('#saveStatus'));

  console.log('\n【1】開啟時讀不到資料（重現：弄壞設定表 → 新增房客「丙」）');
  const bad={...good, 'suite:settings':'{這不是正確的 JSON'};
  const B=await boot(URL_, bad);
  check('跳出說明視窗，講出是哪一類資料', B.txt('#modalBox').includes('資料讀取失敗：設定讀不進來'), B.txt('#modalBox .notice-what'));
  check('視窗回答四件事（影響／資料安全／怎麼做）＋技術資訊小字', ['影響','資料安全','怎麼做','技術資訊'].every(k=>B.txt('#modalBox').includes(k)));
  check('視窗有「下載備份／只看不改／重新開啟」', ['backup','viewOnly','reloadPage'].every(a=>B.q(`#modalBox [data-act="${a}"]`)));
  B.w.eval("click('#modalBox [data-act=\"viewOnly\"]')");
  check('只看不改 → 頁首固定提示唯讀', B.txt('#statusBar').startsWith('唯讀模式：設定資料讀取失敗，目前只能查看，不能修改'), B.txt('#statusBar').slice(0,60));
  check('右上角顯示「🔒 唯讀」', B.txt('#saveStatus')==='🔒 唯讀');
  check('其他表照常顯示（房客 5 位）', B.w.eval('data.tenants.length')===5);
  B.w.eval("currentPage='tenant'; render()");
  check('「新增房客」按鈕變灰', B.q('[data-act="newTenant"]').disabled);
  B.w.eval("click('[data-act=\"newTenant\"]')"); check('按了沒作用（不會打開表單）', B.q('#modal').classList.contains('hidden'));
  B.w.eval("data.tenants.push({id:'c',name:'丙'}); save()"); await B.w.eval('flushSave()'); await sleep(50);
  const after=dump(B.w);
  check('就算程式硬存，save() 也不寫入：房客表還是原本的甲乙…', JSON.stringify(JSON.parse(after['suite:tenants']).map(t=>t.name))===JSON.stringify(tenantsBefore), JSON.parse(after['suite:tenants']).map(t=>t.name).join('、'));
  check('壞掉的設定表原封不動', after['suite:settings']===bad['suite:settings']);
  B.w.eval("currentPage='room'; render()");
  check('Room：放入／移出房客變灰，看帳款可以按', B.q('[data-act="removeFromRoom"]').disabled && B.q('[data-act="pickTenant"]').disabled && !B.q('[data-act="openAccount"]').disabled);
  B.w.eval("openAccount('s1')");
  check('帳款視窗：記錄收款、退款按鈕變灰，金額欄不能輸入', B.q('[data-act="addPayment"]').disabled && B.q('[data-act="addRefund"]').disabled && B.q('#p_amount').disabled);
  B.w.eval("closeModal(); currentPage='meter'; render()");
  check('電表：新增抄表、初始度數不能用', B.q('[data-act="addReading"]').disabled && B.q('[data-chg="initial"]').disabled);
  const bk=B.w.eval('buildBackup()'); B.w.eval("click('#statusBar [data-act=\"backup\"]')");
  check('下載備份：讀得到的資料＋壞掉那張的原始內容', bk.tables.tenants.length===5 && bk.broken[0].table==='settings' && bk.broken[0].raw==='{這不是正確的 JSON', `tables ${Object.keys(bk.tables).length} 張、broken: ${bk.broken.map(b=>b.label).join()}`);
  check('沒有 JS 錯誤', !B.errs.length, B.errs.join('|'));

  console.log('\n【1-2】內容檢查：讀得進來但內容錯了');
  const pays=JSON.parse(good['suite:payments']); pays[2].amount='abc';
  const C=await boot(URL_, {...good, 'suite:payments':JSON.stringify(pays)});
  check('收款金額不是數字 → 收款當成損毀、唯讀', C.w.eval("StoreState.mode")==='readonly' && C.txt('#modalBox').includes('收款') && C.txt('#modalBox').includes('第 3 筆（p03）的金額不是數字'), C.txt('#modalBox .notice-rows dd'));
  const rd=JSON.parse(good['suite:meter_readings']); delete rd[0].id;
  const C2=await boot(URL_, {...good, 'suite:meter_readings':JSON.stringify(rd)});
  check('抄表有一筆沒有 id → 抄表損毀', C2.txt('#modalBox').includes('抄表') && C2.txt('#modalBox').includes('第 1 筆沒有編號'));
  const miss={...good}; delete miss['suite:stays'];
  const C3=await boot(URL_, miss);
  check('清單上有、內容不見了 → 入住紀錄讀不到', C3.txt('#modalBox').includes('入住紀錄') && C3.txt('#modalBox').includes('找不到這張表'));
  const C4=await boot(URL_, {...good, 'suite:_tables':'not json'});
  check('資料表清單壞了 → 唯讀、不會當成全新空白資料存起來', C4.w.eval('StoreState.mode')==='readonly' && C4.txt('#modalBox').includes('資料表清單'));
  const C5=await boot(URL_, {...good, 'suite:payments':JSON.stringify(pays), 'suite:settings':'x'});
  check('兩張壞掉 → 兩張都列出來', ['收款','設定'].every(x=>C5.txt('#statusBar .notice-what').includes(x)) && C5.txt('#statusBar .notice-what').includes('、'), C5.txt('#statusBar .notice-what'));
  const st6=JSON.parse(good['suite:stays']); st6[0].tenant_id='不存在的人';
  const C6=await boot(URL_, {...good, 'suite:stays':JSON.stringify(st6)});
  check('新：外鍵對不上（入住紀錄指向不存在的房客）→ 入住紀錄當成損毀、唯讀', C6.w.eval('StoreState.mode')==='readonly' && C6.txt('#modalBox').includes('入住紀錄') && C6.txt('#modalBox').includes('指向不存在的房客'), C6.txt('#modalBox .notice-rows dd'));
  const C7=await boot(URL_, good); C7.w.eval("data.leases[0].payCycle='每兩個月'; save()"); await C7.w.eval('flushSave()');
  check('新：存檔前依資料表規格檢查，不符合的不存（繳費週期不是可用的選項）', JSON.parse(dump(C7.w)['suite:leases'])[0].pay_cycle==='month' && String(C7.w.eval('StoreState.saveError && StoreState.saveError.message')).includes('不是可用的選項'), C7.w.eval('String(StoreState.saveError && StoreState.saveError.message)').slice(0,90));

  console.log('\n【2】存檔失敗');
  let failKey='suite:tenants';
  const D_=await boot(URL_, good, w=>{ const real=w.Storage.prototype.setItem; w.Storage.prototype.setItem=function(k,v){ if(k===w.__failKey) { const e=new Error('The quota has been exceeded.'); e.name='QuotaExceededError'; throw e; } return real.call(this,k,v); }; });
  D_.w.__failKey=failKey;
  D_.w.eval("currentPage='tenant'; render(); click('[data-act=\"newTenant\"]'); $('#f_name').value='丙'; click('[data-act=\"saveTenant\"]')");
  await D_.w.eval('flushSave()'); await sleep(20);
  check('頁首出現紅色橫條「資料儲存失敗（瀏覽器的儲存空間滿了）」', D_.txt('#statusBar .notice-what')==='資料儲存失敗（瀏覽器的儲存空間滿了）', D_.txt('#statusBar .notice-what'));
  check('橫條說明有 1 筆修改沒存：房客 1 筆', D_.txt('#statusBar').includes('有 1 筆修改還沒存進去：房客 1 筆'), D_.txt('#statusBar .notice-rows dd'));
  check('右上角顯示「⚠ 1 筆沒存」', D_.txt('#saveStatus')==='⚠ 1 筆沒存', D_.txt('#saveStatus'));
  D_.w.eval("openAccount('s2'); $('#p_amount').value='500'; click('[data-act=\"addPayment\"]')"); await D_.w.eval('flushSave()'); await sleep(20);
  check('失敗期間再做的修改也留在待存清單（3 筆：房客、收款、收款的沖帳）', D_.txt('#saveStatus')==='⚠ 3 筆沒存', D_.txt('#saveStatus'));
  const ev=new D_.w.Event('beforeunload',{cancelable:true}); D_.w.dispatchEvent(ev);
  check('關閉分頁／重新整理 → 會先確認', ev.defaultPrevented);
  D_.w.__failKey=null;   // 恢復正常，等自動重試（每 5 秒）
  console.log('    （等待自動重試…）'); await sleep(5300); await D_.w.eval('flushSave()');
  const dd=dump(D_.w);
  check('自動重試成功：紅色橫條消失、右上角「✓ 已儲存」', D_.txt('#statusBar')==='' && D_.txt('#saveStatus')==='✓ 已儲存', D_.txt('#saveStatus'));
  check('兩筆修改都存進去了（房客「丙」、收款 500）', JSON.parse(dd['suite:tenants']).some(t=>t.name==='丙') && JSON.parse(dd['suite:payments']).some(p=>p.amount===500));
  const ev2=new D_.w.Event('beforeunload',{cancelable:true}); D_.w.dispatchEvent(ev2);
  check('都存好後離開不會再問', !ev2.defaultPrevented);
  check('失敗時不再用 alert 跳一次就沒了', !D_.alerts.length, D_.alerts.join('|'));

  console.log('\n【3】其他分頁改過資料');
  const E=await boot(URL_, good);
  E.w.eval("data.tenants[0].phone='0911'; save()"); await E.w.eval('flushSave()');
  E.w.localStorage.setItem('suite:tenants', E.w.localStorage.getItem('suite:tenants'));   // 模擬另一個分頁寫入
  E.w.dispatchEvent(new E.w.StorageEvent('storage',{key:'suite:tenants'}));
  check('頁首：「這份資料在另一個分頁被修改過，請重新整理再繼續」', E.txt('#statusBar .notice-what')==='這份資料在另一個分頁被修改過，請重新整理再繼續');
  check('右上角「⏸ 已暫停」，會改資料的按鈕變灰', E.txt('#saveStatus')==='⏸ 已暫停' && (E.w.eval("currentPage='room';render()"), E.q('[data-act="removeFromRoom"]').disabled));
  const before3=dump(E.w)['suite:tenants']; E.w.eval("data.tenants[1].phone='0922'; save()"); await E.w.eval('flushSave()');
  check('暫停後不寫入', dump(E.w)['suite:tenants']===before3);
  check('還沒存的修改會提醒「重新整理後會不見，可先下載備份」', E.txt('#statusBar').includes('這個分頁還有 1 筆修改沒存') && E.q('#statusBar [data-act="backup"]'), E.txt('#statusBar').slice(60,140));

  console.log('\n【4】其他裝置改過（Supabase 時會用到；這裡用假的儲存方式測流程）');
  const F=await boot(URL_, good);
  F.w.eval("var calls=[]; const L=STORAGE_ADAPTERS.local, up=L.upsert.bind(L); L.upsert=async(t,rows,opts)=>{ calls.push(t+(opts.force?'(force)':'')); if(!opts.force){ const e=new Error('row changed by another device'); e.conflict={table:t, ids:rows.map(r=>r.id)}; throw e; } return up(t,rows,opts); }");
  F.w.eval("data.tenants[0].phone='0933'; save()"); await F.w.eval('flushSave()');
  check('跳出「這筆資料剛被其他裝置修改過（房客）」', F.txt('#statusBar .notice-what')==='這筆資料剛被其他裝置修改過（房客）', F.txt('#statusBar .notice-what')+' | calls '+F.w.eval('calls.join()')+' | mode '+F.w.eval('StoreState.mode'));
  check('可以選「重新載入」或「用我的覆蓋」', F.q('#statusBar [data-act="reloadPage"]') && F.q('#statusBar [data-act="conflictOverwrite"]'));
  F.w.eval("data.tenants[0].phone='0944'; save()"); await F.w.eval('flushSave()');
  check('決定之前不會一直重存', F.w.eval('calls.length')===1);
  F.w.eval("click('#statusBar [data-act=\"conflictOverwrite\"]')"); await F.w.eval('flushSave()');
  check('選「用我的覆蓋」→ 用 force 存進去、通知消失', F.w.eval('calls.join()')==='tenants,tenants(force)' && F.txt('#statusBar')==='' && JSON.parse(dump(F.w)['suite:tenants'])[0].phone==='0944', F.w.eval('calls.join()'));

  console.log(ok?'\n全部通過':'\n有失敗'); S.close();
  process.exitCode = ok ? 0 : 1;
})();
