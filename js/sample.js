/* =========================================================
   範例資料：按 Tenant 分頁的「載入範例資料」會整個換成這組資料
   ========================================================= */
function buildSample(){
  const T = (id, room, o) => ({ id, roomId:room, archived:false, emergencyName:'', emergencyPhone:'', roommateName:'', roommatePhone:'', bankName:'', bankAccount:'', note:'', ...o });
  const tenants = [
    T('s1','101',{ name:'王小明', phone:'0912-345-678', emergencyName:'王媽媽', emergencyPhone:'0922-111-222', bankName:'台灣銀行', bankAccount:'12345',
      startDate:'2026-06-01', endDate:'2027-05-31', rent:7500, payCycle:'month', elecRate:5, waterRate:15, utilMode:'monthly', deposit:15000,
      rateChanges:[{ id:'c1', kind:'elec', from:'2026-12-01', rate:5.5 }],
      note:'月繳，水電每月 5 號收；12/01 起電費調為 $5.5（範例：12 月房租還沒繳）' }),
    T('s2','102',{ name:'陳怡君', phone:'0933-222-111', emergencyName:'陳先生', emergencyPhone:'0911-000-333', roommateName:'林佳蓉', roommatePhone:'0955-666-777', bankName:'國泰世華', bankAccount:'67890',
      startDate:'2026-08-01', endDate:'2027-07-31', rent:8000, payCycle:'quarter', elecRate:5, waterRate:15, utilMode:'withRent', deposit:16000,
      note:'季繳，水電跟房租一起收（範例：第二季還沒繳）' }),
    T('s3','201',{ name:'林志豪', phone:'0955-888-777', emergencyName:'林太太', emergencyPhone:'0966-123-456', bankName:'中國信託', bankAccount:'24680',
      startDate:'2026-03-01', endDate:'2027-02-28', rent:7000, payCycle:'year', elecRate:5.5, waterRate:15, utilMode:'monthly', deposit:14000,
      note:'年繳房租，水電每月 5 號收（範例：最近一期水電只付一部分）' }),
    T('s4','203',{ name:'張雅婷', phone:'0920-456-789', emergencyName:'張爸爸', emergencyPhone:'0937-555-666', bankName:'郵局', bankAccount:'13579',
      startDate:'2026-10-15', endDate:'2027-10-14', rent:7800, payCycle:'month', elecRate:5, waterRate:15, utilMode:'monthly', deposit:15600,
      note:'月中起租（範例：多匯了一個月，所以是預收）' }),
    T('s5','車庫',{ name:'周國華', phone:'0921-999-000', bankName:'玉山銀行', bankAccount:'11223',
      startDate:'2026-09-10', endDate:'2027-09-09', rent:3000, payCycle:'quarter', elecRate:'', waterRate:'', utilMode:'monthly', deposit:6000,
      note:'車庫季繳，不收水電（範例：已結清）' })
  ];

  // 抄表：每月 1 號抄一次；初始度數／日期設在起租日
  const meters = {}, waterMeters = {};
  const plan = [
    // 房間, 起租日, 電初始, 每月用電, 水初始, 每月用水, 抄表月份
    ['101','2026-06-01',1200,[180,210,205,160,140,120],  85,[6,7,7,6,5,5], ['07','08','09','10','11','12']],
    ['102','2026-08-01', 800,[150,160,130,110],           40,[5,6,5,4],     ['09','10','11','12']],
    ['201','2026-03-01',3000,[120,130,150,190,220,230,200,150,130],  200,[4,4,5,6,6,6,5,5,4], ['04','05','06','07','08','09','10','11','12']],
    ['203','2026-10-15',2500,[95,120],                    60,[3,5],         ['11','12']]
  ];
  plan.forEach(([room, start, e0, eUse, w0, wUse, months]) => {
    let e = e0, w = w0;
    meters[room]      = { initial:e0, initialDate:start, readings:[] };
    waterMeters[room] = { initial:w0, initialDate:start, readings:[] };
    months.forEach((mm, i) => {
      e += eUse[i]; w += wUse[i];
      meters[room].readings.push({ id:`re${room}${mm}`, date:`2026-${mm}-01`, value:e });
      waterMeters[room].readings.push({ id:`rw${room}${mm}`, date:`2026-${mm}-01`, value:w });
    });
  });

  const P = (id, tid, date, amount, method, note='') => ({ id, tenantId:tid, date, amount, method, note });
  const payments = [
    // 王小明：6～11 月房租＋水電都付了，12 月還沒付
    P('p01','s1','2026-06-01',7500,'轉帳','6月房租'),
    P('p02','s1','2026-07-03',7500+990,'轉帳','7月房租＋6月水電'),
    P('p03','s1','2026-08-02',7500+1155,'轉帳','8月房租＋7月水電'),
    P('p04','s1','2026-09-01',7500+1130,'轉帳','9月房租＋8月水電'),
    P('p05','s1','2026-10-02',7500+890,'現金','10月房租＋9月水電'),
    P('p06','s1','2026-11-03',7500+775,'轉帳','11月房租＋10月水電'),
    // 陳怡君：只付了第一季
    P('p07','s2','2026-08-02',24000,'轉帳','第一季房租'),
    // 林志豪：年租已付，水電大致都付，最後一期只付一部分
    P('p08','s3','2026-03-01',84000,'轉帳','一年房租'),
    P('p09','s3','2026-11-06',8000,'轉帳','4～10月水電（部分）'),
    // 張雅婷：多付了一個月
    P('p10','s4','2026-10-15',7800,'轉帳','10/15起第1個月'),
    P('p11','s4','2026-11-14',7800*2+520,'轉帳','第2、3個月一起付＋水電'),
    // 周國華：每季都付清
    P('p12','s5','2026-09-10',9000,'現金','第一季'),
    // 押金：起租日收
    P('pd1','s1','2026-06-01',15000,'轉帳','押金'), P('pd2','s2','2026-08-01',16000,'轉帳','押金'),
    P('pd3','s3','2026-03-01',14000,'轉帳','押金'), P('pd4','s4','2026-10-15',15600,'轉帳','押金'),
    P('pd5','s5','2026-09-10',6000,'現金','押金'),
  ];
  const E = (id, location, name, model, purchaseDate, price, extra={}) => ({ id, location, name, model, purchaseDate, price, warranty:'', note:'', status:'inUse', ...extra });
  const equipment = [
    E('e01','101','冷氣','日立 RAS-22YSP','2022-05-10',23500),
    E('e02','101','冰箱','聲寶 SR-C10','2023-03-15',6990),
    E('e03','101','電熱水器','櫻花 EH-1210','2019-06-01',9800, { status:'scrapped', scrapDate:'2026-07-20', scrapReason:'內膽漏水，換新' }),
    E('e04','101','電熱水器','櫻花 EH-1251','2026-07-20',11500, { warranty:'2029-07-20' }),
    E('e05','102','冷氣','大金 RXV22','2024-04-02',26800),
    E('e06','102','洗衣機','國際 NA-V110','2021-09-20',15900),
    E('e07','201','冷氣','日立 RAS-22YSP','2020-06-18',22800),
    E('e08','203','冷氣','大金 RXV22','2025-05-05',26800),
    E('e09','車庫','電動鐵捲門','華豐','2020-05-01',32000),
    E('e10','公共區域','監視器（4 鏡頭）','海康威視','2023-01-12',12800),
    E('e11','公共區域','飲水機','賀眾 UR-632','2024-08-30',18500)
  ];
  const M = (id, date, location, type, item, amount, paid, vendor='', equipmentId='', note='') => ({ id, date, location, type, item, amount, paid, vendor, equipmentId, note });
  const maintenance = [
    M('m01','2026-02-10','公共區域','清潔','樓梯間、走廊大掃除',2500,2500,'清潔阿姨'),
    M('m02','2026-04-15','101','清潔','冷氣清洗',1200,1200,'陳師傅','e01'),
    M('m03','2026-04-15','102','清潔','冷氣清洗',1200,1200,'陳師傅','e05'),
    M('m04','2026-04-15','201','清潔','冷氣清洗',1200,1200,'陳師傅','e07'),
    M('m05','2026-07-20','101','維修','熱水器漏水，評估後換新（設備另列）',800,800,'水電行','e03','出勤費'),
    M('m06','2026-08-05','201','維修','冷氣不冷，補冷媒',1800,1800,'陳師傅','e07'),
    M('m07','2026-09-12','車庫','維修','鐵捲門遙控器更換',1500,1500,'華豐','e09'),
    M('m08','2026-10-03','公共區域','耗材','走廊燈管更換 6 支',900,900,'自行更換'),
    M('m09','2026-11-18','203','維修','退租後牆面重新油漆',6500,3000,'油漆師傅','', '前房客退租\n先付訂金 3,000，完工驗收後付尾款'),
    M('m10','2026-11-28','公共區域','耗材','飲水機換濾心',1600,0,'賀眾','e11','月底請款'),
    M('m11','2026-11-30','公共區域','清潔','樓梯間、走廊每月清潔',1500,1500,'清潔阿姨')
  ];
  const maintTemplates = [
    { id:'t1', name:'每月公共區域清潔', location:'公共區域', type:'清潔', item:'樓梯間、走廊每月清潔', amount:1500, vendor:'清潔阿姨', note:'' },
    { id:'t2', name:'冷氣清洗（每間）', location:'101', type:'清潔', item:'冷氣清洗', amount:1200, vendor:'陳師傅', note:'一年一次，記得改位置' },
    { id:'t3', name:'飲水機換濾心', location:'公共區域', type:'耗材', item:'飲水機換濾心', amount:1600, vendor:'賀眾', note:'每半年' }
  ];
  const O = (id, date, type, item, amount, paid, vendor='', note='') => ({ id, date, type, item, amount, paid, vendor, note });
  const opex = [
    O('o01','2026-01-10','廣告','591 租屋網刊登（30 天）',1200,1200,'591 租屋網'),
    O('o02','2026-05-15','稅費','房屋稅',18600,18600,'稅捐處'),
    O('o03','2026-07-05','廣告','591 租屋網刊登（30 天）',1200,1200,'591 租屋網','203 招租'),
    O('o04','2026-09-01','保險','住宅火險＋地震險（一年）',3800,3800,'國泰產險'),
    O('o05','2026-10-05','管理人事','10 月管理員薪資',6000,6000,'管理員 王先生'),
    O('o06','2026-10-18','廣告','591 租屋網刊登（30 天）',1200,1200,'591 租屋網','203 招租'),
    O('o07','2026-11-05','管理人事','11 月管理員薪資',6000,6000,'管理員 王先生'),
    O('o08','2026-11-20','雜支','影印租約、文具',350,350,''),
    O('o09','2026-11-30','稅費','地價稅',5200,0,'稅捐處','繳費期限 11/30，還沒繳')
  ];
  const opexTemplates = [
    { id:'ot1', name:'每月管理員薪資', type:'管理人事', item:'管理員薪資', amount:6000, vendor:'管理員 王先生', note:'' },
    { id:'ot2', name:'591 刊登 30 天', type:'廣告', item:'591 租屋網刊登（30 天）', amount:1200, vendor:'591 租屋網', note:'' }
  ];
  const settings = { bankName:'台灣銀行（004）', bankAccount:'012-345-678901', bankHolder:'園後街房東', billTypes:['電費','水費','網路費','貸款利息','其他'], billTypesLoan:1 };
  // 台電、自來水都是兩個月一期
  const B = (id, type, from, to, date, usage, amount, paid, vendor, note='') => ({ id, type, location:'全棟', from, to, date, usage, amount, paid, vendor, note });
  const bills = [
    B('b01','電費','2026-01-01','2026-02-28','2026-03-10',420,1380,1380,'台電 電號 01-2345-6789'),
    B('b02','電費','2026-03-01','2026-04-30','2026-05-10',720,2450,2450,'台電 電號 01-2345-6789'),
    B('b03','電費','2026-05-01','2026-06-30','2026-07-10',1050,3990,3990,'台電 電號 01-2345-6789','夏月電價'),
    B('b04','電費','2026-07-01','2026-08-31','2026-09-10',1450,6090,6090,'台電 電號 01-2345-6789','夏月電價'),
    B('b05','電費','2026-09-01','2026-10-31','2026-11-10',1280,4480,0,'台電 電號 01-2345-6789','還沒繳'),
    B('b06','水費','2026-01-01','2026-02-28','2026-03-15',14,190,190,'自來水 水號 A1234567'),
    B('b07','水費','2026-03-01','2026-04-30','2026-05-15',22,300,300,'自來水 水號 A1234567'),
    B('b08','水費','2026-05-01','2026-06-30','2026-07-15',36,480,480,'自來水 水號 A1234567'),
    B('b09','水費','2026-07-01','2026-08-31','2026-09-15',48,650,650,'自來水 水號 A1234567'),
    B('b10','水費','2026-09-01','2026-10-31','2026-11-15',46,620,620,'自來水 水號 A1234567'),
    { id:'b11', type:'網路費', location:'全棟', from:'2026-11-01', to:'2026-11-30', date:'2026-11-20', usage:'', amount:1299, paid:1299, vendor:'中華電信 光世代', note:'公共 Wi-Fi' }
  ];
  const bank = { startDate:'2026-01-01', openingBalance:150000 };
  const bankAdj = [
    { id:'adj1', date:'2026-06-21', item:'利息', amount:85, note:'活存利息' },
    { id:'adj2', date:'2026-08-15', item:'房東提領', amount:-30000, note:'' },
    { id:'adj3', date:'2026-11-21', item:'利息', amount:90, note:'' }
  ];
  return { tenants, meters, waterMeters, payments, equipment, maintenance, maintTemplates, opex, opexTemplates, settings, bills,
           bank, bankAdj, recons:[], reconCleared:[], refunds:[],
           notes: [
             { id:'n1', title:'常用師傅電話', content:'冷氣：陳師傅 0912-111-222\n水電：林師傅 0933-444-555\n鎖匠：24 小時 0800-000-123', color:'#2b6a99', pinned:true, createdAt:'2026-03-02', updatedAt:'2026-11-20' },
             { id:'n2', title:'年度待辦', content:'・4 月：全棟冷氣清洗\n・5 月：繳房屋稅\n・9 月：火險續約\n・11 月：繳地價稅', color:'#d88a1c', pinned:false, createdAt:'2026-01-05', updatedAt:'2026-10-01' },
             { id:'n3', title:'203 退租點交', content:'牆面有釘孔，已請油漆師傅估價 6,500。\n鑰匙 2 把已收回。', color:'#a9583a', pinned:false, createdAt:'2026-11-15', updatedAt:'2026-11-18' }
           ], contracts: [], misc: [] };
}
// 範例資料只能放在這台瀏覽器（本機）：正式資料庫不放假資料（第 6 階段 6c）
const sampleAllowed = () => CONFIG.storage === 'local';
function loadSample(){
  if(!sampleAllowed()){ alert('資料存在 Supabase 資料庫時，不能載入範例資料（避免假資料混進正式資料）'); return; }
  if(!confirm('載入範例資料會「取代」目前所有資料（房客、抄表、收款、設備、維護整修、管銷、帳單、對帳、備忘錄），確定嗎？\n（筆記本裡已上傳的合約書和雜項檔案會保留）')) return;
  const keepFiles = { contracts: data.contracts || [], misc: data.misc || [] };   // 已上傳的檔案不要因為載入範例而遺失
  data = migrateEquipExpense(migrateExpensePay(migrateLedger(migrateRoomIds(upgradeShape(migrateLeases(migratePayDeposit(migrateStays(buildSample())))))))); data.contracts = keepFiles.contracts; data.misc = keepFiles.misc;   // migrateLedger：產生應收、沖帳（收款的「其中押金」→ 沖押金）；migrateExpensePay：支出已付金額 → 付款
  // 範例對帳紀錄：6/30 對得起來；11/30 有一筆跨行手續費 $30 還沒記
  data.recons = [
    { id:'rc1', date:'2026-06-30', bankBalance: bookBalance('2026-06-30'), note:'' },
    { id:'rc2', date:'2026-11-30', bankBalance: bookBalance('2026-11-30') - 30, note:'差 30 元，可能是手續費' }
  ];
  migrateRecon(data);                                      // 對帳紀錄記上帳戶（收款帳戶）
  migrateProperty(data);                                   // 房客、支出、設備…記上屬於哪一棟（4d）
  migrateCleanup(data);                                    // 租約、入住紀錄整理（5e）
  save(); currentPage = 'account'; render();
}

