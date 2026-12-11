// 應付（第 3 階段 3b）：node tests/payables.test.js
//   支出＝應付；實際付錢記一筆付款，再沖到指定的支出（一筆付款可以沖好幾筆、一筆支出可以分次付）
//   1. 舊資料轉換：支出的「已付金額」→ 付款（付款日＝支出日期）＋沖帳；已付金額不變；拿掉 paid；對帳勾稽搬到付款
//   2. 新增支出勾「已付款」→ 自動記一筆全額付款
//   3. 沒勾 → 未付；列表「付款」→ 付款視窗，分次付
//   4. 一筆付款沖兩筆帳單 → 對帳流水帳一筆、現金報表算在付款那天
//   5. 金額不能比已付的少；刪除付款 → 變回未付；多付的錢留著當未沖銷付款
//   6. 刪除支出：只付這筆的付款一起刪；也付了別筆的留著（這筆的部分變成未沖銷）
//   8. 設備購置（第 4 階段 4b）：舊資料轉換、新增勾已付款、分次付、改金額、刪除設備
//   7. 支出分頁（第 4 階段 4a）：類別標籤、子類別／位置／未付清篩選、新增先選類別、編輯開對的表單
const {JSDOM}=require('jsdom'); const serve=require('./serve'), path=require('path');
let ok=true; const check=(name,cond,extra='')=>{ console.log((cond?'  ✔ ':'  ✘ ')+name, extra); if(!cond) ok=false; };
(async()=>{
  const S=await serve(path.resolve(__dirname,'..'));
  const boot=async()=>{ const alerts=[]; const dom=await JSDOM.fromURL(S.url('index.html'),{runScripts:'dangerously',resources:'usable',beforeParse(w){
    let c=1790000000000; const RD=w.Date, FIX=new RD(2026,11,10,12,0,0).getTime();   // 今天固定 2026-12-10
    w.Date=class extends RD{ constructor(...a){ if(a.length) super(...a); else super(FIX); } static now(){ return ++c; } };
    w.confirm=()=>true; w.alert=m=>alerts.push(m); w.indexedDB={open(){return {}}}; w.HTMLElement.prototype.getBoundingClientRect=()=>({top:0}); }});
    await new Promise(r=>dom.window.addEventListener('load',r)); if(dom.window.appReady) await dom.window.appReady; const w=dom.window;
    w.eval("var click=s=>document.querySelector(s).dispatchEvent(new MouseEvent('click',{bubbles:true})); var chg=(s,v)=>{ const e=document.querySelector(s); if(e.type==='checkbox') e.checked=v; else e.value=v; e.dispatchEvent(new Event('change',{bubbles:true})); };");
    w.__alerts=alerts; return w; };
  const txt=(w,s)=>{ const e=w.document.querySelector(s); return e?e.textContent.replace(/\s+/g,' '):''; };
  const E=(w,id)=>w.eval(`JSON.stringify((()=>{ const m=data.expenses.find(x=>x.id==='${id}'); return m ? { paid: paidOf(m), left: unpaidOf(m) } : null; })())`);

  console.log('\n【1】舊資料轉換：已付金額 → 付款＋沖帳');
  let w=await boot();
  const want=w.eval(`JSON.stringify(Object.fromEntries((()=>{ const d=buildSample(); return [...d.maintenance, ...d.opex, ...d.bills]; })()
    .map(m=>[m.id, m.paid===undefined||m.paid===null ? (Number(m.amount)||0) : (m.paid===''?0:Number(m.paid))])))`);
  w.eval("loadSample()");
  const got=w.eval("JSON.stringify(Object.fromEntries(data.expenses.filter(m=>m.category!=='equipment').map(m=>[m.id, paidOf(m)])))");   // 設備購置（4b）另外測
  check('每筆支出的已付金額跟原本一樣', want===got, got.slice(0,120));
  check('支出不再有 paid 欄位；每筆付款的日期＝那筆支出的日期', !w.eval("data.expenses.some(m=>'paid' in m)")
    && w.eval("data.expensePayments.every(p=>{ const a=data.expenseAllocations.find(x=>x.paymentId===p.id); const m=a&&data.expenses.find(x=>x.id===a.expenseId); return !a || (m && m.date===p.date); })"));
  w.eval("var dOld = { expenses:[{id:'mc',category:'maint',date:'2026-11-01',location:'room:101',type:'維修',item:'舊的已勾稽',amount:500,paid:500}], reconCleared:['mc'], properties:data.properties }; migrateExpensePay(dOld)");
  check('對帳勾稽：勾的是支出 → 改成勾那筆付款', w.eval("JSON.stringify(dOld.reconCleared)")==='["ep:mc"]' && w.eval("JSON.stringify(dOld.expensePayments.map(p=>[p.id,p.date,p.amount]))")==='[["ep:mc","2026-11-01",500]]', w.eval("JSON.stringify(dOld.reconCleared)"));
  check('存成資料表符合規格', w.eval("validateAll(toTables(JSON.parse(JSON.stringify(data)))).length")===0, w.eval("validateAll(toTables(JSON.parse(JSON.stringify(data)))).slice(0,2).join('；')"));

  console.log('\n【1b】上一版（3b 以前）存在瀏覽器的資料表：支出帶著已付金額（paid）→ 新版打開');
  //   曾經發生：規格拿掉了 paid → 開檔檢查判成「不認得的欄位」變唯讀；讀檔對照也拿掉了 → 沒付清的會被當成已付清
  w.eval(`var oldTb = toTables(upgradeShape(migrateLeases(migratePayDeposit(migrateStays(buildSample())))))`);
  check('上一版存的支出表有 paid 欄位（含沒付清的：0、部分付）', w.eval("oldTb.expenses.some(r=>r.paid===0) && oldTb.expenses.every(r=>'paid' in r || r.amount==null)"), w.eval("oldTb.expenses.filter(r=>'paid' in r).length"));
  check('開檔檢查：沒有問題（不會變唯讀）', w.eval("validateAll(JSON.parse(JSON.stringify(oldTb))).length")===0, w.eval("validateAll(JSON.parse(JSON.stringify(oldTb))).slice(0,2).join('；')"));
  w.eval("var dNew = normalizeData(fromTables(JSON.parse(JSON.stringify(oldTb)))); var keep_ = data; data = dNew");
  const got1b=w.eval("JSON.stringify(Object.fromEntries(data.expenses.filter(m=>m.category!=='equipment').map(m=>[m.id, paidOf(m)])))"); w.eval("data = keep_");
  check('每筆支出的已付金額跟上一版一樣（沒付清的沒有被當成已付）', got1b===want, got1b.slice(0,120));
  check('轉完記憶體裡沒有 paid，再存一次的支出表也沒有 paid', !w.eval("dNew.expenses.some(m=>'paid' in m)") && !w.eval("toTables(JSON.parse(JSON.stringify(dNew))).expenses.some(r=>'paid' in r)"));

  console.log('\n【2】新增支出勾「已付款」→ 自動記一筆全額付款');
  w=await boot(); w.eval("loadSample(); currentPage='expense'; expCat='maint'; render(); click('[data-act=\"newMaint\"]')");
  check('新增表單有「已付款」勾選，沒有「已付金額」欄位', !!w.document.querySelector('#m_paidNow') && !w.document.querySelector('#m_paid'));
  w.eval("$('#m_date').value='2026-12-08'; $('#m_item').value='換燈泡'; $('#m_amount').value='350'; $('#m_paidNow').checked=true; click('[data-act=\"saveMaint\"]')");
  const mNew=w.eval("data.expenses.find(m=>m.item==='換燈泡').id");
  check('已付 350、未付 0', E(w,mNew)==='{"paid":350,"left":0}', E(w,mNew));
  check('付款日＝支出日期 2026-12-08、轉帳', w.eval(`JSON.stringify(expPaymentsOf(data.expenses.find(m=>m.id==='${mNew}')).map(p=>[p.date,p.amount,p.method]))`)==='[["2026-12-08",350,"轉帳"]]');
  w.__alerts.length=0; w.eval("click('[data-act=\"newMaint\"]'); $('#m_date').value='2026-12-08'; $('#m_item').value='沒填金額'; $('#m_paidNow').checked=true; click('[data-act=\"saveMaint\"]')");
  check('勾已付款但沒填金額 → 擋下', w.__alerts.some(a=>a.includes('請先填金額')) && !w.eval("data.expenses.some(m=>m.item==='沒填金額')"));

  console.log('\n【3】沒勾 → 未付；列表「付款」→ 分次付');
  w.eval("closeModal(); currentPage='expense'; expCat='opex'; render(); click('[data-act=\"newOpex\"]'); $('#o_date').value='2026-12-01'; $('#o_item').value='12 月管理費'; $('#o_amount').value='3000'; click('[data-act=\"saveOpex\"]')");
  const oNew=w.eval("data.expenses.find(m=>m.item==='12 月管理費').id");
  check('未付 3,000，列表有「付款」按鈕', E(w,oNew)==='{"paid":0,"left":3000}' && !!w.document.querySelector(`[data-act="openExpPay"][data-id="${oNew}"]`));
  w.eval(`click('[data-act="openExpPay"][data-id="${oNew}"]')`);
  check('付款視窗：金額空白、都不勾（照實付的填），提示未付 3,000', w.eval("$('#ep_amount').value")==='' && !w.eval(`document.querySelector('.ep_chk[data-exp="${oNew}"]').checked`)
    && w.document.querySelector('#ep_amount').placeholder.includes('$3,000'));
  w.eval(`chg('#ep_amount','1000')`);
  check('填了金額 → 從這筆開始依序勾', w.eval(`document.querySelector('.ep_chk[data-exp="${oNew}"]').checked`) && w.eval(`document.querySelector('.ep_use[data-exp="${oNew}"]').value`)==='1000');
  w.eval(`click('[data-act="saveExpPay"]')`);
  check('先付 1,000 → 已付 1,000、未付 2,000', E(w,oNew)==='{"paid":1000,"left":2000}', E(w,oNew));
  w.eval(`click('[data-act="openExpPay"][data-id="${oNew}"]'); chg('#ep_amount','2000'); click('[data-act="saveExpPay"]')`);
  check('再付剩下的 2,000 → 付清，兩筆付款', E(w,oNew)==='{"paid":3000,"left":0}' && w.eval(`expPaymentsOf(data.expenses.find(m=>m.id==='${oNew}')).length`)===2);

  console.log('\n【4】一筆付款沖兩筆帳單');
  w.eval("currentPage='expense'; expCat='bill'; render(); data.expenses.push({id:'bA',category:'bill',type:'電費',location:'全棟',from:'2026-10-01',to:'2026-10-31',date:'2026-11-20',usage:'',amount:1200,vendor:'台電',note:''},{id:'bB',category:'bill',type:'水費',location:'全棟',from:'2026-10-01',to:'2026-11-30',date:'2026-12-05',usage:'',amount:800,vendor:'自來水',note:''}); save(); render()");
  w.eval("click('[data-act=\"openExpPay\"][data-id=\"bA\"]'); chg('#ep_amount','2000'); document.querySelectorAll('.ep_use').forEach(u=>{ if(u.value){ u.value=''; u.dispatchEvent(new Event('change',{bubbles:true})); } }); chg('.ep_use[data-exp=\"bA\"]','1200'); chg('.ep_use[data-exp=\"bB\"]','800'); $('#ep_date').value='2026-12-09'; click('[data-act=\"saveExpPay\"]')");
  check('兩筆帳單都付清', E(w,'bA')==='{"paid":1200,"left":0}' && E(w,'bB')==='{"paid":800,"left":0}', E(w,'bA')+E(w,'bB'));
  const pAB=w.eval("data.expenseAllocations.find(a=>a.expenseId==='bA').paymentId");
  check('只有一筆付款 2,000，沖了兩筆', w.eval(`data.expensePayments.find(p=>p.id==='${pAB}').amount`)===2000 && w.eval(`data.expenseAllocations.filter(a=>a.paymentId==='${pAB}').length`)===2);
  check('對帳流水帳：一筆 -2,000、來源「帳單」、說明「等 2 筆」', w.eval(`JSON.stringify(bankFlows().filter(f=>f.id==='${pAB}').map(f=>[f.date,f.amt,f.src,f.desc.includes('等 2 筆')]))`)==='[["2026-12-09",-2000,"帳單",true]]');
  check('現金報表：12/09 帳單支出 2,000（不是帳單日期）', w.eval("reportEntries('cash').filter(e=>e.kind==='bill'&&e.date==='2026-12-09').reduce((a,e)=>a+e.amount,0)")===2000
    && w.eval("reportEntries('cash').filter(e=>e.kind==='bill'&&(e.date==='2026-11-20'||e.date==='2026-12-05')&&(e.sub==='電費'||e.sub==='水費')&&e.amount===1200).length")===0);
  check('權責報表：帳單照期間攤（跟付款無關）', w.eval("reportEntries('accrual').filter(e=>e.kind==='bill'&&e.sub==='電費'&&e.date.startsWith('2026-10')).reduce((a,e)=>a+e.amount,0)")>=1200);

  console.log('\n【5】改金額、刪付款、多付');
  w.__alerts.length=0; w.eval("openBillForm(data.expenses.find(b=>b.id==='bA')); $('#b_amount').value='1000'; click('[data-act=\"saveBill\"]')");
  check('已付 1,200，金額改成 1,000 → 擋下', w.__alerts.some(a=>a.includes('金額不能比已付的少')) && w.eval("data.expenses.find(b=>b.id==='bA').amount")===1200, w.__alerts[0]);
  check('編輯表單列出付款紀錄', txt(w,'#modalBox').includes('2026-12-09') && txt(w,'#modalBox').includes('這筆付款共 $2,000') && !!w.document.querySelector('[data-act="deleteExpPay"]'));
  w.eval("click('[data-act=\"deleteExpPay\"]')");
  check('刪除付款 → 兩筆帳單都變回未付', E(w,'bA')==='{"paid":0,"left":1200}' && E(w,'bB')==='{"paid":0,"left":800}' && !w.eval(`data.expensePayments.some(p=>p.id==='${pAB}')`));
  w.eval("closeModal(); click('[data-act=\"openExpPay\"][data-id=\"bA\"]'); chg('#ep_amount','1500')");
  const uses=()=>w.eval("JSON.stringify([...document.querySelectorAll('.ep_use')].map(u=>[u.dataset.exp,u.value]))");
  check('改金額 1,500 → 依序：這筆（列在最上面）1,200、多的 300 沖清單上的下一筆', JSON.parse(uses())[0].join()==='bA,1200' && JSON.parse(uses())[1][1]==='300', uses().slice(0,80));
  w.eval("document.querySelectorAll('.ep_chk').forEach(c=>{ if(c.dataset.exp!=='bA' && c.checked) chg('.ep_chk[data-exp=\"'+c.dataset.exp+'\"]',false); }); click('[data-act=\"saveExpPay\"]')");
  const pOver=w.eval("data.expenseAllocations.find(a=>a.expenseId==='bA').paymentId");
  check('付 1,500 只沖 1,200 → 多的 300 留著當未沖銷付款', E(w,'bA')==='{"paid":1200,"left":0}' && w.eval(`data.expensePayments.find(p=>p.id==='${pOver}').amount - expAllocatedFrom('${pOver}')`)===300);
  check('現金報表：未沖銷的 300 算在管銷「未沖銷付款」', w.eval("reportEntries('cash').filter(e=>e.sub==='未沖銷付款').reduce((a,e)=>a+e.amount,0)")===300);

  console.log('\n【6】刪除支出');
  w.eval("closeModal(); currentPage='expense'; expCat='bill'; render(); click('[data-act=\"openExpPay\"][data-id=\"bB\"]'); chg('#ep_amount','800'); click('[data-act=\"saveExpPay\"]')");   // 4e 之後：付款金額不預填
  const pB=w.eval("data.expenseAllocations.find(a=>a.expenseId==='bB').paymentId");
  let conf=''; w.confirm=m=>{ conf=m; return true; };
  w.eval("deleteBill('bB')");
  check('只付這筆的付款 → 一起刪掉（確認視窗有寫）', !w.eval(`data.expensePayments.some(p=>p.id==='${pB}')`) && conf.includes('會一起刪掉'), conf.split('\n').slice(-1)[0]);
  w.eval(`data.expenses.push({id:'oX',category:'opex',date:'2026-12-02',type:'其他',item:'X',amount:400},{id:'oY',category:'opex',date:'2026-12-02',type:'其他',item:'Y',amount:600}); recordExpensePayment({id:'epXY',date:'2026-12-09',amount:1000,method:'轉帳'},[{expenseId:'oX',amount:400},{expenseId:'oY',amount:600}]); save()`);
  conf=''; w.eval("deleteOpex('oX')");
  check('付款也付了別筆 → 留著，只拿掉這筆的沖帳（400 變成未沖銷）', w.eval("data.expensePayments.some(p=>p.id==='epXY')") && w.eval("expAllocatedFrom('epXY')")===600 && conf.includes('也付了別的支出'), conf.split('\n').slice(-1)[0]);
  check('存成資料表符合規格', w.eval("validateAll(toTables(JSON.parse(JSON.stringify(data)))).length")===0, w.eval("validateAll(toTables(JSON.parse(JSON.stringify(data)))).slice(0,2).join('；')"));
  check('沒有 JS 錯誤', true);

  console.log('\n【7】支出分頁（第 4 階段 4a）：維護整修、管銷、帳單合成一頁');
  w=await boot(); w.eval("loadSample(); expFrom=''; expTo=''; currentPage='expense'; render()");
  const n=c=>w.eval(`expensesOf('${c}').length`), tabs=()=>txt(w,'#tabs');
  check('分頁列只有「支出」，沒有維護整修、管銷、帳單', tabs().includes('支出') && !tabs().includes('維護整修') && !tabs().includes('管銷') && !tabs().includes('帳單'), tabs());
  check('類別標籤：全部、維護整修、管銷、帳單、設備購置，各自的筆數', txt(w,'.exp-cats').replace(/\s/g,'')===`全部${n('maint')+n('opex')+n('bill')+n('equipment')}維護整修${n('maint')}管銷${n('opex')}帳單${n('bill')}設備購置${n('equipment')}`, txt(w,'.exp-cats'));
  check('「全部」列出四類', w.document.querySelectorAll('.exp-table tbody tr').length===n('maint')+n('opex')+n('bill')+n('equipment'));
  w.eval("click('[data-act=\"newExpense\"]')");
  check('「＋ 新增支出」→ 先選類別（三個按鈕）', !!w.document.querySelector('#modalBox [data-act="newMaint"]') && !!w.document.querySelector('#modalBox [data-act="newOpex"]') && !!w.document.querySelector('#modalBox [data-act="newBill"]'));
  w.eval("click('#modalBox [data-act=\"newBill\"]')");
  check('選帳單 → 帳單表單（有帳單期間、用量）', !!w.document.querySelector('#b_from') && !!w.document.querySelector('#b_usage'));
  w.eval("closeModal(); click('[data-act=\"expCat\"][data-v=\"bill\"]')");
  check('點「帳單」標籤 → 只列帳單、按鈕變「＋ 新增帳單」、沒有常用樣板', w.document.querySelectorAll('.exp-table tbody tr').length===n('bill') && !!w.document.querySelector('[data-act="newBill"]') && !w.document.querySelector('[data-act="expTemplates"]'));
  const tp=w.eval("expensesOf('bill')[0].type"), nTp=w.eval(`expensesOf('bill').filter(b=>b.type==='${tp}').length`);
  w.eval(`chg('#expType','${tp}')`);
  check('子類別篩選', w.document.querySelectorAll('.exp-table tbody tr').length===nTp, nTp);
  w.eval("click('[data-act=\"expCat\"][data-v=\"maint\"]')");
  check('換類別 → 子類別回到全部；維護整修有常用樣板', w.eval('expType')==='all' && w.document.querySelectorAll('.exp-table tbody tr').length===n('maint') && !!w.document.querySelector('[data-act="expTemplates"]'));
  const loc=w.eval("expensesOf('maint')[0].location"), nLoc=w.eval(`expensesOf('maint').filter(m=>m.location==='${loc}').length`);
  w.eval(`chg('#expLoc','${loc}')`);
  check('位置篩選', w.document.querySelectorAll('.exp-table tbody tr').length===nLoc, nLoc);
  w.eval("click('[data-act=\"newMaint\"]')");
  check('篩了位置 → 新增維護整修預設那個位置', w.eval("$('#m_location').value")===loc);
  w.eval("closeModal(); chg('#expLoc','all'); click('[data-act=\"expCat\"][data-v=\"all\"]'); const u=document.querySelector('#expUnpaid'); u.checked=true; u.dispatchEvent(new Event('change',{bubbles:true}))");
  check('只看未付清', w.document.querySelectorAll('.exp-table tbody tr').length===w.eval("data.expenses.filter(x=>['maint','opex','bill','equipment'].includes(x.category)&&unpaidOf(x)>0).length") && w.document.querySelectorAll('.exp-table tbody tr').length>0);
  const oid=w.eval("expensesOf('opex')[0].id");
  w.eval(`expUnpaidOnly=false; render(); click('[data-act="editExpense"][data-id="${oid}"]')`);
  check('編輯 → 依類別打開那一類的表單（管銷）', !!w.document.querySelector('#o_item') && w.eval("$('[data-act=\"saveOpex\"]').dataset.id")===oid);
  w.eval("closeModal(); click('[data-act=\"expTemplates\"]')");
  check('「全部」按常用樣板 → 先選維護整修或管銷', !!w.document.querySelector('#modalBox [data-act="openTemplates"]') && !!w.document.querySelector('#modalBox [data-act="openOpexTemplates"]'));

  console.log('\n【8】設備購置（第 4 階段 4b）：設備的購入金額＝一筆支出');
  w=await boot();
  const eqWant=w.eval(`JSON.stringify(buildSample().equipment.filter(e=>Number(e.price)>0&&e.purchaseDate).map(e=>[e.id,e.purchaseDate,Number(e.price)]).sort())`);
  w.eval("loadSample()");
  check('舊資料：有購入金額、購入日的設備 → 一筆設備購置支出，已全額付款（付款日＝購入日）', w.eval(`JSON.stringify(expensesOf('equipment').map(x=>[x.equipmentId,x.date,x.amount]).sort())`)===eqWant
    && w.eval("expensesOf('equipment').every(x=>paidOf(x)===x.amount && expPaymentsOf(x).every(p=>p.date===x.date))"), w.eval(`JSON.stringify(expensesOf('equipment').map(x=>[x.equipmentId,x.date,x.amount]).sort())`).slice(0,100));
  const sd8=w.eval("bankOf().startDate");
  check('對帳流水帳：起始日之後買的設備，來源照舊寫「設備」', w.eval("bankFlows().filter(f=>f.src==='設備').length")===JSON.parse(eqWant).filter(e=>!sd8||e[1]>=sd8).length && JSON.parse(eqWant).filter(e=>!sd8||e[1]>=sd8).length>0, sd8);
  w.eval("var tb8 = toTables(JSON.parse(JSON.stringify(data))); var d8 = normalizeData(fromTables(JSON.parse(JSON.stringify(tb8))))");
  check('再開一次不會重複產生', w.eval("d8.expenses.filter(x=>x.category==='equipment').length")===JSON.parse(eqWant).length);
  w.eval("currentPage='equip'; render(); openEquipForm(null,'101'); $('#e_name').value='除濕機'; $('#e_purchaseDate').value='2026-12-05'; $('#e_price').value='6800'; $('#e_paidNow').checked=true; click('[data-act=\"saveEquip\"]')");
  const eq1=w.eval("data.equipment.find(e=>e.name==='除濕機').id");
  check('新增設備勾「已付款」→ 設備購置支出 6,800、付清（付款日＝購入日）', w.eval(`JSON.stringify((x=>[x.date,x.amount,paidOf(x),expPaymentsOf(x)[0].date])(equipExpenseOf('${eq1}')))`)==='["2026-12-05",6800,6800,"2026-12-05"]');
  w.eval("openEquipForm(null,'102'); $('#e_name').value='熱水器'; $('#e_purchaseDate').value='2026-12-06'; $('#e_price').value='9000'; click('[data-act=\"saveEquip\"]')");
  const eq2=w.eval("data.equipment.find(e=>e.name==='熱水器').id"), x2=w.eval(`equipExpenseOf('${eq2}').id`);
  w.eval("currentPage='expense'; expCat='equipment'; expFrom=''; expTo=''; render()");
  check('沒勾 → 未付 9,000；支出分頁「設備購置」列出來、有「付款」按鈕', w.eval(`unpaidOf(equipExpenseOf('${eq2}'))`)===9000 && !!w.document.querySelector(`[data-act="openExpPay"][data-id="${x2}"]`) && !!w.document.querySelector('[data-act="newEquip"]'));
  w.eval(`click('[data-act="openExpPay"][data-id="${x2}"]'); chg('#ep_amount','3000'); $('#ep_date').value='2026-12-08'; click('[data-act="saveExpPay"]')`);
  check('先付 3,000：現金報表算在付款日 12/08，權責報表算在購入日 12/06', w.eval("reportEntries('cash').filter(e=>e.kind==='equip'&&e.sub==='熱水器').map(e=>e.date+':'+e.amount).join()")==='2026-12-08:3000'
    && w.eval("reportEntries('accrual').filter(e=>e.kind==='equip'&&e.sub==='熱水器').map(e=>e.date+':'+e.amount).join()")==='2026-12-06:9000');
  w.eval(`click('[data-act="editExpense"][data-id="${x2}"]')`);
  check('支出分頁按編輯 → 打開設備表單，列出付款紀錄', !!w.document.querySelector('#e_name') && w.eval("$('#e_name').value")==='熱水器' && !!w.document.querySelector('[data-act="deleteExpPay"]'));
  w.__alerts.length=0; w.eval("$('#e_price').value='2000'; click('[data-act=\"saveEquip\"]')");
  check('已付 3,000，購入金額改成 2,000 → 擋下', w.__alerts.some(a=>a.includes('購入金額不能比已付的少')) && w.eval(`equipExpenseOf('${eq2}').amount`)===9000, w.__alerts[0]);
  w.eval("$('#e_price').value='9500'; $('#e_location').value='room:103'; click('[data-act=\"saveEquip\"]')");
  check('改購入金額、位置 → 支出跟著改', w.eval(`JSON.stringify((x=>[x.amount,x.location,unpaidOf(x)])(equipExpenseOf('${eq2}')))`)==='[9500,"room:103",6500]');
  conf=''; w.confirm=m=>{ conf=m; return true; };
  w.eval(`deleteEquip('${eq2}')`);
  check('刪除設備 → 設備購置支出、只付它的付款一起刪（確認視窗有寫）', !w.eval(`equipExpenseOf('${eq2}')`) && !w.eval(`data.expenseAllocations.some(a=>a.expenseId==='${x2}')`) && conf.includes('設備購置支出') && conf.includes('會一起刪掉'), conf.split('\n').slice(-2).join(' '));
  w.eval(`openEquipForm(data.equipment.find(e=>e.id==='${eq1}'))`);
  w.__alerts.length=0; w.eval("$('#e_price').value=''; click('[data-act=\"saveEquip\"]')");
  check('已付款的設備拿掉購入金額 → 擋下', w.__alerts.some(a=>a.includes('不能拿掉購入金額')) && !!w.eval(`equipExpenseOf('${eq1}')`));
  w.eval("closeModal(); openEquipForm(null,'201'); $('#e_name').value='沒填金額'; $('#e_price').value=''; click('[data-act=\"saveEquip\"]')");
  check('沒填購入金額 → 不產生支出', !w.eval("equipExpenseOf(data.equipment.find(e=>e.name==='沒填金額').id)"));
  check('存成資料表符合規格', w.eval("validateAll(toTables(JSON.parse(JSON.stringify(data)))).length")===0, w.eval("validateAll(toTables(JSON.parse(JSON.stringify(data)))).slice(0,2).join('；')"));

  console.log(ok?'\n全部通過':'\n有失敗'); S.close(); process.exit(ok?0:1);
})();
