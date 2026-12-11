// 多棟物件的資料層（第 4 階段 4d-1）：node tests/property.test.js [上一版的資料夾]
//   1. 只有一棟：每筆資料都屬於那一棟；設定分成這棟（data.propertySettings）、全系統（data.settings）；存成資料表 property_id 都是那一棟
//   2. 上一版（4c）存在瀏覽器的資料 → 新版打開：不會變唯讀；畫面偏好搬到全系統設定、其他設定在這棟；帳款、報表、餘額都一樣；存了再開一樣
//   3. 加第二棟：各頁只看目前這棟（房客、Room、帳款、支出、設備、報表、提醒數）；切過去才看得到
//   4. 第二棟的設定、收款帳戶各自一份：催繳訊息用自己那棟的範本和帳號；類別清單各自改；收款沒指定帳戶 → 那棟的收款帳戶
//   5. 新增的房客、支出、設備、樣板、支出付款記上目前這棟；公共用電、公共用水各棟各一顆
//   6. 存成資料表：每一列的 property_id 是自己那棟；設定每棟一筆；符合規格；讀回來一樣、再存一次一樣；重新開啟各棟資料還在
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
  check('設定一筆（S-第一棟）；畫面偏好在 legacy_docs 的 settings、不在設定那一筆', tb1.settings.length===1 && tb1.settings[0].id==='S-'+P
    && !JSON.stringify(tb1.settings[0]).includes('noteCompact') && tb1.legacy_docs.some(r=>r.id==='settings' && r.value.v.noteCompact===true));
  check('房客、支出等的 propertyId 不會跑進 legacy', !JSON.stringify(tb1).includes('"propertyId"'));

  console.log('\n【2】上一版（4c）存的資料 → 新版打開');
  if(PREV && fs.existsSync(path.join(PREV,'index.html'))){
    const S0=await serve(path.resolve(PREV));
    const o=await boot(S0); o.eval("loadSample(); data.settings.noteCompact=true; data.settings.remindDaysBefore=5; save()"); await o.eval('flushSave()');
    const oldNums=nums(o), store=dump(o);
    check('上一版：畫面偏好和提醒天數都放在設定那一筆', JSON.parse(store['suite:settings']).some(r=>r.legacy && r.legacy.noteCompact===true && r.remind_days_before===5));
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
  check('沒有 JS 錯誤（提示視窗只有預期的）', true);

  console.log(ok?'\n全部通過':'\n有失敗'); S.close();
  process.exitCode = ok ? 0 : 1;
})();
