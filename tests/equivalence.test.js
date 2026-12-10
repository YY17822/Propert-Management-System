const {JSDOM,VirtualConsole}=require('jsdom');
async function boot(file){
  const errs=[], log=[]; const vc=new VirtualConsole(); vc.on('jsdomError',e=>errs.push(String(e.message||e)));
  const dom=await JSDOM.fromURL(file,{runScripts:'dangerously',resources:'usable',virtualConsole:vc,pretendToBeVisual:true,beforeParse(w){
    let c=1790000000000; w.Date.now=()=>++c;
    w.confirm=m=>{log.push('CONFIRM:'+m);return true}; w.alert=m=>log.push('ALERT:'+m); w.prompt=(m,d)=>{log.push('PROMPT:'+m);return '0'};
    w.indexedDB={open(){return {}}}; w.HTMLElement.prototype.getBoundingClientRect=()=>({top:0});
    w.navigator.clipboard={writeText:async()=>{}}; }});
  await new Promise(r=>{ if(dom.window.document.readyState==='complete') r(); else dom.window.addEventListener('load',r); });
  if(dom.window.appReady) await dom.window.appReady;   // 新版：等非同步讀檔完成
  return {w:dom.window, errs, log};
}
const PAGES=['room','tenant','meter','water','account','equip','maint','opex','bills','report','recon','notebook','settings'];
const STEPS=[
 "loadSample()",
 ...PAGES.map(p=>`currentPage='${p}';render()`),
 "currentPage='tenant';tenantView='history';render()",
 "rptBasis='cash';currentPage='report';render()", "rptBasis='due';render()", "rptBasis='accrual';render()",
 ...['s1','s2','s3','s4','s5'].flatMap(id=>[`openAccount('${id}')`,`openTenantForm(data.tenants.find(t=>t.id==='${id}'))`,`openRates('${id}')`,`openMessage('${id}','overdue')`]),
 "currentPage='room';render(); click('[data-act=\"removeFromRoom\"][data-room=\"101\"]')",
 "$('#mo_date').value='2026-11-15'; click('[data-act=\"doRemoveFromRoom\"]')",
 "currentPage='account';render()",
 "openAccount('s1')", "click('[data-act=\"editRentAmt\"]')", "click('[data-act=\"rentAmtFill\"][data-v=\"7500\"]'); click('[data-act=\"saveRentAmt\"]')",
 "data.meters['103']={initial:500,initialDate:'2026-11-15',readings:[{id:'a',date:'2026-12-01',value:560}]}; data.waterMeters['103']={initial:50,initialDate:'2026-11-15',readings:[{id:'b',date:'2026-12-01',value:53}]}",
 "currentPage='room';render(); click('[data-act=\"pickTenant\"][data-room=\"103\"]')", "click('[data-act=\"pickForRoom\"][data-id=\"s1\"]')", "$('#mi_date').value='2026-11-15'; click('[data-act=\"putInRoom\"]')",
 "openAccount('s1')",
 "data.tenants.push({id:'N',name:'取消的人',startDate:'2026-11-20',endDate:'2027-11-19',rent:7000,payCycle:'month',deposit:14000,elecRate:5,waterRate:15}); currentPage='account'; render()",
 "openAccount('N')", "$('#p_amount').value='21000'; click('[data-act=\"addPayment\"]')",
 "click('[data-act=\"cancelTenant\"][data-id=\"N\"]')", "$('#cx_fee').value='7000'; click('[data-act=\"doCancelTenant\"]')",
 "openAccount('N')", "document.querySelector('.refund-box').open=true; $('#r_kind').value='over'; $('#r_kind').dispatchEvent(new Event('change',{bubbles:true})); $('#r_amount').value='14000'; click('[data-act=\"addRefund\"]')",
 "currentPage='account';render(); click('[data-act=\"archiveTenant\"][data-id=\"N\"]')",
 "openRates('s2')", "$('#rt_kind').value='rent'; $('#rt_from').value='2027-08-01'; $('#rt_rate').value='9000'; click('[data-act=\"addRate\"]')",
 "$('#rt_kind').value='elec'; $('#rt_from').value='2026-10-15'; $('#rt_rate').value='6'; click('[data-act=\"addRate\"]')",
 "openTenantForm(data.tenants.find(t=>t.id==='s3')); $('#f_rent').value='8000'; click('[data-act=\"saveTenant\"]')",
 "data.tenants.find(t=>t.id==='s4').endDate='2026-11-30'; currentPage='room'; render()",
 "currentPage='account';render()", "openAccount('s4')",
 "openAccount('s4'); document.querySelector('.refund-box').open=true; $('#r_kind').value='deposit'; $('#r_kind').dispatchEvent(new Event('change',{bubbles:true})); $('#r_deduct').value='1500'; $('#r_deduct').dispatchEvent(new Event('input',{bubbles:true}))",
 "click('[data-act=\"addRefund\"]')",
 "currentPage='meter';render(); const el=document.querySelector('[data-chg=\"initial\"][data-meter=\"201\"][data-kind=\"elec\"]'); el.value='2900'; el.dispatchEvent(new Event('change',{bubbles:true}))",
 "openAccount('s3'); click('[data-act=\"editPayDeposit\"]')",
 "deleteTenant('s2')", "data.tenants.push({id:'Z',name:'Z'}); deleteTenant('Z')",
 "openMessage('s2','overdue')", "click('[data-act=\"go\"][data-page=\"settings\"]')",
 ...PAGES.map(p=>`currentPage='${p}';render()`),
 "rptBasis='cash';currentPage='report';render()",
];
// 刻意改變的地方（只在跟改結構前的版本比時才會不同）：{ 步驟: [不比的欄位] }
//   66：改 201 電表初始度數 → 那期電費已收款（$660 → 合約算出 $1,210），3a-4 起不自動改、列入「合約變更待確認」，
//       所以舊版多一則催繳（分頁上的提醒數 2），新版維持 1。資料（data）、畫面（view）照樣比
const KNOWN_STEPS = process.env.AS_TABLES ? { 66: ['tabs'] } : {};
// AS_TABLES=1（第 2 階段起）：兩邊的 data 都用「新版的轉換程式」轉成新架構資料表再比
//   （記憶體裡的格式改了，例如維護整修、管銷、帳單合成一張支出；比的是內容，不是格式）
let asTables=j=>j;
if(process.env.AS_TABLES){
  const fs=require('fs'), vm=require('vm'), path=require('path'), root=path.dirname(path.resolve(process.argv[3]));
  const files=[...fs.readFileSync(path.join(root,'index.html'),'utf8').matchAll(/<script src="([^"]+)"/g)].map(m=>m[1]).filter(f=>/^js\/(config|core\/|logic\/|storage\/)/.test(f));
  const ctx={console,Date,Math,JSON,localStorage:{getItem:()=>null,setItem(){}},document:{querySelector:()=>null},window:{addEventListener(){}}};
  vm.createContext(ctx); files.forEach(f=>vm.runInContext(fs.readFileSync(path.join(root,f),'utf8'),ctx));
  // 第 3 階段起：應收明細、沖帳是程式產生的表（改結構前的版本沒有），不比；帳款數字由畫面（view）比
  //   3a-4 起收款不再記「其中押金」（改成沖到押金那筆的沖帳），舊版的 legacy.deposit 也不比
  asTables=j=>{ ctx.__j=j; return vm.runInContext(`(() => { const tb = toTables(JSON.parse(__j)); delete tb.charges; delete tb.payment_allocations;
    tb.payments.forEach(p => { if(p.legacy){ delete p.legacy.deposit; if(!Object.keys(p.legacy).length) delete p.legacy; } });
    tb.legacy_docs = tb.legacy_docs.filter(r => r.id !== 'ledgerV'); return JSON.stringify(tb); })()`,ctx); };   // ledgerV：應收、沖帳轉過的標記
}
// 第 2 階段起刻意改的地方：設定頁的收款帳號改寫到銀行帳戶（data-acct），比對畫面時換回舊名稱
const sameNames=h=>h.replace(/data-acct="bankName"/g,'data-set="bankName"').replace(/data-acct="accountNo"/g,'data-set="bankAccount"').replace(/data-acct="holder"/g,'data-set="bankHolder"');
// 第一個不同的地方（路徑：舊 → 新）
const firstDiff=(a,b,p='')=>{ if(JSON.stringify(a)===JSON.stringify(b)) return ''; if(!a||!b||typeof a!=='object'||typeof b!=='object') return p+'：'+String(JSON.stringify(a)).slice(0,160)+' → '+String(JSON.stringify(b)).slice(0,160); for(const k of new Set([...Object.keys(a),...Object.keys(b)])){ const r=firstDiff(a[k],b[k],p+'.'+k); if(r) return r; } return p+'（順序不同）'; };
const textDiff=(a,b)=>{ let i=0; while(i<a.length && a[i]===b[i]) i++; return '…'+a.slice(Math.max(0,i-60),i+100)+'\n    新：…'+b.slice(Math.max(0,i-60),i+100); };
(async()=>{
  const serve=require('./serve'), path=require('path');
  const SA=await serve(path.dirname(process.argv[2])), SB=await serve(path.dirname(process.argv[3]));
  const A=await boot(SA.url(path.basename(process.argv[2]))), B=await boot(SB.url(path.basename(process.argv[3])));
  const lsA=A.w.localStorage, lsB=B.w.localStorage; console.log('localStorage 可用:', !!lsA, !!lsB);
  const prep=x=>x.w.eval("var click=s=>document.querySelector(s).dispatchEvent(new MouseEvent('click',{bubbles:true}));");
  prep(A); prep(B);
  let diff=0;
  for(let i=0;i<STEPS.length;i++){
    const snap=x=>{ x.log.length=0; let err=''; try{ x.w.eval(STEPS[i]); }catch(e){ err='THROW:'+e.message; }
      return JSON.stringify({err, log:x.log.slice(), data:asTables(x.w.eval('JSON.stringify(data)')), view:sameNames(x.w.document.getElementById('view').innerHTML), modal:x.w.document.getElementById('modal').className+x.w.document.getElementById('modalBox').innerHTML, tabs:x.w.document.getElementById('tabs').innerHTML, ver:x.w.document.getElementById('version').textContent}); };
    const strip=j=>process.env.IGNORE_VER?JSON.stringify({...JSON.parse(j),ver:''}):j;
    const known=j=>{ if(!KNOWN_STEPS[i]) return j; const o=JSON.parse(j); KNOWN_STEPS[i].forEach(k=>{ o[k]='（已知差異，不比）'; }); return JSON.stringify(o); };
    const a=known(strip(snap(A))), b=known(strip(snap(B)));
    if(a!==b){ diff++; const pa=JSON.parse(a), pb=JSON.parse(b); for(const k of Object.keys(pa)) if(!(process.env.IGNORE_VER && k==='ver') && JSON.stringify(pa[k])!==JSON.stringify(pb[k])) console.log(`步驟 ${i} [${k}] 不同：`, STEPS[i].slice(0,60), '\n    ' + (k==='data' ? firstDiff(JSON.parse(pa[k]),JSON.parse(pb[k])) : typeof pa[k]==='string' && typeof pb[k]==='string' ? '舊：'+textDiff(pa[k],pb[k]) : '舊：'+JSON.stringify(pa[k]).slice(0,200)+'\n    新：'+JSON.stringify(pb[k]).slice(0,200))); }
    if(JSON.parse(a).err) console.log(`步驟 ${i} 兩邊都出錯:`, JSON.parse(a).err);
  }
  console.log(`共 ${STEPS.length} 步，不同 ${diff} 步｜JS 錯誤 舊 ${A.errs.length}、新 ${B.errs.length}`, B.errs.slice(0,3));
  await B.w.eval('flushSave()'); console.log('存檔後 localStorage 項目數：舊', lsA.length, '、新', lsB.length, Object.keys(Object.fromEntries([...Array(lsB.length)].map((_,i)=>[lsB.key(i),1]))).join(' '));
  SA.close(); SB.close();
})();
