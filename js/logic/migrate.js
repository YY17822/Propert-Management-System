/* =========================================================
   舊資料轉換（讀檔時執行）
   ========================================================= */
/* ---------------------------------------------------------
   入住紀錄 data.stays（第 1 步：先建資料，計算還沒改成讀它）
   一筆 = 某位房客住在某個房間的一段時間：
     { id, tenantId, roomId,
       moveIn:  入住日,
       moveOut: 實際退租日（'' = 還住著）,
       （房租調整放在房客的 rateChanges，kind:'rent'，跟電費、水費單價同一套）
       migrated:  true = 從舊資料自動轉入,
       needsCheck: true = 舊資料已移出房間但沒有到期日，退租日未知，請確認 }
   --------------------------------------------------------- */
// 舊資料轉換：還沒有 stays 時，每位住過房間的房客依「起租日、到期日、目前（或最後）房間」建立一筆
// 讀檔時由儲存層的 normalizeData() 執行（每種儲存實作共用）
function migrateStays(d){
  if(Array.isArray(d.stays)){ d.stays.forEach(s => { delete s.rent; delete s.rentChanges; }); return d; }
  d.stays = [];
  (d.tenants || []).forEach(t => {
    const room = t.roomId || t.lastRoomId;
    if(!room) return;                                   // 從沒住進房間的房客，沒有入住紀錄
    const living = !!t.roomId && !t.archived;           // 還住在房間裡 → 退租日留空
    // 已移出：到期日、移至歷史日取比較早的那天（提早退租時，歸檔日比較接近實際退租日）
    const ends = [t.endDate, t.archivedAt].filter(Boolean).sort();
    const moveOut = living ? '' : (ends[0] || '');
    const st = { id:'st_' + t.id, tenantId:t.id, roomId:room, moveIn:t.startDate || '', moveOut,
                 migrated:true };
    if(!living && !moveOut) st.needsCheck = true;
    d.stays.push(st);
  });
  return d;
}
// 舊資料轉換：以前收款一律「先沖押金」，現在收款要註明其中押金多少（payment.deposit）
//   依原本的順序，把最早的幾筆收款標成押金，直到押金金額為止 → 每個人的尚欠金額不變
//   讀檔時由儲存層的 normalizeData() 執行
function migratePayDeposit(d){
  if(d.payDepositV) return d;
  (d.tenants || []).forEach(t => {
    let need = (!t.cancelledAt && t.startDate && Number(t.deposit)) || 0;
    (d.payments || []).filter(p => p.tenantId === t.id).sort((a,b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0)
      .forEach(p => { if(p.deposit != null) return; const x = Math.min(need, p.amount); p.deposit = x; need -= x; });
  });
  (d.payments || []).forEach(p => { if(p.deposit == null) p.deposit = 0; });
  d.payDepositV = 1;
  return d;
}

// 帳單類別加入「貸款利息」（放在「其他」前面）：已經存過類別清單的，補上一次就好
//   之後使用者在設定裡刪掉，不會再加回來（記下 settings.billTypesLoan）
//   第 4 階段 4d 起設定分棟：已經分好的資料，每一棟的設定各檢查一次
function migrateBillTypes(d){
  const ps = d.propertySettings && typeof d.propertySettings === 'object' ? Object.values(d.propertySettings) : null;
  (ps || [d.settings = d.settings || {}]).forEach(st => {
    if(!st || typeof st !== 'object' || st.billTypesLoan) return;
    if(Array.isArray(st.billTypes) && st.billTypes.length && !st.billTypes.includes('貸款利息')){
      const t = st.billTypes.slice(), k = t.indexOf('其他');
      t.splice(k < 0 ? t.length : k, 0, '貸款利息'); st.billTypes = t;
    }
    st.billTypesLoan = 1;
  });
  return d;
}
// 舊資料轉換：合約條件原本記在房客身上 → 每位房客建一份租約（data.leases），房客只留個人資料
//   以前「移出房客」＝退租：已移出（目前不在房間）的房客 → 在最後一段的退租日解約
//   以前「取消入住」→ 在取消日解約（違約金＝沒收金額）；已歸檔的房客 → 合約已完成
//   入住紀錄、押金收款、退押金都標上合約
const LEASE_FIELDS = ['startDate','endDate','rent','payCycle','deposit','elecRate','waterRate','utilMode','rateChanges','rentAdjust'];
function migrateLeases(d){
  if(Array.isArray(d.leases)) return d;
  d.leases = [];
  (d.tenants || []).forEach(t => {
    const stays = (d.stays || []).filter(s => s.tenantId === t.id).sort((a,b) => (a.moveIn || '') < (b.moveIn || '') ? -1 : 1);
    const has = t.startDate || (t.rent !== '' && t.rent != null) || stays.length;
    if(has){
      const last = stays[stays.length - 1];
      const l = { id: 'L_' + t.id, tenantId: t.id, roomId: t.roomId || (last && last.roomId) || t.lastRoomId || '' };
      LEASE_FIELDS.forEach(k => { if(t[k] !== undefined) l[k] = t[k]; });
      l.rateChanges = l.rateChanges || []; l.rentAdjust = l.rentAdjust || {};
      if(t.cancelledAt){   // 舊版取消入住：不收房租、不收押金 → 解約日放在起租日前一天、押金 0，結果跟舊版一樣
        l.terminatedAt = l.startDate && t.cancelledAt >= l.startDate ? addDays(l.startDate, -1) : t.cancelledAt;
        l.deposit = 0; l.terminateFee = Number(t.cancelFee) || 0; l.terminateFeeDate = t.cancelledAt;   // 違約金應收日維持取消那天
        l.terminateNote = (t.cancelNote ? t.cancelNote + '・' : '') + `取消入住（${t.cancelledAt}）`;
      }
      else if(!t.roomId && last && last.moveOut) l.terminatedAt = last.moveOut;
      if(t.archived) l.completedAt = t.archivedAt || l.terminatedAt || l.endDate || '';
      d.leases.push(l);
      stays.forEach(s => { s.leaseId = l.id; });
      (d.payments || []).forEach(p => { if(p.tenantId === t.id && Number(p.deposit)) p.leaseId = l.id; });
      (d.refunds || []).forEach(r => { if(r.tenantId === t.id && r.kind === 'deposit') r.leaseId = l.id; });
    }
    LEASE_FIELDS.concat(['cancelledAt','cancelFee','cancelNote']).forEach(k => delete t[k]);
  });
  return d;
}
// 舊資料整理（第 5 階段 5e，讀檔時；做幾次結果都一樣）：讓每一筆都能放進正式欄位，不用再記在過渡欄位 legacy
//   租約：沒有單期自訂房租的記 {}；很早以前的資料缺電費、水費單價、押金欄位 → 空白（跟存了再讀回來的結果一樣）
//   入住紀錄：拿掉「從舊資料自動轉入」的記號 migrated（程式沒有用到）
function migrateCleanup(d){
  (d.leases || []).forEach(l => {
    if(!l.rentAdjust || typeof l.rentAdjust !== 'object' || Array.isArray(l.rentAdjust)) l.rentAdjust = {};
    ['elecRate', 'waterRate', 'deposit'].forEach(k => { if(l[k] === undefined) l[k] = ''; });
  });
  (d.stays || []).forEach(s => { delete s.migrated; });
  return d;
}
