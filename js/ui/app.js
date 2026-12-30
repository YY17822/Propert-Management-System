/* =========================================================
   畫面架構：分頁清單、按鈕事件、啟動
   ========================================================= */

const PAGES = {
  room:   { title:'Room',   render: renderRoom },
  tenant: { title:'Tenant', render: renderTenant },
  meter:  { title:'電表',   render: () => renderMeterPage('elec') },
  water:  { title:'水表',   render: () => renderMeterPage('water') },
  account:{ title:'帳款',   render: renderAccount },
  equip:  { title:'設備',   render: renderEquip },
  expense:{ title:'支出',   render: renderExpense },        // 第 4 階段：維護整修、管銷、帳單合成一個分頁
  report: { title:'報表',   render: renderReport },
  recon:  { title:'對帳',   render: renderRecon },
  notebook:{ title:'📒', tip:'筆記本', render: renderNotebook },
  settings:{ title:'設定',  render: renderSettings }
};
const ACTIONS = {
  newNote:      () => openNoteForm(),
  noteFilter:   el => { data.settings.noteOnlyPinned = el.dataset.v === 'pinned'; save(); render(); },
  noteView:     el => { data.settings.noteCompact = el.dataset.v === 'compact'; save(); render(); },
  editNote:     el => openNoteForm(data.notes.find(n => n.id === el.dataset.id)),
  saveNote:     el => saveNote(el.dataset.id),
  deleteNote:   el => deleteNote(el.dataset.id),
  pickNoteColor:el => { $('#n_color').value = el.dataset.v; document.querySelectorAll('.color-dot').forEach(d => d.classList.toggle('on', d === el)); },
  newContract:  () => openContractForm(),
  editContract: el => openContractForm(data.contracts.find(c => c.id === el.dataset.id)),
  saveContract: el => saveContract(el.dataset.id),
  editMisc:     el => openMiscForm(data.misc.find(m => m.id === el.dataset.id)),
  saveMisc:     el => { const m = data.misc.find(x => x.id === el.dataset.id); m.title = $('#x_title').value.trim(); m.note = $('#x_note').value; save(); closeModal(); render(); },
  openFile:     el => openStoredFile(data[el.dataset.list].find(x => x.id === el.dataset.id), false),
  downloadFile: el => openStoredFile(data[el.dataset.list].find(x => x.id === el.dataset.id), true),
  deleteStored: el => deleteStored(el.dataset.list, el.dataset.id),
  doLogin:      () => doLogin(),
  backup:       () => downloadBackup(),
  snoozeBackup: () => snoozeBackup(),
  exportJson:   () => exportJson(),
  exportExcel:  () => exportExcel(),
  exportExcelScope: el => exportExcelOf(el.dataset.v === 'all' ? allPids() : [curPid()]),   // 好幾棟：匯出目前這棟／全部（5d）
  restoreBackup:() => pickRestoreFile(),
  doRestore:    () => doRestore(),
  viewOnly:     () => closeModal(),
  reloadPage:   () => location.reload(),
  retrySave:    () => retrySaveNow(),
  conflictOverwrite: () => resolveConflictOverwrite(),
  logout:       () => doLogout(),
  go:           el => { currentPage = el.dataset.page; tenantView = 'current'; render(); },
  newTenant:    () => openTenantForm(),
  editTenant:   el => openTenantForm(data.tenants.find(t => t.id === el.dataset.id)),
  saveTenant:   el => saveTenant(el.dataset.id),
  deleteTenant: el => deleteTenant(el.dataset.id),
  archiveTenant:el => archiveTenant(el.dataset.id),
  openRates:    el => openRates(el.dataset.id),
  editPayAlloc: el => openPayAlloc(el.dataset.id, el.dataset.tenant),
  savePayAlloc: el => savePayAlloc(el.dataset.id, el.dataset.tenant),
  payInOrder:   () => { payTouched = true; payInOrder(); },
  editMoveIn:   el => openEditMoveIn(el.dataset.sid),
  saveMoveIn:   el => saveMoveIn(el.dataset.sid),
  editRentAmt:  el => openRentAdjust(el.dataset.id, el.dataset.key),
  saveRentAmt:  el => saveRentAmt(el.dataset.id, el.dataset.key),
  rentAmtFill:  el => { $('#ra_amt').value = el.dataset.v; },
  terminateLease: el => openTerminateLease(el.dataset.id, el.dataset.lease),
  renewLease:   el => openRenewLease(el.dataset.id),
  doRenewLease: el => doRenewLease(el.dataset.id),
  correctLease: el => openCorrectLease(el.dataset.id, el.dataset.lease),
  doCorrectLease: el => doCorrectLease(el.dataset.id, el.dataset.lease),
  signLease:    el => openSignLease(el.dataset.id),
  doSignLease:  el => doSignLease(el.dataset.id),
  signPickRoom: el => signPickRoom(el.dataset.room, el.dataset.start),
  doTerminateLease: el => doTerminateLease(el.dataset.id, el.dataset.lease),
  undoTerminateLease: el => undoTerminateLease(el.dataset.id, el.dataset.lease),
  completeLease: el => completeLease(el.dataset.lease),
  undoCompleteLease: el => undoCompleteLease(el.dataset.lease),
  newEquip:     el => openEquipForm(null, el.dataset.loc),
  editEquip:    el => openEquipForm(data.equipment.find(e => e.id === el.dataset.id)),
  saveEquip:    el => saveEquip(el.dataset.id),
  scrapEquip:   el => openScrap(el.dataset.id),
  doScrap:      el => doScrap(el.dataset.id),
  unscrapEquip: el => unscrapEquip(el.dataset.id),
  deleteEquip:  el => deleteEquip(el.dataset.id),
  newMaint:     () => openMaintForm(),
  expRange:     el => { [expFrom, expTo] = presetRange(el.dataset.v); render(); },
  expCat:       el => { expCat = el.dataset.v; expType = 'all'; render(); },
  expTypePick:  el => { expType = expType === el.dataset.v ? 'all' : el.dataset.v; render(); },
  newExpense:   () => openNewExpense(),
  editExpense:  el => openExpenseForm(el.dataset.id),
  expTemplates: () => openExpTemplates(),
  equipRange:   el => { [equipFrom, equipTo] = presetRange(el.dataset.v); render(); },
  rptRange:     el => { [rptFrom, rptTo] = presetRange(el.dataset.v); render(); },
  rptBasis:     el => { rptBasis = el.dataset.v; render(); },
  rptProp:      el => toggleRptProp(el.dataset.v),          // 報表選物件（4e）
  newAdj:       () => openAdjForm(),
  reconAdj:     () => { const d = Math.round((Number(reconBankInput) - bookBalance(reconDate, reconAccount || defaultAccountId())) * 100) / 100;
                        openAdjForm({ date: reconDate, amount: d, item: '' }, true); },
  editAdj:      el => openAdjForm(data.bankAdj.find(a => a.id === el.dataset.id)),
  saveAdj:      el => saveAdj(el.dataset.id),
  deleteAdj:    el => deleteAdj(el.dataset.id),
  adjPreset:    el => { $('#a_item').value = el.dataset.v; $('#a_dir').value = el.dataset.dir; $('#a_amount').focus(); },
  saveRecon:    () => saveRecon(false),
  saveReconSettle: () => saveRecon(true),
  deleteRecon:  el => confirmDeleteRecon(el.dataset.id),
  ledgerReset:  () => { ledgerFrom = ''; ledgerTo = ''; render(); },
  newBill:      () => openBillForm(),
  editBill:     el => openBillForm(data.expenses.find(b => b.id === el.dataset.id)),
  saveBill:     el => saveBill(el.dataset.id),
  deleteBill:   el => deleteBill(el.dataset.id),
  addBillType:  () => addBillType(),
  removeBillType: el => removeBillType(el.dataset.v),
  moveBillType: el => moveBillType(el.dataset.v, Number(el.dataset.dir)),
  addOpexType:  () => addOpexType(),
  addMaintType: () => addMaintType(),
  // 支出大類別（全系統設定）、新增大類別的子類別（這棟的設定）
  addExpCat:    () => addExpCat(),
  moveExpCat:   el => moveExpCat(el.dataset.v, Number(el.dataset.dir)),
  removeExpCat: el => removeExpCat(el.dataset.v),
  addCatType:   el => addCatType(el.dataset.cat),
  removeCatType:el => removeCatType(el.dataset.cat, el.dataset.v),
  moveCatType:  el => moveCatType(el.dataset.cat, el.dataset.v, Number(el.dataset.dir)),
  newExpCat:    el => { closeModal(); openExpCatForm(el.dataset.cat); },
  removeMaintType: el => removeMaintType(el.dataset.v),
  moveMaintType: el => moveMaintType(el.dataset.v, Number(el.dataset.dir)),
  removeOpexType: el => removeOpexType(el.dataset.v),
  moveOpexType: el => moveOpexType(el.dataset.v, Number(el.dataset.dir)),
  newOpex:      () => openOpexForm(),
  editOpex:     el => openOpexForm(data.expenses.find(x => x.id === el.dataset.id)),
  saveOpex:     el => saveOpex(el.dataset.id),
  deleteOpex:   el => deleteOpex(el.dataset.id),
  opexSaveAsTemplate: () => opexSaveAsTemplate(),
  openOpexTemplates:  () => openOpexTemplates(),
  newOpexTemplate:    () => openOpexTemplateForm(),
  editOpexTemplate:   el => openOpexTemplateForm(data.expenseTemplates.find(t => t.id === el.dataset.id)),
  saveOpexTemplate:   el => saveOpexTemplate(el.dataset.id),
  deleteOpexTemplate: el => deleteOpexTemplate(el.dataset.id),
  openMessage:  el => openMessage(el.dataset.id),
  msgKind:      el => openMessage(el.dataset.id, el.dataset.v),
  copyMsg:      () => copyMsg(),
  insertPh:     el => insertPlaceholder(el.dataset.v),
  resetTemplates: () => { if(!confirm('把兩段訊息恢復成預設內容？')) return; const s = propSettings(); s.tplUpcoming = DEFAULT_SETTINGS.tplUpcoming; s.tplOverdue = DEFAULT_SETTINGS.tplOverdue; save(); render(); },
  useOpexTemplate:    el => { openOpexForm(); $('#o_template').value = el.dataset.id; applyOpexTemplate(el.dataset.id); },
  openExpPay:   el => openExpPay(el.dataset.id),
  saveExpPay:   el => saveExpPay(el.dataset.id),
  deleteExpPay: el => deleteExpPay(el.dataset.id, el.dataset.exp),
  saveAsTemplate: () => saveAsTemplate(),
  openTemplates:() => openTemplates(),
  newTemplate:  () => openTemplateForm(),
  editTemplate: el => openTemplateForm(data.expenseTemplates.find(t => t.id === el.dataset.id)),
  saveTemplate: el => saveTemplate(el.dataset.id),
  deleteTemplate: el => deleteTemplate(el.dataset.id),
  useTemplate:  el => { openMaintForm(); $('#m_template').value = el.dataset.id; applyTemplate(el.dataset.id); },
  editMaint:    el => openMaintForm(data.expenses.find(m => m.id === el.dataset.id)),
  saveMaint:    el => saveMaint(el.dataset.id),
  deleteMaint:  el => deleteMaint(el.dataset.id),
  addRate:      el => addRate(el.dataset.id),
  deleteRate:   el => deleteRate(el.dataset.id, el.dataset.cid),
  pickTenant:   el => openPickTenant(el.dataset.room),
  putInRoom:    el => putInRoom(el.dataset.room, el.dataset.id),
  pickForRoom:  el => pickForRoom(el.dataset.room, el.dataset.id),
  removeFromRoom: el => removeFromRoom(el.dataset.room),
  doRemoveFromRoom: el => doRemoveFromRoom(el.dataset.room),
  doArchiveTenant: el => doArchiveTenant(el.dataset.id),
  fixMoveOut:   el => openFixMoveOut(el.dataset.sid),
  saveFixMoveOut: el => saveFixMoveOut(el.dataset.sid),
  restoreTenant:el => restoreTenant(el.dataset.id),
  openAccount:  el => openAccount(el.dataset.id, el.dataset.lease),
  addRefund:    el => addRefund(el.dataset.id),
  deleteRefund: el => deleteRefund(el.dataset.id, el.dataset.tenant),
  accountMonth: el => { const n = Number(el.dataset.v); accountMonth = n === 0 ? today().slice(0,7) : shiftMonth(accountMonth, n); render(); },
  loadSample:   () => loadSample(),
  // 物件、房間、銀行帳戶（第 4 階段 4d-2）
  settingsView: el => { settingsView = el.dataset.v; render(); },
  // 異動紀錄、已刪除的資料（第 5 階段 5b；只是查看）
  openAudit:    el => { auditView = el.dataset.v || 'log'; auditAction = 'all'; auditTable = 'all'; auditQuery = ''; openAudit(); },
  auditView:    el => { auditView = el.dataset.v; auditLimit = 100; renderAudit(); },
  auditMore:    () => { auditLimit += 100; renderAudit(); },
  switchProperty: el => setCurrentProperty(el.dataset.id),
  openPropertyForm: () => openPropertyForm(),
  saveProperty: () => saveProperty(),
  deleteProperty: el => deleteProperty(el.dataset.id),
  addRoom:      () => addRoom(),
  moveRoom:     el => moveRoom(el.dataset.id, Number(el.dataset.dir)),
  deleteRoom:   el => deleteRoom(el.dataset.id),
  addBankAccount: () => addBankAccount(),
  deleteBankAccount: el => deleteBankAccount(el.dataset.id),
  addPayment:   el => addPayment(el.dataset.id),
  applyPending:    el => doApplyPending(el.dataset.id, el.dataset.charge),
  applyAllPending: el => doApplyPending(el.dataset.id),
  keepPending:     el => doKeepPending(el.dataset.id, el.dataset.charge),
  settleCredit: el => { const t = data.tenants.find(x => x.id === el.dataset.id); settleCredit(t); save(); render(); openAccount(t.id); },
  deletePayment:el => deletePayment(el.dataset.id, el.dataset.tenant),
  tenantView:   el => { tenantView = el.dataset.v; render(); },
  closeModal:   el => el.classList.contains('modal-x') ? tryCloseModal() : closeModal(),   // 右上角 ✕：打過字先問；「取消」：明確不要，直接關
  addReading:   el => addReading(el.dataset.kind, el.dataset.meter),
  meterHistory: el => openMeterHistory(el.dataset.kind, el.dataset.meter),
  addUtilChange: el => addUtilChange(el.dataset.id),
  deleteUtilChange: el => deleteUtilChange(el.dataset.id, el.dataset.eid),
  editInitial:  el => openEditInitial(el.dataset.kind, el.dataset.meter),
  saveInitial:  el => saveInitial(el.dataset.kind, el.dataset.meter),
  toggleSettle: el => toggleSettle(el.dataset.kind, el.dataset.meter, el.dataset.id, !!el.dataset.back),
  deleteReading:el => deleteReading(el.dataset.kind, el.dataset.meter, el.dataset.id),
  editReading:  el => openEditReading(el.dataset.kind, el.dataset.meter, el.dataset.id, !!el.dataset.back),
  openSwap:     el => openSwap(el.dataset.kind, el.dataset.meter),
  editSwap:     el => openSwap(el.dataset.kind, el.dataset.meter, el.dataset.id, !!el.dataset.back),
  saveSwap:     el => saveSwap(el.dataset.kind, el.dataset.meter, el.dataset.id, !!el.dataset.back),
  saveReading:  el => saveReading(el.dataset.kind, el.dataset.meter, el.dataset.id, !!el.dataset.back)
};
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if(!el || !ACTIONS[el.dataset.act]) return;
  const act = el.dataset.act;
  if(data == null && act !== 'doLogin') return;     // 還沒登入／還沒讀到資料
  if(blockedAct(act)) return;                       // 唯讀、暫停：會改資料的按鈕沒作用（按鈕也已變灰）
  ACTIONS[act](el);
});
$('#version').textContent = 'v' + APP_VERSION;
// 分頁列空間不夠時可以左右滑：滑鼠滾輪（上下）也能左右捲動
$('#tabs').addEventListener('wheel', e => {
  const t = e.currentTarget;
  if(t.scrollWidth <= t.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
  t.scrollLeft += e.deltaY; e.preventDefault();
}, { passive: false });
// 初始度數：輸入完（離開欄位）就自動儲存
document.addEventListener('change', e => {
  if(blockedInput(e.target)){ render(); return; }   // 唯讀、暫停：不接受修改，畫面還原
  if(e.target.id === 'miscInput'){ uploadMisc(e.target.files); return; }
  if(e.target.classList && (e.target.classList.contains('p_chk') || e.target.classList.contains('p_use'))){ payAllocChanged(e.target); return; }   // 收款沖帳：勾選、改金額
  if(e.target.id === 'ep_amount' || (e.target.classList && (e.target.classList.contains('ep_chk') || e.target.classList.contains('ep_use')))){ expPayChanged(e.target); return; }   // 支出付款視窗
  if(e.target.id === 'p_amount'){ if(!payTouched) payInOrder(); else updatePayAlloc(); return; }
  if(e.target.id === 'restoreFile'){ const f = e.target.files[0]; e.target.value = ''; readRestoreFile(f); return; }
  if(e.target.id === 'miscCompress'){ data.settings.miscCompress = e.target.checked; save(); return; }
  if(e.target.id === 'backupRemind'){ data.settings.backupRemindDays = Number(e.target.value); save(); render(); renderStatus(); return; }   // 備份提醒天數（6d）
  if(e.target.id === 'c_file' && e.target.files[0] && !$('#c_title').value.trim()){ $('#c_title').value = e.target.files[0].name.replace(/\.[^.]+$/, ''); }
  const el = e.target;
  if(el.dataset.chg === 'initial'){
    const m = meterOf(el.dataset.kind, el.dataset.meter), v = el.value === '' ? '' : Number(el.value);
    if(!confirmMeterChange(el.dataset.kind, el.dataset.meter, () => { m.initial = v; }, '初始度數')){ render(); return; }   // 取消 → 還原畫面
    m.initial = v;
    save(); render();
  }
  if(el.id === 'accountMonth' && el.value){ accountMonth = el.value; render(); return; }
  if(el.id === 'equipFilter'){ equipFilter = el.value; render(); return; }
  if(el.id === 'equipShowScrapped'){ equipShowScrapped = el.checked; render(); return; }
  if(el.id === 'equipSumWithScrapped'){ equipSumWithScrapped = el.checked; render(); return; }
  if(el.id === 'expFrom'){ expFrom = el.value; render(); return; }        // 支出分頁的篩選
  if(el.id === 'expTo'){ expTo = el.value; render(); return; }
  if(el.id === 'expType'){ expType = el.value; render(); return; }
  if(el.id === 'expLoc'){ expLoc = el.value; render(); return; }
  if(el.id === 'expUnpaid'){ expUnpaidOnly = el.checked; render(); return; }
  if(el.id === 'rptFrom'){ rptFrom = el.value; render(); return; }
  if(el.id === 'r_kind' || el.id === 'r_depTo'){ updateRefundForm(); return; }
  if(el.id === 'r_lease'){ pickRefundLease(); return; }
  if(el.id === 'sg_startDate' || el.id === 'sg_endDate'){ updateSignRooms(); return; }
  if(el.dataset.bank){ const a = bankAccountById(reconAccount || defaultAccountId()), k = el.dataset.bank;   // 對帳：起始日、期初餘額 → 目前對帳的帳戶
    if(k === 'openingBalance') a.openingBalance = Number(el.value)||0; else a.openingDate = el.value; save(); render(); return; }
  if(el.dataset.acct){ receivingAccount()[el.dataset.acct] = el.value; save(); render(); return; }   // 設定：收款帳號 → 收款帳戶
  if(el.id === 'propSel'){ setCurrentProperty(el.value); return; }
  if(el.id === 'auditAction'){ auditAction = el.value; auditLimit = 100; renderAudit(); return; }   // 異動紀錄的篩選
  if(el.id === 'auditTable'){ auditTable = el.value; auditLimit = 100; renderAudit(); return; }
  if(el.id === 'auditQuery'){ auditQuery = el.value; auditLimit = 100; renderAudit(); return; }                    // 上方：切換目前物件（4d-2）
  if(el.dataset.prop){ savePropertyField(el); return; }                               // 設定：這棟的名稱、地址、收款帳戶
  if(el.dataset.roomF){ saveRoomField(el); return; }                                  // 設定：房間
  if(el.dataset.baf){ saveBankField(el); return; }
  if(el.dataset.expcat){ saveExpCatField(el); return; }                               // 設定：支出大類別                                    // 設定：銀行帳戶
  if(el.id === 'sg_room'){ const r = roomById(el.value); if(r && r.defaultRent != null && $('#sg_rent').value === '') $('#sg_rent').value = r.defaultRent; return; }   // 簽約選房間：帶入標準月租
  if(el.id === 'reconDate'){ reconDate = el.value || today(); render(); return; }
  if(el.id === 'reconBank'){ reconBankInput = el.value; render(); return; }
  if(el.id === 'ledgerFrom'){ ledgerFrom = el.value; render(); return; }
  if(el.id === 'ledgerTo'){ ledgerTo = el.value; render(); return; }
  if(el.id === 'reconAccount'){ reconAccount = el.value; reconAdjIds = []; render(); return; }
  if(el.id === 'rptTo'){ rptTo = el.value; render(); return; }
  if(el.id === 'o_template'){ applyOpexTemplate(el.value); return; }
  if(el.dataset.set){ saveSetting(el); render(); return; }
  if(el.id === 'equipFrom'){ equipFrom = el.value; render(); return; }
  if(el.id === 'equipTo'){ equipTo = el.value; render(); return; }
  if(el.id === 'm_location'){ $('#m_equip').innerHTML = equipOptions(el.value, ''); return; }
  if(el.id === 'm_template'){ applyTemplate(el.value); return; }
  if(el.dataset.chg === 'initialDate'){
    const m = meterOf(el.dataset.kind, el.dataset.meter), v = el.value;
    const first = m.readings.map(r => r.date).sort()[0];
    if(v && first && v >= first){ alert(`初始日期要早於第一筆抄表 ${first}`); render(); return; }
    if(!confirmMeterChange(el.dataset.kind, el.dataset.meter, () => { m.initialDate = v; }, '初始日期')){ render(); return; }
    m.initialDate = v;
    save(); render();
  }
});
// 在抄表度數欄按 Enter 也可以新增
document.addEventListener('input', e => { if(e.target.dataset && e.target.dataset.set && e.target.tagName === 'TEXTAREA' && !blockedInput(e.target)) saveSetting(e.target); });
document.addEventListener('input', e => { if(e.target.id && e.target.id.startsWith('r_')) updateRefundForm(); });
document.addEventListener('input', e => { if(e.target.id === 'ei_value' || e.target.id === 'ei_date') updateInitialPreview(); });   // 修改初始度數：預覽第一期用量
// 備忘錄搜尋：用注音、拼音等輸入法打字時，選字還沒完成（composing）就不要重畫畫面，
// 不然會把還在組字的注音符號一起當成文字留下來；選完字（compositionend）才更新結果
const SEARCH_BOXES = { noteQuery: v => noteQuery = v, contractQuery: v => contractQuery = v };
function applySearch(el){
  SEARCH_BOXES[el.id](el.value); const pos = el.selectionStart, id = el.id;
  render(); const q = $('#' + id); q.focus(); q.setSelectionRange(pos, pos);
}
document.addEventListener('input', e => { if(SEARCH_BOXES[e.target.id] && !e.isComposing) applySearch(e.target); });
document.addEventListener('compositionend', e => { if(SEARCH_BOXES[e.target.id]) applySearch(e.target); });
// 拖曳上傳（雜項）
document.addEventListener('dragover', e => { const z = e.target.closest && e.target.closest('#miscDrop'); if(z){ e.preventDefault(); z.classList.add('over'); } });
document.addEventListener('dragleave', e => { const z = e.target.closest && e.target.closest('#miscDrop'); if(z) z.classList.remove('over'); });
document.addEventListener('drop', e => { const z = e.target.closest && e.target.closest('#miscDrop'); if(z && writeBlocked()){ e.preventDefault(); return; } if(z){ e.preventDefault(); z.classList.remove('over'); uploadMisc(e.dataTransfer.files); } });
document.addEventListener('focusin', e => { if(e.target.classList && e.target.classList.contains('tpl-area')) lastTplArea = e.target; });
// 關閉視窗：按 Esc、點視窗外面的灰色區域（右上角也有 ✕）
//   點外面：按下和放開都在灰色區域才算（在視窗裡拖曳選字、放開時滑到外面，不會關掉）
let modalDownOnBackdrop = false;
document.addEventListener('mousedown', e => { modalDownOnBackdrop = e.target && e.target.id === 'modal'; });
document.addEventListener('click', e => { if(e.target && e.target.id === 'modal' && modalDownOnBackdrop) tryCloseModal(); modalDownOnBackdrop = false; });   // 打過字：先問要不要儲存
document.addEventListener('keydown', e => {
  if(e.key === 'Escape' && !e.isComposing && $('#askSave')){ closeAskSave(); if(modalDirty && modalDirty.focus) modalDirty.focus(); return; }   // 正在問要不要儲存：Esc＝繼續編輯
  if(e.key === 'Escape' && !e.isComposing && !$('#modal').classList.contains('hidden')){ tryCloseModal(); return; }   // 打注音選字時的 Esc 不算
  if(e.key === 'Enter' && e.target.id === 'newBillType'){ addBillType(); return; }
  if(e.key === 'Enter' && e.target.id === 'newOpexType'){ addOpexType(); return; }
  if(e.key === 'Enter' && e.target.id === 'newMaintType' && !blockedInput(e.target)){ addMaintType(); return; }
  if(e.key === 'Enter' && e.target.id === 'newExpCatName' && !blockedInput(e.target)){ addExpCat(); return; }
  if(e.key === 'Enter' && e.target.classList && e.target.classList.contains('new-cat-type') && !blockedInput(e.target)){ addCatType(e.target.dataset.cat); return; }
  if(e.key === 'Enter' && e.target.id === 'newRoomCode' && !blockedInput(e.target)){ addRoom(); return; }
  if(e.key === 'Enter' && e.target.id === 'newBankName' && !blockedInput(e.target)){ addBankAccount(); return; }
  if(e.key === 'Enter' && (e.target.id === 'login_email' || e.target.id === 'login_pw')){ doLogin(); return; }
  if(e.key === 'Enter' && e.target.id && (e.target.id.startsWith('mv_') || e.target.id.startsWith('mn_')) && !e.isComposing) addReading(e.target.dataset.kind, e.target.dataset.meter);   // 備註欄：注音選字時的 Enter 不算
});
// 啟動：先確認登入 → 從儲存層讀入資料（非同步）→ 把舊資料轉換的結果存回去 → 畫面
// 等待中的畫面（連資料庫要一點時間：先讓使用者知道程式在動）
function renderLoading(msg){ $('#tabs').innerHTML = ''; $('#view').innerHTML = `<div class="empty loading-box">${esc(msg || '讀取中…')}</div>`; }
async function startApp(){
  renderLoading('讀取資料中…');
  data = await load();
  loadCurrentProperty();                            // 這台裝置上次看的物件（4d-2）
  if(canWrite()) save();                            // 把舊資料轉換的結果存回去（唯讀時不存）
  renderUserChip();
  render();
  renderStatus();
  if(StoreState.broken.length) showLoadError();     // 有資料讀不進來：說明發生什麼事、讓使用者選
}
// 別的裝置改了資料（資料庫模式）：可以的話直接讀最新的，畫面停在原本那一頁
//   有沒存的修改、正在存、開著表單（可能填到一半）：不自動讀，改成暫停請使用者決定
let refreshing = false;
onExternalData = () => {
  if(CONFIG.storage === 'local' || !data || refreshing) return false;
  if(pendingCount() || StoreState.saving || !$('#modal').classList.contains('hidden')) return false;
  refreshing = true;
  (async () => {
    try{
      const d = await load();
      data = d; loadCurrentProperty();
      render(); renderStatus();
      StoreState.remoteAt = new Date(); renderStatus();
    }finally{ refreshing = false; }
  })();
  return true;
};
window.appReady = (async () => {
  if(Auth && CONFIG.auth !== 'local') renderLoading('連線中…');
  try{ await Auth.init(); }
  catch(e){ alert(e.message || e); return; }
  if(!Auth.currentUser()){ renderLogin(); return; }   // 需要登入、還沒登入 → 登入畫面
  await startApp();
})();

// PWA（第 6 階段 6d）：註冊 service worker（sw.js），手機才能「加到主畫面」
//   只在正式網址（https，例如 GitHub Pages）註冊；自己電腦開發（localhost、直接開檔案）不用，免得看到存著的檔案
if(typeof navigator !== 'undefined' && 'serviceWorker' in navigator && location.protocol === 'https:')
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(e => console.warn('service worker 註冊失敗', e)));
