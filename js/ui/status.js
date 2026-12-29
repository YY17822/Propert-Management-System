/* =========================================================
   畫面：資料狀態（右上角）、通知橫條、唯讀模式、離開前確認、下載備份
   ---------------------------------------------------------
   每則通知都回答四件事：發生什麼事？影響哪些資料？資料安不安全？我該做什麼？
   技術上的錯誤訊息放最後、小字，回報問題時才用得到。
   ========================================================= */

// 會改動資料的按鈕（唯讀、暫停時變灰、按了沒作用）
const WRITE_ACTS = new Set(('newNote saveNote deleteNote editNote pickNoteColor newContract editContract saveContract editMisc saveMisc deleteStored '
  + 'newTenant editTenant saveTenant deleteTenant archiveTenant doArchiveTenant restoreTenant addRate deleteRate addUtilChange deleteUtilChange editPayAlloc savePayAlloc payInOrder settleCredit applyPending applyAllPending keepPending '
  + 'editMoveIn saveMoveIn editRentAmt saveRentAmt rentAmtFill terminateLease doTerminateLease undoTerminateLease completeLease undoCompleteLease renewLease doRenewLease correctLease doCorrectLease signLease doSignLease '
  + 'newEquip editEquip saveEquip scrapEquip doScrap unscrapEquip deleteEquip newMaint editMaint saveMaint deleteMaint '
  + 'saveAsTemplate newTemplate editTemplate saveTemplate deleteTemplate useTemplate '
  + 'newAdj editAdj saveAdj deleteAdj adjPreset saveRecon saveReconSettle reconAdj deleteRecon newBill editBill saveBill deleteBill openExpPay saveExpPay deleteExpPay '
  + 'addBillType removeBillType moveBillType addOpexType removeOpexType moveOpexType addMaintType removeMaintType moveMaintType addExpCat moveExpCat removeExpCat addCatType removeCatType moveCatType newExpCat newOpex editOpex saveOpex deleteOpex opexSaveAsTemplate '
  + 'newOpexTemplate editOpexTemplate saveOpexTemplate deleteOpexTemplate useOpexTemplate resetTemplates insertPh '
  + 'pickTenant putInRoom pickForRoom removeFromRoom doRemoveFromRoom fixMoveOut saveFixMoveOut '
  + 'addRefund deleteRefund addPayment deletePayment addReading deleteReading editReading saveReading toggleSettle editInitial saveInitial openSwap editSwap saveSwap loadSample '
  + 'openPropertyForm saveProperty deleteProperty addRoom moveRoom deleteRoom addBankAccount deleteBankAccount').split(' '));
// 會改動資料的輸入欄位
const WRITE_INPUTS = '[data-chg],[data-set],[data-bank],[data-acct],[data-prop],[data-room-f],[data-baf],#newRoomCode,#backupRemind,#newBankName,#miscInput,#miscCompress,#newBillType,#newOpexType,#newMaintType,[data-expcat],#newExpCatName,#newExpCatBase,.new-cat-type,[id^="mv_"],[id^="md_"],[id^="mn_"],#p_amount,#p_date,#p_note,.p_chk,.p_use,#ep_amount,.ep_chk,.ep_use';

const writeBlocked = () => !canWrite() || !!StoreState.conflict;
const brokenLabels = () => StoreState.broken.map(b => b.label).join('、');

// ---------- 唯讀：把會改資料的按鈕、欄位變灰 ----------
// 「別的地方」：本機＝另一個分頁；資料庫＝別的裝置（或這台的另一個分頁）
const elsewhere = () => CONFIG.storage === 'local' ? '另一個分頁' : '別的裝置（或另一個分頁）';
function applyReadOnly(root){
  root = root || document;
  const off = writeBlocked();
  const tip = StoreState.mode === 'paused' ? `資料在${elsewhere()}被修改過，請重新整理再繼續` : '唯讀模式：目前只能查看，不能修改';
  root.querySelectorAll('[data-act]').forEach(el => {
    if(!WRITE_ACTS.has(el.dataset.act)) return;
    if(off){ el.disabled = true; el.classList.add('ro-off'); el.title = tip; }
  });
  root.querySelectorAll(WRITE_INPUTS).forEach(el => { if(off){ el.disabled = true; el.title = tip; } });
  const drop = root.querySelector('#miscDrop'); if(drop) drop.classList.toggle('ro-off', off);
}
// 按鈕事件、輸入事件的守門（app.js 呼叫）：唯讀時擋下會改資料的動作
const blockedAct = act => writeBlocked() && WRITE_ACTS.has(act);
const blockedInput = el => writeBlocked() && el.matches && el.matches(WRITE_INPUTS);

