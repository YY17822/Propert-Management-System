// 多棟物件（第 4 階段 4d）：node tests/property.test.js [上一版的資料夾]
//   1. 只有一棟：每筆資料都屬於那一棟；設定分成這棟（data.propertySettings）、全系統（data.settings）；存成資料表 property_id 都是那一棟
//   2. 上一版（4c）存在瀏覽器的資料 → 新版打開：不會變唯讀；畫面偏好搬到全系統設定、其他設定在這棟；帳款、報表、餘額都一樣；存了再開一樣
//   3. 加第二棟：各頁只看目前這棟（房客、Room、帳款、支出、設備、報表、提醒數）；切過去才看得到
//   4. 第二棟的設定、收款帳戶各自一份：催繳訊息用自己那棟的範本和帳號；類別清單各自改；收款沒指定帳戶 → 那棟的收款帳戶
//   5. 新增的房客、支出、設備、樣板、支出付款記上目前這棟；公共用電、公共用水各棟各一顆
//   6. 存成資料表：每一列的 property_id 是自己那棟；設定每棟一筆；符合規格；讀回來一樣、再存一次一樣；重新開啟各棟資料還在
//   7. 畫面（4d-2）：上方切換物件（記在這台裝置）、設定分這棟／全系統、房間（改房號、停用、新增、排序、刪除、標準月租帶入簽約）、
//      新增／刪除物件、銀行帳戶（新增、改、停用、刪除）、換收款帳戶
//   8. 第二棟範例資料（addSampleProperty：中正路）：兩棟各頁不混、設定和帳戶各自、加了第二棟第一棟的數字不變；
//      報表多選物件（合計＝各棟相加、各物件收支、各位置分棟、切換物件回到單棟）；Excel 每月收支是全部合計；重新開啟一樣
//   9. 設定：維護整修類別（新增、重複擋下、排序、刪除時說明在用的筆數、舊紀錄保留、每棟各自、存檔、重新開啟）
//  10. 支出大類別（全系統）：改名稱、排序、停用、新增（比照維護整修／管銷）、新增類別的子類別（每棟各自）、表單、支出分頁、報表、Excel、存檔、重新開啟
const {JSDOM}=require('jsdom'); const serve=require('./serve'), path=require('path'), fs=require('fs');
let ok=true; const check=(name,cond,extra='')=>{ console.log((cond?'  ✔ ':'  ✘ ')+name, extra); if(!cond) ok=false; };
const PREV=process.argv[2];
(async()=>{
  const S=await serve(path.resolve(__dirname,'..'));
  const boot=async(srv=S, store)=>{ const alerts=[]; const dom=await JSDOM.fromURL(srv.url('index.html'),{runScripts:'dangerously',resources:'usable',beforeParse(w){
    let c=1790000000000; const RD=w.Date, FIX=new RD(2026,11,10,12,0,0).getTime();   // 今天固定 2026-12-10
    w.Date=class extends RD{ constructor(...a){ if(a.length) super(...a); else super(FIX); } static now(){ return ++c; } };
    w.confirm=()=>true; w.alert=m=>alerts.push(m); w.indexedDB={open(){return {}}}; w.HTMLElement.prototype.getBoundingClientRect=()=>({top:0});
    for(const [k,v] of Object.entries(store||{})) w.localStorage.setItem(k,v); }});
    await new Promise(r=>dom.window.addEventListener('load',r)); if(dom.window.appReady) await dom.window.appReady; const w=dom.window;
    w.eval("var click=s=>document.querySelector(s).dispatchEvent(new MouseEvent('click',{bubbles:true})); var chg=(s,v)=>{ const e=document.querySelector(s); e.value=v; e.dispatchEvent(new Event('change',{bubbles:true})); };");
    w.__alerts=alerts; return w; };
  const txt=(w,s)=>{ const e=w.document.querySelector(s); return e?e.textContent.replace(/\s+/g,' ').trim():''; };
  const dump=w=>{ const o={}; for(let i=0;i<w.localStorage.length;i++){ const k=w.localStorage.key(i); o[k]=w.localStorage.getItem(k); } return o; };
  const html=(w,page)=>w.eval(`currentPage='${page}'; render(); document.querySelector('#view').textContent.replace(/\\s+/g,' ')`);
  // 每位房客的應收、已收、欠款；各種報表；銀行帳上餘額（比對用）
  const nums=w=>w.eval(`withCalcCache(()=>JSON.stringify({
    acc: data.tenants.map(t=>{ const a=accountOf(t); return [t.id, a.items.reduce((x,i)=>x+i.amount,0), a.paid]; }),
    rpt: ['accrual','due','cash'].map(b=>reportEntries(b).map(e=>[e.date,e.kind,e.amount,e.room,e.sub].join('|')).sort()),
    bank: (data.bankAccounts||[]).map(a=>[a.id, bookBalance('2026-12-10', a.id)]) }))`);

  console.log('\n【1】只有一棟');
  let w=await boot(); w.eval("loadSample()");
  const P=w.eval("data.properties[0].id");
  check('房客、支出、樣板、支出付款、設備都記上第一棟', w.eval(`['tenants','expenses','expenseTemplates','expensePayments','equipment'].every(k=>data[k].length && data[k].every(x=>x.propertyId==='${P}'))`));
  check('設定：類別清單在這棟的設定，全系統設定只有畫面偏好', w.eval(`propSettings().billTypes.includes('網路費') && Object.keys(data.settings).every(k=>SYSTEM_SETTING_KEYS.includes(k))`), w.eval("JSON.stringify(data.settings)"));
  check('settingsOf()＝預設值＋這棟的設定', w.eval("settingsOf().billTypes.join()")===w.eval("propSettings().billTypes.join()") && w.eval("settingsOf().remindDaysBefore")===3);
  w.eval("data.settings.noteCompact=true; save()");
  const tb1=JSON.parse(w.eval("JSON.stringify(toTables(JSON.parse(JSON.stringify(data))))"));
  const propTables=Object.keys(tb1).filter(t=>w.eval(`!!(SCHEMA['${t}']||{}).prop`));
  check('存成資料表：有 property_id 的表每一列都是第一棟', propTables.every(t=>tb1[t].every(r=>r.property_id===P)), propTables.join());
  check('設定一筆（S-第一棟）；畫面偏好在全系統設定表 app_settings（5e 起）、不在設定那一筆', tb1.settings.length===1 && tb1.settings[0].id==='S-'+P
    && !JSON.stringify(tb1.settings[0]).includes('noteCompact') && tb1.app_settings.length===1 && tb1.app_settings[0].note_compact===true && !tb1.legacy_docs.some(r=>r.id==='settings'));
  check('房客、支出等的 propertyId 不會跑進 legacy', !JSON.stringify(tb1).includes('"propertyId"'));

  console.log('\n【2】上一版（4c）存的資料 → 新版打開');
  if(PREV && fs.existsSync(path.join(PREV,'index.html'))){
    const S0=await serve(path.resolve(PREV));
    const o=await boot(S0); o.eval("loadSample(); data.settings.noteCompact=true; data.settings.remindDaysBefore=5; save()"); await o.eval('flushSave()');
    const oldNums=nums(o), store=dump(o);
    check('上一版：提醒天數存在設定那一筆', JSON.parse(store['suite:settings']).some(r=>r.remind_days_before===5));
    let n=await boot(S, store);
    check('新版打開：正常模式（不是唯讀）', n.eval("StoreState.mode")==='normal', n.eval("StoreState.mode"));
    check('畫面偏好搬到全系統設定；提醒天數在這棟的設定', n.eval("data.settings.noteCompact===true && propSettings().remindDaysBefore===5 && !('remindDaysBefore' in data.settings) && !('noteCompact' in propSettings())"));
    check('帳款、報表、銀行帳上餘額都一樣', nums(n)===oldNums);
    n.eval("save()"); await n.eval('flushSave()');
    const n2=await boot(S, dump(n));
    check('存了再開：正常模式、一樣', n2.eval("StoreState.mode")==='normal' && nums(n2)===oldNums && n2.eval("data.settings.noteCompact===true && propSettings().remindDaysBefore===5"));
    S0.close();
  } else console.log('  （沒給上一版的資料夾，略過）');

  console.log('\n【3】加第二棟：各頁只看目前這棟');
  w=await boot(); w.eval("loadSample()");
  w.eval(`(() => {
    data.bankAccounts.push({ id:'BA2', name:'第二棟帳戶', bankName:'第二銀行', accountNo:'222-222', holder:'二房東', active:true, openingDate:'2026-01-01', openingBalance:1000 });
    data.properties.push({ id:'prop:b', name:'第二棟', receivingAccountId:'BA2' });
    [['b101','101','suite'],['b102','102','suite'],['bpub','公共區域','common']].forEach(([id,code,kind],i)=>data.rooms.push({ id:'room:'+id, propertyId:'prop:b', code, kind, sortOrder:i+1, active:true }));
    data.tenants.push({ id:'B1', name:'第二棟房客', phone:'' });      // 沒記 propertyId：看合約的房間
    data.leases.push({ id:'L_B1', tenantId:'B1', roomId:'room:b101', startDate:'2026-10-01', endDate:'2027-01-20', rent:9000, payCycle:'month', deposit:18000, elecRate:6, waterRate:20, utilMode:'monthly', rentAdjust:{} });
    data.stays.push({ id:'st_B1', tenantId:'B1', leaseId:'L_B1', roomId:'room:b101', moveIn:'2026-10-01', moveOut:'' });
    data.tenants.find(t=>t.id==='B1').roomId='room:b101';
    data.meters['room:b101']={ initial:100, initialDate:'2026-10-01', readings:[{ id:'b1', date:'2026-11-01', value:200 }] };
    data.expenses.push({ id:'xb', category:'maint', date:'2026-11-10', location:'room:b101', type:'維修', item:'第二棟水龍頭', amount:800, vendor:'', note:'' });
    data.equipment.push({ id:'eb', location:'room:b101', name:'第二棟冷氣', status:'inUse', price:'', purchaseDate:'' });
    data.payments.push({ id:'pB1', tenantId:'B1', date:'2026-10-01', amount:9000, method:'轉帳', note:'' });   // 沒指定帳戶
    migrateProperty(data); save();
  })()`);
  check('沒記物件的房客、支出、設備 → 看房間補上第二棟', w.eval("data.tenants.find(t=>t.id==='B1').propertyId==='prop:b' && data.expenses.find(x=>x.id==='xb').propertyId==='prop:b' && data.equipment.find(e=>e.id==='eb').propertyId==='prop:b'"));
  check('目前物件預設第一棟', w.eval("curPid()")===P);
  const p1={ tenant:html(w,'tenant'), room:html(w,'room'), account:html(w,'account'), expense:html(w,'expense'), equip:html(w,'equip'), unread:w.eval("unreadCount()") };
  check('第一棟：Tenant、Room、帳款、支出、設備都沒有第二棟的資料', !p1.tenant.includes('第二棟房客') && !p1.account.includes('第二棟房客') && !p1.expense.includes('第二棟水龍頭') && !p1.equip.includes('第二棟冷氣') && p1.tenant.includes('王小明'));
  check('第一棟：報表沒有第二棟的房租、維修', !w.eval("reportEntries('accrual').some(e=>e.sub==='第二棟房客'||e.room==='room:b101')"));
  w.eval("currentPropertyId='prop:b'");
  const p2={ tenant:html(w,'tenant'), room:html(w,'room'), account:html(w,'account'), expense:html(w,'expense'), equip:html(w,'equip') };
  check('切到第二棟：只看得到第二棟的房客', p2.tenant.includes('第二棟房客') && !p2.tenant.includes('王小明'));
  check('Room：只有第二棟的兩間', w.eval("roomList().join()")==='room:b101,room:b102' && !p2.room.includes('王小明'), p2.room.slice(0,80));
  check('帳款、支出、設備：只有第二棟的', p2.account.includes('第二棟房客') && !p2.account.includes('王小明') && p2.expense.includes('第二棟水龍頭') && !p2.expense.includes('冷氣濾網') && p2.equip.includes('第二棟冷氣'));
  check('報表：第二棟的房租、維修，沒有第一棟的', w.eval("(()=>{ const e=reportEntries('accrual'); return e.some(x=>x.kind==='rent'&&x.room==='room:b101') && e.some(x=>x.room==='room:b101'&&x.kind==='maint') && !e.some(x=>x.room==='room:101'); })()"));
  check('電表分頁：第二棟的 101 和第二棟自己的公共用電', w.eval("METER_KINDS.elec.list.join()")==='room:b101,room:b102,公共用電@prop:b');

  console.log('\n【4】設定、收款帳戶各棟一份');
  w.eval("propSettings('prop:b').tplOverdue='第二棟催繳 {姓名} {收款帳號}'; propSettings('prop:b').leaseRemindDays=60; save()");
  check('第二棟的設定不影響第一棟', w.eval(`settingsOf('${P}').tplOverdue`)===w.eval("DEFAULT_SETTINGS.tplOverdue") && w.eval(`settingsOf('${P}').leaseRemindDays`)===30);
  const msgB=w.eval("buildMessage(data.tenants.find(t=>t.id==='B1'),'overdue',{items:[],total:0,days:0,due:'2026-12-01'})");
  check('第二棟房客的催繳訊息：第二棟的範本、第二棟的收款帳號', msgB.includes('第二棟催繳 第二棟房客') && msgB.includes('第二銀行 222-222'), msgB);
  w.eval(`currentPropertyId='${P}'`);
  const msgA=w.eval("buildMessage(data.tenants.find(t=>t.id==='s1'),'overdue',{items:[],total:0,days:0,due:'2026-12-01'})");
  check('第一棟房客（不管目前看哪棟）：第一棟的範本和帳號', !msgA.includes('第二') && msgA.includes(w.eval("receivingAccount().accountNo")));
  check('租約到期提醒用那棟的天數（第二棟 60 天：01/20 到期已在提醒內）', !!w.eval("leaseAlert(leaseById('L_B1'))"));
  check('收款沒指定帳戶 → 那棟的收款帳戶（第二棟的錢不會算進第一棟帳戶）', w.eval("bankFlows('BA2').some(f=>f.id==='pB1') && !bankFlows(receivingAccount().id).some(f=>f.id==='pB1')"));
  check('第二棟帳戶餘額＝期初 1,000＋9,000', w.eval("bookBalance('2026-12-10','BA2')")===10000);
  w.eval("currentPropertyId='prop:b'; currentPage='settings'; render(); addBillType && ($('#newBillType').value='第二棟網路', addBillType())");
  check('在第二棟新增帳單類別，第一棟不變', w.eval("billTypesOf().includes('第二棟網路')") && !w.eval(`settingsOf('${P}').billTypes.includes('第二棟網路')`));

  console.log('\n【5】新增的資料記上目前這棟');
  w.eval("currentPropertyId='prop:b'; currentPage='tenant'; render(); openTenantForm(); $('#f_name').value='新來的'; click('[data-act=\"saveTenant\"]')");
  check('新增房客 → 第二棟', w.eval("(data.tenants.find(t=>t.name==='新來的')||{}).propertyId")==='prop:b');
  w.eval("closeModal(); openMaintForm(); $('#m_item').value='換燈泡'; $('#m_amount').value='300'; click('[data-act=\"saveMaint\"]')");
  check('新增維護整修 → 第二棟（位置選單只有第二棟的）', w.eval("(data.expenses.find(x=>x.item==='換燈泡')||{}).propertyId")==='prop:b' && w.eval("(data.expenses.find(x=>x.item==='換燈泡')||{}).location").startsWith('room:b'));
  w.eval("closeModal(); openEquipForm(); $('#e_name').value='第二棟熱水器'; $('#e_price').value='5000'; $('#e_purchaseDate').value='2026-12-01'; click('[data-act=\"saveEquip\"]')");
  check('新增設備 → 第二棟，設備購置支出也是第二棟', w.eval("(()=>{ const e=data.equipment.find(x=>x.name==='第二棟熱水器'); return e && e.propertyId==='prop:b' && equipExpenseOf(e.id).propertyId==='prop:b'; })()"));
  w.eval("closeModal(); recordExpensePayment({ id:'epB', date:'2026-12-02', amount:300, method:'現金' }, [{ expenseId: data.expenses.find(x=>x.item==='換燈泡').id, amount:300 }])");
  check('支出付款 → 沖到的支出那棟', w.eval("data.expensePayments.find(p=>p.id==='epB').propertyId")==='prop:b');
  w.eval(`currentPropertyId='${P}'; recordExpensePayment({ id:'epB2', date:'2026-12-02', amount:300, method:'現金' }, [{ expenseId: data.expenses.find(x=>x.item==='換燈泡').id, amount:0 }])`);
  check('沒沖到支出的付款 → 目前這棟', w.eval("data.expensePayments.find(p=>p.id==='epB2').propertyId")===P);
  check('第一棟的公共用電照舊叫「公共用電」', w.eval("publicMeterKey('elec')")==='公共用電' && w.eval("publicMeterKey('water','prop:b')")==='公共用水@prop:b');
  w.eval("currentPropertyId='prop:b'; meterOf('elec', publicMeterKey('elec')).initial=50; meterOf('elec', publicMeterKey('elec')).initialDate='2026-10-01'; save()");

  console.log('\n【6】存成資料表、重新開啟');
  const tb=JSON.parse(w.eval("syncLedger(); JSON.stringify(toTables(JSON.parse(JSON.stringify(data))))"));   // 應收在存檔時同步（dataTables）
  const pidOf=(t,id)=>(tb[t].find(r=>r.id===id)||{}).property_id;
  check('第二棟的房客、租約、入住、應收、收款、支出、設備、電表 → property_id 是第二棟',
    pidOf('tenants','B1')==='prop:b' && pidOf('leases','L_B1')==='prop:b' && pidOf('stays','st_B1')==='prop:b' && pidOf('payments','pB1')==='prop:b'
    && tb.charges.filter(c=>c.tenant_id==='B1').every(c=>c.property_id==='prop:b') && tb.charges.some(c=>c.tenant_id==='B1')
    && pidOf('expenses','xb')==='prop:b' && pidOf('equipment','eb')==='prop:b' && pidOf('meters','elec:b101')==='prop:b' && pidOf('meters','elec:公共用電@prop:b')==='prop:b',
    JSON.stringify(['B1','L_B1','st_B1','pB1'].map((id,i)=>pidOf(['tenants','leases','stays','payments'][i],id)).concat([pidOf('expenses','xb'),pidOf('equipment','eb'),pidOf('meters','elec:b101'),pidOf('meters','elec:公共用電@prop:b')])));
  check('第一棟的照舊是第一棟', pidOf('tenants','s1')===P && pidOf('meters','elec:101')===P && pidOf('expenses', tb.expenses.find(x=>x.room_id==='room:101').id)===P && tb.charges.filter(c=>c.tenant_id==='s1').every(c=>c.property_id===P));
  check('設定每棟一筆', tb.settings.map(r=>r.id+':'+r.property_id).sort().join()===['S-'+P+':'+P,'S-prop:b:prop:b'].sort().join() && tb.settings.find(r=>r.property_id==='prop:b').lease_remind_days===60);
  check('符合規格', w.eval("validateAll(toTables(JSON.parse(JSON.stringify(data)))).length")===0, w.eval("validateAll(toTables(JSON.parse(JSON.stringify(data)))).slice(0,3).join('；')"));
  check('讀回來再存一次完全一樣', w.eval("(()=>{ const t=toTables(JSON.parse(JSON.stringify(data))); return JSON.stringify(toTables(normalizeData(fromTables(JSON.parse(JSON.stringify(t))))))===JSON.stringify(t); })()"));
  const numsB=w.eval("currentPropertyId='prop:b'; JSON.stringify([unreadCount(), reportEntries('accrual').length])");
  w.eval("currentPropertyId=null"); const all=nums(w);
  await w.eval('flushSave()');
  const r=await boot(S, dump(w));
  check('重新開啟：正常模式、帳款報表餘額一樣、第二棟的設定還在', r.eval("StoreState.mode")==='normal' && nums(r)===all
    && r.eval("settingsOf('prop:b').leaseRemindDays")===60 && r.eval("data.settings.noteCompact")===undefined);
  check('重新開啟：切到第二棟，看到的一樣', r.eval("currentPropertyId='prop:b'; JSON.stringify([unreadCount(), reportEntries('accrual').length])")===numsB);

  console.log('\n【7】畫面（4d-2）：目前物件、房間、物件、銀行帳戶的管理');
  w=await boot(); w.eval("loadSample(); currentPage='room'; render()");
  const sv=v=>w.eval(`currentPage='settings'; settingsView='${v}'; render(); document.querySelector('#view').textContent.replace(/\\s+/g,' ')`);
  const selTxt=()=>{ const o=w.document.querySelector('#propSel').selectedOptions[0]; return o?o.textContent:''; };
  check('只有一棟：左上角也是下拉選單（一個選項、選園後街），下面是「套房管理」', !w.document.querySelector('#propSel').classList.contains('hidden') && w.document.querySelectorAll('#propSel option').length===1 && selTxt()==='園後街'
    && w.document.querySelector('#brandName').classList.contains('hidden') && txt(w,'#brandLink')==='套房管理');
  let v=sv('prop');
  check('這棟的設定：物件資料、收款帳號、房間（11 間含公共區域）、提醒、訊息、類別；沒有備份', v.includes('物件資料') && v.includes('收款帳號') && w.document.querySelectorAll('table.room-admin tbody tr').length===11
    && v.includes('提醒時機') && v.includes('帳單類別') && !w.document.querySelector('[data-act="exportJson"]'));
  v=sv('system');
  check('全系統設定：物件、銀行帳戶、備份與匯出', v.includes('物件') && v.includes('銀行帳戶') && !!w.document.querySelector('[data-act="exportJson"]') && !w.document.querySelector('[data-set]'));
  check('用過的物件沒有刪除鈕', !w.document.querySelector('[data-act="deleteProperty"]'));
  const R101=w.eval("roomIdOf('101')"), R103=w.eval("roomIdOf('103')"), R102=w.eval("roomIdOf('102')");
  sv('prop');
  w.eval(`chg('[data-room-f="code"][data-id="${R101}"]','101A')`);
  check('改房號：編號不變，畫面顯示新房號', w.eval(`roomCode('${R101}')`)==='101A' && html(w,'room').includes('101A') && w.eval("data.leases.find(l=>l.id==='L_s1').roomId")===R101);
  w.__alerts.length=0; w.eval(`currentPage='settings'; render(); chg('[data-room-f="code"][data-id="${R101}"]','102')`);
  check('房號重複 → 擋下', w.eval(`roomCode('${R101}')`)==='101A' && w.__alerts.some(a=>a.includes('不能重複')));
  w.eval(`chg('[data-room-f="code"][data-id="${R101}"]','101')`);
  w.__alerts.length=0; w.eval(`chg('[data-room-f="active"][data-id="${R101}"]','')`); w.eval(`(()=>{ const e=document.querySelector('[data-room-f="active"][data-id="${R101}"]'); e.checked=false; e.dispatchEvent(new Event('change',{bubbles:true})); })()`);
  check('有合約的房間不能停用、不能改成公共區域', w.eval(`roomById('${R101}').active`)!==false && w.__alerts.some(a=>a.includes('不能停用'))
    && (w.eval(`chg('[data-room-f="kind"][data-id="${R101}"]','common')`), w.eval(`roomById('${R101}').kind`)==='suite'));
  w.eval(`(()=>{ const e=document.querySelector('[data-room-f="active"][data-id="${R103}"]'); e.checked=false; e.dispatchEvent(new Event('change',{bubbles:true})); })()`);
  check('空房停用 → Room 卡片、房間清單沒有它；再打開回來', !w.eval(`roomList().includes('${R103}')`) && !html(w,'room').includes('🚪 103')
    && (w.eval(`currentPage='settings'; render(); (()=>{ const e=document.querySelector('[data-room-f="active"][data-id="${R103}"]'); e.checked=true; e.dispatchEvent(new Event('change',{bubbles:true})); })()`), w.eval(`roomList().includes('${R103}')`)));
  w.eval("$('#newRoomCode').value='104'; click('[data-act=\"addRoom\"]')");
  const R104=w.eval("roomIdOf('104')");
  check('新增房間 104：排在公共區域前面、Room 有它', !!R104 && w.eval("locationList().map(roomCode).slice(-2).join()")==='104,公共區域' && html(w,'room').includes('104'));
  w.eval(`currentPage='settings'; render(); click('[data-act="moveRoom"][data-id="${R104}"][data-dir="-1"]')`);
  check('上移一格', w.eval("roomList().map(roomCode).slice(-2).join()")==='104,車庫');
  check('用過的房間沒有刪除鈕；沒用過的有', !w.document.querySelector(`[data-act="deleteRoom"][data-id="${R101}"]`) && !!w.document.querySelector(`[data-act="deleteRoom"][data-id="${R104}"]`));
  w.eval(`click('[data-act="deleteRoom"][data-id="${R104}"]')`);
  check('刪除 104', !w.eval("roomIdOf('104')") && w.eval("roomList().length")===10);
  w.eval(`chg('[data-room-f="defaultRent"][data-id="${R102}"]','8500')`);
  w.eval("currentPage='tenant'; render(); openTenantForm(); $('#f_name').value='簽約的人'; click('[data-act=\"saveTenant\"]'); closeModal()");
  const tidS=w.eval("data.tenants.find(t=>t.name==='簽約的人').id");
  w.eval(`openSignLease('${tidS}'); $('#sg_startDate').value='2027-09-01'; $('#sg_endDate').value='2028-08-31'; updateSignRooms(); chg('#sg_room','${R102}')`);
  check('簽約選房間 → 帶入標準月租（月租空白時）', w.eval("$('#sg_rent').value")==='8500', w.eval("$('#sg_rent').value"));
  w.eval("closeModal()");

  // 新增物件
  w.eval("currentPage='settings'; settingsView='system'; render(); click('[data-act=\"openPropertyForm\"]'); $('#pf_name').value='園後街'; click('[data-act=\"saveProperty\"]')");
  check('物件名稱重複 → 擋下', w.eval("data.properties.length")===1);
  w.eval("$('#pf_name').value='中正路'; $('#pf_address').value='中正路 1 號'; $('#pf_rooms').value='101, 102 201'; $('#pf_garage').checked=true; click('[data-act=\"saveProperty\"]')");
  const P2=w.eval("data.properties.find(p=>p.name==='中正路').id");
  check('新增物件：切換過去、房間 101 102 201 車庫＋公共區域、新的收款帳戶', w.eval("curPid()")===P2 && w.eval("locationList().map(roomCode).join()")==='101,102,201,車庫,公共區域'
    && w.eval("receivingAccount().name")==='中正路 收租帳戶' && w.eval("receivingAccount().id")!==w.eval(`receivingAccount('${P}').id`));
  check('左上角選單有兩棟、選中正路', !w.document.querySelector('#propSel').classList.contains('hidden') && w.document.querySelectorAll('#propSel option').length===2 && selTxt()==='中正路');
  check('新的一棟：沒有房客、設定是預設值', !html(w,'tenant').includes('王小明') && w.eval("settingsOf().billTypes.join()")===w.eval("DEFAULT_SETTINGS.billTypes.join()") && w.eval("roomList().length")===4);
  w.eval(`chg('#propSel','${P}')`);
  check('上方選單切回園後街', w.eval("curPid()")===P && selTxt()==='園後街' && html(w,'tenant').includes('王小明'));
  w.eval(`chg('#propSel','${P2}')`);
  await w.eval('flushSave()');
  const w7=await boot(S, dump(w));
  check('重新開啟：記得這台裝置上次看的是中正路', w7.eval("curPid()")===P2 && w7.eval("StoreState.mode")==='normal' && w7.eval("locationList().length")===5);
  check('存的資料符合規格（物件、房間、帳戶、每棟設定）', w7.eval("validateAll(dataTables()).length")===0 && w7.eval("dataTables().settings.length")===2);
  // 收款帳戶、銀行帳戶
  w.eval("currentPage='settings'; settingsView='system'; render()");
  check('沒資料的中正路可以刪、園後街不行', !!w.document.querySelector(`[data-act="deleteProperty"][data-id="${P2}"]`) && !w.document.querySelector(`[data-act="deleteProperty"][data-id="${P}"]`));
  w.eval("$('#newBankName').value='備用帳戶'; click('[data-act=\"addBankAccount\"]')");
  const BX=w.eval("data.bankAccounts.find(a=>a.name==='備用帳戶').id");
  w.eval(`chg('[data-ba="${BX}"][data-baf="accountNo"]','555-666')`);
  check('新增帳戶、改帳號', w.eval(`data.bankAccounts.find(a=>a.id==='${BX}').accountNo`)==='555-666');
  w.eval(`settingsView='prop'; render(); chg('[data-prop="receivingAccountId"]','${BX}')`);
  check('這棟改用備用帳戶當收款帳戶', w.eval("receivingAccount().id")===BX && w.eval("receivingAccount().accountNo")==='555-666');
  w.__alerts.length=0; w.eval(`settingsView='system'; render(); (()=>{ const e=document.querySelector('[data-ba="${BX}"][data-baf="active"]'); e.checked=false; e.dispatchEvent(new Event('change',{bubbles:true})); })()`);
  check('收款帳戶不能停用、不能刪', w.eval(`data.bankAccounts.find(a=>a.id==='${BX}').active`)!==false && w.__alerts.some(a=>a.includes('收款帳戶')) && !w.document.querySelector(`[data-act="deleteBankAccount"][data-id="${BX}"]`));
  const BA1=w.eval(`receivingAccount('${P}').id`);
  check('有金流的帳戶沒有刪除鈕', !w.document.querySelector(`[data-act="deleteBankAccount"][data-id="${BA1}"]`));
  // 第一棟換收款帳戶 → 沒指定帳戶的收款跟著算到新帳戶
  w.eval(`currentPropertyId='${P}'; settingsView='prop'; render(); chg('[data-prop="receivingAccountId"]','${BX}')`);
  check('園後街換收款帳戶 → 沒指定帳戶的收款算到新帳戶、催繳訊息用新帳號', w.eval(`bankFlows('${BX}').some(f=>f.id==='p01')`) && !w.eval(`bankFlows('${BA1}').some(f=>f.id==='p01')`)
    && w.eval("buildMessage(data.tenants.find(t=>t.id==='s1'),'overdue',{items:[],total:0,days:0,due:'2026-12-01'})").includes('555-666'));
  w.eval(`chg('[data-prop="receivingAccountId"]','${BA1}')`);
  w.eval("chg('[data-prop=\"name\"]','')");
  check('物件名稱不能空白', w.eval("currentProperty().name")==='園後街');
  w.eval("chg('[data-prop=\"address\"]','園後街 9 號')");
  check('改地址', w.eval("currentProperty().address")==='園後街 9 號');
  // 刪除沒資料的物件
  w.eval(`currentPropertyId='${P2}'; settingsView='system'; render(); click('[data-act="deleteProperty"][data-id="${P2}"]')`);
  check('刪除中正路：房間一起刪、回到園後街、選單剩一棟', w.eval("data.properties.length")===1 && !w.eval(`data.rooms.some(r=>r.propertyId==='${P2}')`) && w.eval("curPid()")===P
    && !w.document.querySelector('#propSel').classList.contains('hidden') && w.document.querySelectorAll('#propSel option').length===1 && !w.eval(`'${P2}' in data.propertySettings`));
  w.eval(`currentPage='settings'; settingsView='system'; render(); click('[data-act="deleteBankAccount"][data-id="${w.eval("data.bankAccounts.find(a=>a.name==='中正路 收租帳戶').id")}"]')`);
  check('沒用過的帳戶可以刪', !w.eval("data.bankAccounts.some(a=>a.name==='中正路 收租帳戶')"));
  check('唯讀時：房間、物件、帳戶的欄位和按鈕都算「會改資料」', w.eval("['[data-room-f]','[data-prop]','[data-baf]','#newRoomCode','[data-acct]'].every(s=>{ settingsView=s==='[data-baf]'?'system':'prop'; render(); const e=document.querySelector(s); return e && e.matches(WRITE_INPUTS); })")
    && ['addRoom','deleteProperty','addBankAccount','saveProperty','moveRoom'].every(a=>w.eval(`WRITE_ACTS.has('${a}')`)));
  check('存的資料符合規格', w.eval("validateAll(dataTables()).length")===0);

  console.log('\n【8】第二棟範例資料（中正路）、報表多選物件（4e）');
  w=await boot(); w.eval("loadSample()");
  const Q1=w.eval("data.properties[0].id"), QB1=w.eval("receivingAccount().id");
  const one=pids=>w.eval(`withCalcCache(()=>JSON.stringify({ rpt: ['accrual','due','cash'].map(b=>reportEntries(b${pids?`,${JSON.stringify(pids)}`:''}).map(e=>[e.date,e.kind,e.amount,e.room,e.sub].join('|')).sort()),
    acc: data.tenants.filter(t=>propOf().tenant(t)==='${Q1}').map(t=>{ const a=accountOf(t); return [t.id,a.items.reduce((x,i)=>x+i.amount,0),a.paid]; }), bank: bookBalance('2026-12-10','${QB1}') }))`);
  const before=one();
  w.eval("addSampleProperty(); save()");
  check('加上中正路：符合規格、園後街的帳款、報表、收租帳戶餘額都沒變', w.eval("validateAll(dataTables()).length")===0 && one()===before, w.eval("validateAll(dataTables()).slice(0,2).join('；')"));
  const P1N=['王小明','陳怡君','林志豪','張雅婷','周國華'], P2N=['李大同','吳小美','黃志明'];
  const PAGES8=['room','tenant','meter','water','account','equip','expense','report'];
  const pageTxt=()=>Object.fromEntries(PAGES8.map(p=>[p, html(w,p)]));
  let t1=pageTxt();
  check('園後街：各頁都沒有中正路的房客、支出、設備', PAGES8.every(p=>!P2N.some(n=>t1[p].includes(n))) && !t1.expense.includes('馬桶漏水') && !t1.equip.includes('中正路熱水器') && t1.tenant.includes('王小明'));
  w.eval("setCurrentProperty('P2')");
  let t2=pageTxt();
  check('中正路：各頁都沒有園後街的房客', PAGES8.every(p=>!P1N.some(n=>t2[p].includes(n))), PAGES8.filter(p=>P1N.some(n=>t2[p].includes(n))).join());
  check('中正路：Room 4 間、3 位房客；支出、設備、電表是自己的', w.eval("roomList().map(roomCode).join()")==='101,102,201,202' && P2N.every(n=>t2.tenant.includes(n))
    && t2.expense.includes('馬桶漏水') && t2.equip.includes('中正路熱水器') && w.eval("METER_KINDS.elec.list.slice(-1)[0]")==='公共用電@P2');
  check('中正路：設定是自己的（提醒 5 天、帳單類別有瓦斯費），不影響園後街', w.eval("settingsOf().remindDaysBefore")===5 && w.eval("billTypesOf().includes('瓦斯費')") && !w.eval(`settingsOf('${Q1}').billTypes.includes('瓦斯費')`));
  check('中正路房客的訊息用中正路的帳號', w.eval("buildMessage(data.tenants.find(t=>t.id==='c3'),'overdue',{items:[],total:0,days:0,due:'2026-12-01'})").includes('822-555-000111'));
  check('對帳：中正路帳戶只有中正路的收款和付款；餘額＝期初＋收款－付款', w.eval("(()=>{ const f=bankFlows('BA2'); return f.length && f.every(x=>/cp\\d|cep_/.test(x.id)); })()")
    && w.eval("bookBalance('2026-12-10','BA2')")===50000+26400+9700+9850+45000+19000-1800-2500-4800-12000, w.eval("bookBalance('2026-12-10','BA2')"));
  // 報表多選
  const sumOf=(b,pids)=>w.eval(`reportEntries('${b}',${JSON.stringify(pids)}).reduce((a,e)=>a+(isIncome(e.kind)?e.amount:-e.amount),0)`);
  check('報表：兩棟合計＝園後街＋中正路（三種看法）', ['accrual','due','cash'].every(b=>Math.abs(sumOf(b,[Q1,'P2'])-sumOf(b,[Q1])-sumOf(b,['P2']))<1e-6));
  check('每一筆都標了屬於哪一棟', w.eval(`['accrual','cash'].every(b=>reportEntries(b,['${Q1}','P2']).every(e=>e.pid==='${Q1}'||e.pid==='P2'))`));
  w.eval("currentPage='report'; render()");
  check('報表頁：兩棟以上才有物件選擇，預設只看目前這棟（中正路）', !!w.document.querySelector('.rpt-props') && w.eval("rptPids().join()")==='P2' && !txt(w,'#view').includes('各物件收支'));
  w.eval("click('[data-act=\"rptProp\"][data-v=\"all\"]')");
  let rv=txt(w,'#view');
  check('全部合計：各物件收支表、各位置分棟顯示（兩間 101 分開）', rv.includes('各物件收支') && rv.includes('園後街 101') && rv.includes('中正路 101') && rv.includes('2 棟合計'));
  w.eval(`click('[data-act="rptProp"][data-v="P2"]')`);
  check('點掉中正路 → 只剩園後街；最後一棟點不掉', w.eval("rptPids().join()")===Q1 && (w.eval(`click('[data-act="rptProp"][data-v="${Q1}"]')`), w.eval("rptPids().join()")===Q1));
  w.eval(`click('[data-act="rptProp"][data-v="P2"]')`);
  check('再點中正路加回來', w.eval("rptPids().length")===2);
  w.eval(`setCurrentProperty('${Q1}')`);
  check('切換目前物件 → 報表回到只看那一棟', w.eval("rptPids().join()")===Q1);
  check('Excel 的每月收支是全部物件合計（月份數、淨額合計）', w.eval(`(()=>{ const all=reportEntries('accrual',data.properties.map(p=>p.id)).filter(e=>e.date<=today());
    const ms=new Set(all.map(e=>e.date.slice(0,7))), net=Math.round(all.reduce((a,e)=>a+(isIncome(e.kind)?e.amount:-e.amount),0)), rows=monthRows('accrual');
    return rows.length===ms.size && Math.abs(rows.reduce((a,r)=>a+r[r.length-1],0)-net)<=rows.length; })()`));
  // 存檔、重新開啟
  await w.eval('flushSave()');
  const w8=await boot(S, dump(w));
  check('重新開啟：兩棟都在、園後街的數字一樣、中正路的數字一樣', w8.eval("data.properties.length")===2 && (()=>{ const a=w8.eval(`currentPropertyId='${Q1}'; JSON.stringify(reportEntries('accrual').length)`), b=w.eval(`JSON.stringify(reportEntries('accrual').length)`); return a===b; })()
    && w8.eval("JSON.stringify(reportEntries('cash',['P2']).map(e=>e.amount))")===w.eval("JSON.stringify(reportEntries('cash',['P2']).map(e=>e.amount))") && w8.eval("bookBalance('2026-12-10','BA2')")===w.eval("bookBalance('2026-12-10','BA2')"));

  console.log('\n【9】設定：維護整修類別可以新增、刪除、排序（每棟各自）');
  w=await boot(); w.eval("loadSample(); currentPage='settings'; settingsView='prop'; render()");
  const mt=()=>w.eval("maintTypesOf().join()");
  check('預設：維修、清潔、耗材、其他；設定頁有維護整修、帳單、管銷三張類別卡片', mt()==='維修,清潔,耗材,其他' && txt(w,'#view').includes('維護整修類別') && txt(w,'#view').includes('帳單類別') && txt(w,'#view').includes('管銷類別'));
  w.eval("$('#newMaintType').value='保養'; click('[data-act=\"addMaintType\"]')");
  check('新增「保養」→ 排最後；新增維護整修的類別選單有它', mt()==='維修,清潔,耗材,其他,保養' && (w.eval("openMaintForm()"), w.eval("[...document.querySelectorAll('#m_type option')].map(o=>o.value).join()"))==='維修,清潔,耗材,其他,保養');
  w.eval("closeModal(); $('#newMaintType').value='保養'; click('[data-act=\"addMaintType\"]')");
  check('重複的擋下', mt()==='維修,清潔,耗材,其他,保養' && w.__alerts.some(a=>a.includes('已經有')));
  w.eval("click('[data-act=\"moveMaintType\"][data-v=\"保養\"][data-dir=\"-1\"]')");
  check('上移一格', mt()==='維修,清潔,耗材,保養,其他');
  let conf9=''; w.confirm=m=>{ conf9=m; return true; };
  const used9=w.eval("expensesOf('maint').filter(x=>x.type==='清潔').length");
  w.eval("click('[data-act=\"removeMaintType\"][data-v=\"清潔\"]')");
  check('刪除「清潔」：先說明有幾筆在用；舊紀錄保留原本的類別、編輯時選單還看得到', mt()==='維修,耗材,保養,其他' && (used9 ? conf9.includes(`${used9} 筆維護整修`) : true)
    && w.eval("expensesOf('maint').filter(x=>x.type==='清潔').length")===used9
    && (!used9 || (w.eval("openMaintForm(expensesOf('maint').find(x=>x.type==='清潔'))"), w.eval("$('#m_type').value"))==='清潔'));
  w.eval("closeModal()");
  check('支出分頁的子類別篩選跟著（設定的順序＋舊紀錄的）', w.eval("expTypesOf('maint').slice(0,4).join()")==='維修,耗材,保養,其他');
  check('存成資料表：設定那一筆有 maint_types、符合規格', w.eval("dataTables().settings[0].maint_types.join()")==='維修,耗材,保養,其他' && w.eval("validateAll(dataTables()).length")===0);
  w.eval("addSampleProperty(); setCurrentProperty('P2')");
  check('第二棟是自己的（預設值），改了不影響第一棟', mt()==='維修,清潔,耗材,其他' && (w.eval("$('#newMaintType') ? 1 : (currentPage='settings', settingsView='prop', render())"), w.eval("$('#newMaintType').value='油漆'; addMaintType(); maintTypesOf().includes('油漆')"))
    && !w.eval(`settingsOf('${w.eval("data.properties[0].id")}').maintTypes.includes('油漆')`));
  await w.eval('flushSave()');
  const w9=await boot(S, dump(w));
  check('重新開啟：兩棟的維護整修類別都還在', w9.eval("settingsOf('P2').maintTypes.join()")==='維修,清潔,耗材,其他,油漆' && w9.eval(`settingsOf(data.properties[0].id).maintTypes.join()`)==='維修,耗材,保養,其他');
  check('唯讀時：維護整修類別的按鈕、輸入框算「會改資料」', ['addMaintType','removeMaintType','moveMaintType'].every(a=>w.eval(`WRITE_ACTS.has('${a}')`)) && w.eval("(currentPage='settings', settingsView='prop', render(), document.querySelector('#newMaintType').matches(WRITE_INPUTS))"));

  console.log('\n【10】支出大類別：改名稱、排序、停用、新增（比照維護整修／管銷）、子類別、報表、存檔');
  w=await boot(); w.eval("loadSample(); expFrom=''; expTo=''; currentPage='settings'; settingsView='system'; render()");
  const cats=()=>w.eval("expCatList().map(c=>c.label+(c.hidden?'(停)':'')).join()"), tabsE=()=>w.eval("currentPage='expense'; expCat='all'; render(); [...document.querySelectorAll('.exp-cats button')].map(b=>b.textContent.replace(/\\s*\\d+$/,'').trim()).join()");
  check('預設四類；全系統設定有「支出大類別」，內建的沒有刪除鈕', cats()==='維護整修,管銷,帳單,設備購置' && txt(w,'#view').includes('支出大類別') && !w.document.querySelector('[data-act="removeExpCat"]'));
  w.eval("chg('[data-expcat=\"bill\"][data-ecf=\"label\"]','固定帳單')");
  check('帳單改名「固定帳單」→ 支出分頁標籤、報表跟著改', tabsE()==='全部,維護整修,管銷,固定帳單,設備購置' && html(w,'report').includes('固定帳單') && w.eval("EXP_CAT_LABEL.bill")==='固定帳單');
  w.eval("currentPage='settings'; settingsView='system'; render(); chg('[data-expcat=\"maint\"][data-ecf=\"label\"]','管銷')");
  check('名稱重複擋下', w.eval("expCatLabel('maint')")==='維護整修' && w.__alerts.some(a=>a.includes('已經有')));
  w.eval("click('[data-act=\"moveExpCat\"][data-v=\"equipment\"][data-dir=\"-1\"]')");
  check('設備購置上移 → 標籤順序跟著', tabsE()==='全部,維護整修,管銷,設備購置,固定帳單');
  w.eval("currentPage='settings'; settingsView='system'; render(); (()=>{ const e=document.querySelector('[data-expcat=\"opex\"][data-ecf=\"active\"]'); e.checked=false; e.dispatchEvent(new Event('change',{bubbles:true})); })()");
  w.eval("currentPage='expense'; render(); openNewExpense()");
  check('停用管銷 → 新增支出不能選；有紀錄所以標籤還在', !w.document.querySelector('#modalBox [data-act="newOpex"]') && !!w.document.querySelector('#modalBox [data-act="newMaint"]') && tabsE().includes('管銷'));
  w.eval("closeModal(); currentPage='settings'; settingsView='system'; render(); (()=>{ const e=document.querySelector('[data-expcat=\"opex\"][data-ecf=\"active\"]'); e.checked=true; e.dispatchEvent(new Event('change',{bubbles:true})); })()");
  // 新增大類別
  w.eval("$('#newExpCatName').value='裝潢'; $('#newExpCatBase').value='maint'; click('[data-act=\"addExpCat\"]')");
  w.eval("$('#newExpCatName').value='貸款'; $('#newExpCatBase').value='opex'; click('[data-act=\"addExpCat\"]')");
  const KX=w.eval("expCatList().find(c=>c.label==='裝潢').key"), KL=w.eval("expCatList().find(c=>c.label==='貸款').key");
  check('新增「裝潢」（比照維護整修）、「貸款」（比照管銷）；沒用過的有刪除鈕', cats()==='維護整修,管銷,設備購置,固定帳單,裝潢,貸款' && !!w.document.querySelector(`[data-act="removeExpCat"][data-v="${KX}"]`));
  w.eval("$('#newExpCatName').value='裝潢'; click('[data-act=\"addExpCat\"]')");
  check('重複的擋下', cats().split(',').filter(x=>x==='裝潢').length===1);
  w.eval("settingsView='prop'; render(); (e=>{ e.value='木工'; })(document.getElementById('newCatType_"+KX+"')); click('[data-act=\"addCatType\"][data-cat=\""+KX+"\"]')");
  check('這棟的設定有「裝潢類別」卡片，新增子類別「木工」', txt(w,'#view').includes('裝潢類別') && w.eval(`catTypesOf('${KX}').join()`)==='其他,木工');
  w.eval(`click('[data-act="moveCatType"][data-cat="${KX}"][data-v="木工"][data-dir="-1"]')`);
  check('子類別排序', w.eval(`catTypesOf('${KX}').join()`)==='木工,其他');
  w.eval("currentPage='expense'; expCat='all'; render(); openNewExpense()");
  check('新增支出的選項有裝潢、貸款（依設定順序）', w.eval("[...document.querySelectorAll('#modalBox .exp-pick button')].map(b=>b.textContent.trim().slice(0,4)).join('|')").includes('裝潢') && !!w.document.querySelector(`#modalBox [data-act="newExpCat"][data-cat="${KL}"]`));
  w.eval(`click('#modalBox [data-act="newExpCat"][data-cat="${KX}"]')`);
  check('裝潢表單：標題「新增裝潢紀錄」、要選位置、類別是裝潢自己的、沒有樣板', txt(w,'#modalBox h3')==='新增裝潢紀錄' && !!w.document.querySelector('#m_location') && w.eval("[...document.querySelectorAll('#m_type option')].map(o=>o.value).join()")==='木工,其他' && !w.document.querySelector('[data-act="saveAsTemplate"]'));
  w.eval("$('#m_date').value='2026-11-15'; $('#m_location').value=roomIdOf('203'); $('#m_item').value='203 木作櫃'; $('#m_amount').value='20000'; click('[data-act=\"saveMaint\"]')");
  const xz=JSON.parse(w.eval("JSON.stringify(data.expenses.find(x=>x.item==='203 木作櫃'))"));
  check('存成：category 比照維護整修、group＝裝潢、記位置和物件', xz.category==='maint' && xz.group===KX && xz.location===w.eval("roomIdOf('203')") && xz.propertyId===w.eval("curPid()") && xz.type==='木工');
  check('支出分頁：裝潢標籤 1 筆，不算在維護整修', w.eval(`(currentPage='expense', expCat='${KX}', render(), document.querySelectorAll('.exp-table tbody tr').length)`)===1 && w.eval("(expCat='maint', render(), [...document.querySelectorAll('.exp-table tbody tr')].some(r=>r.textContent.includes('木作櫃')))")===false);
  w.eval(`expCat='${KL}'; render(); click('[data-act="newExpCat"][data-cat="${KL}"]')`);
  check('貸款表單：比照管銷（不選位置），標題「新增貸款紀錄」', txt(w,'#modalBox h3')==='新增貸款紀錄' && !w.document.querySelector('#modalBox #m_location') && !!w.document.querySelector('#o_item'));
  w.eval("$('#o_date').value='2026-11-30'; $('#o_item').value='11 月房貸'; $('#o_amount').value='15000'; $('#o_paidNow') && ($('#o_paidNow').checked=true); click('[data-act=\"saveOpex\"]')");
  const xl=JSON.parse(w.eval("JSON.stringify(data.expenses.find(x=>x.item==='11 月房貸'))"));
  check('貸款：category opex、group＝貸款', xl.category==='opex' && xl.group===KL);
  // 報表
  w.eval("rptFrom=''; rptTo=''; rptBasis='accrual'; currentPage='report'; render()");
  let rv10=txt(w,'#view');
  check('報表：收支總表有裝潢、貸款兩行；每月收支多兩欄；各位置收支有裝潢欄（203）', /裝潢木工 \$20,000\$20,000/.test(rv10) && /貸款其他 \$15,000\$15,000/.test(rv10)
    && w.eval("[...document.querySelectorAll('.month-table thead th')].map(t=>t.textContent).join()").includes('裝潢,貸款')
    && w.eval("[...document.querySelectorAll('.rpt-grid .person:nth-child(2) thead th')].map(t=>t.textContent).includes('裝潢')"), rv10.slice(rv10.indexOf('支出'), rv10.indexOf('支出')+200));
  check('報表每一筆：裝潢的 kind 是裝潢自己的（不混進維護整修）', w.eval(`reportEntries('accrual').filter(e=>e.kind==='${KX}').reduce((a,e)=>a+e.amount,0)`)===20000 && !w.eval("reportEntries('accrual').some(e=>e.kind==='maint'&&e.sub==='木工')"));
  check('現金報表：已付的貸款算在付款日', !xl || w.eval(`reportEntries('cash').filter(e=>e.kind==='${KL}').reduce((a,e)=>a+e.amount,0)`)===(w.eval(`paidOf(data.expenses.find(x=>x.item==='11 月房貸'))`)));
  check('Excel 每月收支多兩欄', w.eval("monthRows('accrual')[0].length")===5+6+2);
  check('改名的「固定帳單」在報表、Excel 欄名都跟著', w.eval("expKinds().map(k=>k[1]).join()")==='設備,維護整修,管銷,固定帳單,裝潢,貸款');
  // 刪除、存檔、重新開啟
  w.eval("currentPage='settings'; settingsView='system'; render()");
  check('用過的新增類別沒有刪除鈕', !w.document.querySelector(`[data-act="removeExpCat"][data-v="${KX}"]`));
  w.eval("$('#newExpCatName').value='暫時'; click('[data-act=\"addExpCat\"]')");
  const KT=w.eval("expCatList().find(c=>c.label==='暫時').key");
  w.eval(`click('[data-act="removeExpCat"][data-v="${KT}"]')`);
  check('沒用過的可以刪', !cats().includes('暫時'));
  const tb10=JSON.parse(w.eval("JSON.stringify(dataTables())"));
  check('存成資料表：裝潢那筆有 group_key、符合規格；大類別設定在全系統設定表 app_settings', tb10.expenses.find(x=>x.item==='203 木作櫃').group_key===KX && w.eval("validateAll(dataTables()).length")===0
    && tb10.app_settings[0].exp_cats.length===6);   // 5e 起在全系統設定表
  await w.eval('flushSave()');
  const w10=await boot(S, dump(w));
  check('重新開啟：大類別名稱、順序、子類別、裝潢紀錄都在；報表一樣', w10.eval("expCatList().map(c=>c.label).join()")==='維護整修,管銷,設備購置,固定帳單,裝潢,貸款'
    && w10.eval(`catTypesOf('${KX}').join()`)==='木工,其他' && w10.eval(`expKey(data.expenses.find(x=>x.item==='203 木作櫃'))`)===KX
    && w10.eval("rptFrom=''; rptTo=''; JSON.stringify(reportEntries('accrual').map(e=>[e.date,e.kind,e.amount]))")===w.eval("JSON.stringify(reportEntries('accrual').map(e=>[e.date,e.kind,e.amount]))"));
  w.eval("addSampleProperty(); setCurrentProperty('P2')");
  check('第二棟：大類別共用（有裝潢、貸款），子類別是自己的（預設只有「其他」）', tabsE().includes('裝潢') && w.eval(`catTypesOf('${KX}').join()`)==='其他');
  check('唯讀時：大類別、子類別的按鈕和欄位都算「會改資料」', ['addExpCat','moveExpCat','removeExpCat','addCatType','removeCatType','moveCatType','newExpCat'].every(a=>w.eval(`WRITE_ACTS.has('${a}')`))
    && w.eval("(currentPage='settings', settingsView='system', render(), document.querySelector('[data-expcat]').matches(WRITE_INPUTS) && document.querySelector('#newExpCatName').matches(WRITE_INPUTS))"));

  console.log(ok?'\n全部通過':'\n有失敗'); S.close();
  process.exitCode = ok ? 0 : 1;
})();