/* =========================================================
   第二棟的範例資料（第 4 階段 4e）：在目前的資料（通常是範例資料）加上「中正路」一棟
     測試、截圖用，畫面上沒有按鈕；要看的話在主控台執行 addSampleProperty()
     中正路：101、102、201、202＋公共區域；自己的收租帳戶；3 位房客、抄表、收款、維護整修、管銷、帳單、設備
     101 跟園後街一樣有 101（房號可以重複，編號不同）
   ========================================================= */
function addSampleProperty(){
  if(!sampleAllowed()) throw new Error('資料存在 Supabase 資料庫時，不能加範例物件');
  const P = 'P2', BA = 'BA2';
  if(propertyById(P)) return P;
  data.bankAccounts.push({ id: BA, name: '中正路收租帳戶', bankName: '中國信託（822）', accountNo: '822-555-000111', holder: '中正路房東',
                           openingDate: '2026-06-01', openingBalance: 50000, active: true });
  data.properties.push({ id: P, name: '中正路', address: '中正路 88 號', receivingAccountId: BA });
  const R = code => 'rm2_' + code;
  [['101','suite',8800],['102','suite',9000],['201','suite',9500],['202','suite',9500],['公共區域','common']].forEach(([code, kind, rent], i) =>
    data.rooms.push({ id: R(code), propertyId: P, code, kind, sortOrder: i + 1, active: true, ...(rent ? { defaultRent: rent } : {}) }));
  Object.assign(propSettings(P), { remindDaysBefore: 5, billTypes: ['電費','水費','瓦斯費','貸款利息','其他'] });
  const T = (id, name, phone) => data.tenants.push({ id, name, phone, propertyId: P, archived: false, emergencyName:'', emergencyPhone:'', roommateName:'', roommatePhone:'', bankName:'', bankAccount:'', note:'' });
  const L = (id, tid, room, start, end, rent, cycle, dep) => {
    data.leases.push({ id, tenantId: tid, roomId: R(room), startDate: start, endDate: end, rent, payCycle: cycle, deposit: dep, elecRate: 6, waterRate: 18, utilMode: 'monthly', rentAdjust: {} });
    data.stays.push({ id: 'st_' + tid, tenantId: tid, leaseId: id, roomId: R(room), moveIn: start, moveOut: '' });
    data.tenants.find(t => t.id === tid).roomId = R(room);
  };
  T('c1', '李大同', '0918-111-222'); L('L_c1', 'c1', '101', '2026-09-01', '2027-08-31', 8800, 'month', 17600);
  T('c2', '吳小美', '0928-333-444'); L('L_c2', 'c2', '102', '2026-07-01', '2027-06-30', 9000, 'quarter', 18000);
  T('c3', '黃志明', '0938-555-666'); L('L_c3', 'c3', '201', '2026-11-01', '2027-10-31', 9500, 'month', 19000);
  // 抄表：每月 1 號
  [['101','2026-09-01',500,[150,160,140]],['102','2026-07-01',900,[120,130,110,100,90]],['201','2026-11-01',300,[80]]].forEach(([room, start, e0, use]) => {
    let e = e0, w = 20; const m = meterOf('elec', R(room)), wm = meterOf('water', R(room));
    Object.assign(m, { initial: e0, initialDate: start }); Object.assign(wm, { initial: 20, initialDate: start });
    use.forEach((u, i) => { const d = addMonths(start, i + 1); e += u; w += 5;
      m.readings.push({ id: 'c' + room + 'e' + i, date: d, value: e }); wm.readings.push({ id: 'c' + room + 'w' + i, date: d, value: w }); });
  });
  Object.assign(meterOf('elec', publicMeterKey('elec', P)), { initial: 1000, initialDate: '2026-09-01', readings: [{ id: 'cpe1', date: '2026-12-01', value: 1180 }] });
  syncLedger();
  // 收款（依序沖銷）：李大同付到 11 月；吳小美付了押金和第一季；黃志明只付押金
  const pay = (id, tid, date, amount) => { recordPayment({ id, tenantId: tid, date, amount, method: '轉帳', note: '' }); settleCredit(data.tenants.find(t => t.id === tid)); };
  pay('cp1', 'c1', '2026-09-01', 17600 + 8800); pay('cp2', 'c1', '2026-10-03', 8800 + 900); pay('cp3', 'c1', '2026-11-02', 8800 + 1050);
  pay('cp4', 'c2', '2026-07-01', 18000 + 27000);
  pay('cp5', 'c3', '2026-11-01', 19000);
  // 支出
  const exp = (x, paidOn) => { data.expenses.push({ propertyId: P, vendor: '', note: '', ...x });
    if(paidOn) recordExpensePayment({ id: 'cep_' + x.id, date: paidOn, amount: x.amount, method: '轉帳', bankAccountId: BA }, [{ expenseId: x.id, amount: x.amount }]); };
  exp({ id: 'cx1', category: 'maint', date: '2026-10-12', location: R('101'), type: '維修', item: '馬桶漏水', amount: 1800 }, '2026-10-12');
  exp({ id: 'cx2', category: 'opex', date: '2026-11-05', type: '管理人事', item: '清潔', amount: 2500 }, '2026-11-05');
  exp({ id: 'cx3', category: 'bill', date: '2026-11-20', location: '', type: '電費', from: '2026-09-20', to: '2026-11-19', usage: 1200, amount: 4800 }, '2026-11-25');
  exp({ id: 'cx4', category: 'bill', date: '2026-12-05', location: '', type: '瓦斯費', amount: 650 }, '');
  data.equipment.push({ id: 'ce1', propertyId: P, location: R('公共區域'), name: '中正路熱水器', model: 'H-200', purchaseDate: '2026-08-15', price: 12000, warranty: '2028-08-14', status: 'inUse', note: '' });
  const ex = syncEquipExpense(data.equipment.find(e => e.id === 'ce1'));
  recordExpensePayment({ id: 'cep_ce1', date: '2026-08-15', amount: 12000, method: '轉帳', bankAccountId: BA }, [{ expenseId: ex.id, amount: 12000 }]);
  migrateProperty(data);
  return P;
}