// ---------- 右上角：資料狀態 ----------
function statusChip(){
  const n = data ? pendingCount() : 0;
  if(StoreState.mode === 'readonly') return ['ro', '🔒 唯讀', '有資料讀不進來，目前只能查看'];
  if(StoreState.mode === 'paused')   return ['bad', '⏸ 已暫停', `資料在${elsewhere()}被修改過`];
  if(StoreState.conflict)            return ['bad', '⚠ 有衝突', '有資料被其他裝置修改過'];
  if(StoreState.saveError)           return ['bad', `⚠ ${n} 筆沒存`, '存檔失敗，自動重試中'];
  if(StoreState.saving || n)         return ['', '儲存中…', ''];
  return ['ok', '✓ 已儲存', StoreState.lastSavedAt ? '最後儲存 ' + StoreState.lastSavedAt.toLocaleTimeString() : ''];
}

// ---------- 通知 ----------
// n = { level:'bad'|'warn', what, affected, safety, todo, actions:[[act, 文字]], tech }
function noticeHtml(n){
  return `<div class="notice notice-${n.level || 'bad'}">
    <div class="notice-what">${n.what}</div>
    <dl class="notice-rows">
      <dt>影響</dt><dd>${n.affected}</dd>
      <dt>資料安全</dt><dd>${n.safety}</dd>
      <dt>怎麼做</dt><dd>${n.todo}</dd>
    </dl>
    ${n.actions && n.actions.length ? `<div class="notice-actions">${n.actions.map(([act, label, primary]) => `<button class="btn sm ${primary ? 'primary' : ''}" data-act="${act}">${label}</button>`).join('')}</div>` : ''}
    ${n.tech ? `<div class="notice-tech">技術資訊（回報問題時提供）：${esc(n.tech)}</div>` : ''}
  </div>`;
}
const pendingTablesText = () => {
  const by = pendingOps().byTable;
  return Object.entries(by).map(([t, k]) => `${tableLabel(t)} ${k} 筆`).join('、');
};
const quotaHint = e => e && /quota/i.test(e.name + ' ' + e.message) ? '（瀏覽器的儲存空間滿了）' : '';

