/* =========================================================
   支出分頁（第 4 階段 4a）：維護整修、管銷、帳單合成一個分頁
     上方用類別標籤篩選（全部／維護整修／管銷／帳單），再依子類別、日期、位置、只看未付清篩選
     新增、編輯時依類別顯示不同欄位（沿用各自的表單：openMaintForm／openOpexForm／openBillForm）
   ========================================================= */
// 大類別（4e 之後可以在設定改名稱、排序、停用、新增）：expCatList()；分頁標籤＝沒停用的＋停用但這段期間有紀錄的
const EXP_CAT_COLORS = { maint:['#b2452e','#f8e0d9'], opex:['#a63f73','#f6dfeb'], bill:['#5b5fa8','#e4e5f6'], equipment:['#a66d12','#f8ebcf'] };
const EXP_CAT_PALETTE = [['#2f7d7a','#dbefee'],['#6b4fa0','#ece4f6'],['#4f7a2b','#e6f0dc'],['#8a5a12','#f6e9cf'],['#2b6a99','#dcebf6']];
const expCatChip = c => { const ci = expCatList().filter(x => !x.builtin).findIndex(x => x.key === c);
  const [fg,bg] = EXP_CAT_COLORS[c] || (ci >= 0 ? EXP_CAT_PALETTE[ci % EXP_CAT_PALETTE.length] : EXP_CAT_COLORS.opex); return `<span class="type-chip" style="color:${fg};background:${bg}">${esc(EXP_CAT_LABEL[c] || c)}</span>`; };
const catTypeChip = (k, tp) => { const i = catTypesOf(k).filter(t => t !== '其他').indexOf(tp);
  const [fg,bg] = i < 0 ? ['#6e6458','#ebe5dc'] : OPEX_PALETTE[i % OPEX_PALETTE.length]; return `<span class="type-chip" style="color:${fg};background:${bg}">${esc(tp)}</span>`; };
const expTypeChip = x => isCustomCat(expKey(x)) ? catTypeChip(expKey(x), x.type) : x.category === 'maint' ? typeChip(x.type) : x.category === 'bill' ? billChip(x.type) : x.category === 'equipment' ? '<span class="muted">—</span>' : opexChip(x.type);   // 設備購置沒有子類別
// 子類別的選項（依類別）
const expTypesOf = cat => isCustomCat(cat) ? [...new Set([...catTypesOf(cat), ...expensesHere().filter(x => expKey(x) === cat).map(x => x.type).filter(Boolean)])]
  : cat === 'maint' ? [...new Set([...maintTypesOf(), ...expensesOf('maint').map(m => m.type).filter(Boolean)])]
  : cat === 'bill' ? [...new Set([...billTypesOf(), ...expensesOf('bill').map(b => b.type).filter(Boolean)])]
  : cat === 'equipment' ? ['設備購置']
  : [...new Set([...opexTypesOf(), ...expensesOf('opex').map(x => x.type).filter(Boolean)])];
