/* =========================================================
   設備分頁
   ========================================================= */
let equipFilter = 'all', equipShowScrapped = false;
let equipSumWithScrapped = false;   // 購入金額合計是否包含已報廢設備
let equipFrom = '', equipTo = '';
const priceSum = list => list.reduce((a,e)=>a+(Number(e.price)||0),0);
function renderEquip(){
  const all = equipmentHere();                                     // 只看目前這棟（4d）
  const locs = equipFilter === 'all' ? locationList() : [equipFilter];
  const scope = all.filter(e => locs.includes(e.location)), inUse = scope.filter(e => e.status !== 'scrapped');
  const sumList = (equipSumWithScrapped ? scope : inUse).filter(e => inRange(e.purchaseDate, equipFrom, equipTo));   // 區間內購入的設備
  // 有使用篩選（日期、含報廢、位置）時，在算入合計的設備旁打綠勾
  const filtering = !!(equipFrom || equipTo || equipSumWithScrapped || equipFilter !== 'all');
  const counted = new Set(sumList.map(e => e.id));
  const cards = locs.map(loc => {
    const list = all.filter(e => e.location === loc && (equipShowScrapped || e.status !== 'scrapped'))
                    .sort((a,b) => (a.status==='scrapped') - (b.status==='scrapped') || (a.purchaseDate||'').localeCompare(b.purchaseDate||''));
    const using = all.filter(e => e.location === loc && e.status !== 'scrapped');
    const rows = list.map(e => `
      <div class="eq-item ${e.status === 'scrapped' ? 'scrapped' : ''}">
        <div class="eq-top"><b>${esc(e.name)}${filtering && counted.has(e.id) ? ' <span class="paid-mark" title="有算入上方購入金額合計">✓</span>' : ''}</b><span class="eq-price">${money(e.price)}</span></div>
        <div class="small muted">${[e.model, e.purchaseDate ? e.purchaseDate + ' 購入' : '', e.warranty ? '保固到 ' + e.warranty : ''].filter(Boolean).map(esc).join('・') || '—'}</div>
        ${e.status === 'scrapped' ? `<div class="small warn">已報廢 ${esc(e.scrapDate)}${e.scrapReason ? '・' + esc(e.scrapReason) : ''}</div>` : ''}
        ${e.note ? `<div class="small muted pre">${esc(e.note)}</div>` : ''}
        <div class="eq-act">
          <button class="btn sm" data-act="editEquip" data-id="${e.id}">編輯</button>
          ${e.status === 'scrapped'
            ? `<button class="btn sm" data-act="unscrapEquip" data-id="${e.id}">取消報廢</button>`
            : `<button class="btn sm danger" data-act="scrapEquip" data-id="${e.id}">報廢</button>`}
          <button class="btn sm danger" data-act="deleteEquip" data-id="${e.id}">刪除</button>
        </div>
      </div>`).join('');
    return `
    <div class="person">
      <div class="room-title" style="margin-bottom:4px">${locLabel(loc)}
        <button class="btn sm" data-act="newEquip" data-loc="${loc}">＋ 新增設備</button></div>
      <div class="small muted" style="margin-bottom:6px">使用中 ${using.length} 項・${equipFrom || equipTo ? '區間內' : ''}購入金額${equipSumWithScrapped ? '（含報廢）' : ''} ${money(priceSum((equipSumWithScrapped ? all.filter(e => e.location === loc) : using).filter(e => inRange(e.purchaseDate, equipFrom, equipTo))))}</div>
      ${rows ? `<div class="eq-list">${rows}</div>`
             : '<div class="small muted" style="padding:8px 0">還沒有設備紀錄</div>'}
    </div>`;
  }).join('');
  return `
    <div class="toolbar">
      <h2>設備</h2>
      <select id="equipFilter" class="tool-select">
        <option value="all">全部位置</option>${locationList().map(l => `<option value="${esc(l)}" ${equipFilter===l?'selected':''}>${esc(roomCode(l))}</option>`).join('')}
      </select>
      <label class="small muted check"><input type="checkbox" id="equipShowScrapped" ${equipShowScrapped?'checked':''}> 顯示已報廢</label>
      <button class="btn primary" data-act="newEquip" data-loc="${equipFilter === 'all' ? '' : equipFilter}">＋ 新增設備</button>
    </div>
    <div class="filter-bar">
      <b class="small">購入金額統計</b>
      ${rangeBar('equip', equipFrom, equipTo, [['year','今年'],['lastYear','去年'],['all','全部']])}
      <label class="small check"><input type="checkbox" id="equipSumWithScrapped" ${equipSumWithScrapped?'checked':''}> 含已報廢設備</label>
    </div>
    <div class="sum-row">
      <div>使用中設備<b>${inUse.length} 項</b></div>
      <div class="sum-hl">購入金額合計<span class="small">（${rangeText(equipFrom, equipTo)}${equipFilter === 'all' ? '' : '・' + esc(equipFilter)}・${equipSumWithScrapped ? '含報廢' : '使用中'}）</span>
        <b>${money(priceSum(sumList))}</b><span class="small">共 ${sumList.length} 項設備${filtering ? '・下方打 <span class="paid-mark">✓</span> 的就是算入的設備' : ''}</span></div>
      <div>已報廢<b>${scope.length - inUse.length} 項</b></div>
    </div>
    <div class="person-grid">${cards}</div>`;
}
function openEquipForm(e, loc){
  e = e || { location: loc || locationList()[0] };
  openModal(`
    <h3>${e.id ? '編輯設備' : '新增設備'}</h3>
    <div class="form" style="margin-top:12px">
      <label>位置<select id="e_location">${locationList().map(l => `<option value="${esc(l)}" ${e.location===l?'selected':''}>${esc(roomCode(l))}</option>`).join('')}</select></label>
      <label><span>設備名稱 <span class="req">*</span></span><input id="e_name" value="${esc(e.name)}" placeholder="例如：冷氣"></label>
      <label>品牌／型號<input id="e_model" value="${esc(e.model)}" placeholder="例如：日立 RAS-22YSP"></label>
      <label>購入日<input type="date" id="e_purchaseDate" value="${esc(e.purchaseDate || today())}"></label>
      <label>購入金額<input type="number" min="0" id="e_price" value="${esc(e.price)}"></label>
      <label>保固到期<input type="date" id="e_warranty" value="${esc(e.warranty)}"></label>
      <label class="full">備註<textarea id="e_note">${esc(e.note)}</textarea></label>
      ${e.id && equipExpenseOf(e.id) ? expPaidField(equipExpenseOf(e.id), 'e') : !e.id ? expPaidField(null, 'e') : ''}
    </div>
    <div class="small muted" style="margin-top:8px">有填購入金額和購入日，就會在「支出」記一筆「設備購置」，付款、報表、對帳都跟其他支出一樣。</div>
    <div class="form-actions">
      ${e.id ? `<button class="btn danger" style="margin-right:auto" data-act="deleteEquip" data-id="${e.id}">刪除</button>` : ''}
      <button class="btn" data-act="closeModal">取消</button>
      <button class="btn primary" data-act="saveEquip" data-id="${e.id || ''}">儲存</button>
    </div>`);
}
function saveEquip(id){
  const v = k => $('#e_' + k).value.trim();
  if(!v('name')){ alert('請輸入設備名稱'); return; }
  const rec = { location:v('location'), name:v('name'), model:v('model'), purchaseDate:v('purchaseDate'),
                price: v('price') === '' ? '' : Number(v('price')), warranty:v('warranty'), note:$('#e_note').value };
  const now = $('#e_paidNow');
  if(now && now.checked && !(Number(rec.price) > 0 && rec.purchaseDate)){ alert('勾了「已付款」，請先填購入金額和購入日'); return; }
  const old = id && data.equipment.find(e => e.id === id);
  const why = old ? equipSaveProblem({ ...old, ...rec }) : '';      // 已付款：金額不能改得比已付的少
  if(why){ alert(why); return; }
  const e = old ? Object.assign(old, rec) : { id:'e'+Date.now(), propertyId: curPid(), status:'inUse', ...rec };
  if(!old) data.equipment.push(e);
  const x = syncEquipExpense(e);                                    // 同步「設備購置」支出
  if(x && !old) expAfterSave(x, 'e');                               // 新增時勾了已付款 → 記一筆全額付款
  save(); closeModal(); render();
}
function openScrap(id){
  const e = data.equipment.find(x => x.id === id);
  openModal(`
    <h3>報廢設備・${esc(roomCode(e.location))} ${esc(e.name)}</h3>
    <div class="form" style="margin-top:12px">
      <label>報廢日期<input type="date" id="s_date" value="${today()}"></label>
      <label>原因<input id="s_reason" placeholder="例如：壓縮機壞掉，修理不划算"></label>
    </div>
    <div class="small muted" style="margin-top:8px">報廢後設備紀錄會保留（勾選「顯示已報廢」可以看到）。如果有換新，請另外新增一筆設備。</div>
    <div class="form-actions">
      <button class="btn" data-act="closeModal">取消</button>
      <button class="btn primary" data-act="doScrap" data-id="${id}">確定報廢</button>
    </div>`);
}
function doScrap(id){
  const e = data.equipment.find(x => x.id === id);
  e.status = 'scrapped'; e.scrapDate = $('#s_date').value || today(); e.scrapReason = $('#s_reason').value.trim();
  save(); closeModal(); render();
}
function unscrapEquip(id){
  const e = data.equipment.find(x => x.id === id);
  if(!confirm(`確定把「${e.name}」改回使用中？`)) return;
  e.status = 'inUse'; delete e.scrapDate; delete e.scrapReason;
  save(); render();
}
function deleteEquip(id){
  const e = data.equipment.find(x => x.id === id);
  const x = equipExpenseOf(id);
  if(!confirm(`確定刪除「${roomCode(e.location)} ${e.name}」這筆設備紀錄？（報廢請用「報廢」，刪除會完全消失）` + (x ? `\n\n它的設備購置支出 ${money(x.amount)} 也會刪掉。` + expDeleteText(x) : ''))) return;
  if(x) removeExpense(x.id);                                        // 連同設備購置支出（和只付它的付款）
  data.equipment = data.equipment.filter(x => x.id !== id);
  save(); closeModal(); render();
}