function loadErrorNotice(dialog){
  const list = StoreState.broken;
  return {
    level: 'bad',
    what: dialog ? `資料讀取失敗：${esc(brokenLabels())}讀不進來` : `唯讀模式：${esc(brokenLabels())}資料讀取失敗，目前只能查看，不能修改`,
    affected: list.map(b => `<b>${esc(b.label)}</b>：${esc(b.error)}`).join('<br>') + '<br><span class="muted">其他資料都正常讀到了。</span>',
    safety: '原本存著的資料沒有被修改或刪除。為了保護它，目前不會存任何修改。',
    todo: (dialog ? '先按「下載備份」保存一份（包含讀不進來那幾張表的原始內容，之後可以用來救回），再按「只看不改」查看其他資料。如果只是暫時的問題，可以按「重新開啟」再試一次。'
                  : '可以查看資料，但不能修改。請先「下載備份」，再「重新開啟」試試；如果一直讀不進來，帶著備份檔回報問題。')
      + '<br><b>如果有之前正常的備份檔</b>（設定 → 匯出備份），可以按「從備份還原」用它把資料救回來（會取代目前所有資料）。',
    actions: dialog ? [['backup', '下載備份', true], ['restoreBackup', '從備份還原'], ['viewOnly', '只看不改'], ['reloadPage', '重新開啟']]
                    : [['backup', '下載備份', true], ['restoreBackup', '從備份還原'], ['reloadPage', '重新開啟']],
    tech: list.map(b => `${b.table}: ${b.error}`).join('｜')
  };
}
function bannerNotices(){
  const out = [];
  if(StoreState.mode === 'readonly') out.push(loadErrorNotice(false));
  if(StoreState.mode === 'paused'){
    const n = data ? pendingCount() : 0;
    out.push({ level: 'bad', what: `這份資料在${elsewhere()}被修改過，請重新整理再繼續`,
      affected: '全部資料：這個分頁顯示的可能是舊的內容。',
      safety: `${elsewhere()}的修改已經存好了。為了避免互相覆蓋，這個分頁已暫停存檔，也不能修改。`
        + (n ? `<br><b class="warn">這個分頁還有 ${n} 筆修改沒存（${esc(pendingTablesText())}），重新整理後會不見；需要的話先下載備份。</b>` : ''),
      todo: CONFIG.storage === 'local' ? '按「重新整理」載入最新資料再繼續。之後請只開一個分頁使用。' : '按「重新整理」載入最新資料再繼續。',
      actions: n ? [['reloadPage', '重新整理', true], ['backup', '下載備份']] : [['reloadPage', '重新整理', true]] });
  }
  if(StoreState.conflict){
    const c = StoreState.conflict;
    out.push({ level: 'bad', what: `這筆資料剛被其他裝置修改過（${esc(c.label)}）`,
      affected: `${esc(c.label)}：${c.ids.length} 筆（${esc(c.ids.slice(0, 5).join('、'))}${c.ids.length > 5 ? '…' : ''}）`,
      safety: '你的修改還沒存，但還留在這個畫面裡；對方的修改也還在。現在先暫停存檔，等你決定。',
      todo: '選「重新載入」改用對方的版本（你這幾筆修改會放棄），或選「用我的覆蓋」保留你的版本。',
      actions: [['reloadPage', '重新載入'], ['conflictOverwrite', '用我的覆蓋'], ['backup', '下載備份']], tech: c.error });
  }
  if(StoreState.saveError && canWrite() && !StoreState.conflict){
    const n = data ? pendingCount() : 0, e = StoreState.saveError;
    out.push({ level: 'bad', what: '資料儲存失敗' + quotaHint(e),
      affected: n ? `有 ${n} 筆修改還沒存進去：${esc(pendingTablesText())}` : '剛才的修改',
      safety: `這些修改還在這個畫面裡，沒有遺失；系統每 ${SAVE_RETRY_MS / 1000} 秒會自動重試。存好之前請不要關閉或重新整理這個分頁。`,
      todo: '等右上角變回「✓ 已儲存」，這條紅色通知就會消失。如果一直失敗，先按「下載備份」把目前的資料存成檔案。',
      actions: [['retrySave', '立即重試', true], ['backup', '下載備份']], tech: errText(e) });
  }
  const bk = backupNotice(); if(bk) out.push(bk);
  return out;
}

/* ---------------------------------------------------------
   備份提醒（第 6 階段 6d；只有資料庫版）
     Supabase 免費版不會自動備份 → 超過設定的天數（預設 7 天）沒有下載備份，上方出現黃色提醒
     上次下載的時間記在資料庫（全系統設定），哪台裝置下載都算；「明天再提醒」只記在這台裝置
   --------------------------------------------------------- */
