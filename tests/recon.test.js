// 銀行對帳（第 3 階段 3c）：node tests/recon.test.js
//   不再逐筆打勾；每次對帳輸入各帳戶的存摺餘額，跟帳上比，對不上就補一筆收支調整（記在那次對帳）
//   1. 上一版存的資料（有逐筆勾稽、對帳紀錄沒記帳戶）→ 開檔檢查不能判成損毀；勾稽拿掉、對帳紀錄記上收款帳戶
//   2. 對帳頁沒有打勾；輸入存摺餘額 → 差額；「補差額並儲存」→ 一筆收支調整、記在這次對帳，帳上＝存摺
//   3. 先「補一筆收支」（知道原因的）再儲存 → 那筆掛到這次對帳；當時帳上＝補之前
//   4. 不補就儲存 → 紀錄留著差額；之後補記 → 「現在重算」變 0
//   5. 同一天再對一次 → 取代，補的調整改掛到新的；刪除對帳紀錄 → 補的調整留著
//   6. 第二個銀行帳戶：指定帳戶的收款只算在那個帳戶，各自對帳
const {JSDOM}=require('jsdom'); const serve=require('./serve'), path=require('path');
let ok=true; const check=(name,cond,extra='')=>{ console.log((cond?'  ✔ ':'  ✘ ')+name, extra); if(!cond) ok=false; };
(async()=>{
  const S=await serve(path.resolve(__dirname,'..'));
  const boot=async()=>{ const alerts=[]; const dom=await JSDOM.fromURL(S.url('index.html'),{runScripts:'dangerously',resources:'usable',beforeParse(w){
    let c=1790000000000; const RD=w.Date, FIX=new RD(2026,11,10,12,0,0).getTime();   // 今天固定 2026-12-10
    w.Date=class extends RD{ constructor(...a){ if(a.length) super(...a); else super(FIX); } static now(){ return ++c; } };
    w.confirm=()=>true; w.alert=m=>alerts.push(m); w.indexedDB={open(){return {}}}; w.HTMLElement.prototype.getBoundingClientRect=()=>({top:0}); }});
    await new Promise(r=>dom.window.addEventListener('load',r)); if(dom.window.appReady) await dom.window.appReady; const w=dom.window;
    w.eval("var click=s=>document.querySelector(s).dispatchEvent(new MouseEvent('click',{bubbles:true})); var chg=(s,v)=>{ const e=document.querySelector(s); e.value=v; e.dispatchEvent(new Event('change',{bubbles:true})); };");
    w.__alerts=alerts; return w; };
  const txt=(w,s)=>{ const e=w.document.querySelector(s); return e?e.textContent.replace(/\s+/g,' '):''; };

  console.log('\n【1】上一版存的資料（逐筆勾稽、對帳紀錄沒記帳戶）→ 新版打開');
  let w=await boot(); w.eval("loadSample()");
  w.eval(`var oldD = JSON.parse(JSON.stringify(data)); oldD.reconCleared = bankFlows().slice(0,4).map(f=>f.id); oldD.recons.forEach(r=>{ delete r.bankAccountId; delete r.bookBalance; }); oldD.bankAdj.forEach(a=>delete a.bankAccountId);
    var oldTb = toTables(oldD); Object.values(oldTb).forEach(rows=>rows.forEach(r=>{ if(r.legacy){ delete r.legacy; } }));`);
  check('上一版的表有勾稽（cleared）', w.eval("Object.values(oldTb).reduce((n,rows)=>n+rows.filter(r=>r.cleared).length,0)")===4);
  check('開檔檢查：沒有問題（不會變唯讀）', w.eval("validateAll(JSON.parse(JSON.stringify(oldTb))).length")===0, w.eval("validateAll(JSON.parse(JSON.stringify(oldTb))).slice(0,2).join('；')"));
  w.eval("var dNew = normalizeData(fromTables(JSON.parse(JSON.stringify(oldTb))))");
  check('勾稽拿掉；對帳紀錄、其他收支記上收款帳戶', w.eval("dNew.reconCleared.length")===0 && w.eval("dNew.recons.every(r=>r.bankAccountId===receivingAccount().id) && dNew.bankAdj.every(a=>a.bankAccountId===receivingAccount().id)"));
  check('再存一次：沒有勾稽、符合規格', w.eval("(()=>{ const tb=toTables(JSON.parse(JSON.stringify(dNew))); return validateAll(tb).length===0 && !Object.values(tb).some(rows=>rows.some(r=>r.cleared)); })()"));

  console.log('\n【2】補差額並儲存');
  w=await boot(); w.eval("loadSample(); currentPage='recon'; render()");
  check('對帳頁沒有打勾欄、沒有「只看還沒打勾的」', !w.document.querySelector('[data-clear]') && !w.document.querySelector('#ledgerOnlyOpen'));
  const book=w.eval("bookBalance('2026-12-10')");
  w.eval(`chg('#reconDate','2026-12-10'); chg('#reconBank','${book-45}')`);
  check('存摺少 45 → 差額 －$45，有「補差額並儲存」', txt(w,'.recon-result').includes('－$45') && !!w.document.querySelector('[data-act="saveReconSettle"]'), txt(w,'.recon-result'));
  w.eval("chg('#reconSettleItem','跨行手續費'); click('[data-act=\"saveReconSettle\"]')");
  const r1=JSON.parse(w.eval("JSON.stringify(data.recons.find(r=>r.date==='2026-12-10'))"));
  check('對帳紀錄：存摺、當時帳上（補之前）', r1.bankBalance===book-45 && r1.bookBalance===book && r1.bankAccountId===w.eval('receivingAccount().id'), JSON.stringify(r1));
  check('補一筆收支調整 －45「跨行手續費」，記在這次對帳', w.eval(`JSON.stringify(data.bankAdj.filter(a=>a.reconId==='${r1.id}').map(a=>[a.date,a.item,a.amount]))`)==='[["2026-12-10","跨行手續費",-45]]');
  check('帳上＝存摺', w.eval("bookBalance('2026-12-10')")===book-45);
  check('紀錄表：當時差額 －45、補的「跨行手續費 －$45」、現在重算 ✓ 0', txt(w,'.recon-log').includes('跨行手續費 －$45') && txt(w,'.recon-log').includes('✓ 0'), txt(w,'.recon-log').slice(0,200));
  check('流水帳標「對帳補差額」', txt(w,'.ledger').includes('對帳補差額'));

  console.log('\n【3】先補一筆收支（知道原因的）再儲存');
  w=await boot(); w.eval("loadSample(); currentPage='recon'; render()");
  const b3=w.eval("bookBalance('2026-12-10')");
  w.eval(`chg('#reconDate','2026-12-10'); chg('#reconBank','${b3+12}'); click('[data-act="reconAdj"]')`);
  check('補一筆收支：日期＝對帳日、金額＝差額 12、存入', w.eval("$('#a_date').value")==='2026-12-10' && w.eval("$('#a_amount').value")==='12' && w.eval("$('#a_dir').value")==='1');
  w.eval("$('#a_item').value='利息'; click('[data-act=\"saveAdj\"]')");
  check('補完差額 0，畫面列出「這次補的：利息 ＋$12」', txt(w,'.recon-result').includes('對得起來') && txt(w,'.recon-box').includes('這次補的：利息 ＋$12'));
  w.eval("click('[data-act=\"saveRecon\"]')");
  const r3=JSON.parse(w.eval("JSON.stringify(data.recons.find(r=>r.date==='2026-12-10'))"));
  check('利息掛到這次對帳；當時帳上＝補之前', w.eval(`data.bankAdj.find(a=>a.item==='利息'&&a.date==='2026-12-10').reconId`)===r3.id && r3.bookBalance===b3, JSON.stringify(r3));

  console.log('\n【4】不補就儲存 → 之後補記，現在重算變 0');
  w=await boot(); w.eval("loadSample(); currentPage='recon'; render()");
  const b4=w.eval("bookBalance('2026-12-01')");
  w.eval(`chg('#reconDate','2026-12-01'); chg('#reconBank','${b4-100}'); click('[data-act="saveRecon"]')`);
  const r4=w.eval("data.recons.find(r=>r.date==='2026-12-01').id");
  check('紀錄留著差額 －100，沒有補調整', w.eval(`data.bankAdj.filter(a=>a.reconId==='${r4}').length`)===0 && txt(w,'.recon-log').includes('－$100'));
  w.eval("data.bankAdj.push({id:'adjX',bankAccountId:receivingAccount().id,date:'2026-11-30',item:'漏記的手續費',amount:-100}); save(); render()");
  check('補記之後，那次對帳「現在重算」✓ 0', (()=>{ const row=[...w.document.querySelectorAll('.recon-log tbody tr')].find(tr=>tr.textContent.includes('2026-12-01')); return row && row.textContent.includes('✓ 0'); })());

  console.log('\n【5】同一天再對一次、刪除對帳紀錄');
  w=await boot(); w.eval("loadSample(); currentPage='recon'; render()");
  const b5=w.eval("bookBalance('2026-12-10')");
  w.eval(`chg('#reconDate','2026-12-10'); chg('#reconBank','${b5-30}'); click('[data-act="saveReconSettle"]')`);
  const first=w.eval("data.recons.find(r=>r.date==='2026-12-10').id");
  let conf=''; w.confirm=m=>{ conf=m; return true; };
  w.eval(`chg('#reconDate','2026-12-10'); chg('#reconBank','${b5-30}'); click('[data-act="saveRecon"]')`);
  const second=w.eval("data.recons.filter(r=>r.date==='2026-12-10').map(r=>r.id).join()");
  check('同一天再對 → 先問、取代（只留一筆），補的調整改掛到新的', conf.includes('已經對過帳') && second!==first && !second.includes(',') && w.eval(`data.bankAdj.filter(a=>a.reconId==='${second}').length`)===1, conf.split('\n')[0]);
  conf=''; w.eval(`click('[data-act="deleteRecon"][data-id="${second}"]')`);
  check('刪除對帳紀錄 → 先說明；補的調整留著（不再屬於那次對帳）', conf.includes('會留著') && !w.eval(`data.recons.some(r=>r.id==='${second}')`) && w.eval("data.bankAdj.some(a=>a.note==='對帳補差額' && !a.reconId)"));
  check('存成資料表符合規格', w.eval("validateAll(toTables(JSON.parse(JSON.stringify(data)))).length")===0, w.eval("validateAll(toTables(JSON.parse(JSON.stringify(data)))).slice(0,2).join('；')"));

  console.log('\n【6】第二個銀行帳戶');
  w=await boot(); w.eval("loadSample()");
  const main=w.eval("receivingAccount().id"), bal1=w.eval("bookBalance('2026-12-10')");
  w.eval("data.bankAccounts.push({id:'BA2',name:'備用帳戶',active:true,openingDate:'2026-01-01',openingBalance:1000}); recordPayment({id:'p2acct',tenantId:'s1',date:'2026-12-09',amount:5000,method:'轉帳',bankAccountId:'BA2'}); save(); currentPage='recon'; render()");
  check('指定 BA2 的收款：只算在 BA2', w.eval("bookBalance('2026-12-10','BA2')")===6000 && w.eval(`bookBalance('2026-12-10','${main}')`)===bal1 && w.eval("bankFlows('BA2').map(f=>f.id).join()")==='p2acct');
  check('有兩個帳戶 → 對帳頁可以切換帳戶', !!w.document.querySelector('#reconAccount'));
  w.eval("chg('#reconAccount','BA2'); chg('#reconDate','2026-12-10'); chg('#reconBank','6000'); click('[data-act=\"saveRecon\"]')");
  check('BA2 自己對帳：紀錄記在 BA2、對得起來', w.eval("JSON.stringify(data.recons.filter(r=>r.bankAccountId==='BA2').map(r=>[r.date,r.bankBalance,r.bookBalance]))")==='[["2026-12-10",6000,6000]]');
  check('切回收款帳戶：看不到 BA2 的紀錄', (w.eval(`chg('#reconAccount','${main}')`), !txt(w,'.recon-log').includes('6,000')));
  check('BA2 的起始日、期初餘額改在 BA2（不是收款帳戶）', (w.eval("chg('#reconAccount','BA2'); chg('[data-bank=\"openingBalance\"]','2000')"), w.eval("data.bankAccounts.find(a=>a.id==='BA2').openingBalance")===2000 && w.eval(`bookBalance('2026-12-10','${main}')`)===bal1));

  console.log(ok?'\n全部通過':'\n有失敗'); S.close(); process.exit(ok?0:1);
})();
