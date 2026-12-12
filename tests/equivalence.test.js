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
// 第 4 階段起維護整修、管銷、帳單合成「支出」分頁：新版沒有這三頁時切到「支出」（舊版照舊）；跟改結構前比時，這幾頁改比每筆支出的金額、已付
const EXP_PAGES=['maint','opex','bills'];
const noExpTabs=h=>process.env.AS_TABLES ? h.replace(/<a data-act="go" data-page="(maint|opex|bills|expense)"[^>]*>[^<]*<\/a>/g,'') : h;   // 分頁列：這幾個分頁不比
const goPage=p=>EXP_PAGES.includes(p) ? `currentPage=PAGES['${p}']?'${p}':'expense';render()` : `currentPage='${p}';render()`;
const STEPS=[
 "loadSample()",
 ...PAGES.map(goPage),
 "currentPage='tenant';tenantView='history';render()",
 "rptBasis='cash';currentPage='report';render()", "rptBasis='due';render()", "rptBasis='accrual';render()",
 ...['s1','s2','s3','s4','s5'].flatMap(id=>[`openAccount('${id}')`,`openTenantForm(data.tenants.find(t=>t.id==='${id}'))`,`openRates('${id}')`,`openMessage('${id}','overdue')`]),
 "currentPage='room';render(); click('[data-act=\"removeFromRoom\"][data-room=\"'+RM('101')+'\"]')",
 "$('#mo_date').value='2026-11-15'; click('[data-act=\"doRemoveFromRoom\"]')",
 "currentPage='account';render()",
 "openAccount('s1')", "click('[data-act=\"editRentAmt\"]')", "click('[data-act=\"rentAmtFill\"][data-v=\"7500\"]'); click('[data-act=\"saveRentAmt\"]')",
 "data.meters[RM('103')]={initial:500,initialDate:'2026-11-15',readings:[{id:'a',date:'2026-12-01',value:560}]}; data.waterMeters[RM('103')]={initial:50,initialDate:'2026-11-15',readings:[{id:'b',date:'2026-12-01',value:53}]}",
 "currentPage='room';render(); click('[data-act=\"pickTenant\"][data-room=\"'+RM('103')+'\"]')", "click('[data-act=\"pickForRoom\"][data-id=\"s1\"]')", "$('#mi_date').value='2026-11-15'; click('[data-act=\"putInRoom\"]')",
 "openAccount('s1')",
 "data.tenants.push({id:'N',name:'取消的人',startDate:'2026-11-20',endDate:'2027-11-19',rent:7000,payCycle:'month',deposit:14000,elecRate:5,waterRate:15}); currentPage='account'; render()",
 "openAccount('N')", "$('#p_amount').value='21000'; if($('#p_deposit')) $('#p_deposit').value='14000'; click('[data-act=\"addPayment\"]')",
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
 "currentPage='meter';render(); const el=document.querySelector('[data-chg=\"initial\"][data-meter=\"'+RM('201')+'\"][data-kind=\"elec\"]'); el.value='2900'; el.dispatchEvent(new Event('change',{bubbles:true})); if(typeof pendingOf==='function'){ const t=data.tenants.find(x=>x.id==='s3'); pendingOf(t).forEach(x=>applyPending(t,x.row.id)); save(); render(); }",
 "openAccount('s3'); const b=document.querySelector('[data-act=\"editPayDeposit\"]'); if(b) click('[data-act=\"editPayDeposit\"]')",
 "deleteTenant('s2')", "data.tenants.push({id:'Z',name:'Z'}); deleteTenant('Z')",
 "openMessage('s2','overdue')", "click('[data-act=\"go\"][data-page=\"settings\"]')",
 ...PAGES.map(goPage),
 "rptBasis='cash';currentPage='report';render()",
];
// 刻意改變的地方（只在跟改結構前的版本比時才會不同）：{ 步驟: [不比的欄位] }
//   51：「取消的人」用舊格式加進來、沒有合約 → 沒有應收可以沖；3a-4c 起收款沒沖任何應收會先問（log 多一個確認）
//   66：改 201 電表初始度數，已收款的那期電費（$660 → 合約算出 $1,210）3a-4 起不自動改、列入「合約變更待確認」；
//       新版在同一步按「改成新的」（舊版沒有這個功能，不受影響），之後兩邊的帳一樣
//       改成新的之後那期是 $1,210、已收 $660：舊版會自動從後面幾期挪錢補齊，新版沖帳不會自動挪（還差 $550，帳款總額一樣）
//       → 201 的帳款明細（67～69 的視窗）、Room 卡片的欠款期數（72）每一筆已收的分配不同
//   67：舊版收款紀錄有「押金」按鈕（問其中押金多少，log 多一個 PROMPT）；新版改成「沖帳」，沒有這個按鈕
const KNOWN_STEPS = process.env.AS_TABLES ? { 51: ['log'], 67: ['log', 'modal'], 68: ['modal'], 69: ['modal'], 72: ['view'] } : {};
// 3a-4c 起提醒已讀改記在每筆應收的「上次提醒時間」（舊版：催繳內容有任何變化就重新算未讀）：
//   跟改結構前的版本比時，未讀的紅點、分頁上的提醒數不比（規則由 lease.test.js【46】測）；
//   例：改 201 電表初始度數（步驟 66）、王小明搬出（步驟 39）後，舊版又變未讀，新版那幾筆都提醒過了
// 3c 起對帳頁重新設計（依帳戶、不再逐筆打勾、對帳補差額）：跟改結構前比時，對帳頁改比帳上餘額和金流（日期、金額、來源）
const noPayBtn=h=>h.replace(/<div><button class="btn sm" data-act="openExpPay" data-id="[^"]*">付款<\/button><\/div>/g,'');   // 3b 起支出列表未付的多一個「付款」按鈕
const noUnread=h=>process.env.AS_TABLES ? noPayBtn(h).replace(/<button class="msg-btn"[^>]*>💬(<span class="msg-dot[^"]*">\d+<\/span>)?<\/button>/g,'<button class="msg-btn">💬</button>').replace(/<span class="tab-badge">\d+<\/span>/g,'') : h;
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
  asTables=j=>{ ctx.__j=j; return vm.runInContext(`(() => { const tb = toTables(migrateCleanup(migrateRoomIds(upgradeShape(JSON.parse(__j))))); delete tb.charges;   // 5e 起：租約、入住紀錄先整理（拿掉 migrated、補空白欄位）   // 4c 起記憶體裡的房間是編號（舊版是房號），先轉成一樣再比
    delete tb.payment_allocations;
    tb.payments.forEach(p => { if(p.legacy){ delete p.legacy.deposit; if(!Object.keys(p.legacy).length) delete p.legacy; } });
    tb.legacy_docs = tb.legacy_docs.filter(r => r.id !== 'ledgerV' && r.id !== 'msgRead' && r.id !== 'expPayV' && r.id !== 'equipExpV');
    tb.expenses = tb.expenses.filter(x => x.category !== 'equipment');            // 4b 起設備購置是支出（購入金額由報表、對帳比）
    delete tb.expense_payments; delete tb.expense_allocations;                      // 3b 起支出的已付金額在付款表（已付由畫面的已付欄、報表比）
    Object.values(tb).forEach(rows => rows.forEach(r => { delete r.cleared; }));       // 3c 起不再逐筆打勾
    ['bank_adjustments', 'reconciliations'].forEach(t => tb[t].forEach(r => {             // 3c 起記帳戶（舊版沒記 → 收款帳戶）
      if(r.legacy && r.legacy.$absent){ r.legacy.$absent = r.legacy.$absent.filter(k => k !== 'bankAccountId'); if(!r.legacy.$absent.length) delete r.legacy.$absent; if(!Object.keys(r.legacy).length) delete r.legacy; } }));
    tb.expenses.forEach(x => { delete x.paid; if(x.legacy){ delete x.legacy.paid; if(!Object.keys(x.legacy).length) delete x.legacy; } });
    return JSON.stringify(tb); })()`,ctx); };   // ledgerV：應收、沖帳轉過的標記；msgRead：3a-4c 起改記在應收的提醒時間
}
// 第 2 階段起刻意改的地方：設定頁的收款帳號改寫到銀行帳戶（data-acct），比對畫面時換回舊名稱
const sameNames=h=>h.replace(/data-acct="bankName"/g,'data-set="bankName"').replace(/data-acct="accountNo"/g,'data-set="bankAccount"').replace(/data-acct="holder"/g,'data-set="bankHolder"');
// 帳款視窗：收款表單（3a-4c 起勾選沖帳）、收款紀錄（顯示沖了哪幾筆）是刻意改的畫面，兩邊都拿掉再比；總覽、應收明細、退款照樣比
const cutBetween=(h,a,b)=>{ const i=h.indexOf(a); if(i<0) return h; const j=h.indexOf(b,i); return j<0 ? h : h.slice(0,i)+h.slice(j); };
const sameModal=h=>cutBetween(cutBetween(h,'<div class="section">新增收款</div>','<div class="section">應收明細</div>'),'<div class="section">收款紀錄</div>','<details class="refund-box"');
// 4c 起按鈕、選項的值是房間編號（room:101），畫面顯示的房號不變：比對時換回房號
const noRoomId=h=>h.replace(/"room:([^"]*)"/g,'"$1"');
// 4d-2 起設定頁分成這棟／全系統、多了物件、房間、銀行帳戶管理：跨版本比對時，設定頁改比設定的值和收款帳號
const SETTINGS_CORE="JSON.stringify((s=>[s.remindDaysBefore,s.overdueDaysAfter,s.leaseRemindDays,s.tplUpcoming,s.tplOverdue,s.billTypes,s.opexTypes,...(typeof receivingAccount==='function'?(a=>[a.bankName,a.accountNo,a.holder])(receivingAccount()):[s.bankName,s.bankAccount,s.bankHolder])])(settingsOf()))";
// 第一個不同的地方（路徑：舊 → 新）
const firstDiff=(a,b,p='')=>{ if(JSON.stringify(a)===JSON.stringify(b)) return ''; if(!a||!b||typeof a!=='object'||typeof b!=='object') return p+'：'+String(JSON.stringify(a)).slice(0,160)+' → '+String(JSON.stringify(b)).slice(0,160); for(const k of new Set([...Object.keys(a),...Object.keys(b)])){ const r=firstDiff(a[k],b[k],p+'.'+k); if(r) return r; } return p+'（順序不同）'; };
const textDiff=(a,b)=>{ let i=0; while(i<a.length && a[i]===b[i]) i++; return '…'+a.slice(Math.max(0,i-60),i+100)+'\n    新：…'+b.slice(Math.max(0,i-60),i+100); };
(async()=>{
  const serve=require('./serve'), path=require('path');
  const SA=await serve(path.dirname(process.argv[2])), SB=await serve(path.dirname(process.argv[3]));
  const A=await boot(SA.url(path.basename(process.argv[2]))), B=await boot(SB.url(path.basename(process.argv[3])));
  const lsA=A.w.localStorage, lsB=B.w.localStorage; console.log('localStorage 可用:', !!lsA, !!lsB);
  const prep=x=>x.w.eval("var click=s=>document.querySelector(s).dispatchEvent(new MouseEvent('click',{bubbles:true}));");
  // 4c 起房間用編號（room:房號）；舊版用房號。步驟裡的房間用 RM('101')，兩邊各自換成自己的寫法
  const prepRoom=x=>x.w.eval("var RM=no=>typeof roomIdOf==='function'?roomIdOf(no):no;");
  prep(A); prep(B); prepRoom(A); prepRoom(B);
  let diff=0;
  for(let i=0;i<STEPS.length;i++){
    const snap=x=>{ x.log.length=0; let err=''; try{ x.w.eval(STEPS[i]); }catch(e){ err='THROW:'+e.message; }
      return JSON.stringify({err, log:x.log.slice(), data:asTables(x.w.eval('JSON.stringify(data)')), view:(process.env.AS_TABLES && ['maint','opex','bills','expense'].includes(x.w.eval('currentPage'))) ? x.w.eval("JSON.stringify((data.expenses||[].concat(data.maintenance||[],data.opex||[],data.bills||[])).filter(x=>x.category!=='equipment').map(x=>[x.id,Number(x.amount)||0,paidOf(x)]).sort())") : (process.env.AS_TABLES && x.w.eval('currentPage')==='settings') ? x.w.eval(SETTINGS_CORE) : (process.env.AS_TABLES && x.w.eval('currentPage')==='recon') ? x.w.eval('JSON.stringify({ bal: bookBalance(today()), flows: bankFlows().map(f=>[f.date,f.amt,f.src]) })') : noRoomId(noUnread(sameNames(x.w.document.getElementById('view').innerHTML))), modal:x.w.document.getElementById('modal').className+noRoomId(sameModal(x.w.document.getElementById('modalBox').innerHTML)), tabs:noExpTabs(noUnread(x.w.document.getElementById('tabs').innerHTML)), ver:x.w.document.getElementById('version').textContent}); };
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