const BACKUP_REMIND_DEFAULT = 7;
const backupRemindDays = () => { const v = data && data.settings && data.settings.backupRemindDays; return v == null ? BACKUP_REMIND_DEFAULT : Number(v); };
const daysSince = iso => { const t = Date.parse(iso || ''); return isNaN(t) ? null : Math.floor((Date.now() - t) / 86400000); };
// 有沒有值得備份的資料（只有物件、房間的空殼不算）
const hasRealData = () => !!data && ['tenants', 'payments', 'expenses', 'notes', 'misc', 'contracts', 'equipment'].some(k => (data[k] || []).length);
function backupDue(){
  if(!noLegacy() || !canWrite() || StoreState.conflict || !hasRealData()) return null;
  const every = backupRemindDays(); if(!(every > 0)) return null;
  const n = daysSince(data.settings && data.settings.lastBackupAt);
  if(n != null && n < every) return null;
  let snooze = null; try{ snooze = localStorage.getItem('ui:backupSnooze'); }catch(e){}
  if(snooze === today()) return null;
  return { days: n, every };
}
function backupNotice(){
  const due = backupDue(); if(!due) return null;
  return { level: 'warn', what: due.days == null ? '還沒有下載過備份' : `已經 ${due.days} 天沒有下載備份`,
    affected: '全部資料（房客、合約、收付款、抄表、支出…）',
    safety: '資料都好好存在資料庫裡。但 Supabase 免費版不會自動備份：萬一資料庫出問題或資料被誤改，只能用你下載的備份救回。',
    todo: `按「下載備份」存一份到電腦，建議再放一份到雲端硬碟。每 ${due.every} 天提醒一次（設定 → 全系統設定 → 備份與匯出可以調整）。`,
    actions: [['backup', '下載備份', true], ['snoozeBackup', '明天再提醒']] };
}
function snoozeBackup(){ try{ localStorage.setItem('ui:backupSnooze', today()); }catch(e){} renderStatus(); }
// 下載了備份：記下時間（資料庫版；唯讀、暫停時不記）
function markBackedUp(){
  if(!noLegacy() || !canWrite() || !data) return;
  data.settings = data.settings || {};
  data.settings.lastBackupAt = new Date().toISOString();
  save();
}

// 狀態有變就更新（儲存層呼叫）
// 連線燈號：本機＝灰；資料庫：綠＝正常、黃＝連線中／暫停／衝突、紅＝連不到或存檔失敗
function connLight(){
  if(CONFIG.storage === 'local') return ['off', '本機', '資料只存在這台瀏覽器（沒有連線資料庫）'];
  const c = StoreState.conn, t = c && c.at ? `（${c.at.toLocaleTimeString()} 確認）` : '';
  if(c && c.ok === false) return ['red', '連線中斷', `連不到 Supabase：${c.error || '請檢查網路'}${t}`];
  if(StoreState.saveError) return ['red', '存檔失敗', '連得到資料庫，但存檔失敗，自動重試中'];
  if(StoreState.mode === 'paused' || StoreState.conflict) return ['yellow', '已連線', `已連線 Supabase，但需要你處理上方的提示${t}`];
  if(!c || c.ok == null) return ['yellow', '連線中', '正在連線 Supabase'];
  return ['green', '已連線', `已連線 Supabase，資料存在資料庫${t}` + (StoreState.remoteAt ? `\n${StoreState.remoteAt.toLocaleTimeString()} 已載入別的裝置的修改` : '')];
}
function renderStatus(){
  const s = $('#saveStatus'), bar = $('#statusBar'), lt = $('#connLight');
  if(lt){ if(!data){ lt.innerHTML = ''; } else { const [c, txt, tip] = connLight(); lt.className = 'conn-light ' + c; lt.title = tip; lt.innerHTML = `<i></i><span>${esc(txt)}</span>`; } }
  if(!s || !bar) return;
  if(!data){ s.innerHTML = ''; bar.innerHTML = ''; return; }
  const [cls, text, tip] = statusChip();
  s.className = 'save-status ' + cls; s.textContent = text; s.title = tip;
  bar.innerHTML = bannerNotices().map(noticeHtml).join('');
  applyReadOnly(document);
}
onStoreChange = renderStatus;

// 開啟時有資料讀不進來：先跳出說明，讓使用者選
function showLoadError(){
  openModal(noticeHtml(loadErrorNotice(true)), true);
}

// ---------- 下載備份 ----------
function downloadBackup(){
  const b = buildBackup(), d = new Date(), p = n => String(n).padStart(2, '0');
  const name = `套房管理備份_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}.json`;
  const url = URL.createObjectURL(new Blob([JSON.stringify(b, null, 1)], { type: 'application/json' }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  markBackedUp();                                       // 備份提醒（6d）
  return name;
}

// ---------- 還有沒存的修改：關閉分頁或重新整理前確認 ----------
window.addEventListener('beforeunload', e => {
  if(!data || !(StoreState.saving || pendingCount())) return;
  if(StoreState.mode === 'readonly') return;            // 唯讀本來就不存，不用問
  e.preventDefault(); e.returnValue = '還有資料沒存，確定離開？';   // 瀏覽器會顯示它自己的提示文字
  return e.returnValue;
});
