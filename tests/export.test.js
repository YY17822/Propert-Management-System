// 備份與匯出：設定頁的「匯出備份（JSON）」「匯出 Excel」
//   node tests/export.test.js   （需要 jsdom；讀回 Excel 檢查內容要 exceljs：npm install exceljs@4.4.0）
const {JSDOM}=require('jsdom'); const ExcelJS=require('exceljs'); const serve=require('./serve'), path=require('path');
let ok=true; const check=(name,cond,extra='')=>{ console.log((cond?'  ✔ ':'  ✘ ')+name, extra); if(!cond) ok=false; };
(async()=>{
  const S=await serve(path.resolve(__dirname,'..')); const downloads=[], alerts=[];
  const dom=await JSDOM.fromURL(S.url('index.html'),{runScripts:'dangerously',resources:'usable',beforeParse(w){
    let c=1790000000000; const RD=w.Date, FIX=new RD(2026,11,6,12,0,0).getTime();
    w.Date=class extends RD{ constructor(...a){ if(a.length) super(...a); else super(FIX); } static now(){ return ++c; } };
    w.confirm=()=>true; w.alert=m=>alerts.push(m); w.indexedDB={open(){return {}}}; w.HTMLElement.prototype.getBoundingClientRect=()=>({top:0});
    w.URL.createObjectURL=b=>{ downloads.push(b); return 'blob:x'; }; w.URL.revokeObjectURL=()=>{}; }});
  await new Promise(r=>dom.window.addEventListener('load',r)); await dom.window.appReady; const w=dom.window;
  w.eval("var click=s=>document.querySelector(s).dispatchEvent(new MouseEvent('click',{bubbles:true}));");
  w.eval("loadSample(); currentPage='settings'; settingsView='system'; render()");   // 4d-2 起備份與匯出在「全系統設定」
  const readBlob=(b,how)=>new Promise(r=>{ const fr=new w.FileReader(); fr.onload=()=>r(fr.result); fr[how](b); });
  const txt=s=>{ const e=w.document.querySelector(s); return e?e.textContent.replace(/\s+/g,' '):''; };
  check('設定頁有「備份與匯出」兩個按鈕', !!w.document.querySelector('[data-act="exportJson"]') && !!w.document.querySelector('[data-act="exportExcel"]') && txt('#view').includes('備份與匯出'));

  console.log('\n【JSON】');
  w.eval("click('[data-act=\"exportJson\"]')");
  const jb=JSON.parse(await readBlob(downloads[0],'readAsText'));
  check('下載一個 JSON：附版本號、匯出時間、每一張資料表', jb.version===w.eval('APP_VERSION') && !!jb.exportedAt && jb.tables.payments.length===w.eval('data.payments.length') && jb.tables.meter_readings.length>0, Object.keys(jb.tables).length+' 張表');
  check('下載後提示怎麼保存', alerts.some(a=>a.includes('雲端硬碟')));

  console.log('\n【Excel】');
  w.eval("click('[data-act=\"exportExcel\"]')");
  for(let i=0;i<100 && downloads.length<2;i++) await new Promise(r=>setTimeout(r,100));
  check('下載一個 .xlsx', downloads.length===2 && downloads[1].type.includes('spreadsheetml'), alerts.filter(a=>a.includes('失敗')).join());
  const xbuf=Buffer.from(await readBlob(downloads[1],'readAsArrayBuffer'));
  if(process.env.SAVE_XLSX) require('fs').writeFileSync(process.env.SAVE_XLSX, xbuf);   // 想看產生的檔案：SAVE_XLSX=檔名 node tests/export.test.js
  const wb=new ExcelJS.Workbook(); await wb.xlsx.load(xbuf);
  const names=wb.worksheets.map(s=>s.name);
  check('工作表：說明、帳款總覽、應收明細、每月收支（權責／現金），再加每一張原始資料表', ['說明','帳款總覽','應收明細','每月收支（權責）','每月收支（現金）','房客','租約','收款','抄表','支出','設定'].every(n=>names.includes(n)), names.join('、'));
  const rowsOf=n=>{ const out=[]; wb.getWorksheet(n).eachRow(r=>out.push(r.values.slice(1))); return out; };
  const ov=rowsOf('帳款總覽'), wang=ov.find(r=>r[1]==='王小明');
  check('帳款總覽：王小明尚欠 8,175（和程式一樣）', wang && wang[5]===w.eval("accountOf(data.tenants.find(t=>t.id==='s1')).balance"), JSON.stringify(wang));
  const det=rowsOf('應收明細').filter(r=>r[0]==='王小明');
  check('應收明細：王小明每一筆應收都在', det.length===w.eval("accountOf(data.tenants.find(t=>t.id==='s1')).items.length"), det.length+' 筆');
  const pay=rowsOf('收款');
  check('收款表：標題有中文、筆數和程式一樣', String(pay[0][0]).startsWith('編號') && pay.length-1===w.eval('data.payments.length'));
  const mon=rowsOf('每月收支（權責）');
  check('每月收支：算到今天為止、淨額＝收入－支出', mon.length>1 && mon.slice(1).every(r=>r[0]<='2026-12' && r[r.length-1]===r[4]-r[r.length-2]), mon.length-1+' 個月');
  check('金額欄是數字（千分位格式）', typeof wang[3]==='number' && wb.getWorksheet('帳款總覽').getColumn(4).numFmt==='#,##0');

  console.log('\n【從備份還原】');
  // 5c 起備份還有刪掉的資料（deleted_at）、異動紀錄：跟 data 比的時候只看還在的資料
  const aliveOf=tb=>Object.fromEntries(Object.entries(tb).filter(([t])=>t!=='audit_log').map(([t,rows])=>[t,rows.filter(r=>!r.deleted_at)]));
  const jsonText=await readBlob(downloads[0],'readAsText'), backupTables=JSON.stringify(aliveOf(JSON.parse(jsonText).tables));
  const restoreFrom=async(text,name='備份.json')=>{ w.eval('window.__f=null'); w.__f=new w.File([text],name,{type:'application/json'}); await w.eval('readRestoreFile(__f)'); };
  // 先把資料改亂：刪掉王小明的收款、新增一位房客、改設定
  w.eval("data.payments=data.payments.filter(p=>p.tenantId!=='s1'); data.tenants.push({id:'ZZ',name:'多出來的人'}); receivingAccount().bankName='改過'; save(); currentPage='settings'; render()");
  await w.eval('flushSave()');
  check('設定頁有「從備份還原」', !!w.document.querySelector('[data-act="restoreBackup"]'));
  alerts.length=0; await restoreFrom('這不是 JSON');
  check('不是 JSON → 擋下', alerts.some(a=>a.includes('不是正確的備份檔')), alerts[0]);
  alerts.length=0; await restoreFrom(JSON.stringify({app:'園後街套房管理',tables:{payments:[{id:'x',tenantId:'s1',date:'2026-01-01',amount:'abc'}]}}));
  check('內容不合理（金額不是數字）→ 擋下，說明哪一筆', alerts.some(a=>a.includes('收款') && a.includes('不是數字')), alerts[0]);
  const badCopy=fn=>{ const b=JSON.parse(jsonText); fn(b.tables); return JSON.stringify(b); };
  alerts.length=0; await restoreFrom(badCopy(t=>{ t.payments[0].pay_date='2026/12/01'; }));
  check('日期寫成 2026/12/01 → 擋下，說明哪一筆、要什麼格式', alerts.some(a=>a.includes('收款') && a.includes('收款日格式不對：「2026/12/01」，要像 2026-12-01')), alerts[0]);
  alerts.length=0; await restoreFrom(badCopy(t=>{ t.leases[0].end_date='2027-02-30'; }));
  check('不存在的日子（2027-02-30）→ 擋下', alerts.some(a=>a.includes('到期日格式不對：「2027-02-30」')), alerts[0]);
  alerts.length=0; await restoreFrom(badCopy(t=>{ t.lease_rate_changes[0].effective_from='2027/1/1'; }));
  check('合約裡調價的日期也檢查', alerts.some(a=>a.includes('調價生效日格式不對')), alerts[0]);
  check('擋下時資料沒有被改', !w.document.querySelector('#modalBox [data-act="doRestore"]') || w.document.querySelector('#modal').classList.contains('hidden'));
  alerts.length=0; await restoreFrom(jsonText,'套房管理備份_測試.json');
  const box=txt('#modalBox');
  check('確認視窗：檔名、備份時間、版本，每張表「備份／目前」的筆數', box.includes('套房管理備份_測試.json') && box.includes('程式版本：v') && /收款\s*\d+\s*\d+\s*多 \d+ 筆/.test(box) && /房客\s*\d+\s*\d+\s*少 1 筆/.test(box), box.match(/收款[^房]*/)?.[0]);
  check('有「匯出目前的備份」按鈕', !!w.document.querySelector('#modalBox [data-act="exportJson"]'));
  let lastConfirm=''; w.confirm=m=>{ lastConfirm=m; return true; };
  w.eval("click('[data-act=\"doRestore\"]')"); for(let i=0;i<50 && !alerts.some(a=>a.includes('已從')); i++) await new Promise(r=>setTimeout(r,50));
  check('最後再確認一次，還原完成', lastConfirm.includes('最後確認') && alerts.some(a=>a.includes('已從「套房管理備份_測試.json」還原')));
  check('還原後資料和備份一模一樣（收款回來了、多出來的人不見了、設定還原）', JSON.stringify(w.eval('toTables(data)'))===backupTables && !w.eval("data.tenants.some(t=>t.id==='ZZ')") && w.eval('receivingAccount().bankName')!=='改過');
  await w.eval('flushSave()');
  const store={}; for(let i=0;i<w.localStorage.length;i++){ const k=w.localStorage.key(i); store[k]=w.localStorage.getItem(k); }
  const dom2=await JSDOM.fromURL(S.url('index.html'),{runScripts:'dangerously',resources:'usable',beforeParse(w2){ w2.alert=()=>{}; w2.indexedDB={open(){return {}}}; for(const [k,v] of Object.entries(store)) w2.localStorage.setItem(k,v); }});
  await new Promise(r=>dom2.window.addEventListener('load',r)); await dom2.window.appReady;
  check('重新開啟程式，讀到的也是還原後的資料', JSON.stringify(dom2.window.eval('toTables(data)'))===backupTables);

  // ---------- 資料壞掉（唯讀）時還原 ----------
  const bootWith=async st=>{ const al=[]; const d=await JSDOM.fromURL(S.url('index.html'),{runScripts:'dangerously',resources:'usable',beforeParse(x){
      let c=1790000000000; const RD=x.Date, FIX=new RD(2026,11,6,12,0,0).getTime();
      x.Date=class extends RD{ constructor(...a){ if(a.length) super(...a); else super(FIX); } static now(){ return ++c; } };
      x.confirm=()=>true; x.alert=m=>al.push(m); x.indexedDB={open(){return {}}}; x.HTMLElement.prototype.getBoundingClientRect=()=>({top:0});
      for(const [k,v] of Object.entries(st)) x.localStorage.setItem(k,v); }});
    await new Promise(r=>d.window.addEventListener('load',r)); await d.window.appReady; const x=d.window; x.__al=al;
    x.eval("var click=s=>document.querySelector(s).dispatchEvent(new MouseEvent('click',{bubbles:true}));"); return x; };
  const storeOf=x=>{ const o={}; for(let i=0;i<x.localStorage.length;i++){ const k=x.localStorage.key(i); o[k]=x.localStorage.getItem(k); } return o; };
  const restoreIn=async(x,text,name='備份.json')=>{ x.__f=new x.File([text],name,{type:'application/json'}); await x.eval('readRestoreFile(__f)');
    x.eval("click('[data-act=\"doRestore\"]')"); for(let i=0;i<60 && !x.__al.some(a=>a.includes('還原')||a.includes('讀不進來')); i++) await new Promise(r=>setTimeout(r,50)); };
  const tx=(x,sel)=>{ const e=x.document.querySelector(sel); return e?e.textContent.replace(/\s+/g,' '):''; };

  console.log('\n【舊格式（改資料結構前）的備份】');
  // 舊格式的備份：拿租約測試存下的情境資料（改資料結構前的記憶體格式），用舊格式的方式轉成資料表
  const legacyData=require('fs').readFileSync(require('path').join(__dirname,'baseline','datasets','lease_000.json'),'utf8');
  w.__legacy=legacyData; const v1Tables=JSON.parse(w.eval('JSON.stringify(toTablesV1(JSON.parse(__legacy)))'));
  const legacyExp=['maintenance','opex','bills'].reduce((n,t)=>n+v1Tables[t].length,0);   // 比的時候不算設備購置（4b 起設備的購入金額另外產生支出）
  alerts.length=0; w.eval("data.tenants.push({id:'YY',name:'多的'}); save()"); await w.eval('flushSave()');
  w.confirm=()=>true; await restoreFrom(JSON.stringify({app:'園後街套房管理',version:88,tables:v1Tables}),'舊版備份.json');
  w.eval("click('[data-act=\"doRestore\"]')"); for(let i=0;i<50 && !alerts.some(a=>a.includes('已從')); i++) await new Promise(r=>setTimeout(r,50));
  check('舊格式的備份也能還原：維護整修、管銷、帳單合成支出，房客、收款筆數一樣', alerts.some(a=>a.includes('已從「舊版備份.json」還原')) && w.eval("data.expenses.filter(x=>x.category!=='equipment').length")===legacyExp && w.eval('data.tenants.length')===v1Tables.tenants.length && w.eval('data.payments.length')===v1Tables.payments.length && w.eval('StoreState.mode')==='normal', alerts.slice(-1)[0]+` 支出 ${w.eval('data.expenses.length')}/${legacyExp}`);
  await restoreFrom(jsonText,'套房管理備份_測試.json'); w.eval("click('[data-act=\"doRestore\"]')"); for(let i=0;i<50 && !alerts.some(a=>a.includes('已從「套房管理備份_測試')); i++) await new Promise(r=>setTimeout(r,50));

  console.log('\n【唯讀時從備份還原】');
  let r1=await bootWith({...store, 'suite:payments':'{壞掉了'});
  check('收款壞掉 → 唯讀', r1.eval('StoreState.mode')==='readonly');
  check('讀取失敗的說明有「從備份還原」', tx(r1,'#modalBox').includes('如果有之前正常的備份檔') && !!r1.document.querySelector('#modalBox [data-act="restoreBackup"]'));
  r1.eval("closeModal(); currentPage='settings'; settingsView='system'; render()");
  check('唯讀時「從備份還原」按鈕可以按', !r1.document.querySelector('#view [data-act="restoreBackup"]').disabled);
  r1.__f=new r1.File([jsonText],'好的備份.json',{type:'application/json'}); await r1.eval('readRestoreFile(__f)');
  check('確認視窗：說明會連讀不進來的表一起覆蓋，收款標「讀不進來」', tx(r1,'#modalBox').includes('還原會連這幾張一起用備份的內容覆蓋') && /收款\s*\d+\s*讀不進來/.test(tx(r1,'#modalBox')));
  r1.eval("click('[data-act=\"doRestore\"]')"); for(let i=0;i<60 && !r1.__al.some(a=>a.includes('已從')); i++) await new Promise(r=>setTimeout(r,50));
  check('還原後解除唯讀，資料和備份一樣', r1.eval('StoreState.mode')==='normal' && JSON.stringify(r1.eval('toTables(data)'))===backupTables, r1.__al.slice(-1)[0]);
  const r1b=await bootWith(storeOf(r1));
  check('重新開啟：正常（不是唯讀），資料和備份一樣', r1b.eval('StoreState.mode')==='normal' && JSON.stringify(r1b.eval('toTables(data)'))===backupTables);

  const badPays=JSON.parse(store['suite:payments']); badPays[0].pay_date='2026/12/01';
  const r0=await bootWith({...store, 'suite:payments':JSON.stringify(badPays)});
  check('開啟時讀到格式不對的日期 → 唯讀，說明哪一筆', r0.eval('StoreState.mode')==='readonly' && tx(r0,'#modalBox').includes('收款日格式不對：「2026/12/01」'), tx(r0,'#modalBox').match(/收款：[^<]{0,60}/)?.[0]);

  console.log('\n【拿唯讀時下載的（不完整的）備份還原】');
  const r2=await bootWith({...store, 'suite:leases':'xx'});
  check('租約壞掉 → 唯讀', r2.eval('StoreState.mode')==='readonly');
  const partial=JSON.stringify(r2.eval('buildBackup()'));
  check('這時下載的備份沒有租約表，註明租約讀不進來', !('leases' in JSON.parse(partial).tables) && JSON.parse(partial).broken.some(b=>b.table==='leases'));
  const r3=await bootWith(store);
  r3.__f=new r3.File([partial],'不完整.json',{type:'application/json'}); await r3.eval('readRestoreFile(__f)');
  check('確認視窗：清楚寫出缺了租約、還原後房租押金不會計算、建議用完整的備份', tx(r3,'#modalBox').includes('這份備份不完整，缺了：租約') && tx(r3,'#modalBox').includes('房租、押金都不會計算') && tx(r3,'#modalBox').includes('建議改用更早、完整的備份'));
  r3.eval("click('[data-act=\"doRestore\"]')"); for(let i=0;i<60 && !r3.__al.some(a=>a.includes('已從')); i++) await new Promise(r=>setTimeout(r,50));
  check('還原後租約是空的（沒有自動建出空殼租約）', r3.eval('data.leases.length')===0, r3.eval('data.leases.length')+' 份');
  const r3b=await bootWith(storeOf(r3));
  check('重新開啟：不會因為空殼租約又變唯讀', r3b.eval('StoreState.mode')==='normal' && r3b.eval('data.leases.length')===0);
  const r4=await bootWith(storeOf(r3b));
  await restoreIn(r4, jsonText, '完整的備份.json');
  check('之後再用完整的備份還原 → 全部回來', JSON.stringify(r4.eval('toTables(data)'))===backupTables && r4.eval('StoreState.mode')==='normal');
  console.log('\n【收款帳戶（第 2 階段：收款帳號、期初改記在銀行帳戶）】');
  const r5=await bootWith(store);
  r5.eval("currentPage='settings'; settingsView='prop'; render(); const el=document.querySelector('[data-acct=\"accountNo\"]'); el.value='999-888-777'; el.dispatchEvent(new Event('change',{bubbles:true}))");
  check('設定頁改帳號 → 存進收款帳戶，不在設定裡', r5.eval('receivingAccount().accountNo')==='999-888-777' && !('bankAccount' in r5.eval('data.settings')));
  r5.eval("openMessage('s2','overdue')");
  check('催繳訊息的 {收款帳號} 用新的帳號', tx(r5,'#modalBox').includes('999-888-777'), tx(r5,'#modalBox').match(/匯款至：[^ ]* [^ ]*/)?.[0]);
  r5.eval("closeModal(); currentPage='recon'; render(); const b=document.querySelector('[data-bank=\"openingBalance\"]'); b.value='12345'; b.dispatchEvent(new Event('change',{bubbles:true}))");
  check('對帳頁改期初餘額 → 存進收款帳戶', r5.eval('receivingAccount().openingBalance')===12345 && r5.eval('bankOf().openingBalance')===12345);
  await r5.eval('flushSave()'); const ba5=JSON.parse(storeOf(r5)['suite:bank_accounts'])[0];
  check('存檔後銀行帳戶表有帳號和期初', ba5.account_no==='999-888-777' && ba5.opening_balance===12345, JSON.stringify(ba5));
  const r6=await bootWith(storeOf(r5));
  check('重新開啟還在', r6.eval('receivingAccount().accountNo')==='999-888-777' && r6.eval('bankOf().openingBalance')===12345);

  console.log('\n【依物件匯出 Excel（第 5 階段 5d）】');
  const x=await bootWith({}); x.eval("loadSample(); addSampleProperty(); save()");
  const names5=[]; x.HTMLAnchorElement.prototype.click=function(){ names5.push(this.download); }; x.URL.createObjectURL=()=>'blob:x'; x.URL.revokeObjectURL=()=>{};
  await x.eval("loadExcelJS()");
  const wbOf=async pids=>{ const b=new ExcelJS.Workbook(); await b.xlsx.load(Buffer.from(await x.eval(`buildExportWorkbook(${JSON.stringify(pids)}).xlsx.writeBuffer()`))); return b; };
  const rowsIn=(b,n)=>{ const out=[]; const ws=b.getWorksheet(n); if(!ws) return null; ws.eachRow(r=>out.push(r.values.slice(1))); return out; };
  const P1=x.eval("data.properties[0].id"), p1T=x.eval(`data.tenants.filter(t=>propOf().tenant(t)==='${P1}').map(t=>t.name)`), p2T=['李大同','吳小美','黃志明'];
  x.eval("currentPage='settings'; settingsView='system'; render(); click('[data-act=\"exportExcel\"]')");
  check('兩棟：按匯出 Excel 先選目前這棟或全部物件', !!x.document.querySelector('#modalBox [data-act="exportExcelScope"][data-v="current"]') && !!x.document.querySelector('#modalBox [data-act="exportExcelScope"][data-v="all"]'));
  x.eval("closeModal()");
  let b1=await wbOf([P1]);
  const ov1=rowsIn(b1,'帳款總覽');
  check('只匯出園後街：帳款總覽只有園後街的房客、沒有「物件」欄', ov1[0][0]==='房號' && ov1.slice(1).every(r=>p1T.includes(r[1])) && ov1.length-1===p1T.length);
  check('應收明細沒有中正路的房客', rowsIn(b1,'應收明細').slice(1).every(r=>!p2T.includes(r[0])));
  check('說明寫匯出了哪一棟；每月收支只有兩張（不分棟）', rowsIn(b1,'說明').some(r=>r[0]==='物件'&&r[1]==='園後街') && b1.worksheets.filter(s=>/每月收支|^權責|^現金/.test(s.name)).length===2);
  check('原始資料：房客、租約、收款、電表、設備只有園後街的', rowsIn(b1,'房客').length-1===p1T.length && rowsIn(b1,'物件').length===2
    && !rowsIn(b1,'租約').slice(1).some(r=>r.includes('L_c1')) && !rowsIn(b1,'收款').slice(1).some(r=>r.includes('cp1')) && !rowsIn(b1,'設備').slice(1).some(r=>r.includes('中正路熱水器')));
  check('跟著合約、電表的子表也篩選：抄表沒有中正路的', !rowsIn(b1,'抄表').slice(1).some(r=>String(r[0]).includes('b101')||String(r[0]).includes('rm2_')) && rowsIn(b1,'抄表').length-1===x.eval(`dataTables().meter_readings.filter(m=>dataTables().meters.find(t=>t.id===m.meter_id).property_id==='${P1}').length`));
  check('銀行帳戶是共用的：兩個帳戶都在', rowsIn(b1,'銀行帳戶').length-1===2);
  let bAll=await wbOf([P1,'P2']);
  const ovA=rowsIn(bAll,'帳款總覽');
  check('全部物件：帳款總覽第一欄「物件」、兩棟的房客都有', ovA[0][0]==='物件' && ovA.some(r=>r[0]==='中正路'&&r[2]==='李大同') && ovA.some(r=>r[0]==='園後街'&&r[2]==='王小明'));
  check('金額欄的千分位跟著往後移一欄', bAll.getWorksheet('帳款總覽').getColumn(5).numFmt==='#,##0' && bAll.getWorksheet('應收明細').getColumn(7).numFmt==='#,##0');
  const mT=rowsIn(bAll,'每月收支（權責）'), mA=rowsIn(bAll,'權責－園後街'), mB=rowsIn(bAll,'權責－中正路');
  const netOf=rs=>rs.slice(1).reduce((a,r)=>a+r[r.length-1],0);
  check('每月收支：合計一張＋每棟各一張（權責、現金）；合計＝兩棟相加', !!mA && !!mB && !!rowsIn(bAll,'現金－園後街') && !!rowsIn(bAll,'現金－中正路') && Math.abs(netOf(mT)-netOf(mA)-netOf(mB))<=mT.length*2, [netOf(mT),netOf(mA),netOf(mB)].join());
  check('全部物件的原始資料：兩棟的房客都在', rowsIn(bAll,'房客').length-1===x.eval("data.tenants.length"));
  x.eval("setCurrentProperty('P2')");
  const b2=await wbOf(['P2']);
  check('只匯出中正路：帳款總覽只有中正路的 3 位；每月收支跟程式算的一樣', rowsIn(b2,'帳款總覽').length-1===3 && JSON.stringify(rowsIn(b2,'每月收支（權責）').slice(1))===JSON.stringify(x.eval("monthRows('accrual',['P2'])")));
  x.eval("click('[data-act=\"exportExcel\"]')"); x.eval("click('#modalBox [data-act=\"exportExcelScope\"][data-v=\"current\"]')");
  for(let i=0;i<60 && names5.length<1;i++) await new Promise(r=>setTimeout(r,100));
  x.eval("click('[data-act=\"exportExcel\"]')"); x.eval("click('#modalBox [data-act=\"exportExcelScope\"][data-v=\"all\"]')");
  for(let i=0;i<60 && names5.length<2;i++) await new Promise(r=>setTimeout(r,100));
  check('檔名：目前這棟加物件名稱、全部加「全部物件」', /^套房管理_匯出_中正路_\d{8}_\d{4}\.xlsx$/.test(names5[0]||'') && /^套房管理_匯出_全部物件_/.test(names5[1]||''), names5.join(' / '));
  const x1=await bootWith({}); x1.eval("loadSample()"); const n1=[]; x1.HTMLAnchorElement.prototype.click=function(){ n1.push(this.download); }; x1.URL.createObjectURL=()=>'blob:x'; x1.URL.revokeObjectURL=()=>{};
  x1.eval("exportExcel()"); for(let i=0;i<60 && n1.length<1;i++) await new Promise(r=>setTimeout(r,100));
  check('只有一棟：不用選、檔名跟以前一樣、說明沒有「物件」那一列', /^套房管理_匯出_\d{8}_\d{4}\.xlsx$/.test(n1[0]||'') && x1.document.querySelector('#modal').classList.contains('hidden')
    && (await (async()=>{ await x1.eval("loadExcelJS()"); const b=new ExcelJS.Workbook(); await b.xlsx.load(Buffer.from(await x1.eval("buildExportWorkbook().xlsx.writeBuffer()"))); return !rowsIn(b,'說明').some(r=>r[0]==='物件') && rowsIn(b,'帳款總覽')[0][0]==='房號'; })()), n1.join());
  console.log(ok?'\n全部通過':'\n有失敗'); S.close(); process.exit(ok?0:1);
})();