// 位置：維護整修＝房間或公共區域；帳單＝房間或全棟；管銷＝全棟
const expLocOf = x => x.category === 'opex' ? '全棟' : (x.location || '全棟');
let expCat = 'all', expType = 'all', expLoc = 'all', expUnpaidOnly = false;
let [expFrom, expTo] = presetRange('year');   // 預設看今年
function renderExpense(){
  const allCats = expCatList(), cats = allCats.map(c => c.key);
  const inScope = x => cats.includes(expKey(x)) && inRange(x.date, expFrom, expTo) && (expLoc === 'all' || expLocOf(x) === expLoc) && (!expUnpaidOnly || unpaidOf(x) > 0);
  const scoped = expensesHere().filter(inScope);                                        // 只看目前這棟（4d）；不篩類別、子類別：類別標籤的數字用
  const base = scoped.filter(x => expCat === 'all' || expKey(x) === expCat);
  const list = base.filter(x => expType === 'all' || x.type === expType).sort((a,b) => (b.date||'').localeCompare(a.date||''));
  const total = list.reduce((a,x) => a + (Number(x.amount)||0), 0), paid = list.reduce((a,x) => a + paidOf(x), 0);
  const sumBy = (arr, key) => arr.reduce((a,x) => a + (Number(x.amount)||0), 0);
  const byCat = allCats.map(c => [c.key, c.label, scoped.filter(x => expKey(x) === c.key), c.hidden]).filter(([c, , arr, hid]) => !hid || arr.length || expCat === c);
  const byType = expCat === 'all' ? [] : expTypesOf(expCat).map(tp => [tp, sumBy(base.filter(x => x.type === tp))]).filter(x => x[1] > 0);
  const eqName = id => { const e = data.equipment.find(x => x.id === id); return e ? e.name : ''; };
  const what = x => x.category === 'bill'
      ? `<b>${x.from || x.to ? `${esc(x.from)} ～ ${esc(x.to)}` : esc(x.type)}</b>${x.usage !== '' && x.usage != null ? `<div class="small muted">${esc(x.usage)} 度</div>` : ''}`   // 帳單：子類別已經在左邊，這裡寫帳單期間、用量
      : x.category === 'equipment' ? `<b>${esc(x.item)}</b>${(e => e && e.model ? `<div class="small muted">${esc(e.model)}</div>` : '')(data.equipment.find(q => q.id === x.equipmentId))}`
      : `<b>${esc(x.item)}</b>${x.category === 'maint' && x.equipmentId && eqName(x.equipmentId) ? `<div class="small muted">設備：${esc(eqName(x.equipmentId))}</div>` : ''}`;
  const rows = list.map(x => `
    <tr>
      <td>${esc(x.date)}</td><td>${expCatChip(expKey(x))}</td><td>${expTypeChip(x)}</td><td>${esc(roomCode(expLocOf(x)))}</td>
      <td class="desc-strong">${what(x)}${x.note ? `<div class="small muted pre">${esc(x.note)}</div>` : ''}</td>
      <td>${show(x.vendor)}</td>
      <td class="num">${money(x.amount)}</td>
      <td class="num">${expPaidCell(x)}</td>
      <td><button class="btn sm" data-act="editExpense" data-id="${x.id}">編輯</button></td></tr>`).join('');
  const newAct = { maint:'newMaint', opex:'newOpex', bill:'newBill', equipment:'newEquip' }[expCat] || (isCustomCat(expCat) ? 'newExpCat' : 'newExpense');
  const noTpl = expCat === 'bill' || expCat === 'equipment' || isCustomCat(expCat);   // 新增的大類別沒有樣板
  const tplCount = expCat === 'maint' ? templatesOf('maint').length : expCat === 'opex' ? templatesOf('opex').length : templatesOf('maint').length + templatesOf('opex').length;
  const filterText = [rangeText(expFrom, expTo), expCat === 'all' ? '' : EXP_CAT_LABEL[expCat], expType === 'all' ? '' : expType, expLoc === 'all' ? '' : expLoc, expUnpaidOnly ? '未付清' : ''].filter(Boolean).join('・');
  return `
    <div class="toolbar">
      <h2>支出</h2>
      ${!noTpl ? `<button class="btn" data-act="expTemplates">📋 常用樣板（${tplCount}）</button>` : ''}
      <button class="btn primary" data-act="${newAct}"${isCustomCat(expCat) ? ` data-cat="${esc(expCat)}"` : ''}>＋ 新增${expCat === 'all' ? '支出' : EXP_CAT_LABEL[expCat]}</button>
    </div>
    <div class="seg exp-cats" style="margin:4px 0 10px">
      <button class="${expCat === 'all' ? 'on' : ''}" data-act="expCat" data-v="all">全部 <span class="small">${scoped.length}</span></button>
      ${byCat.map(([c, n, arr]) => `<button class="${expCat === c ? 'on' : ''}" data-act="expCat" data-v="${esc(c)}">${esc(n)} <span class="small">${arr.length}</span></button>`).join('')}
    </div>
    <div class="filter-bar">
      ${rangeBar('exp', expFrom, expTo, [['month','本月'],['year','今年'],['lastYear','去年'],['all','全部']])}
      ${expCat === 'all' ? '' : `<span class="small muted" style="margin-left:8px">子類別</span>
        <select id="expType" class="tool-select"><option value="all">全部</option>${expTypesOf(expCat).map(tp => `<option ${expType===tp?'selected':''}>${esc(tp)}</option>`).join('')}</select>`}
      <span class="small muted" style="margin-left:8px">位置</span>
      <select id="expLoc" class="tool-select"><option value="all">全部位置</option>${['全棟', ...locationList()].map(l => `<option value="${esc(l)}" ${expLoc===l?'selected':''}>${esc(roomCode(l))}</option>`).join('')}</select>
      <label class="small check" style="margin-left:8px"><input type="checkbox" id="expUnpaid" ${expUnpaidOnly ? 'checked' : ''}> 只看未付清</label>
    </div>
    <div class="sum-row four">
      <div>支出合計<span class="small">（${esc(filterText)}）</span><b>${money(total)}</b><span class="small">${list.length} 筆</span></div>
      <div>已付<b style="color:#2f8a3a">${money(paid)}</b></div>
      <div>未付<b class="${total-paid>0?'owe-text':''}">${money(total - paid)}</b></div>
      ${expCat === 'all'
        ? `<div>依類別<span class="small">（點類別可篩選）</span><span class="type-sum">${byCat.filter(([, , arr]) => arr.length).map(([c, , arr]) => `<button class="type-btn" data-act="expCat" data-v="${c}">${expCatChip(c)} ${money(sumBy(arr))}</button>`).join('') || '—'}</span></div>`
        : `<div>依子類別<span class="small">（點子類別可篩選）</span><span class="type-sum">${byType.length ? byType.map(([tp, v]) => `<button class="type-btn ${expType===tp?'on':''}" data-act="expTypePick" data-v="${esc(tp)}">${expTypeChip({ category: expCat, type: tp })} ${money(v)}</button>`).join('') : '—'}</span></div>`}
    </div>
    ${list.length ? `<div class="tbl-wrap panel-table"><table class="mtable maint-table exp-table">
        <thead><tr><th>日期</th><th>類別</th><th>子類別</th><th>位置</th><th>項目</th><th>對象／廠商</th><th class="num">金額</th><th class="num">已付金額</th><th></th></tr></thead>
        <tbody>${rows}</tbody></table></div>`
      : `<div class="empty">沒有符合的紀錄，按右上角「＋ 新增${expCat === 'all' ? '支出' : EXP_CAT_LABEL[expCat]}」開始記錄${!noTpl ? '，或從「常用樣板」直接帶入' : ''}。</div>`}`;
}
// 新增支出：先選類別（各類別的欄位不同）；停用的大類別不列
const EXP_NEW_ACT = { maint:'newMaint', opex:'newOpex', bill:'newBill', equipment:'newEquip' };
const EXP_CAT_DESC = { maint:'修繕、清潔、耗材（記位置、相關設備）', opex:'廣告、管理人事、稅費、保險等', bill:'電費、水費、網路等帳單（記帳單期間、用量）', equipment:'買設備（冷氣、熱水器…，一併新增設備紀錄）' };
// 新增的大類別：用它比照的那一類的表單
function openExpCatForm(k){
  const c = expCatByKey(k); if(!c) return;
  if(c.base === 'maint') openMaintForm({ group: k, location: expLoc !== 'all' && locationList().includes(expLoc) ? expLoc : locationList()[0], date: today(), type: catTypesOf(k)[0] });
  else openOpexForm({ group: k, date: today(), type: catTypesOf(k)[0] });
}
function openNewExpense(){
  openModal(`
    <h3>新增支出</h3>
    <div class="small muted" style="margin:4px 0 12px">選擇類別，各類別要填的欄位不同。</div>
    <div class="exp-pick" style="display:grid;gap:8px">
      ${expCatList().filter(c => !c.hidden).map(c => c.builtin
        ? `<button class="btn" data-act="${EXP_NEW_ACT[c.key]}">${expCatChip(c.key)}　${EXP_CAT_DESC[c.key]}</button>`
        : `<button class="btn" data-act="newExpCat" data-cat="${esc(c.key)}">${expCatChip(c.key)}　${esc(EXP_CAT_BASES[c.base])}</button>`).join('\n      ')}
    </div>
    <div class="form-actions"><button class="btn" data-act="closeModal">取消</button></div>`);
}
// 常用樣板：選了類別就直接打開那一類；全部 → 先選
function openExpTemplates(){
  if(expCat === 'maint') return openTemplates();
  if(expCat === 'opex') return openOpexTemplates();
  openModal(`
    <h3>常用樣板</h3>
    <div class="exp-pick" style="display:grid;gap:8px;margin-top:10px">
      <button class="btn" data-act="openTemplates">${expCatChip('maint')}　維護整修樣板（${templatesOf('maint').length}）</button>
      <button class="btn" data-act="openOpexTemplates">${expCatChip('opex')}　管銷樣板（${templatesOf('opex').length}）</button>
    </div>
    <div class="form-actions"><button class="btn" data-act="closeModal">取消</button></div>`);
}
