// 租約規則：房間的移入、移出只管水電；房租看合約（解約、到期、續住）
//   node tests/lease.test.js [舊格式版本資料夾]   ← 有給第二個參數時，另外測舊資料轉換
const {JSDOM}=require('jsdom'); const serve=require('./serve'), path=require('path');
let ok=true; const check=(name,cond,extra='')=>{ console.log((cond?'  ✔ ':'  ✘ ')+name, extra); if(!cond) ok=false; };
// DUMP_DATASETS=資料夾 時，最後把每個情境結束時的資料存出來（給 tests/baseline.js 當測試資料）
const ALL=[];
(async()=>{
  const S=await serve(path.resolve(__dirname,'..'));
  const boot=async(srv=S, store)=>{ const alerts=[]; const dom=await JSDOM.fromURL(srv.url('index.html'),{runScripts:'dangerously',resources:'usable',beforeParse(w){
    // 固定「今天」＝ 2026-12-06（測試裡的天數、到期、解約日都照這天寫）；Date.now 用來產生不重複的 id
    let c=1790000000000; const RD=w.Date, FIX=new RD(2026,11,6,12,0,0).getTime();
    w.Date=class extends RD{ constructor(...a){ if(a.length) super(...a); else super(FIX); } static now(){ return ++c; } };
    w.confirm=()=>true; w.alert=m=>alerts.push(m); w.indexedDB={open(){return {}}}; w.HTMLElement.prototype.getBoundingClientRect=()=>({top:0});
    for(const [k,v] of Object.entries(store||{})) w.localStorage.setItem(k,v); }});
    await new Promise(r=>dom.window.addEventListener('load',r)); if(dom.window.appReady) await dom.window.appReady; const w=dom.window;
    w.eval("var click=s=>document.querySelector(s).dispatchEvent(new MouseEvent('click',{bubbles:true}));"); w.__alerts=alerts; ALL.push(w); return w; };
  const fresh=async()=>{ const w=await boot(); w.eval('loadSample()'); return w; };
  const RID=no=>String(no).startsWith('room:')?no:'room:'+no;   // 4c 起：記憶體、按鈕用房間編號（room:房號）
  const T="data.tenants.find(t=>t.id==='s1')";
  const moveOut=(w,d,room='101')=>(room=RID(room), w.eval(`currentPage='room';render(); click('[data-act="removeFromRoom"][data-room="${room}"]'); $('#mo_date').value='${d}'; click('[data-act="doRemoveFromRoom"]')`));
  const moveIn=(w,d,room='101',id='s1')=>(room=RID(room), w.eval(`currentPage='room';render(); openPickTenant('${room}'); const b=document.querySelector('[data-act="pickForRoom"][data-id="${id}"]'); if(b){ b.click(); $('#mi_date').value='${d}'; click('[data-act="putInRoom"]'); } else putInRoom('${room}','${id}')`));
  const terminate=(w,d,fee=0,id='s1')=>w.eval(`openTerminateLease('${id}'); $('#tm_date').value='${d}'; $('#tm_fee').value='${fee}'; click('[data-act="doTerminateLease"]')`);
  const rent=w=>w.eval(`chargesOf(${T}).filter(i=>i.type==='房租'&&i.due<'2027-01-01').map(i=>i.due.slice(5,7)+'月 '+i.amount).join('、')`);
  const readAt=(w,d,room='101')=>(room=RID(room), w.eval(`['meters','waterMeters'].forEach(k=>{ const m=data[k]['${room}']; const last=m.readings.filter(r=>r.date<'${d}').sort((a,b)=>a.date<b.date?-1:1).pop(); m.readings.push({id:'x'+k+'${d}',date:'${d}',value:(last?last.value:m.initial)+(k==='meters'?60:2)}); }); save()`));
  // 結清：欠的收齊、多收的退掉、押金全退（收款、退款用 recordPayment／recordRefund：沖帳一起寫好）
  const settleUp=(w,tid,lid)=>w.eval(`(()=>{ const t=data.tenants.find(x=>x.id==='${tid}'); let a=accountOf(t); const dep=a.items.find(i=>i.deposit&&i.leaseId==='${lid}'&&!i.refunded);
      if(dep) recordRefund({id:'rfd${tid}',tenantId:'${tid}',leaseId:'${lid}',kind:'deposit',date:'2026-12-06',deposit:dep.covered,deduct:0,offset:0,payout:dep.covered});
      a=accountOf(t); const net=a.items.reduce((x,i)=>x+i.amount,0)-a.paid;
      if(net>0) recordPayment({id:'pay${tid}',tenantId:'${tid}',date:'2026-12-06',amount:net});
      if(net<0) recordRefund({id:'rfo${tid}',tenantId:'${tid}',kind:'over',date:'2026-12-06',payout:-net});
      settleCredit(t);   // 3a-4 起：之前的未沖銷收款不會自動沖新的應收，結清時一起沖
      save(); return net; })()`);
  const elec=w=>w.eval(`chargesOf(${T}).filter(i=>i.type==='電費').map(i=>i.reading.fromDate.slice(5,7)+'/'+i.reading.date.slice(5,7)).join(' ')`);
  const txt=(w,s)=>{ const e=w.document.querySelector(s); return e?e.textContent.replace(/\s+/g,' '):''; };

  console.log('\n【1】合約期間移出房間：房租照收、水電停（7/31 移出、10/01 搬回）');
  let w=await fresh(); moveOut(w,'2026-07-31');
  w.eval("currentPage='room';render()");
  check('101 顯示「王小明 的合約中（暫時沒住）」', txt(w,'#view').includes('王小明 的合約中（暫時沒住）'));
  w.eval("data.tenants.push({id:'X',name:'新房客'}); data.leases.push({id:'LX',tenantId:'X',roomId:'',startDate:'2026-08-01',endDate:'2027-07-31',rent:7000,payCycle:'month',deposit:0,rateChanges:[],rentAdjust:{}})");
  w.eval("openPickTenant('room:101')");
  check('別人不能住進 101（放入清單沒有新房客）', !w.document.querySelector('[data-act="pickForRoom"][data-id="X"]'), txt(w,'#modalBox').slice(0,60));
  w.__alerts.length=0; w.eval("$('#modal').innerHTML+=''; const el=document.createElement('input'); el.id='mi_date'; el.value='2026-08-05'; document.body.appendChild(el); putInRoom('room:101','X'); el.remove()");
  check('硬放也會被擋', w.__alerts.some(a=>a.includes('還是「王小明」的合約')) && !w.eval("data.tenants.find(t=>t.id==='X').roomId"), w.__alerts[0]);
  w.eval("currentPage='account';render()");
  check('帳款頁主列表看得到他（暫時沒住）', txt(w,'#view').includes('王小明暫時沒住'));
  moveIn(w,'2026-10-01');
  check('房租 6～12 月每月都收（8、9 月照合約收）', rent(w).startsWith('06月 7500、07月 7500、08月 7500、09月 7500、10月 7500、11月 7500、12月 7500'), rent(w).split('、').slice(0,7).join('、'));
  check('電費：8/01～10/01 沒住，不收', elec(w)==='06/07 07/08 10/11 11/12', elec(w));
  w.__alerts.length=0; moveOut(w,'2026-12-01'); moveIn(w,'2026-12-02','103');
  check('不能住進合約以外的房間（換房要先解約）', w.__alerts.some(a=>a.includes('合約是 101，只能住進 101')), w.__alerts.find(a=>a.includes('合約'))||'');

  console.log('\n【2】解約：房租算到解約日（11/15 解約、還住著 → 搬出）');
  w=await fresh(); terminate(w,'2026-11-15');
  check('11 月按比例 3,750（15/30 天），12 月起不收', rent(w).endsWith('10月 7500、11月 3750'), rent(w).split('、').slice(-2).join('、'));
  check('還住在房間 → 不能完成，要先移出抄表', w.eval(`settleStatus(${T}).reasons.join('|')`).includes('還住在 101'));
  readAt(w,'2026-11-15'); moveOut(w,'2026-11-15');
  check('搬出後 → 合約已結束、待結清', w.eval(`tenantState(${T})`)==='movedOut' && (w.eval("currentPage='account';render()"), txt(w,'#view').includes('合約已結束、待完成')));
  // 3a-4 起：已收款的應收不會自動改，列成「合約變更待確認」，由使用者決定（這裡選「改成新的」）
  check('11 月房租已付 7,500、解約後只要 3,750 → 列入合約變更待確認', w.eval(`JSON.stringify(pendingOf(${T}).map(x=>[x.row.dueDate,x.row.amount,x.want&&x.want.amount]))`)==='[["2026-11-01",7500,3750]]', w.eval(`JSON.stringify(pendingOf(${T}).map(x=>[x.row.dueDate,x.row.amount,x.want&&x.want.amount]))`));
  w.eval(`pendingOf(${T}).forEach(x=>applyPending(${T},x.row.id)); save()`);
  const r=w.eval(`settleStatus(${T}).reasons`); check('還差：押金沒退、11 月房租多付（改成新的之後）→ 多收要退', r.some(x=>x.startsWith('押金')) && r.some(x=>x.startsWith('多收')), r.join('｜'));
  const net2=settleUp(w,'s1','L_s1'); console.log('    （結清：'+(net2<0?'退還多收 '+(-net2):'補收 '+net2)+'、押金全退）');
  check('收齊、退押金後可以完成', w.eval(`settleStatus(${T}).ok`), w.eval(`settleStatus(${T}).reasons.join('|')`));
  w.eval("completeLease('L_s1')");
  check('完成最後一份合約 → 房客移到歷史', w.eval(`${T}.archived && !!data.leases.find(l=>l.id==='L_s1').completedAt`));

  console.log('\n【3】提前解約收違約金');
  w=await fresh(); terminate(w,'2026-12-20',7500);
  check('違約金 7,500 列成一筆應收（12/20）', w.eval(`chargesOf(${T}).some(i=>i.type==='違約金'&&i.amount===7500&&i.due==='2026-12-20')`));
  check('12 月房租按比例（20/31 天）', rent(w).endsWith('12月 4839'), rent(w).split('、').pop());
  w.eval("undoTerminateLease('s1')");
  check('撤銷解約 → 恢復照合約、違約金取消', !w.eval(`chargesOf(${T}).some(i=>i.type==='違約金')`) && rent(w).endsWith('12月 7500'));

  console.log('\n【4】租期已滿、還住著 → 續住，房租繼續算');
  w=await fresh(); w.eval(`data.leases.find(l=>l.id==='L_s1').endDate='2026-10-31'; save()`);
  check('11、12 月照原月租繼續算', rent(w).endsWith('10月 7500、11月 7500、12月 7500'), rent(w).split('、').slice(-3).join('、'));
  w.eval("currentPage='room';render()");
  check('提醒「請盡快續約」', txt(w,'#view').includes('已到期 36 天，續住中，請盡快續約'));
  terminate(w,'2026-12-20');
  check('多住 20 天就走：解約日 12/20 → 12 月按比例', rent(w).endsWith('11月 7500、12月 4839'), rent(w).split('、').pop());

  console.log('\n【5】租期已滿、已經搬出 → 自然結束');
  w=await fresh(); w.eval(`data.leases.find(l=>l.id==='L_s1').endDate='2026-10-31'; save()`); moveOut(w,'2026-10-31');
  check('房租停在 10 月', rent(w).endsWith('10月 7500'), rent(w).split('、').pop());
  check('進入「合約已結束、尚未結清」', w.eval(`tenantState(${T})`)==='movedOut');

  console.log('\n【6】還沒入住就解約（取消入住）');
  w=await fresh();
  w.eval("data.tenants.push({id:'N',name:'取消的人'}); data.leases.push({id:'LN',tenantId:'N',roomId:'',startDate:'2026-12-10',endDate:'2027-12-09',rent:7000,payCycle:'month',deposit:14000,elecRate:5,waterRate:15,rateChanges:[],rentAdjust:{}}); recordPayment({id:'np',tenantId:'N',leaseId:'LN',date:'2026-12-03',amount:14000},14000); save()");
  moveIn(w,'2026-12-10','103','N');
  check('放進 103（預定 12/10 入住）', w.eval("data.tenants.find(t=>t.id==='N').roomId")==='room:103');
  terminate(w,'2026-12-08',0,'N');
  check('解約日還沒到（12/08）→ 還不能完成', w.eval("settleStatus(data.tenants.find(t=>t.id==='N')).reasons.join()").includes('2026-12-08 才解約'));
  w.eval("undoTerminateLease('N')"); terminate(w,'2026-12-05',0,'N');
  check('解約日在入住日之前 → 一併取消入住，103 空出來', !w.eval("data.tenants.find(t=>t.id==='N').roomId") && !w.eval("data.stays.some(s=>s.tenantId==='N')"));
  check('起租日前解約 → 不收房租', !w.eval("chargesOf(data.tenants.find(t=>t.id==='N')).some(i=>i.type==='房租')"));
  w.eval("recordRefund({id:'rn',tenantId:'N',leaseId:'LN',kind:'deposit',date:'2026-12-06',deposit:14000,deduct:3000,deductNote:'訂金不退',offset:0,payout:11000}); save()");
  check('押金扣 3,000、退 11,000 → 可以完成', w.eval("settleStatus(data.tenants.find(t=>t.id==='N')).ok"), w.eval("settleStatus(data.tenants.find(t=>t.id==='N')).reasons.join('|')"));

  console.log('\n【7】改合約條件時：試算後還原，不會改到別的東西');
  w=await fresh(); const before=w.eval("JSON.stringify(data.leases)");
  w.eval("openTenantForm(data.tenants.find(t=>t.id==='s1')); $('#f_rent').value='8000'"); w.eval("window.confirm=()=>false; click('[data-act=\"saveTenant\"]')");
  check('改月租 → 跳出影響確認，按取消後合約完全不變', w.eval("JSON.stringify(data.leases)")===before);

  const L1=`data.leases.find(l=>l.id==='L_s1')`;
  console.log('\n【9】入住後鎖住起租日、到期日');
  w=await fresh(); w.eval("currentPage='tenant';tenantView='current';render(); openTenantForm(data.tenants.find(t=>t.id==='s1'))");
  check('編輯表單的起租日、到期日不能改', w.document.querySelector('#f_startDate').disabled && w.document.querySelector('#f_endDate').disabled);
  w.eval("document.querySelector('#f_startDate').value='2026-05-01'; document.querySelector('#f_phone').value='0900'; click('[data-act=\"saveTenant\"]')");
  check('硬改也不會變，其他欄位照常存', w.eval(`${L1}.startDate`)==='2026-06-01' && w.eval(`${T}.phone`)==='0900');
  w.eval("currentPage='tenant';render()");
  const btns=w.eval("[...document.querySelectorAll('.person')[0].querySelectorAll('[data-act]')].map(b=>b.textContent.trim()).join('、')");
  check('房客卡片有：續約、解約、更正；沒有簽新約（合約還在）', /續約/.test(btns) && /解約/.test(btns) && /更正/.test(btns) && !/簽/.test(btns), btns);

  console.log('\n【10】續約');
  w.__alerts.length=0; w.eval("openRenewLease('s1'); $('#rn_end').value='2028-05-31'; $('#rn_rent').value='8000'; click('[data-act=\"doRenewLease\"]')");
  check('到期日改成 2028-05-31，留下續約紀錄', w.eval(`${L1}.endDate`)==='2028-05-31' && w.eval(`leaseRenewals(${L1}).length`)===1);
  const r10=w.eval(`rentPeriods(${L1}).filter(p=>p.from>='2027-05-01'&&p.from<'2027-08-01').map(p=>p.from.slice(0,7)+' '+p.amount).join('、')`);
  check('2027-06 起月租 8,000，之前不變', r10==='2027-05 7500、2027-06 8000、2027-07 8000', r10);
  w.eval("openRenewLease('s1'); $('#rn_end').value='2028-01-31'; click('[data-act=\"doRenewLease\"]')");
  check('新到期日不能早於目前的到期日', w.__alerts.some(a=>a.includes('要晚於目前的到期日')) && w.eval(`${L1}.endDate`)==='2028-05-31');
  w=await fresh(); w.eval(`${L1}.endDate='2026-10-31'; save()`);
  let conf=''; w.confirm=m=>{ conf=m; return true; };
  w.eval("openRenewLease('s1'); $('#rn_end').value='2027-10-31'; $('#rn_rent').value='8000'; click('[data-act=\"doRenewLease\"]')");
  check('續住兩個月後才續約並調價 → 先列出會改到 11、12 月的帳（11 月已收款：不會自動改，列入待確認）', conf.includes('已收款、不會自動改：房租 2026-11-01 ～ 2026-11-30 $7,500 → 合約算出 $8,000') && conf.includes('房租 2026-12-01 那期'), conf.split('\n').slice(2,4).join(' '));
  check('續約後不再是續住，提醒消失', !w.eval(`isHoldover(${L1})`) && !w.eval(`leaseAlert(${L1})`));

  console.log('\n【11】更正（打錯時）');
  w=await fresh(); conf=''; w.confirm=m=>{ conf=m; return true; };
  w.eval("openCorrectLease('s1'); $('#cr_start').value='2026-06-05'; click('[data-act=\"doCorrectLease\"]')");
  check('沒寫原因不能更正', w.__alerts.some(a=>a.includes('請填更正原因')) && w.eval(`${L1}.startDate`)==='2026-06-01');
  w.eval("$('#cr_reason').value='合約上是 6/5'; click('[data-act=\"doCorrectLease\"]')");
  check('更正前列出影響，確認後改好、留下紀錄', conf.includes('起租日 2026-06-01→2026-06-05') && w.eval(`${L1}.startDate`)==='2026-06-05' && w.eval(`leaseCorrections(${L1})[0].reason`)==='合約上是 6/5');
  check('照起租日填的入住日也一起改', w.eval("data.stays.find(s=>s.leaseId==='L_s1').moveIn")==='2026-06-05');

  console.log('\n【12】換房：解約 → 簽新約');
  w=await fresh(); w.__alerts.length=0;
  w.eval("currentPage='tenant';render()");
  check('合約還在時不能簽新約', !w.eval("canSignNew(data.tenants.find(t=>t.id==='s1'))"));
  terminate(w,'2026-12-31');
  check('解約後可以簽新約', w.eval("canSignNew(data.tenants.find(t=>t.id==='s1'))"));
  w.eval("openSignLease('s1')");
  check('起租日預設在解約日隔天、條件帶入上一份', w.eval("$('#sg_startDate').value")==='2027-01-01' && w.eval("$('#sg_rent').value")==='7500' && w.eval("$('#sg_deposit').value")==='15000');
  check('別人合約中的房間不能選', w.eval("document.querySelector('#sg_room option[value=\"room:102\"]').disabled") && !w.eval("document.querySelector('#sg_room option[value=\"room:103\"]').disabled"));
  w.eval("$('#sg_startDate').value='2026-12-15'; $('#sg_room').value='room:103'; click('[data-act=\"doSignLease\"]')");
  check('和舊合約重疊 → 擋下', w.__alerts.some(a=>a.includes('起租日要在上一份合約結束（2026-12-31）之後')));
  w.eval("$('#sg_startDate').value='2027-01-01'; $('#sg_rent').value='6000'; click('[data-act=\"doSignLease\"]')");
  check('簽好 103 新約，成為目前的合約；舊合約還在待結清', w.eval("L(data.tenants.find(t=>t.id==='s1')).roomId")==='room:103' && w.eval("leasesOf('s1').length")===2 && !w.eval(`${L1}.completedAt`));
  const r12=w.eval(`chargesOf(${T}).filter(i=>i.type==='房租'&&i.due>='2026-12-01'&&i.due<'2027-03-01').map(i=>i.due.slice(0,7)+' '+i.amount).join('、')`);
  check('房租：12 月舊合約 7,500，1 月起新合約 6,000', r12==='2026-12 7500、2027-01 6000、2027-02 6000', r12);
  check('兩份押金各自一筆（舊的要退、新的要收）', w.eval(`chargesOf(${T}).filter(i=>i.deposit).map(i=>i.amount).join()`)==='15000,15000');
  readAt(w,'2026-12-31'); moveOut(w,'2026-12-31');
  w.eval("data.meters['room:103']={initial:500,initialDate:'2027-01-01',readings:[]}; data.waterMeters['room:103']={initial:50,initialDate:'2027-01-01',readings:[]}");
  moveIn(w,'2027-01-01','103');
  check('可以放進新合約的 103', w.eval(`${T}.roomId`)==='room:103' && w.eval("data.stays.find(s=>s.roomId==='room:103').leaseId")===w.eval("L(data.tenants.find(t=>t.id==='s1')).id"));

  console.log('\n【13】新增房客 → 接著簽約');
  w=await fresh(); w.eval("currentPage='tenant';render(); click('[data-act=\"newTenant\"]')");
  check('新增表單只有房客資料，沒有合約欄位', !w.document.querySelector('#f_startDate'));
  w.eval("$('#f_name').value='新人'; click('[data-act=\"saveTenant\"]')");
  check('存好後接著打開簽約視窗', !!w.document.querySelector('#sg_startDate') && w.eval("data.tenants.some(t=>t.name==='新人')"));
  w.eval("$('#sg_room').value='room:103'; $('#sg_startDate').value='2027-01-01'; $('#sg_endDate').value='2027-12-31'; $('#sg_rent').value='6500'; $('#sg_deposit').value='13000'; click('[data-act=\"doSignLease\"]')");
  check('合約建立：103、月租 6,500', w.eval("(l=>l.roomId+' '+l.rent)(L(data.tenants.find(t=>t.name==='新人')))")==='room:103 6500');

  const card=(w,no)=>{ w.eval("currentPage='room';render()"); const c=[...w.document.querySelectorAll('.room')].find(r=>r.querySelector('.room-title').textContent.includes(no)); return c?c.textContent.replace(/\s+/g,' '):''; };

  console.log('\n【14】解約日已過、房客還住著 → 提醒移出');
  w=await fresh(); terminate(w,'2026-11-30');
  check('101 卡片：已在 11/30 解約（過了 6 天），請移出並抄表', card(w,'101').includes('已在 2026-11-30 解約（過了 6 天），房客還住著：請移出並抄表'));
  check('Room 頁首列出來，附「移出房客」按鈕', txt(w,'#view').includes('1 位房客已過解約日，還住在房間裡') && !!w.document.querySelector('.hint-box [data-act="removeFromRoom"][data-room="room:101"]'));
  w.eval("currentPage='account';render()"); check('帳款頁也看得到', txt(w,'#view').includes('已過解約日，還住在房間裡'));
  w.eval("currentPage='room';render(); click('.hint-box [data-act=\"removeFromRoom\"]')");
  check('移出視窗的日期預設帶解約日 11/30', w.eval("$('#mo_date').value")==='2026-11-30');
  w.eval("click('[data-act=\"doRemoveFromRoom\"]'); currentPage='room'; render()");
  check('移出後提醒消失', !txt(w,'#view').includes('已過解約日'));
  w=await fresh(); terminate(w,'2026-12-06');
  check('今天就是解約日 → 只提醒搬走時移出（還不算逾期）', card(w,'101').includes('今天是解約日') && !txt(w,'#view').includes('已過解約日'));

  console.log('\n【15】換房途中：還住 101（舊約），已簽 103 新約');
  w=await fresh(); terminate(w,'2026-12-31');
  w.eval("openSignLease('s1'); $('#sg_room').value='room:103'; $('#sg_rent').value='6000'; click('[data-act=\"doSignLease\"]')");
  const c101=card(w,'101'), c103=card(w,'103');
  check('101 卡片顯示「這段入住」的舊合約和解約日', c101.includes('2026-06-01 ～ 2027-05-31') && c101.includes('2026-12-31 解約') && c101.includes('月租金$7,500'), c101.slice(20,110));
  check('101 卡片註明已簽新約 103', c101.includes('已簽新約：103，2027-01-01 起'));
  check('103 卡片：已簽約、預定 2027-01-01 起租、目前住在 101', c103.includes('已簽約') && c103.includes('預定 2027-01-01 起租（還沒入住）') && c103.includes('目前住在 101'), c103.slice(0,90));

  console.log('\n【16】已簽約、過了起租日還沒入住');
  w=await fresh(); w.eval("data.tenants.push({id:'N',name:'晚到的人'}); data.leases.push({id:'LN',tenantId:'N',roomId:'room:103',startDate:'2026-12-01',endDate:'2027-11-30',rent:6500,payCycle:'month',deposit:0,rateChanges:[],rentAdjust:{}}); save()");
  check('103 卡片：已過起租日 5 天，還沒入住', card(w,'103').includes('已過起租日 5 天，還沒入住'));

  console.log('\n【17】住的房間和合約對不上（資料異常）');
  w=await fresh(); w.eval("data.leases.find(l=>l.id==='L_s1').roomId='102'; save(); currentPage='room'; render()");
  check('Room 頁首提醒「王小明 住在 101，但合約是 102」', txt(w,'#view').includes('王小明 住在 101，但合約是 102'));

  console.log('\n【18】換房：舊合約單獨結清、完成（11/30 解約 101 → 12/01 住進 103）');
  w=await fresh(); terminate(w,'2026-11-30'); readAt(w,'2026-11-30'); moveOut(w,'2026-11-30');
  w.eval("openSignLease('s1'); $('#sg_room').value='room:103'; $('#sg_startDate').value='2026-12-01'; $('#sg_endDate').value='2027-11-30'; $('#sg_rent').value='6000'; click('[data-act=\"doSignLease\"]')");
  w.eval("data.meters['room:103']={initial:500,initialDate:'2026-12-01',readings:[]}; data.waterMeters['room:103']={initial:50,initialDate:'2026-12-01',readings:[]}");
  moveIn(w,'2026-12-01','103');
  const NL="L(data.tenants.find(t=>t.id==='s1'))";
  check('已住進 103（新合約）', w.eval(`${T}.roomId`)==='room:103' && w.eval(`${NL}.roomId`)==='room:103');
  w.eval("currentPage='account';render()");
  const sec=()=>{ const h=[...w.document.querySelectorAll('h2')].find(x=>x.textContent.includes('合約已結束、待完成')); return h?h.parentElement.nextElementSibling.nextElementSibling.textContent.replace(/\s+/g,' '):''; };
  check('「合約已結束、待完成」列出 101 舊合約，標「舊合約」、註明目前住在 103', sec().includes('101') && sec().includes('舊合約') && sec().includes('目前住在 103（新合約）'), sec().slice(0,90));
  check('主列表照常看得到他（住 103）', txt(w,'#view').includes('103 王小明'));
  check('舊合約已有新約 → 不給「撤銷解約」', !w.document.querySelector('[data-act="undoTerminateLease"][data-lease="L_s1"]'));
  check('還沒退押金 → 「完成合約」不能按', w.document.querySelector('[data-act="completeLease"][data-lease="L_s1"]').disabled && w.eval("leaseSettle(data.leases.find(l=>l.id==='L_s1')).reasons.join()").includes('押金'));
  w.__alerts.length=0; w.eval("completeLease('L_s1')");
  check('硬按也會被擋，列出原因', w.__alerts.some(a=>a.includes('還不能完成')) && !w.eval(`${L1}.completedAt`));
  w.eval("click('[data-act=\"openAccount\"][data-lease=\"L_s1\"]'); $('#r_kind').value='deposit'; $('#r_kind').dispatchEvent(new Event('change',{bubbles:true}))");
  check('退押金要選哪份合約，預設是點進來的 101 舊合約', !!w.document.querySelector('#r_lease') && w.eval("$('#r_lease').value")==='L_s1' && w.eval("$('#r_deposit').value")==='15000', w.eval("$('#r_lease')&&$('#r_lease').value"));
  const newId=w.eval(`${NL}.id`);
  w.eval(`$('#r_lease').value='${newId}'; $('#r_lease').dispatchEvent(new Event('change',{bubbles:true}))`);
  check('改選 103 新合約 → 押金欄位跟著換（新押金還沒收）', w.eval("$('#r_deposit').value")==='0');
  w.eval("$('#r_lease').value='L_s1'; $('#r_lease').dispatchEvent(new Event('change',{bubbles:true})); click('[data-act=\"addRefund\"]')");
  check('退的是 101 舊合約的押金', w.eval("data.refunds.some(r=>r.kind==='deposit'&&r.leaseId==='L_s1')") && !w.eval(`data.refunds.some(r=>r.leaseId==='${newId}')`));
  const owe18=w.eval("leaseMoney(data.leases.find(l=>l.id==='L_s1')).owe");
  if(owe18>0) w.eval(`recordPayment({id:'p18',tenantId:'s1',date:'2026-12-06',amount:${owe18}}); save()`);
  check('舊合約收齊、押金退了 → 可以完成', w.eval("leaseSettle(data.leases.find(l=>l.id==='L_s1')).ok"), w.eval("leaseSettle(data.leases.find(l=>l.id==='L_s1')).reasons.join('|')"));
  w.eval("closeModal(); completeLease('L_s1')");
  check('完成舊合約 → 房客還是目前房客、住 103', !!w.eval(`${L1}.completedAt`) && !w.eval(`${T}.archived`) && w.eval(`${T}.roomId`)==='room:103');
  w.eval("currentPage='account';render()");
  check('舊合約從「待完成」消失', !txt(w,'#view').includes('合約已結束、待完成'));
  w.eval("currentPage='tenant';tenantView='current';render()");
  check('Tenant 卡片的其他合約：101 已完成，可以「取消完成」', txt(w,'#view').includes('101 2026-06-01～2026-11-30（已完成）') && !!w.document.querySelector('[data-act="undoCompleteLease"][data-lease="L_s1"]'));
  w.eval("undoCompleteLease('L_s1')");
  check('取消完成 → 回到待完成', !w.eval(`${L1}.completedAt`) && w.eval("endedLeases().some(l=>l.id==='L_s1')"));

  const bal=(w,id='s1')=>w.eval(`accountOf(data.tenants.find(t=>t.id==='${id}')).balance`);
  const L1s="data.leases.find(l=>l.id==='L_s1')";

  console.log('\n【19】續住中直接移出房客：房租算到退租日（10/31 到期、住到 12/05）');
  w=await fresh(); w.eval(`${L1s}.endDate='2026-10-31'; save()`);
  const b19=bal(w);
  w.eval("currentPage='room';render(); click('[data-act=\"removeFromRoom\"][data-room=\"room:101\"]')");
  check('移出視窗的退租日預設今天，不是到期日', w.eval("$('#mo_date').value")===w.eval('today()'), w.eval("$('#mo_date').value"));
  check('視窗說明續住中、房租算到退租日', txt(w,'#modalBox').includes('續住中') && txt(w,'#modalBox').includes('房租算到退租日'));
  conf=''; w.confirm=m=>{ conf=m; return false; };
  w.eval("$('#mo_date').value='2026-12-05'; click('[data-act=\"doRemoveFromRoom\"]')");
  check('退租日在過去、會改到帳 → 先列出影響（按取消就不改）', conf.includes('會改到「已經到期」的帳') && conf.includes('2026-12-01 那期：$7,500 → $1,210') && w.eval(`${T}.roomId`)==='room:101', conf.split('\n').filter(x=>x.includes('那期')).join(''));
  w.confirm=()=>true; w.eval("click('[data-act=\"doRemoveFromRoom\"]')");
  check('11 月照收、12 月按比例 1,210（5/31 天）', rent(w).endsWith('10月 7500、11月 7500、12月 1210'), rent(w).split('、').slice(-3).join('、'));
  check('帳款只少了 12 月的 6,290', b19-bal(w)===6290, `${b19} → ${bal(w)}`);
  check('最後一期註明「租約到期後續住」、不足一期可改自訂金額', w.eval(`chargesOf(${T}).some(i=>i.type==='房租'&&i.due==='2026-12-01'&&i.desc.includes('租約到期後續住')&&i.period.partial)`));
  w.eval(`${L1s}.rentAdjust['2026-12-01|2026-12-05']=2000; save()`);
  check('改成自訂金額 2,000', rent(w).endsWith('12月 2000'));
  check('搬出後合約已結束、待完成', w.eval(`tenantState(${T})`)==='movedOut');

  console.log('\n【20】續住中解約：預設今天，不能早於到期日');
  w=await fresh(); w.eval(`${L1s}.endDate='2026-10-31'; save()`);
  w.eval("openTerminateLease('s1')");
  check('解約日預設今天', w.eval("$('#tm_date').value")===w.eval('today()'));
  w.__alerts.length=0; terminate(w,'2026-10-15');
  check('解約日早於到期日 → 擋下', w.__alerts.some(a=>a.includes('不能早於到期日 2026-10-31')) && !w.eval(`${L1s}.terminatedAt`), w.__alerts[0]);
  terminate(w,'2026-12-05');
  check('解約日 12/05 → 12 月按比例 1,210', rent(w).endsWith('11月 7500、12月 1210'), rent(w).split('、').slice(-2).join('、'));

  console.log('\n【21】合約中解約日的範圍');
  w=await fresh(); const end21=w.eval(`${L1s}.endDate`);
  w.__alerts.length=0; terminate(w, w.eval(`addDays('${end21}',1)`));
  check('晚於到期日 → 擋下，請用續約', w.__alerts.some(a=>a.includes('不能晚於到期日') && a.includes('續約')) && !w.eval(`${L1s}.terminatedAt`), w.__alerts[0]);
  conf=''; let nConf=0; w.confirm=m=>{ conf=m; nConf++; return true; };
  terminate(w,'2027-02-15');
  check('只改到還沒到期的帳（明年 2/15 解約）→ 不用確認', nConf===0 && w.eval(`${L1s}.terminatedAt`)==='2027-02-15');
  w=await fresh(); const b21=bal(w); conf=''; w.confirm=m=>{ conf=m; return false; };
  terminate(w,'2026-09-30');
  check('解約日在過去 → 列出影響、提醒還住著（按取消就不改）', conf.includes('已收款、不會自動改：房租 2026-10-01 ～ 2026-10-31 $7,500 → 合約已不含這筆') && conf.includes('還住在 101') && !w.eval(`${L1s}.terminatedAt`), conf.split('\n').slice(0,4).join(' '));
  w.confirm=()=>true; terminate(w,'2026-09-30');
  check('確定後 → 已收款的 10、11 月房租列入待確認（合約已不含這筆）', w.eval(`pendingOf(${T}).filter(x=>!x.want&&x.row.kind==='rent').map(x=>x.row.dueDate).join()`)==='2026-10-01,2026-11-01', w.eval(`pendingOf(${T}).map(x=>x.row.dueDate).join()`));
  w.eval("currentPage='account';render()");
  check('帳款卡片標「合約變更待確認 2」', txt(w,'#view').includes('合約變更待確認 2'));
  w.eval("openAccount('s1')");
  check('帳款視窗列出待確認清單，每筆有「改成新的」「保持不變」', txt(w,'#modalBox').includes('合約變更待確認') && txt(w,'#modalBox').includes('合約已不含這筆') && w.document.querySelectorAll('[data-act="applyPending"]').length===2 && w.document.querySelectorAll('[data-act="keepPending"]').length===2);
  conf=''; w.confirm=m=>{ conf=m; return true; }; w.eval("click('[data-act=\"applyPending\"]')");
  check('10 月「改成新的」→ 先說明已收的 7,500 會變成未沖銷收款', conf.includes('房租 2026-10-01 ～ 2026-10-31 $7,500 → 合約已不含這筆') && conf.includes('$7,500 會變成未沖銷收款'), conf.split('\n').slice(0,4).join(' '));
  check('拿掉 10 月 → 剩 1 筆待確認，出現未沖銷收款 7,500', w.document.querySelectorAll('[data-act="applyPending"]').length===1 && w.eval(`creditOf(${T})`)===7500, w.eval(`creditOf(${T})`));
  w.eval("click('[data-act=\"keepPending\"]')");
  check('11 月「保持不變」→ 不再列出，記成不跟著合約更新', !txt(w,'#modalBox').includes('合約變更待確認') && w.eval("data.charges.some(c=>c.frozen&&c.dueDate==='2026-11-01')"));
  check('房租停在 9 月；11 月照原本收 7,500', rent(w).endsWith('09月 7500') && bal(w)===b21-22500+7500, `${b21} → ${bal(w)}`);


  console.log('\n【22】還沒起租就解約（取消合約）：押金只算已收的');
  w=await fresh(); w.confirm=()=>true;
  w.eval("data.tenants.push({id:'C',name:'取消二號'}); data.leases.push({id:'LC',tenantId:'C',roomId:'room:103',startDate:'2027-01-01',endDate:'2027-12-31',rent:7000,payCycle:'month',deposit:14000,rateChanges:[],rentAdjust:{}}); save()");
  const C="data.tenants.find(t=>t.id==='C')";
  terminate(w,'2026-12-05',0,'C');
  check('押金沒收過 → 不列應收', !w.eval(`chargesOf(${C}).some(i=>i.deposit)`));
  check('可以直接完成合約', w.eval(`settleStatus(${C}).ok`), w.eval(`settleStatus(${C}).reasons.join('|')`));
  w.eval("recordPayment({id:'pc',tenantId:'C',leaseId:'LC',date:'2026-12-01',amount:5000},5000); save()");
  check('只收了 5,000 押金 → 押金列 5,000（用退押金處理）', w.eval(`chargesOf(${C}).filter(i=>i.deposit).map(i=>i.amount).join()`)==='5000' && !w.eval(`settleStatus(${C}).ok`));
  w.eval("recordRefund({id:'rc',tenantId:'C',leaseId:'LC',kind:'deposit',date:'2026-12-06',deposit:5000,deduct:5000,deductNote:'訂金不退',offset:0,payout:0}); save()");
  check('押金 5,000 全部扣下當違約 → 可以完成', w.eval(`settleStatus(${C}).ok`), w.eval(`settleStatus(${C}).reasons.join('|')`));

  console.log('\n【23】合約期間不能重疊（同一位房客、同一間房）');
  const signX=(w,room,start,end)=>(room=RID(room), w.eval(`data.tenants.push({id:'X',name:'陳小姐'}); save(); openSignLease('X'); $('#sg_room').value='${room}'; $('#sg_startDate').value='${start}'; $('#sg_endDate').value='${end}'; $('#sg_rent').value='8000'; click('[data-act="doSignLease"]')`));
  // 換房後更正新合約的起租日
  w=await fresh(); w.confirm=()=>true; terminate(w,'2026-11-30'); readAt(w,'2026-11-30'); moveOut(w,'2026-11-30');
  w.eval("openSignLease('s1'); $('#sg_room').value='room:103'; $('#sg_startDate').value='2026-12-01'; $('#sg_endDate').value='2027-11-30'; $('#sg_rent').value='6000'; click('[data-act=\"doSignLease\"]')");
  moveIn(w,'2026-12-01','103'); w.__alerts.length=0;
  w.eval("openCorrectLease('s1'); $('#cr_start').value='2026-10-01'; $('#cr_reason').value='test'; click('[data-act=\"doCorrectLease\"]')");
  check('更正 103 新合約起租日到 10/01（和 101 舊合約重疊）→ 擋下', w.__alerts.some(a=>a.includes('不能更正：起租日要在上一份合約結束（2026-11-30）之後')) && w.eval(`L(${T}).startDate`)==='2026-12-01', w.__alerts[0]);
  // 舊房客解約搬走、新房客住進 101 → 不能撤銷舊房客的解約
  w=await fresh(); w.confirm=()=>true; terminate(w,'2026-11-30'); readAt(w,'2026-11-30'); moveOut(w,'2026-11-30');
  signX(w,'101','2026-12-01','2027-11-30'); moveIn(w,'2026-12-01','101','X');
  check('新房客陳小姐住進 101', w.eval("data.tenants.find(t=>t.id==='X').roomId")==='room:101');
  w.__alerts.length=0; w.eval("undoTerminateLease('s1','L_s1')");
  check('不能撤銷舊房客的解約', w.__alerts.some(a=>a.includes('不能撤銷解約') && a.includes('101 從 2026-12-01 起是「陳小姐」的合約')) && w.eval(`${L1s}.terminatedAt`)==='2026-11-30', w.__alerts[0]);
  // 合約自然結束 → 不能續約
  w=await fresh(); w.eval(`${L1s}.endDate='2026-10-31'; save()`); moveOut(w,'2026-10-31');
  check('自然結束的合約不給續約', !w.eval(`canRenew(${L1s})`));
  w.__alerts.length=0; w.eval("openRenewLease('s1')");
  check('硬按會提示改用「簽新約」', w.__alerts.some(a=>a.includes('簽新約')) && !w.document.querySelector('#modal:not(.hidden) #rn_end'));
  // 合約中續約，房間已經和下一位簽約 → 擋下
  w=await fresh(); signX(w,'101','2027-06-01','2028-05-31');
  check('下一位陳小姐簽了 101（2027-06-01 起）', w.eval("leasesOf('X').length")===1);
  w.__alerts.length=0; w.eval("openRenewLease('s1'); $('#rn_end').value='2028-05-31'; click('[data-act=\"doRenewLease\"]')");
  check('王小明續約到 2028 → 擋下', w.__alerts.some(a=>a.includes('不能續約到 2028-05-31') && a.includes('陳小姐')) && w.eval(`${L1s}.endDate`)==='2027-05-31', w.__alerts[0]);
  // 續住中的房間不能幫別人簽約
  w=await fresh(); w.eval(`${L1s}.endDate='2026-10-31'; save()`);
  const why=w.eval("newLeaseBlock({id:'X'},{roomId:'room:101',startDate:'2027-01-01',endDate:'2027-12-31'})");
  check('101 王小明續住中 → 不能簽 101 給別人', why.includes('續住中、還沒約定搬出日），請先幫他解約'), why);
  // 撤銷解約也先列出影響
  w=await fresh(); w.confirm=()=>true; terminate(w,'2026-09-30'); w.eval(`pendingOf(${T}).forEach(x=>applyPending(${T},x.row.id)); save()`);
  conf=''; w.confirm=m=>{ conf=m; return false; }; w.eval("undoTerminateLease('s1')");
  check('撤銷過去的解約 → 先列出影響（按取消就不改）', conf.includes('會改到「已經到期」的帳') && conf.includes('2026-10-01 那期：（沒有） → $7,500') && w.eval(`${L1s}.terminatedAt`)==='2026-09-30', conf.split('\n').find(x=>x.includes('10-01'))||'');

  console.log('\n【24】年繳期中續約、先簽下一位、退押金時機、入住／退租日期');
  const rents=w=>w.eval(`chargesOf(${T}).filter(i=>i.type==='房租').map(i=>i.due+' '+i.amount).join('、')`);
  w=await fresh(); w.confirm=()=>true; w.eval(`Object.assign(${L1s},{payCycle:'year',endDate:'2026-12-31'}); save()`);
  check('年繳 6/1～12/31：一期不足一年，7 個月 52,500', rents(w)==='2026-06-01 52500', rents(w));
  w.eval("openRenewLease('s1'); $('#rn_end').value='2027-12-31'; $('#rn_rent').value='8000'; click('[data-act=\"doRenewLease\"]')");
  check('續約到 2027/12/31、月租 8,000 → 原合約那期不變，1/1 起重新一年一期用新價', rents(w)==='2026-06-01 52500、2027-01-01 96000', rents(w));
  w=await fresh(); w.confirm=()=>true; w.eval(`Object.assign(${L1s},{payCycle:'year',endDate:'2026-11-30'}); save()`);
  w.eval("openRenewLease('s1'); $('#rn_end').value='2027-11-30'; $('#rn_rent').value='8000'; click('[data-act=\"doRenewLease\"]')");
  check('你的例子：6/1～11/30 續約、12/1 起 8,000 → 12/1 那期就是新價', rents(w)==='2026-06-01 45000、2026-12-01 96000', rents(w));

  w=await fresh(); w.confirm=()=>true; terminate(w,'2026-12-31');
  w.eval("data.tenants.push({id:'X',name:'陳小姐'}); save(); openSignLease('X')");
  const opt101=()=>w.document.querySelector('#sg_room option[value="room:101"]');
  check('起租日在 12/31 以前 → 101 選不到，註明王小明的合約到 12/31', opt101().disabled && opt101().textContent.includes('王小明 的合約到 2026-12-31'), opt101().textContent);
  w.eval("$('#sg_startDate').value='2027-01-01'; $('#sg_startDate').dispatchEvent(new Event('change',{bubbles:true}))");
  check('起租日改成 1/1 → 101 可以選', !opt101().disabled);
  w.eval("$('#sg_room').value='room:101'; $('#sg_endDate').value='2027-12-31'; $('#sg_rent').value='8000'; click('[data-act=\"doSignLease\"]')");
  check('先簽好陳小姐 101（1/1 起）', w.eval("L(data.tenants.find(t=>t.id==='X')).roomId")==='room:101');
  w=await fresh(); w.eval(`${L1s}.endDate='2026-10-31'; data.tenants.push({id:'X',name:'陳小姐'}); save(); openSignLease('X'); $('#sg_startDate').value='2027-01-01'; $('#sg_startDate').dispatchEvent(new Event('change',{bubbles:true}))`);
  check('王小明續住中 → 101 選不到，註明請先解約', opt101().disabled && opt101().textContent.includes('續住中，請先解約'), opt101().textContent);

  w=await fresh(); w.eval("openAccount('s1')");
  const depOpt=()=>w.document.querySelector('#r_kind option[value="deposit"]');
  check('合約中、還住著 → 不能選「退還押金」，說明原因', depOpt().disabled && txt(w,'#modalBox').includes('押金還不能退：合約到 2027-05-31 還沒結束'), txt(w,'.refund-box').match(/押金還不能退[^。]*/)?.[0]);
  w.__alerts.length=0; w.eval("$('#r_kind').value='deposit'; click('[data-act=\"addRefund\"]')");
  check('硬按也會擋', w.__alerts.some(a=>a.startsWith('押金還不能退')) && !w.eval("data.refunds.some(r=>r.tenantId==='s1')"));
  w.confirm=()=>true; terminate(w,'2026-12-31'); w.eval("openAccount('s1')");
  check('解約日 12/31 還沒到 → 還是不能退', depOpt().disabled && txt(w,'#modalBox').includes('2026-12-31 才解約'));
  w.eval("undoTerminateLease('s1')"); terminate(w,'2026-12-06'); w.eval("openAccount('s1')");
  check('解約日今天、但還住著 → 不能退', depOpt().disabled && txt(w,'#modalBox').includes('還住在 101'));
  moveOut(w,'2026-12-06'); w.eval("openAccount('s1')");
  check('解約日到了、搬出了 → 可以退押金', !depOpt().disabled);

  w=await fresh(); w.confirm=()=>true;
  w.eval("data.tenants.push({id:'N',name:'新人'}); data.leases.push({id:'LN',tenantId:'N',roomId:'room:103',startDate:'2026-12-10',endDate:'2027-12-09',rent:7000,payCycle:'month',deposit:0,rateChanges:[],rentAdjust:{}}); save()");
  terminate(w,'2026-12-20',0,'N'); w.__alerts.length=0; moveIn(w,'2026-12-25','103','N');
  check('入住日晚於解約日 → 擋下', w.__alerts.some(a=>a.includes('入住日不能晚於合約最後一天 2026-12-20（解約日）')) && !w.eval("data.tenants.find(t=>t.id==='N').roomId"), w.__alerts[0]);
  w=await fresh(); w.eval("data.tenants.push({id:'N',name:'新人'}); data.leases.push({id:'LN',tenantId:'N',roomId:'room:103',startDate:'2027-01-20',endDate:'2028-01-19',rent:7000,payCycle:'month',deposit:0,rateChanges:[],rentAdjust:{}}); save()");
  conf=''; w.confirm=m=>{ conf=m; return false; }; moveIn(w,'2026-12-01','103','N');
  check('入住日比起租日早 50 天 → 先確認（取消就不放入）', conf.includes('比合約起租日 2027-01-20 早 50 天') && conf.includes('不收房租') && !w.eval("data.tenants.find(t=>t.id==='N').roomId"), conf.split('\n')[0]);
  w.confirm=()=>true; moveIn(w,'2026-12-01','103','N');
  check('確定 → 放入 103，房租還是從 1/20 起算', w.eval("data.tenants.find(t=>t.id==='N').roomId")==='room:103' && w.eval("chargesOf(data.tenants.find(t=>t.id==='N')).find(i=>i.type==='房租').due")==='2027-01-20');
  w=await fresh(); w.__alerts.length=0; moveOut(w,'2026-12-20');
  check('退租日填未來 → 擋下，房客還在 101', w.__alerts.some(a=>a.includes('退租日不能晚於今天')) && w.eval(`${T}.roomId`)==='room:101', w.__alerts[0]);

  console.log('\n【25】續約時改繳費週期、水電收費方式（從續約起算日生效）');
  const renew=(w,end,rent,cyc,um)=>w.eval(`openRenewLease('s1'); $('#rn_end').value='${end}'; $('#rn_rent').value='${rent}'; $('#rn_payCycle').value='${cyc}'; $('#rn_utilMode').value='${um}'; click('[data-act="doRenewLease"]')`);
  w=await fresh(); w.confirm=()=>true;
  w.eval("openRenewLease('s1')");
  check('續約視窗有繳費週期、水電收費方式，預設帶目前的（月繳、每月 5 號）', w.eval("$('#rn_payCycle').value")==='month' && w.eval("$('#rn_utilMode').value")==='monthly');
  renew(w,'2028-05-31','','year','withRent');
  const r25=rents(w);
  check('續約前照月繳（到 2027-05 那期），2027-06-01 起年繳一期 90,000', r25.includes('2027-05-01 7500、2027-06-01 90000') && !r25.includes('2027-07-01'), r25.split('、').slice(-3).join('、'));
  check('Tenant 卡片：目前月繳，註明 2027-06-01 起年繳', (w.eval("currentPage='tenant';tenantView='current';render()"), txt(w,'#view').includes('月繳（2027-06-01 起年繳）')) && txt(w,'#view').includes('每月結算（每月抄表）（2027-06-01 起跟房租一起收）'));
  check('續約紀錄寫出改了什麼', txt(w,'#view').includes('續到 2028-05-31（年繳）（水電跟房租一起收）'));
  check('續約前的水電照每月 5 號收', w.eval(`chargesOf(${T}).filter(i=>i.type==='電費').every(i=>i.due.endsWith('-05'))`));
  w=await fresh(); w.confirm=()=>true; w.eval(`${L1s}.endDate='2026-10-31'; save()`);
  renew(w,'2027-10-31','8000','quarter','withRent');
  const r25b=rents(w);
  check('續住中續約改季繳：11/01 起一季一期 24,000', r25b.includes('2026-10-01 7500、2026-11-01 24000、2027-02-01 24000'), r25b.split('、').slice(4,7).join('、'));
  const due25=w.eval(`chargesOf(${T}).filter(i=>i.type==='電費').map(i=>i.reading.date+'→'+i.due).join(' ')`);
  check('11/01 起算的水電（12/01 抄表）→ 跟下一期房租 2027-02-01 一起收；10 月的用電（11/01 抄表）照 11/05', due25.includes('2026-12-01→2027-02-01') && due25.includes('2026-11-01→2026-11-05'), due25.split(' ').slice(-3).join(' '));

  console.log('\n【26】年繳到期後續住：按月收；續約改年繳 → 續住那段追溯');
  w=await fresh(); w.confirm=()=>true; w.eval(`Object.assign(${L1s},{payCycle:'year',endDate:'2026-10-31'}); save()`);
  check('6/1～10/31 一期（5 個月），續住 11/1、12/1 各一個月 7,500，多列下一期 1/1（還沒到期）', rents(w)==='2026-06-01 37500、2026-11-01 7500、2026-12-01 7500、2027-01-01 7500', rents(w));
  check('續住那幾期註明月繳、續住中', w.eval(`chargesOf(${T}).filter(i=>i.type==='房租'&&i.due>='2026-11-01').every(i=>i.desc.includes('（月繳）')&&i.desc.includes('續住中'))`));
  conf=''; w.confirm=m=>{ conf=m; return true; };
  w.eval("openRenewLease('s1'); $('#rn_end').value='2027-10-31'; click('[data-act=\"doRenewLease\"]')");
  check('續約照年繳 → 11/1 起追溯成一期年繳 90,000，續約前先列出影響', rents(w)==='2026-06-01 37500、2026-11-01 90000' && (conf.includes('2026-11-01 那期：$7,500 → $90,000') || conf.includes('已收款、不會自動改：房租 2026-11-01 ～ 2026-11-30 $7,500 → 合約算出 $90,000'))
    && (conf.includes('2026-12-01 那期：$7,500 → （取消）') || conf.includes('已收款、不會自動改：房租 2026-12-01 ～ 2026-12-31 $7,500 → 合約已不含這筆')), rents(w) + '｜' + conf.split('\n').filter(x=>x.includes('2026-1')).join(' '));
  w=await fresh(); w.eval(`Object.assign(${L1s},{payCycle:'quarter',endDate:'2026-10-31'}); save()`); moveOut(w,'2026-11-20');
  check('季繳續住到 11/20 搬走 → 11 月按比例（20/30）', rents(w).endsWith('2026-11-01 5000'), rents(w).split('、').pop());

  console.log('\n【27】修改解約日；最後一期的自訂金額要不要保留');
  const lastRent=w=>w.eval(`(ps=>ps[ps.length-1].key+' '+ps[ps.length-1].amount)(rentPeriods(${L1s}))`);
  w=await fresh(); w.confirm=()=>true; terminate(w,'2026-12-15'); w.eval(`${L1s}.rentAdjust['2026-12-01|2026-12-15']=3000; save()`);
  check('12/15 解約，最後一期自訂 3,000', lastRent(w)==='2026-12-01|2026-12-15 3000');
  w.eval("currentPage='tenant';tenantView='current';render()");
  check('Tenant 卡片有「修改解約日」', !!w.document.querySelector('[data-act="terminateLease"][data-lease="L_s1"]'));
  w.eval("click('[data-act=\"terminateLease\"][data-lease=\"L_s1\"]')");
  check('視窗帶入原本的解約日', txt(w,'#modalBox').includes('修改解約日') && w.eval("$('#tm_date').value")==='2026-12-15');
  let asks=[]; w.confirm=m=>{ asks.push(m); return true; };
  w.eval("$('#tm_date').value='2026-12-20'; click('[data-act=\"doTerminateLease\"]')");
  check('改成 12/20 → 先問自訂金額，預設（確定）改用新的建議金額 4,839', asks[0].includes('最後一期原本自訂 $3,000（2026-12-01 ～ 2026-12-15）') && asks[0].includes('按比例建議 $4,839') && lastRent(w)==='2026-12-01|2026-12-20 4839', lastRent(w));
  check('舊的自訂金額刪掉（改回 12/15 也不會又冒出來）', !w.eval(`'2026-12-01|2026-12-15' in ${L1s}.rentAdjust`));
  w.eval(`${L1s}.rentAdjust['2026-12-01|2026-12-20']=3000; save()`);
  w.confirm=m=>!m.startsWith('最後一期原本自訂'); w.eval("openTerminateLease('s1','L_s1'); $('#tm_date').value='2026-12-25'; click('[data-act=\"doTerminateLease\"]')");
  check('按「取消」→ 保留 3,000，搬到新的最後一期 12/01～12/25', lastRent(w)==='2026-12-01|2026-12-25 3000', lastRent(w));
  check('解約日改好（12/25）', w.eval(`${L1s}.terminatedAt`)==='2026-12-25');
  w.__alerts.length=0; w.eval("openTerminateLease('s1','L_s1'); $('#tm_date').value='2027-06-30'; click('[data-act=\"doTerminateLease\"]')");
  check('改到到期日之後 → 擋下', w.__alerts.some(a=>a.includes('不能晚於到期日')) && w.eval(`${L1s}.terminatedAt`)==='2026-12-25');
  // 換房後，舊合約的解約日還是可以改（撤銷解約不行）
  w=await fresh(); w.confirm=()=>true; terminate(w,'2026-11-30'); readAt(w,'2026-11-28'); moveOut(w,'2026-11-28');
  w.eval("openSignLease('s1'); $('#sg_room').value='room:103'; $('#sg_startDate').value='2026-12-01'; $('#sg_endDate').value='2027-11-30'; $('#sg_rent').value='6000'; click('[data-act=\"doSignLease\"]')");
  w.eval("currentPage='account';render()");
  check('「合約已結束、待完成」的舊合約有「修改解約日」、沒有「撤銷解約」', !!w.document.querySelector('[data-act="terminateLease"][data-lease="L_s1"]') && !w.document.querySelector('[data-act="undoTerminateLease"][data-lease="L_s1"]'));
  w.eval("click('[data-act=\"terminateLease\"][data-lease=\"L_s1\"]'); $('#tm_date').value='2026-11-28'; click('[data-act=\"doTerminateLease\"]')");
  check('舊合約解約日改成 11/28 → 11 月按 28/30', w.eval(`${L1s}.terminatedAt`)==='2026-11-28' && lastRent(w)==='2026-11-01|2026-11-28 7000', lastRent(w));
  w.__alerts.length=0; w.eval("openTerminateLease('s1','L_s1'); $('#tm_date').value='2026-12-05'; click('[data-act=\"doTerminateLease\"]')");
  check('改到 12/05 會和 103 新約重疊 → 擋下', w.__alerts.some(a=>a.includes('不能改到 2026-12-05')) && w.eval(`${L1s}.terminatedAt`)==='2026-11-28', w.__alerts[0]);

  console.log('\n【28】解約日當天還住著不算結束；續住中提醒下一期；舊合約也能更正');
  w=await fresh(); w.confirm=()=>true; terminate(w,'2026-12-06');
  w.eval("currentPage='account';render()");
  check('解約日當天還住著 → 不在「合約已結束、待完成」', !txt(w,'#view').includes('合約已結束、待完成') && !w.eval(`leaseEnded(${L1s})`));
  check('完成合約的原因不會寫「才解約」，只寫還住著', (r=>!r.includes('才解約') && r.includes('還住在 101'))(w.eval(`leaseSettle(${L1s}).reasons.join('|')`)), w.eval(`leaseSettle(${L1s}).reasons.join('|')`));
  check('房間還是他的（別人不能住進來）', w.eval("roomHolder('room:101','X')?.id")==='L_s1');
  readAt(w,'2026-12-06'); moveOut(w,'2026-12-06'); w.eval("currentPage='account';render()");
  check('當天搬出 → 列在「合約已結束、待完成」', txt(w,'#view').includes('合約已結束、待完成'));
  w.eval("openAccount('s1','L_s1')");
  check('當天就可以退押金', !w.document.querySelector('#r_kind option[value="deposit"]').disabled);

  w=await fresh(); w.eval(`${L1s}.endDate='2026-10-31'; propSettings().remindDaysBefore=30; save()`);
  const up=w.eval(`(r=>r.upcoming?r.upcoming.items.map(i=>i.type+' '+i.due).join():'')(remindersOf(${T}, accountOf(${T})))`);
  check('續住中：下一期 2027-01-01 列成還沒到期，「即將到期」提醒出現', up.includes('房租 2027-01-01'), up);
  moveOut(w,'2026-12-06');
  check('搬走後，下一期就消失（12 月按比例）', !rents(w).includes('2027-01-01') && rents(w).endsWith('2026-12-01 1452'), rents(w).split('、').pop());

  w=await fresh(); w.confirm=()=>true; terminate(w,'2026-11-30'); readAt(w,'2026-11-30'); moveOut(w,'2026-11-30');
  w.eval("openSignLease('s1'); $('#sg_room').value='room:103'; $('#sg_startDate').value='2026-12-01'; $('#sg_endDate').value='2027-11-30'; $('#sg_rent').value='6000'; click('[data-act=\"doSignLease\"]')");
  w.eval("currentPage='account';render()");
  check('「待完成」的舊合約卡片有「更正」', !!w.document.querySelector('[data-act="correctLease"][data-lease="L_s1"]'));
  w.eval("currentPage='tenant';tenantView='current';render()");
  check('Tenant 卡片「其他合約」也有「更正」', !!w.document.querySelector('[data-act="correctLease"][data-lease="L_s1"]'));
  w.eval("click('[data-act=\"correctLease\"][data-lease=\"L_s1\"]'); $('#cr_start').value='2026-06-05'; $('#cr_reason').value='合約上是 6/5'; click('[data-act=\"doCorrectLease\"]')");
  check('更正舊合約起租日 → 6/05，新合約不受影響', w.eval(`${L1s}.startDate`)==='2026-06-05' && w.eval(`L(${T}).startDate`)==='2026-12-01');
  w.__alerts.length=0; w.eval("openCorrectLease('s1','L_s1'); $('#cr_end').value='2026-11-15'; $('#cr_reason').value='x'; click('[data-act=\"doCorrectLease\"]')");
  check('到期日改得比解約日 11/30 早 → 擋下', w.__alerts.some(a=>a.includes('到期日不能早於解約日 2026-11-30')) && w.eval(`${L1s}.endDate`)==='2027-05-31', w.__alerts[0]);
  w.eval(`${L1s}.completedAt='2026-12-06'; save()`); w.__alerts.length=0; w.eval("openCorrectLease('s1','L_s1')");
  check('已完成的合約不能更正，要先取消完成', w.__alerts.some(a=>a.includes('先「取消完成」')));

  console.log('\n【29】已經入住的合約：解約日不能早於起租日（打錯年份）');
  w=await fresh(); w.confirm=()=>true; const b29=bal(w); w.__alerts.length=0;
  terminate(w,'2025-12-31');
  check('解約日 2025-12-31（早於起租日 6/1）→ 擋下，帳不變', w.__alerts.some(a=>a.includes('解約日不能早於起租日 2026-06-01')) && !w.eval(`${L1s}.terminatedAt`) && bal(w)===b29, w.__alerts[0]);
  w.eval("openTerminateLease('s1')");
  check('解約視窗的日期最早只能選起租日', w.eval("$('#tm_date').min")==='2026-06-01' && !txt(w,'#modalBox').includes('取消合約'));
  terminate(w,'2026-11-30'); w.__alerts.length=0; w.eval("openTerminateLease('s1','L_s1'); $('#tm_date').value='2025-11-30'; click('[data-act=\"doTerminateLease\"]')");
  check('修改解約日也一樣擋', w.__alerts.some(a=>a.includes('解約日不能早於起租日')) && w.eval(`${L1s}.terminatedAt`)==='2026-11-30');

  console.log('\n【30】刪除、補登抄表：先列出會改到哪些帳（含已結清的）');
  w=await fresh(); w.confirm=()=>true; terminate(w,'2026-11-15'); readAt(w,'2026-11-15'); moveOut(w,'2026-11-15');
  settleUp(w,'s1','L_s1'); w.eval("completeLease('L_s1')");
  check('王小明已結清、移到歷史', w.eval(`${T}.archived`) && w.eval(`settleStatus(${T}).net`)===0);
  conf=''; w.confirm=m=>{ conf=m; return false; };
  w.eval("deleteReading('elec','room:101','xmeters2026-11-15')");
  check('刪除 11/15 抄表 → 先列出王小明（已歸檔）的電費變化和警告；按取消不刪', conf.includes('刪除 101 2026-11-15 的抄表紀錄') && conf.includes('王小明（已歸檔）：電費合計') && conf.includes('已經結清') && w.eval("data.meters['room:101'].readings.some(r=>r.id==='xmeters2026-11-15')"), conf.split('\n').slice(0,3).join(' '));
  w=await fresh(); w.eval("currentPage='meter';render()");
  conf=''; let n30=0; w.confirm=m=>{ conf=m; n30++; return false; };
  w.eval("$('#md_elec_0').value='2026-08-15'; $('#mv_elec_0').value=String(data.meters['room:101'].readings.filter(r=>r.date<'2026-08-15').sort((a,b)=>a.date<b.date?-1:1).pop().value+20); addReading('elec','room:101')");
  check('補登在兩筆舊抄表中間 → 先列出影響（按取消不補登）', conf.includes('補登 101 2026-08-15 的抄表') && conf.includes('王小明：') && !w.eval("data.meters['room:101'].readings.some(r=>r.date==='2026-08-15')"), conf.split('\n')[2]);
  n30=0; w.eval("$('#md_elec_0').value='2026-12-06'; $('#mv_elec_0').value='99999'; addReading('elec','room:101')");
  check('一般抄表（最新日期）→ 不用確認', n30===0 && w.eval("data.meters['room:101'].readings.some(r=>r.date==='2026-12-06')"));

  console.log('\n【31】換房後：報表、對帳的房號算在當時的房間；簽約視窗提示要改起租日');
  w=await fresh(); w.confirm=()=>true; terminate(w,'2026-11-30',3000); readAt(w,'2026-11-30'); moveOut(w,'2026-11-30');
  w.eval("openSignLease('s1'); $('#sg_room').value='room:103'; $('#sg_startDate').value='2026-12-01'; $('#sg_endDate').value='2027-11-30'; $('#sg_rent').value='6000'; click('[data-act=\"doSignLease\"]')");
  w.eval("data.meters['room:103']={initial:500,initialDate:'2026-12-01',readings:[]}; data.waterMeters['room:103']={initial:50,initialDate:'2026-12-01',readings:[]}");
  moveIn(w,'2026-12-01','103');
  check('已換到 103', w.eval(`${T}.roomId`)==='room:103');
  const fee31=b=>w.eval(`reportEntries('${b}').filter(e=>e.sub==='違約金').map(e=>e.room).join()`);
  check('報表（按應收日、權責）：101 的違約金算在 101', fee31('due')==='room:101' && fee31('accrual')==='room:101', fee31('due'));
  w.eval("recordPayment({id:'p31',tenantId:'s1',date:'2026-12-06',amount:20000}); save()");
  check('報表（現金）：收到的違約金也算在 101', fee31('cash')==='room:101', fee31('cash'));
  const desc31=id=>w.eval(`(bankFlows().find(f=>f.id==='${id}')||{}).desc||''`);
  check('對帳流水帳：換房前（7/3）的收款標 101，押金標 101 合約', desc31('p02').startsWith('101 ') && desc31('pd1').startsWith('101 '), desc31('p02'));
  check('換房後（12/6）的收款先付清 101 的欠款、再付 103 → 標「101、103」', desc31('p31').startsWith('101、103 '), desc31('p31'));

  w=await fresh(); w.confirm=()=>true; terminate(w,'2026-12-31');
  w.eval("data.tenants.push({id:'X',name:'陳小姐'}); save(); openSignLease('X')");
  check('簽約視窗：101 灰色，提示起租日改成 2027-01-01 以後就可以選', txt(w,'#sg_hint').includes('101：王小明 的合約到 2026-12-31，起租日改成 2027-01-01 以後就可以選') && opt101().disabled, txt(w,'#sg_hint').slice(0,80));
  w.eval("click('[data-act=\"signPickRoom\"][data-room=\"room:101\"]')");
  check('按提示的按鈕 → 起租日 2027-01-01、到期日 2027-12-31、選好 101', w.eval("$('#sg_startDate').value")==='2027-01-01' && w.eval("$('#sg_endDate').value")==='2027-12-31' && w.eval("$('#sg_room').value")==='room:101' && !txt(w,'#sg_hint').includes('101：'));

  // 6d 修正：只提示快空出來的房間（約定解約、或起租日後 2 個月內到期）；別人的合約還很久的，選單灰色、註明到哪天，不提示
  {
  w=await fresh(); w.confirm=()=>true;
  const LS1=w.eval("data.leases.find(l=>l.tenantId==='s1'&&!l.terminatedAt).id");
  const signHint=(endS1)=>{ w.eval(`data.leases.find(l=>l.id==='${LS1}').endDate='${endS1}'; save(); closeModal(); if(!data.tenants.some(t=>t.id==='X')) data.tenants.push({id:'X',name:'陳小姐'}); openSignLease('X')`); return txt(w,'#sg_hint'); };
  const stX=w.eval('today()'), inX1=w.eval(`addDays(addMonths('${stX}',1),0)`), inX6=w.eval(`addMonths('${stX}',6)`);
  let h=signHint(inX1);
  check('別人的合約 1 個月內到期（沒解約）：提示可以先簽、有按鈕', h.includes(`101：王小明 的合約到 ${inX1}`) && !!w.document.querySelector('[data-act="signPickRoom"][data-room="room:101"]'), h.slice(0,80));
  h=signHint(inX6);
  check('別人的合約還有半年：不提示 101，選單裡 101 灰色、註明合約到哪天', !h.includes('101：') && opt101().disabled && opt101().textContent.includes(`合約到 ${inX6}`), h.slice(0,80)+'｜'+opt101().textContent);
  w.eval(`$('#sg_startDate').value=addMonths('${inX6}',-1); updateSignRooms()`);
  check('起租日改到 101 到期前 1 個月：又出現提示', txt(w,'#sg_hint').includes(`101：王小明 的合約到 ${inX6}`), txt(w,'#sg_hint').slice(0,80));
  w.eval(`$('#sg_startDate').value='${stX}'; $('#sg_endDate').value=addDays(addMonths('${stX}',12),-1); updateSignRooms()`);
  const freeX=w.eval("[...document.querySelectorAll('#sg_room option')].filter(o=>o.value&&!o.disabled).length");
  check('選了空房：提示不受影響（只看房間是不是快空出來）', freeX>0 && (w.eval("$('#sg_room').value=[...document.querySelectorAll('#sg_room option')].find(o=>o.value&&!o.disabled).value"), !txt(w,'#sg_hint').includes('101：')));

  }
  console.log('\n【32】抄表：交接空檔標示、編輯抄表、日期與度數檢查');
  w=await fresh(); w.confirm=()=>true; terminate(w,'2026-11-30'); readAt(w,'2026-11-30'); moveOut(w,'2026-11-30');
  w.eval("data.tenants.push({id:'X',name:'陳小姐'}); save(); openSignLease('X'); $('#sg_room').value='room:101'; $('#sg_startDate').value='2026-12-01'; $('#sg_endDate').value='2027-11-30'; $('#sg_rent').value='8000'; $('#sg_elecRate').value='5'; $('#sg_waterRate').value='15'; click('[data-act=\"doSignLease\"]')");
  moveIn(w,'2026-12-01','101','X');   // 範例資料 12/01 本來就有抄表
  w.eval("openMeterHistory('elec','room:101')");
  const hrow=d=>{ const tr=[...w.document.querySelectorAll('#modalBox tr')].find(r=>r.textContent.includes(d)); return tr?tr.textContent.replace(/\s+/g,' '):''; };
  check('11/30～12/01 交接空檔：標「沒有向房客收費」', hrow('2026-12-01').includes('沒有向房客收費') && !hrow('2026-11-30').includes('沒有向房客收費'), hrow('2026-12-01'));
  check('王小明、陳小姐都沒收這段', !w.eval("['s1','X'].some(id=>chargesOf(data.tenants.find(t=>t.id===id)).some(i=>i.kind==='elec'&&i.reading.date==='2026-12-01'))"));

  w=await fresh(); w.eval("currentPage='meter';render()"); w.__alerts.length=0;
  w.eval("$('#md_elec_1').value='2026-01-15'; $('#mv_elec_1').value='1300'; addReading('elec','room:102')");
  check('抄表日期早於初始日期 → 擋下', w.__alerts.some(a=>a.includes('抄表日期要晚於初始日期')) && !w.eval("data.meters['room:102'].readings.some(r=>r.date==='2026-01-15')"), w.__alerts[0]);
  conf=''; w.confirm=m=>{ conf=m; return false; };
  w.eval("$('#md_elec_0').value='2026-12-06'; $('#mv_elec_0').value='100'; addReading('elec','room:101')");
  check('度數比前一筆小 → 存檔前先問（取消就不存）', conf.includes('比前一筆（2026-12-01 2215 度）小') && !w.eval("data.meters['room:101'].readings.some(r=>r.date==='2026-12-06')"), conf.split('\n')[0]);
  const rid=w.eval("data.meters['room:101'].readings.find(r=>r.date==='2026-07-01').id");
  w.eval(`openMeterHistory('elec','room:101'); click('[data-act="editReading"][data-id="${rid}"]')`);
  check('歷史紀錄有「編輯」，視窗帶入日期、度數', w.eval("$('#er_date').value")==='2026-07-01' && w.eval("$('#er_value').value")==='1380');
  conf=''; w.confirm=m=>{ conf=m; return true; };
  w.eval("$('#er_value').value='1390'; click('[data-act=\"saveReading\"]')");
  check('改度數 → 先列出王小明電費的變化，確定後改好、回到歷史紀錄', conf.includes('改成 2026-07-01・1390 度') && conf.includes('王小明：電費合計不變（') && conf.includes('各期的金額會改變') && w.eval(`data.meters['room:101'].readings.find(r=>r.id==='${rid}').value`)===1390 && txt(w,'#modalBox').includes('歷史抄表紀錄'), conf.split('\n')[2]);
  let msgs=[]; w.confirm=m=>{ msgs.push(m); return false; };
  w.eval(`openEditReading('elec','room:101','${rid}'); $('#er_value').value='1600'; click('[data-act="saveReading"]')`);
  check('改得比後一筆大 → 先問（取消就不改）', msgs[0].includes('比後一筆（2026-08-01 1590 度）大') && w.eval(`data.meters['room:101'].readings.find(r=>r.id==='${rid}').value`)===1390, msgs[0]);
  w.__alerts.length=0; w.eval(`openEditReading('elec','room:101','${rid}'); $('#er_date').value='2026-05-01'; click('[data-act="saveReading"]')`);
  check('編輯成初始日期之前 → 擋下', w.__alerts.some(a=>a.includes('抄表日期要晚於初始日期 2026-06-01')));
  w.__alerts.length=0; w.eval("closeModal(); currentPage='meter';render()");
  check('填好的初始度數、初始日期變灰，不能直接改；旁邊有「修改」', !w.document.querySelector('[data-chg=\"initialDate\"][data-meter=\"room:101\"][data-kind=\"elec\"]') && !!w.document.querySelector('[data-act=\"editInitial\"][data-meter=\"room:101\"][data-kind=\"elec\"]'));
  w.eval("click('[data-act=\"editInitial\"][data-kind=\"elec\"][data-meter=\"room:101\"]')");
  check('修改視窗：預覽第一期用量', txt(w,'#ei_preview').includes('第一筆抄表：2026-07-01') && txt(w,'#ei_preview').includes('第一期用量：目前'), txt(w,'#ei_preview'));
  w.eval("$('#ei_value').value='1250'; $('#ei_value').dispatchEvent(new Event('input',{bubbles:true}))");
  check('改初始度數 → 預覽跟著變', txt(w,'#ei_preview').includes('改完 140 度'), txt(w,'#ei_preview'));
  w.eval("$('#ei_value').value=data.meters['room:101'].initial; $('#ei_date').value='2026-07-15'; click('[data-act=\"saveInitial\"]')");
  check('初始日期改得比第一筆抄表晚 → 擋下', w.__alerts.some(a=>a.includes('初始日期要早於第一筆抄表 2026-07-01')) && w.eval("data.meters['room:101'].initialDate")==='2026-06-01', w.__alerts[0]);
  msgs=[]; w.confirm=m=>{ msgs.push(m); return false; };
  w.eval("$('#ei_value').value='1250'; $('#ei_date').value='2026-06-01'; click('[data-act=\"saveInitial\"]')");
  check('改初始度數 → 先問（取消就不改）', msgs[0] && msgs[0].includes('初始度數 1200 → 1250') && w.eval("data.meters['room:101'].initial")===1200, msgs[0]);
  w.confirm=()=>true; w.eval("click('[data-act=\"saveInitial\"]')");
  check('確定 → 改好', w.eval("data.meters['room:101'].initial")===1250);

  console.log('\n【33】文字：本月已收、Room 卡片尚欠的項目、對帳說明');
  w=await fresh();
  const foot=card(w,'101');
  check('Room 卡片：尚欠合計列出各項（不再寫「含房租」）', /房客目前尚欠合計 \$8,175（房租 \$7,500、電費 \$600、水費 \$75）/.test(foot) && !foot.includes('含房租'), (foot.match(/房客目前尚欠合計[^看]*/)||[''])[0]);
  w.eval("currentPage='account';render()");
  check('帳款頁：「本月已收」', txt(w,'#view').includes('本月已收$') && !txt(w,'#view').includes('已收齊'));
  w.eval("currentPage='recon';render()");
  check('對帳說明：押金也算', txt(w,'#view').includes('押金也算') && !w.eval("'includeDeposit' in bankOf()"));

  console.log('\n【34】計算快取只在畫面更新裡有效');
  w=await fresh(); w.eval("currentPage='account';render(); openAccount('s1')");
  check('畫面更新、打開明細之後，快取已經丟掉', w.eval('calcCache')===null);
  const before34=bal(w); w.eval("recordPayment({id:'p34',tenantId:'s1',date:'2026-12-06',amount:1000}); save(); render()");
  check('改了資料 → 馬上重算（沒有用到舊的結果）', bal(w)===before34-1000 && txt(w,'#view').includes('$'+(before34-1000).toLocaleString()), `${before34} → ${bal(w)}`);

  console.log('\n【35】退還多收的錢要真的有多收；收款、退款日期不能填未來');
  w=await fresh(); w.eval("openAccount('s1')");
  check('尚欠 8,175 → 「退還多收的錢」選不到', w.document.querySelector('#r_kind option[value="over"]').disabled && txt(w,'#r_kind').includes('目前沒有多收'));
  w.__alerts.length=0; w.eval("$('#r_kind').value='over'; $('#r_kind').dispatchEvent(new Event('change',{bubbles:true})); $('#r_amount').value='5000'; click('[data-act=\"addRefund\"]')");
  check('硬按也擋，提示改用「其他退款」', w.__alerts.some(a=>a.includes('還欠 $8,175') && a.includes('其他退款')) && bal(w)===8175, w.__alerts[0]);
  conf=''; w.confirm=m=>{ conf=m; return false; };
  w.eval("openAccount('s1'); $('#r_kind').value='other'; $('#r_kind').dispatchEvent(new Event('change',{bubbles:true})); $('#r_amount').value='5000'; click('[data-act=\"addRefund\"]')");
  check('其他退款：先提醒尚欠會變成 13,175（取消就不記）', conf.includes('退款 $5,000 之後會變成尚欠 $13,175') && bal(w)===8175);
  w.confirm=()=>true; w.eval("recordPayment({id:'p35',tenantId:'s1',date:'2026-12-06',amount:10000}); save(); openAccount('s1')");
  check('多付了（預收 1,825）→ 可以退還多收', bal(w)===-1825 && !w.document.querySelector('#r_kind option[value="over"]').disabled);
  w.__alerts.length=0; w.eval("$('#r_kind').value='over'; $('#r_kind').dispatchEvent(new Event('change',{bubbles:true})); $('#r_amount').value='3000'; click('[data-act=\"addRefund\"]')");
  check('退超過預收 → 擋下', w.__alerts.some(a=>a.includes('不能超過')) && bal(w)===-1825);
  w.eval("openAccount('s1'); $('#r_kind').value='over'; $('#r_kind').dispatchEvent(new Event('change',{bubbles:true})); $('#r_amount').value='1825'; click('[data-act=\"addRefund\"]')");
  check('退剛好 1,825 → 結清', bal(w)===0);
  w=await fresh(); w.__alerts.length=0;
  w.eval("openAccount('s1'); $('#p_date').value='2027-06-01'; $('#p_amount').value='7500'; click('[data-act=\"addPayment\"]')");
  check('收款日期填未來 → 擋下，欠款不變', w.__alerts.some(a=>a.includes('收款日期不能晚於今天')) && bal(w)===8175, w.__alerts[0]);
  w.eval("recordPayment({id:'p35b',tenantId:'s1',date:'2026-12-06',amount:20000}); save(); openAccount('s1'); $('#r_kind').value='over'; $('#r_kind').dispatchEvent(new Event('change',{bubbles:true})); $('#r_date').value='2027-01-01'; $('#r_amount').value='100'; click('[data-act=\"addRefund\"]')");
  check('退款日期填未來 → 擋下', w.__alerts.some(a=>a.includes('退款日期不能晚於今天')));

  console.log('\n【36】沖押金不能超過還沒收的押金；流水帳的房號看錢沖到哪間');
  w=await fresh();
  w.eval("data.tenants.push({id:'N',name:'新人'}); data.leases.push({id:'LN',tenantId:'N',roomId:'room:103',startDate:'2026-12-10',endDate:'2027-12-09',rent:7000,payCycle:'month',deposit:14000,rateChanges:[],rentAdjust:{}}); recordPayment({id:'pn1',tenantId:'N',leaseId:'LN',date:'2026-12-01',amount:5000},5000); save()");
  // 3a-4c 起：收款視窗勾選要沖哪幾筆（押金也是其中一筆），沒有「其中押金」欄位
  const depUse=v=>`const u=document.querySelector('.p_use[data-charge="c:dep|LN"]'); u.value='${v}'; u.dispatchEvent(new Event('change',{bubbles:true}));`;
  w.__alerts.length=0; w.eval("openAccount('N'); $('#p_amount').value='20000'; " + depUse(20000) + " click('[data-act=\"addPayment\"]')");
  check('押金還差 9,000，押金那筆填 20,000 → 擋下', w.__alerts.some(a=>a.includes('還沒收的只有 $9,000')) && w.eval("data.payments.filter(p=>p.tenantId==='N').length")===1, w.__alerts[0]);
  w.eval(depUse(9000) + " click('[data-act=\"addPayment\"]')");
  check('改成 9,000 → 存好，押金收齊', w.eval("accountOf(data.tenants.find(t=>t.id==='N')).items.find(i=>i.deposit).covered")===14000);
  w.eval("recordPayment({id:'pn2',tenantId:'N',date:'2026-12-06',amount:20000}); save(); openPayAlloc('pn2','N')");
  check('押金收齊後，重新沖帳另一筆 → 押金不在可以沖的清單裡', !w.document.querySelector('.p_use[data-charge="c:dep|LN"]') && w.eval("allocatedFrom({paymentId:'pn2'},true)")===0);

  w=await fresh(); w.confirm=()=>true; terminate(w,'2026-11-30');
  w.eval("openSignLease('s1'); $('#sg_room').value='room:103'; $('#sg_startDate').value='2026-12-01'; $('#sg_endDate').value='2027-11-30'; $('#sg_rent').value='6000'; click('[data-act=\"doSignLease\"]')");
  w.eval("recordPayment({id:'pa',tenantId:'s1',date:'2026-11-25',amount:9000}); recordPayment({id:'pb',tenantId:'s1',date:'2026-11-26',amount:6000}); save()");
  const cashRooms=id=>w.eval(`[...new Set(cashIncomeEntries(${T}).filter(e=>e.payId==='${id}').map(e=>roomCode(e.room)))].sort().join('、')`);
  check('11/25 那筆沖到 101 的欠款和 103 的房租 → 流水帳標「101、103」，和現金報表一致', desc31('pa').startsWith('101、103 ') && cashRooms('pa')==='101、103', desc31('pa')+' ｜報表 '+cashRooms('pa'));
  check('11/26 預付 103 的房租（人還住 101）→ 流水帳標 103，和現金報表一致', desc31('pb').startsWith('103 ') && cashRooms('pb')==='103', desc31('pb')+' ｜報表 '+cashRooms('pb'));
  check('押金那筆標 101 合約', desc31('pd1').startsWith('101 '));

  console.log('\n【37】31 號起租的說明；報表的房租不含違約金、押金扣款');
  w=await fresh();
  w.eval("data.tenants.push({id:'M',name:'月底'}); data.leases.push({id:'LM',tenantId:'M',roomId:'room:103',startDate:'2027-01-31',endDate:'2028-01-30',rent:7000,payCycle:'month',deposit:0,rateChanges:[],rentAdjust:{}}); save(); currentPage='tenant';tenantView='current';render()");
  check('Tenant 卡片：31 號起算的說明', txt(w,'#view').includes('31 號起算：每期從每月 31 號開始，沒有 31 號的月份用月底'));
  w.eval("openAccount('M')");
  check('帳款明細也有說明；1 號起租的王小明沒有', txt(w,'#modalBox').includes('31 號起算') && (w.eval("openAccount('s1')"), !txt(w,'#modalBox').includes('號起算')));
  w=await fresh(); w.confirm=()=>true; terminate(w,'2026-11-30',3000);
  const mrow=(label)=>{ const tr=[...w.document.querySelectorAll('.month-table tbody tr')].find(r=>r.cells[0].textContent.includes(label)); return tr?[...tr.cells].slice(1,4).map(c=>c.textContent).join(' | '):''; };
  w.eval("rptBasis='due'; rptFrom='2026-11-01'; rptTo='2026-11-30'; currentPage='report'; render()");
  check('每月收支：多一欄「其他收入」，11 月的違約金 3,000 放這欄，房租欄只有房租', txt(w,'.month-table thead').includes('其他收入') && mrow('2026 年 11 月')===`$${w.eval("reportEntries('due').filter(e=>e.kind==='rent'&&e.date.startsWith('2026-11')).reduce((a,e)=>a+e.amount,0)").toLocaleString()} | $4,635 | $3,000`, mrow('2026 年 11 月'));
  const rrow=w.eval("(tr=>tr?[...tr.cells].slice(0,4).map(c=>c.textContent).join(' | '):'')([...document.querySelectorAll('.rpt-table tbody tr')].find(r=>r.cells[0].textContent==='101'))");
  check('各位置收支：101 房租 7,500、其他收入 3,000', rrow.startsWith('101 | $7,500 | ') && rrow.endsWith(' | $3,000'), rrow);
  w.eval("rptBasis='cash'; render()");
  check('現金看法：欄名「其他收入／預收」', txt(w,'.month-table thead').includes('其他收入／預收'));

  console.log('\n【38】帳單類別「貸款利息」');
  w=await fresh();
  check('範例資料：類別有「貸款利息」，在「其他」前面', w.eval("billTypesOf().join()")==='電費,水費,網路費,貸款利息,其他');
  check('新的資料（沒存過類別）：預設有「貸款利息」', w.eval("DEFAULT_SETTINGS.billTypes.join()")==='電費,水費,貸款利息,其他');
  const st38={}; w.eval("propSettings().billTypes=['電費','水費','其他']; delete propSettings().billTypesLoan; save()"); await w.eval('flushSave()');
  for(let i=0;i<w.localStorage.length;i++){ const k=w.localStorage.key(i); st38[k]=w.localStorage.getItem(k); }
  let w2=await boot(S, st38);
  check('已經存過類別清單的 → 開啟時補上「貸款利息」', w2.eval("billTypesOf().join()")==='電費,水費,貸款利息,其他', w2.eval("billTypesOf().join()"));
  w2.eval("removeBillType('貸款利息')"); await w2.eval('flushSave()');
  const st38b={}; for(let i=0;i<w2.localStorage.length;i++){ const k=w2.localStorage.key(i); st38b[k]=w2.localStorage.getItem(k); }
  w2=await boot(S, st38b);
  check('在設定裡刪掉後，重新開啟不會再加回來', w2.eval("billTypesOf().join()")==='電費,水費,其他', w2.eval("billTypesOf().join()"));
  w2.eval("currentPage='expense';render(); openBillForm()");
  check('新增帳單的類別選單', w2.document.querySelector('#modalBox select') !== null);

  console.log('\n【39】管銷類別在設定分頁設定');
  w=await fresh(); w.eval("currentPage='settings';render()");
  check('設定頁有「管銷類別」，預設六個', txt(w,'#view').includes('管銷類別') && w.eval("opexTypesOf().join()")==='廣告,管理人事,稅費,保險,雜支,其他');
  w.eval("$('#newOpexType').value='清潔外包'; $('#newOpexType').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))");
  check('新增「清潔外包」（按 Enter）', w.eval("opexTypesOf().join()")==='廣告,管理人事,稅費,保險,雜支,其他,清潔外包');
  w.eval("click('[data-act=\"moveOpexType\"][data-v=\"清潔外包\"][data-dir=\"-1\"]')");
  check('上移一格', w.eval("opexTypesOf().join()")==='廣告,管理人事,稅費,保險,雜支,清潔外包,其他');
  w.eval("currentPage='expense';render(); openOpexForm()");
  check('新增管銷的類別選單有「清潔外包」', [...w.document.querySelectorAll('#o_type option')].map(o=>o.textContent).includes('清潔外包'));
  const used39=w.eval("expensesOf('opex').filter(x=>x.type==='廣告').length");
  conf=''; w.confirm=m=>{ conf=m; return true; };
  w.eval("closeModal(); currentPage='settings';render(); click('[data-act=\"removeOpexType\"][data-v=\"廣告\"]')");
  check('刪除「廣告」：先說明有幾筆在用，舊紀錄保留原本的類別', !w.eval("opexTypesOf().includes('廣告')") && (used39 ? conf.includes(`${used39} 筆管銷`) : true) && w.eval("expensesOf('opex').filter(x=>x.type==='廣告').length")===used39, conf.split('。')[0]);
  w.eval("currentPage='expense';render(); openOpexForm()");
  check('新增管銷時不能再選「廣告」', ![...w.document.querySelectorAll('#o_type option')].map(o=>o.textContent).includes('廣告'));

  console.log('\n【40】已入住的合約：編輯不能改月租、週期、單價、押金');
  w=await fresh(); const b40=bal(w);
  w.eval(`openTenantForm(${T})`);
  check('月租、繳費週期、電費、水費、水電收費方式、押金都鎖住', ['rent','payCycle','elecRate','waterRate','utilMode','deposit'].every(k=>w.document.querySelector('#f_'+k).disabled));
  check('說明各欄位要用哪個功能改', txt(w,'#modalBox').includes('用「調整房租／單價／收費方式」') && txt(w,'#modalBox').includes('在「續約」時調整') && txt(w,'#modalBox').includes('押金打錯：用「更正」'));
  w.eval("$('#f_payCycle').disabled=false; $('#f_payCycle').value='quarter'; $('#f_rent').disabled=false; $('#f_rent').value='8000'; $('#f_phone').value='0900-000-000'; click('[data-act=\"saveTenant\"]')");
  check('就算畫面被改過，存檔也不會改到合約（帳不變），房客資料照常存', bal(w)===b40 && w.eval(`${L1s}.payCycle`)==='month' && w.eval(`${L1s}.rent`)===7500 && w.eval(`${T}.phone`)==='0900-000-000', `${b40} → ${bal(w)}`);
  w.eval("data.tenants.push({id:'N',name:'新人'}); data.leases.push({id:'LN',tenantId:'N',roomId:'room:103',startDate:'2027-01-01',endDate:'2027-12-31',rent:7000,payCycle:'month',deposit:14000,rateChanges:[],rentAdjust:{}}); save(); openTenantForm(data.tenants.find(t=>t.id==='N'))");
  check('還沒入住的合約照常可以改', !w.document.querySelector('#f_rent').disabled && !w.document.querySelector('#f_payCycle').disabled);
  conf=''; w.confirm=m=>{ conf=m; return true; };
  w.eval("closeModal(); openCorrectLease('s1'); $('#cr_deposit').value='16000'; $('#cr_reason').value='合約上押金是 16,000'; click('[data-act=\"doCorrectLease\"]')");
  check('押金打錯用「更正」：留紀錄', w.eval(`${L1s}.deposit`)===16000 && conf.includes('押金 $15,000→$16,000') && w.eval(`leaseCorrections(${L1s}).slice(-1)[0].reason`)==='合約上押金是 16,000', conf.split('\n')[0]);
  w.__alerts.length=0; w.eval("openCorrectLease('s1'); $('#cr_deposit').value='10000'; $('#cr_reason').value='x'; click('[data-act=\"doCorrectLease\"]')");
  check('押金改得比已經收的 15,000 少 → 擋下', w.__alerts.some(a=>a.includes('已經收了押金 $15,000')) && w.eval(`${L1s}.deposit`)===16000, w.__alerts[0]);

  console.log('\n【41】搬走後解約日改到搬出日之前要警告；刪除收款、退款先列出影響');
  w=await fresh(); w.confirm=()=>true; terminate(w,'2026-11-30'); readAt(w,'2026-11-30'); moveOut(w,'2026-11-30');
  conf=''; w.confirm=m=>{ conf=m; return false; };
  w.eval("openTerminateLease('s1','L_s1'); $('#tm_date').value='2026-11-15'; click('[data-act=\"doTerminateLease\"]')");
  check('住到 11/30 才搬走，解約日改成 11/15 → 警告 11/16～11/30 住的日子不收房租（取消就不改）', conf.includes('住到 2026-11-30 才搬走') && conf.includes('2026-11-16～2026-11-30 住的日子不收房租') && w.eval(`${L1s}.terminatedAt`)==='2026-11-30', conf.split('\n').find(x=>x.includes('⚠'))||'');
  w=await fresh(); conf=''; w.confirm=m=>{ conf=m; return false; };
  w.eval("deletePayment('p02','s1')");
  check('一般房客刪收款：列出帳款變化', conf.includes('帳款：尚欠 $8,175 → 尚欠 $16,665') && !conf.includes('已經結清') && w.eval("data.payments.some(p=>p.id==='p02')"), conf.split('\n').slice(-1)[0]);
  w.confirm=()=>true; terminate(w,'2026-11-15'); readAt(w,'2026-11-15'); moveOut(w,'2026-11-15'); settleUp(w,'s1','L_s1'); w.eval("completeLease('L_s1')");
  check('王小明已結清、移到歷史', w.eval(`${T}.archived`));
  conf=''; w.confirm=m=>{ conf=m; return false; };
  w.eval("deletePayment('p02','s1')");
  check('歷史房客刪收款 $8,490 → 警告已結清、會變成尚欠 $8,490、回到待完成（取消就不刪）', conf.includes('已經結清、移到歷史房客') && conf.includes('尚欠 $8,490') && conf.includes('待完成') && w.eval("data.payments.some(p=>p.id==='p02')"), conf.split('\n').find(x=>x.includes('⚠'))||'');
  conf=''; w.eval("deleteRefund('rfds1','s1')");
  check('歷史房客刪退押金 → 一樣警告（押金會變成還沒退還）', conf.includes('已經結清、移到歷史房客') && conf.includes('押金會變成還沒退還') && w.eval("data.refunds.some(r=>r.id==='rfds1')"), conf.split('\n').find(x=>x.includes('⚠'))||'');
  check('試算完資料原封不動', w.eval(`settleStatus(${T}).net`)===0);

  console.log('\n【42】換房：押金直接轉到新合約（不經過銀行）');
  const swap42=async(dep103)=>{ const x=await fresh(); x.confirm=()=>true; terminate(x,'2026-11-30'); readAt(x,'2026-11-30'); moveOut(x,'2026-11-30');
    x.eval(`openSignLease('s1'); $('#sg_room').value='room:103'; $('#sg_startDate').value='2026-12-01'; $('#sg_endDate').value='2027-11-30'; $('#sg_rent').value='6000'; $('#sg_deposit').value='${dep103}'; click('[data-act="doSignLease"]')`);
    return x; };
  w=await swap42(15000); const NL42="L(data.tenants.find(t=>t.id==='s1'))";
  const bank0=w.eval("bookBalance('2099-12-31')"), flows0=w.eval("bankFlows().length");
  w.eval("openAccount('s1','L_s1'); $('#r_kind').value='deposit'; $('#r_kind').dispatchEvent(new Event('change',{bubbles:true}))");
  check('退押金表單有「押金怎麼處理」：退給房客／轉成 103 合約的押金', [...w.document.querySelectorAll('#r_depTo option')].map(o=>o.textContent).join('｜').includes('轉成 103 合約的押金'));
  const off42=Number(w.eval("$('#r_offset').value"));
  w.eval(`$('#r_depTo').value=${NL42}.id; $('#r_depTo').dispatchEvent(new Event('change',{bubbles:true}))`);
  check('選了轉到新合約 → 欄位改成「轉到新合約的金額」，說明不經過銀行', txt(w,'#r_payoutLabel')==='轉到新合約的金額' && txt(w,'#r_hint').includes('不經過銀行'));
  conf=''; w.confirm=m=>{ conf=m; return true; }; w.eval("click('[data-act=\"addRefund\"]')");
  check('確認視窗寫清楚轉多少', conf.includes('轉成 103 合約的押金') && conf.includes(`轉到新合約 $${(15000-off42).toLocaleString()}（不經過銀行）`), conf.split('\n').slice(-1)[0]);
  const dep103=w.eval(`accountOf(${T}).items.find(i=>i.deposit&&i.leaseId===${NL42}.id)`);
  check(`103 新合約的押金收到 ${(15000-off42).toLocaleString()}（101 抵扣欠款 ${off42} 後剩下的）`, dep103.covered===15000-off42, dep103.covered);
  check('101 舊合約的押金標「轉到 103 合約」', w.eval(`accountOf(${T}).items.find(i=>i.deposit&&i.leaseId==='L_s1').desc`).includes('轉到 103 合約'));
  check('對帳流水帳沒有多出任何一筆，帳面餘額不變', w.eval("bankFlows().length")===flows0 && w.eval("bookBalance('2099-12-31')")===bank0);
  check('101 舊合約可以完成', w.eval("leaseSettle(data.leases.find(l=>l.id==='L_s1')).ok"), w.eval("leaseSettle(data.leases.find(l=>l.id==='L_s1')).reasons.join('|')"));
  w=await swap42(10000); const bal42=bal(w);
  w.eval(`openAccount('s1','L_s1'); $('#r_kind').value='deposit'; $('#r_kind').dispatchEvent(new Event('change',{bubbles:true})); $('#r_offset').value='0'; $('#r_depTo').value=${NL42}.id; $('#r_depTo').dispatchEvent(new Event('change',{bubbles:true}))`);
  check('新合約押金只要 10,000 → 先說明多的 5,000 會算成預收款', txt(w,'#r_hint').includes('多的 $5,000 會算成預收款'));
  conf=''; w.confirm=m=>{ conf=m; return true; }; w.eval("click('[data-act=\"addRefund\"]')");
  check('轉過去後：新押金 10,000 收齊、多的 5,000 變成預收（帳款少 15,000，和「退押金再收一筆」結果一樣）', conf.includes('多的 $5,000 會算成預收款') && w.eval(`accountOf(${T}).items.find(i=>i.deposit&&i.leaseId===${NL42}.id).covered`)===10000 && bal(w)===bal42-15000, `${bal42} → ${bal(w)}`);

  console.log('\n【43】換表（換新表、跳表歸零）');
  // 101 電表：11/01 2095、12/01 2215（範例資料）。改成 11/20 換表（舊表 2170、新表 0），12/01 新表抄 45
  w=await fresh(); w.confirm=()=>true;
  w.eval("data.meters['room:101'].readings=data.meters['room:101'].readings.filter(r=>r.date<'2026-12-01'); data.meters['room:101'].readings.push({id:'n1201',date:'2026-12-01',value:45}); save(); currentPage='meter'; render()");
  check('還沒記換表 → 12/01 顯示「比上次小」、不收費', !w.eval(`chargesOf(${T}).some(i=>i.kind==='elec'&&i.reading.date==='2026-12-01')`));
  w.eval("click('[data-act=\"openSwap\"][data-meter=\"room:101\"]'); $('#sw_date').value='2026-11-20'; $('#sw_old').value='2170'; $('#sw_new').value='0'; $('#sw_note').value='新表號 A123'; click('[data-act=\"saveSwap\"]')");
  const e43=w.eval(`chargesOf(${T}).find(i=>i.kind==='elec'&&i.reading.date==='2026-12-01')`);
  check('記換表後：11/01～12/01 一期 120 度（舊表 75＋新表 45），不多切一期', e43 && e43.reading.usage===120 && e43.reading.fromDate==='2026-11-01' && !w.eval(`chargesOf(${T}).some(i=>i.kind==='elec'&&i.reading.date==='2026-11-20')`), e43 && e43.desc);
  check('帳款明細註明含換表', e43 && e43.desc.includes('含換表：舊表 75 度＋新表 45 度'));
  w.eval("openMeterHistory('elec','room:101')");
  check('歷史紀錄：🔄 換表、舊 2170 新 0、備註', txt(w,'#modalBox').includes('🔄 換表') && txt(w,'#modalBox').includes('舊 2170') && txt(w,'#modalBox').includes('新表號 A123') && txt(w,'#modalBox').includes('併到下一次抄表一起算'));
  conf=''; let m43=[]; w.confirm=m=>{ m43.push(m); return false; };
  w.eval("closeModal(); currentPage='meter';render(); $('#md_elec_0').value='2026-12-06'; $('#mv_elec_0').value='30'; addReading('elec','room:101')");
  check('換表後的度數跟新表比（30 比 12/01 的 45 小 → 先問）', (m43[0]||'').includes('比前一筆（2026-12-01 45 度）小'), m43[0]);
  const sid=w.eval("data.meters['room:101'].readings.find(r=>r.swap).id"); m43=[];
  w.eval(`openSwap('elec','room:101','${sid}'); $('#sw_old').value='2180'; click('[data-act="saveSwap"]')`);
  check('編輯換表：先列出會改到王小明的電費（取消就不改）', (m43.find(x=>x.includes('修改 101 2026-11-20 換表'))||'').includes('王小明') && w.eval(`data.meters['room:101'].readings.find(r=>r.id==='${sid}').oldValue`)===2170);
  // 換表日剛好是交接日：切開
  w=await fresh(); w.confirm=()=>true; terminate(w,'2026-11-20');
  w.eval("data.meters['room:101'].readings=data.meters['room:101'].readings.filter(r=>r.date<'2026-12-01'); data.meters['room:101'].readings.push({id:'sw',date:'2026-11-20',swap:true,oldValue:2170,value:0},{id:'n1201',date:'2026-12-01',value:45}); ['waterMeters'].forEach(k=>{ const m=data[k]['room:101'], v=m.readings.filter(r=>r.date<'2026-11-20').pop().value; m.readings.push({id:'w20',date:'2026-11-20',value:v+3}); }); save()");
  moveOut(w,'2026-11-20');
  const cut=w.eval(`chargesOf(${T}).filter(i=>i.kind==='elec').map(i=>i.reading.date+':'+i.reading.usage).slice(-1)[0]`);
  check('換表日＝王小明搬走那天 → 換表當天切一期，舊表 75 度算給王小明', cut==='2026-11-20:75', cut);
  check('換表當天有抄表（換表本身就算），不會警告交接日沒抄表', !w.eval(`tenantMeterIssues(${T}).some(i=>i.kind==='elec')`));
  w.eval("data.tenants.push({id:'X',name:'陳小姐'}); data.leases.push({id:'LX',tenantId:'X',roomId:'room:101',startDate:'2026-11-21',endDate:'2027-11-20',rent:8000,payCycle:'month',deposit:0,elecRate:5,rateChanges:[],rentAdjust:{}}); data.stays.push({id:'sx',tenantId:'X',leaseId:'LX',roomId:'room:101',moveIn:'2026-11-21',moveOut:''}); data.tenants.find(t=>t.id==='X').roomId='101'; save()");
  const nx=w.eval("chargesOf(data.tenants.find(t=>t.id==='X')).filter(i=>i.kind==='elec').map(i=>i.reading.fromDate+'~'+i.reading.date+':'+i.reading.usage).join()");
  check('隔天入住的陳小姐：從換表算起，新表 45 度', nx==='2026-11-20~2026-12-01:45', nx);

  console.log('\n【44】刪除轉押金的文字；現金報表說明押金轉成收入');
  w=await swap42(15000); w.confirm=()=>true;
  w.eval(`openAccount('s1','L_s1'); $('#r_kind').value='deposit'; $('#r_kind').dispatchEvent(new Event('change',{bubbles:true})); $('#r_depTo').value=${NL42}.id; $('#r_depTo').dispatchEvent(new Event('change',{bubbles:true})); click('[data-act="addRefund"]')`);
  const rid44=w.eval("data.refunds.find(r=>r.transfer).id"), amt44=w.eval("data.refunds.find(r=>r.transfer).transfer");
  conf=''; w.confirm=m=>{ conf=m; return false; }; w.eval(`deleteRefund('${rid44}','s1')`);
  check('刪除轉押金：確認文字寫轉了多少、轉到哪', conf.startsWith(`確定刪除 2026-12-06 的轉押金（$${amt44.toLocaleString()} 轉到 103 合約）？`) && !conf.includes('（$0）'), conf.split('\n')[0]);
  w.eval("rptBasis='cash'; currentPage='report'; render()");
  check('現金報表說明：押金轉成收入那天銀行沒有進帳', txt(w,'.hint-box').includes('換房轉押金時超過新押金的部分') && txt(w,'.hint-box').includes('那天銀行沒有進帳'));

  console.log('\n【45】轉押金只列出之後、還沒結束的新合約');
  w=await swap42(15000);
  w.eval("openAccount('s1','L_s1'); $('#r_kind').value='deposit'; $('#r_kind').dispatchEvent(new Event('change',{bubbles:true}))");
  const opts45=()=>[...w.document.querySelectorAll('#r_depTo option')].map(o=>o.textContent).join('｜');
  check('退 101 舊合約的押金：可以轉成 103', opts45().includes('轉成 103 合約的押金'), opts45());
  w.eval(`$('#r_lease').value=${NL42}.id; $('#r_lease').dispatchEvent(new Event('change',{bubbles:true}))`);
  check('改選 103 新合約的押金：不會出現「轉成 101」，選單藏起來', !opts45().includes('轉成 101') && w.document.querySelector('#r_depToBox').hidden, opts45());
  w.eval("$('#r_lease').value='L_s1'; $('#r_lease').dispatchEvent(new Event('change',{bubbles:true}))");
  check('改回 101：又可以轉成 103', opts45().includes('轉成 103 合約的押金') && !w.document.querySelector('#r_depToBox').hidden);

  console.log('\n【46】收款勾選要沖哪幾筆、重新沖帳、催繳扣掉未沖銷收款、提醒時間');
  w=await fresh(); w.confirm=()=>true; w.eval("openAccount('s1')");
  const chks=()=>[...w.document.querySelectorAll('.pay-alloc .p_chk')];
  check('收款視窗列出還沒收齊的應收（含押金）；金額空白、都不勾（照實收的填），提示尚欠', chks().length>0 && !chks().some(c=>c.checked) && w.eval("$('#p_amount').value")===''
    && w.document.querySelector('#p_amount').placeholder.includes('$8,175'), w.document.querySelector('#p_amount').placeholder);
  w.eval("(e=>{ e.value='8175'; e.dispatchEvent(new Event('change',{bubbles:true})); })(document.querySelector('#p_amount'))");
  check('填了金額 → 從最舊的依序勾好', chks()[0].checked && txt(w,'#p_allocSum').includes('沖帳合計 $8,175'), txt(w,'#p_allocSum'));
  w.eval("document.querySelectorAll('.pay-alloc .p_chk').forEach(c=>{ if(c.checked){ c.checked=false; c.dispatchEvent(new Event('change',{bubbles:true})); } }); $('#p_amount').value='3000'; click('[data-act=\"addPayment\"]')");
  const pid46=w.eval("data.payments[data.payments.length-1].id");
  check('都不勾 → 3,000 全部留著當未沖銷收款（尚欠照樣少 3,000）', w.eval(`creditOf(${T})`)===3000 && w.eval(`data.allocations.filter(a=>a.paymentId==='${pid46}').length`)===0 && bal(w)===5175, bal(w));
  check('帳款視窗提示有未沖銷收款；收款紀錄寫「還沒沖任何應收」', txt(w,'#modalBox').includes('有未沖銷收款 $3,000') && txt(w,'#modalBox').includes('還沒沖任何應收'));
  w.eval(`openPayAlloc('${pid46}','s1')`);
  const firstId46=w.eval("document.querySelector('.pay-alloc .p_chk').dataset.charge"), firstLeft46=w.eval("Number(document.querySelector('.pay-alloc .p_use').dataset.left)");
  w.eval("const c=document.querySelector('.pay-alloc .p_chk'); c.checked=true; c.dispatchEvent(new Event('change',{bubbles:true})); click('[data-act=\"savePayAlloc\"]')");
  check('重新沖帳：勾最舊的一筆 → 沖到那筆，剩下的還是未沖銷', w.eval(`JSON.stringify(data.allocations.filter(a=>a.paymentId==='${pid46}').map(a=>[a.chargeId,a.amount]))`)===JSON.stringify([[firstId46,Math.min(3000,firstLeft46)]]) && w.eval(`creditOf(${T})`)===3000-Math.min(3000,firstLeft46), w.eval(`JSON.stringify(data.allocations.filter(a=>a.paymentId==='${pid46}'))`));
  w.eval("openAccount('s1'); $('#p_amount').value='1000'; const u=document.querySelector('.pay-alloc .p_use'); u.value='5000'; u.dispatchEvent(new Event('change',{bubbles:true}));"); w.__alerts.length=0; w.eval("click('[data-act=\"addPayment\"]')");
  check('勾選的沖帳超過收款金額 → 擋下', w.__alerts.some(a=>a.includes('超過收款金額')||a.includes('最多沖')), w.__alerts[0]);
  // 催繳扣掉未沖銷收款
  w=await fresh(); const od46=w.eval(`JSON.stringify(remindersOf(${T},accountOf(${T})).overdue||null)`), odT=od46!=='null'?JSON.parse(od46).total:0;
  check('一開始：王小明有逾期（催繳）', odT>0, odT);
  w.eval(`recordPayment({id:'pc46',tenantId:'s1',date:'2026-12-06',amount:1000,method:'轉帳'},[]); save()`);
  const r46=JSON.parse(w.eval(`JSON.stringify(remindersOf(${T},accountOf(${T})).overdue)`));
  check('收了 1,000 還沒沖 → 催繳金額扣掉 1,000，訊息寫「已收到的 $1,000（已扣除）」', r46.total===odT-1000 && w.eval(`buildMessage(${T},'overdue',remindersOf(${T},accountOf(${T})).overdue)`).includes('已收到的 $1,000（已扣除）'), r46.total);
  w.eval(`recordPayment({id:'pc46b',tenantId:'s1',date:'2026-12-06',amount:${odT},method:'轉帳'},[]); save(); currentPage='account'; render()`);
  check('未沖銷收款夠付清逾期 → 不催繳，卡片標「有未沖銷收款待處理」', !w.eval(`remindersOf(${T},accountOf(${T})).overdue`) && txt(w,'#view').includes('有未沖銷收款待處理'));
  // 提醒時間（reminded_at）取代 msgRead
  w=await fresh(); w.eval("currentPage='account'; render()");
  check('打開提醒前：催繳是未讀', w.eval(`unreadOf(${T},remindersOf(${T},accountOf(${T})))`).includes('overdue'));
  w.eval("openMessage('s1','overdue')");
  check('打開提醒 → 那幾筆應收記下提醒時間、不再是未讀；不用 msgRead', w.eval(`remindersOf(${T},accountOf(${T})).overdue.items.every(i=>data.charges.find(c=>c.id===i.chargeId).remindedAt)`) && !w.eval(`unreadOf(${T},remindersOf(${T},accountOf(${T})))`).includes('overdue') && w.eval('data.msgRead')===undefined);
  w.eval(`(()=>{ const i=remindersOf(${T},accountOf(${T})).overdue.items[0]; data.charges.find(c=>c.id===i.chargeId).remindedAt=new Date(i.due+'T09:00:00').toISOString(); })()`);
  check('只在應收日當天（以前）提醒過 → 過期後催繳又是未讀', w.eval(`unreadOf(${T},remindersOf(${T},accountOf(${T})))`).includes('overdue'));

  if(process.argv[2]){
    console.log('\n【8】舊資料轉換（合約欄位在房客身上的舊版）');
    const SO=await serve(path.resolve(process.argv[2]));
    const o=await boot(SO); o.eval('loadSample()');
    o.eval(`currentPage='room';render(); click('[data-act="removeFromRoom"][data-room="101"]'); $('#mo_date').value='2026-07-31'; click('[data-act="doRemoveFromRoom"]')`);
    await o.eval('flushSave()'); const st={}; for(let i=0;i<o.localStorage.length;i++){ const k=o.localStorage.key(i); st[k]=o.localStorage.getItem(k); }
    const n=await boot(S, st);
    const acc="JSON.stringify(data.tenants.map(t=>accountOf(t).items.map(i=>[i.type,i.due,i.amount,i.covered])))";
    check('舊版「移出房客＝退租」→ 轉成 7/31 解約，帳款和舊版一樣', o.eval(acc)===n.eval(acc) && n.eval("data.leases.find(l=>l.id==='L_s1').terminatedAt")==='2026-07-31', (()=>{ const a=o.eval(acc), b=n.eval(acc); let j=0; while(j<a.length && a[j]===b[j]) j++; return a===b ? n.eval("data.leases.find(l=>l.id==='L_s1').terminatedAt") : '舊…'+a.slice(Math.max(0,j-80),j+60)+' 新…'+b.slice(Math.max(0,j-80),j+60); })());
    check('房客身上不再有合約欄位，入住紀錄都有合約', !n.eval("data.tenants.some(t=>'rent' in t)") && n.eval('data.stays.every(s=>s.leaseId)'));
    SO.close();
  }
  if(process.env.DUMP_DATASETS){
    const fs=require('fs'), crypto=require('crypto'), dir=process.env.DUMP_DATASETS, seen=new Set(); let n=0;
    if(!fs.existsSync(dir)) fs.mkdirSync(dir,{recursive:true});
    ALL.forEach((w,i)=>{ let j; try{ j=w.eval('JSON.stringify(data)'); }catch(e){ return; } if(!j || j==='null') return;
      const h=crypto.createHash('md5').update(j).digest('hex'); if(seen.has(h)) return; seen.add(h);
      fs.writeFileSync(path.join(dir,'lease_'+String(i).padStart(3,'0')+'.json'), j); n++; });
    console.log('存出 '+n+' 份情境資料到 '+dir);
  }
  console.log(ok?'\n全部通過':'\n有失敗'); S.close();
  process.exitCode = ok ? 0 : 1;
})();
