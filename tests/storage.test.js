// 儲存層測試：重新開啟（存→讀）、舊格式轉換、只存變動的部分
const {JSDOM,VirtualConsole}=require('jsdom');
const NEW=process.argv[2], OLD=process.argv[3], V1=process.argv[4];   // V1：改資料結構前（第 0 階段，標籤 baseline-v0）的版本
async function boot(file, store={}){
  const errs=[]; const vc=new VirtualConsole(); vc.on('jsdomError',e=>errs.push(String(e.message||e)));
  const dom=await JSDOM.fromURL(file,{runScripts:'dangerously',resources:'usable',virtualConsole:vc,beforeParse(w){
    let c=1790000000000; w.Date.now=()=>++c; w.confirm=()=>true; w.alert=m=>{}; w.prompt=()=>'0';
    w.indexedDB={open(){return {}}}; w.HTMLElement.prototype.getBoundingClientRect=()=>({top:0});
    for(const [k,v] of Object.entries(store)) w.localStorage.setItem(k,v); }});
  await new Promise(r=>{ if(dom.window.document.readyState==='complete') r(); else dom.window.addEventListener('load',r); });
  if(dom.window.appReady) await dom.window.appReady;
  const w=dom.window; w.eval("var click=s=>document.querySelector(s).dispatchEvent(new MouseEvent('click',{bubbles:true}));");
  return {w, errs};
}
const dump=w=>{ const o={}; for(let i=0;i<w.localStorage.length;i++){ const k=w.localStorage.key(i); o[k]=w.localStorage.getItem(k);} return o; };
const dropEmptyMeters=d=>{ d=JSON.parse(JSON.stringify(d)); (d.tenants||[]).forEach(t=>{ delete t.lastRoomId; t.roomId=t.roomId||""; });   /* 最後住的房間由入住紀錄推算，不存（第 2 階段起） */ ['meters','waterMeters'].forEach(k=>{ for(const r in d[k]||{}){ const m=d[k][r]; if((m.initial===''||m.initial==null)&&!m.initialDate&&!(m.readings||[]).length) delete d[k][r]; } }); return d; };
const canon=x=>JSON.stringify(dropEmptyMeters(x),(k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const PAGES=['room','tenant','meter','water','account','equip','expense','report','recon','notebook','settings'];
// 跨版本比對（新版打開舊版存的資料）：第 4 階段起維護整修、管銷、帳單合成「支出」分頁，兩邊都不比這幾頁的畫面，改比每筆支出的金額、已付（下面 expCore）
const PAGES_COMMON=PAGES.filter(p=>p!=='expense');
// 第 2 階段起刻意改的地方：設定頁的收款帳號改寫到銀行帳戶（data-acct），比對畫面時換回舊名稱
const sameNames=h=>h.replace(/data-acct="bankName"/g,'data-set="bankName"').replace(/data-acct="accountNo"/g,'data-set="bankAccount"').replace(/data-acct="holder"/g,'data-set="bankHolder"');
const screens=w=>{ const out=[]; for(const p of PAGES){ w.eval(`currentPage='${p}';render()`); out.push(sameNames(w.document.getElementById('view').innerHTML)); }
  for(const id of w.eval("data.tenants.map(t=>t.id)")){ w.eval(`openAccount('${id}')`); out.push(w.document.getElementById('modalBox').innerHTML); } return out; };
// 跨版本比對用：13 個分頁＋帳款視窗裡的金額（總覽列、應收明細表）
//   3a-4c 起收款表單（勾選沖帳）、收款紀錄（顯示沖了哪幾筆）是刻意改的畫面，跟舊版不比
//   3b 起支出列表未付的那幾筆多一個「付款」按鈕，也不比
const noPayBtn=h=>h.replace(/<div><button class="btn sm" data-act="openExpPay" data-id="[^"]*">付款<\/button><\/div>/g,'');
//   3c 起對帳頁重新設計（依帳戶、不再逐筆打勾、對帳補差額）：對帳頁改比帳上餘額和每一筆金流（日期、金額、來源）
const reconCore=w=>JSON.stringify({ bal: w.eval('bookBalance(today())'), flows: JSON.parse(w.eval('JSON.stringify(bankFlows().map(f=>[f.date,f.amt,f.src]))')) });
const expCore=w=>w.eval("JSON.stringify((data.expenses||[].concat(data.maintenance||[],data.opex||[],data.bills||[])).filter(x=>x.category!=='equipment').map(x=>[x.id,Number(x.amount)||0,paidOf(x)]).sort())");
// 4c 起按鈕、選項的值是房間編號（room:101），畫面顯示的房號不變：跨版本比對時換回房號
const noRoomId=h=>h.replace(/"room:([^"]*)"/g,'"$1"');
// 4d-2 起設定頁分成這棟／全系統、多了物件、房間、銀行帳戶管理：跨版本比對時，設定頁改比設定的值和收款帳號
const SETTINGS_CORE="JSON.stringify((s=>[s.remindDaysBefore,s.overdueDaysAfter,s.leaseRemindDays,s.tplUpcoming,s.tplOverdue,s.billTypes,s.opexTypes,...(typeof receivingAccount==='function'?(a=>[a.bankName,a.accountNo,a.holder])(receivingAccount()):[s.bankName,s.bankAccount,s.bankHolder])])(settingsOf()))";
const screensCore=w=>{ const out=[expCore(w)]; for(const p of PAGES_COMMON){ w.eval(`currentPage='${p}';render()`); out.push(p==='recon' ? reconCore(w) : p==='settings' ? w.eval(SETTINGS_CORE) : noRoomId(noPayBtn(sameNames(w.document.getElementById('view').innerHTML)))); }
  for(const id of w.eval("data.tenants.map(t=>t.id)")){ w.eval(`openAccount('${id}')`); const q=s=>{ const e=w.document.querySelector('#modalBox '+s); return e?e.innerHTML:''; }; out.push(q('.sum-row')+q('table.items')); } return out; };
const MUTATE=[
 "loadSample(); var RM=no=>typeof roomIdOf==='function'?roomIdOf(no):no;",   // 4c 起房間用編號（room:房號），舊版用房號
 "currentPage='room';render(); click('[data-act=\"removeFromRoom\"][data-room=\"'+RM('101')+'\"]'); $('#mo_date').value='2026-11-15'; click('[data-act=\"doRemoveFromRoom\"]')",
 "openAccount('s1'); $('#p_amount').value='5000'; click('[data-act=\"addPayment\"]')",
 "(()=>{ if(typeof openTerminateLease==='function'){ data.tenants.push({id:'N',name:'取消的人',...(typeof curPid==='function'?{propertyId:curPid()}:{})}); data.leases.push({id:'LN',tenantId:'N',roomId:'',startDate:'2026-11-20',endDate:'2027-11-19',rent:7000,payCycle:'month',deposit:14000,elecRate:'',waterRate:'',rateChanges:[],rentAdjust:{}}); save(); openTerminateLease('N'); $('#tm_date').value='2026-11-19'; $('#tm_fee').value='3000'; click('[data-act=\"doTerminateLease\"]'); } else { data.tenants.push({id:'N',name:'取消的人',startDate:'2026-11-20',endDate:'2027-11-19',rent:7000,payCycle:'month',deposit:14000}); save(); openCancelTenant('N'); $('#cx_fee').value='3000'; click('[data-act=\"doCancelTenant\"]'); } })()",
 "openRates('s2'); $('#rt_kind').value='rent'; $('#rt_from').value='2027-08-01'; $('#rt_rate').value='9000'; click('[data-act=\"addRate\"]')",
 "currentPage='meter';render(); const el=document.querySelector('[data-chg=\"initial\"][data-meter=\"'+RM('303')+'\"][data-kind=\"elec\"]'); el.value='777'; el.dispatchEvent(new Event('change',{bubbles:true}))",
 "data.meters[RM('201')].readings.push({id:'zz',date:'2026-12-05',value:99999}); save()",
 "openMessage('s3','overdue')",
 "data.payments = data.payments.filter(p=>p.id!=='p01'); save()",
];
(async()=>{
  const serve=require('./serve'), path=require('path');
  const SN=await serve(path.dirname(NEW)), SO=await serve(path.dirname(OLD));
  const NEWU=SN.url(path.basename(NEW)), OLDU=SO.url(path.basename(OLD));
  let ok=true; const check=(name,cond,extra='')=>{ console.log((cond?'✔ ':'✘ ')+name, extra); if(!cond) ok=false; };
  // 1. 存 → 重新開啟
  const A=await boot(NEWU); for(const s of MUTATE) A.w.eval(s); await A.w.eval('flushSave()');
  const before={data:canon(A.w.eval('data')), scr:screens(A.w)}, store=dump(A.w);
  const B=await boot(NEWU, store);
  const after={data:canon(B.w.eval('data')), scr:screens(B.w)};
  const firstDiff=(a,b,p='')=>{ if(JSON.stringify(a)===JSON.stringify(b)) return ''; if(!a||!b||typeof a!=='object'||typeof b!=='object') return p+'：'+JSON.stringify(a)+' → '+JSON.stringify(b); for(const k of new Set([...Object.keys(a),...Object.keys(b)])){ const r=firstDiff(a[k],b[k],p+'.'+k); if(r) return r; } return p; };
  check('重新開啟：資料相同', before.data===after.data, firstDiff(JSON.parse(before.data),JSON.parse(after.data)).slice(0,160));
  check('重新開啟：13 個分頁＋每位房客帳款視窗畫面相同', JSON.stringify(before.scr)===JSON.stringify(after.scr), `(${before.scr.length} 個畫面)`);
  check('存成新架構的資料表（不是整包）', !('suiteDemo2' in store) && ['properties','rooms','expenses','meter_readings'].every(t=>JSON.parse(store['suite:_tables']).includes(t)), Object.keys(store).filter(k=>k.startsWith('suite:')&&k!=='suite:_tables').map(k=>k.slice(6)+'('+JSON.parse(store[k]).length+')').join(' '));
  B.w.eval("data.payments.push({id:'reopen1',tenantId:'s1',date:'2026-12-06',amount:123,deposit:0}); save()"); await B.w.eval('flushSave()');
  check('重新開啟後再修改，也存得進去（曾經發生：打開既有資料後存檔卡住）', JSON.parse(dump(B.w)['suite:payments']).some(p=>p.id==='reopen1'));
  check('沒有 JS 錯誤', !A.errs.length && !B.errs.length, A.errs.concat(B.errs).slice(0,2).join('|'));
  // 2. 舊格式轉換：舊版存的整包 → 新版打開
  const O=await boot(OLDU); for(const s of MUTATE) O.w.eval(s);
  const legacy=dump(O.w); check('舊版存成整包 suiteDemo2', 'suiteDemo2' in legacy);
  const O2=await boot(OLDU, legacy), N2=await boot(NEWU, legacy);
  const accs=w=>w.eval("JSON.stringify(data.tenants.map(t=>{const a=accountOf(t);return [t.id,a.balance,a.items.map(i=>[i.type,i.due,i.amount,i.covered])]}))");
  check('舊格式轉換：每位房客的帳款和舊版相同（合約欄位搬到租約，帳不變）', accs(O2.w)===accs(N2.w));
  // 報表項目的先後順序沒有意義（畫面都是加總）：排序後比（4b 起設備購置在支出那一段）
  check('舊格式轉換：報表相同', ['accrual','due','cash'].every(b=>O2.w.eval(`rptBasis='${b}';JSON.stringify(reportEntries('${b}').map(e=>JSON.stringify([e.date,e.kind,e.amount,e.sub])).sort())`)===N2.w.eval(`JSON.stringify(reportEntries('${b}').map(e=>JSON.stringify([e.date,e.kind,e.amount,e.sub])).sort())`)));
  await N2.w.eval('flushSave()'); const st2=dump(N2.w);
  check('轉換後寫成資料表，舊的整包保留', 'suite:_tables' in st2 && 'suiteDemo2' in st2);
  const N3=await boot(NEWU, st2); check('轉換後再開一次：資料相同', canon(N3.w.eval('data'))===canon(N2.w.eval('data')));
  // 3. 只存變動的部分
  const C=await boot(NEWU); C.w.eval('loadSample()'); await C.w.eval('flushSave()');
  C.w.eval("var OPS=[]; const L=STORAGE_ADAPTERS.local, u=L.upsert.bind(L), r=L.remove.bind(L); L.upsert=(t,x)=>{OPS.push('upsert '+t+' '+x.length+' 筆');return u(t,x)}; L.remove=(t,x)=>{OPS.push('remove '+t+' '+x.length+' 筆');return r(t,x)};");
  C.w.eval("openAccount('s2'); $('#p_amount').value='1000'; click('[data-act=\"addPayment\"]')"); await C.w.eval('flushSave()');
  check('收一筆款 → 只寫入那一筆（＋它的沖帳）', C.w.eval('OPS.join()')==='upsert payments 1 筆,upsert payment_allocations 1 筆', C.w.eval('OPS.join("、")'));
  C.w.eval("OPS.length=0; deletePayment(data.payments.at(-1).id,'s2')"); await C.w.eval('flushSave()');
  // 第 5 階段 5a 起軟刪除：同一筆加上刪除時間（deleted_at）寫回去，不真的刪掉
  check('刪一筆收款 → 只把那一筆（＋它的沖帳）標記刪除', C.w.eval('OPS.join()')==='upsert payments 1 筆,upsert payment_allocations 1 筆', C.w.eval('OPS.join("、")'));
  C.w.eval("OPS.length=0; currentPage='meter';render(); $('#mv_'+domId('elec','room:101')).value='3000'; $('#md_'+domId('elec','room:101')).value='2026-12-06'; click('[data-act=\"addReading\"][data-kind=\"elec\"][data-meter=\"room:101\"]')"); await C.w.eval('flushSave()');
  check('抄一次表 → 只寫入那一筆抄表（＋產生的電費應收）', C.w.eval('OPS.join()')==='upsert meter_readings 1 筆,upsert charges 1 筆', C.w.eval('OPS.join("、")'));
  C.w.eval("OPS.length=0; openTenantForm(data.tenants.find(t=>t.id==='s3')); $('#f_phone').value='0900-000-000'; click('[data-act=\"saveTenant\"]')"); await C.w.eval('flushSave()');
  check('改房客電話 → 只寫入那位房客', C.w.eval('OPS.join()')==='upsert tenants 1 筆', C.w.eval('OPS.join("、")'));
  C.w.eval("OPS.length=0; loadSample()"); await C.w.eval('flushSave()');
  console.log('  （載入範例資料 → ' + C.w.eval('OPS.join("、")') + '）');
  // 3-2. 第 1 階段：改資料結構前（舊格式資料表）存的資料 → 新版打開
  if(V1){
    const SV=await serve(path.resolve(V1)), V1U=SV.url('index.html');
    const V=await boot(V1U); for(const s of MUTATE) V.w.eval(s); await V.w.eval('flushSave()');
    const vst=dump(V.w);
    check('舊版存成舊格式資料表（docs、readings、maintenance…）', ['docs','readings','maintenance'].every(t=>JSON.parse(vst['suite:_tables']).includes(t)));
    const V2=await boot(V1U, vst), N4=await boot(NEWU, vst);
    check('新版打開舊格式：每位房客的帳款和舊版相同', accs(V2.w)===accs(N4.w));
    check('新版打開舊格式：報表相同', ['accrual','due','cash'].every(b=>V2.w.eval(`JSON.stringify(reportEntries('${b}').map(e=>JSON.stringify([e.date,e.kind,e.amount,e.sub])).sort())`)===N4.w.eval(`JSON.stringify(reportEntries('${b}').map(e=>JSON.stringify([e.date,e.kind,e.amount,e.sub])).sort())`)));
    { const a=screensCore(V2.w), b=screensCore(N4.w), i=a.findIndex((x,k)=>x!==b[k]), d=i<0?'':(()=>{ let j=0; while(a[i][j]===b[i][j]) j++; return `第 ${i} 個：舊…${a[i].slice(Math.max(0,j-60),j+80)}\n    新…${(b[i]||'').slice(Math.max(0,j-60),j+80)}`; })();
    check('新版打開舊格式：13 個分頁＋帳款視窗的金額（總覽、應收明細）和舊版相同', i<0, d); }
    await new Promise(r=>setTimeout(r,20)); await N4.w.eval('flushSave()'); const nst=dump(N4.w);
    const empties=['docs','readings','maintenance','opex','bills','bankAdj','recons'].filter(t=>nst['suite:'+t]!==undefined);
    check('自動轉成新架構存回去：新表都有資料、舊表清空', JSON.parse(nst['suite:expenses']).length>0 && JSON.parse(nst['suite:meter_readings']).length>0 && empties.every(t=>JSON.parse(nst['suite:'+t]).length===0), empties.map(t=>t+'('+JSON.parse(nst['suite:'+t]).length+')').join(' '));
    const N5=await boot(NEWU, nst);
    check('轉換後再開一次：正常（不是唯讀）、資料相同', N5.w.eval('StoreState.mode')==='normal' && canon(N5.w.eval('data'))===canon(N4.w.eval('data')) && accs(N5.w)===accs(V2.w), N5.w.eval('StoreState.broken.map(b=>b.table+":"+b.error).join()')+' '+firstDiff(JSON.parse(canon(N4.w.eval('data'))),JSON.parse(canon(N5.w.eval('data')))).slice(0,160));
    check('轉換沒有 JS 錯誤', !N4.errs.length && !N5.errs.length, N4.errs.concat(N5.errs).slice(0,2).join('|'));
    SV.close();
  }
  // 4. 上傳檔案走 Files
  C.w.eval("var FOPS=[]; STORAGE_ADAPTERS.local.files={put:async(i,b)=>FOPS.push('put '+i),get:async i=>{FOPS.push('get '+i);return null},del:async i=>FOPS.push('del '+i)}");
  await C.w.eval("(async()=>{ await Files.put('f1','x'); await Files.get('f1'); await Files.del('f1'); })()");
  check('上傳檔案透過 Files 交給儲存實作', C.w.eval('FOPS.join()')==='put f1,get f1,del f1');
  console.log(ok?'\n全部通過':'\n有失敗'); SN.close(); SO.close();
  process.exitCode = ok ? 0 : 1;
})();
