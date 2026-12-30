/* =========================================================
   電表／水表分頁
   ========================================================= */
// 改表之前先試算會改到哪些房客的水電費；有影響就列出來確認（含已歸檔、合約已完成的）
//   what：改了什麼（標題）；ask：最後一句問句。沒有影響回傳 null（呼叫的地方自己決定要不要再問）
function meterImpactText(kind, room, change, what, ask){
  const imp = meterChangeImpact(kind, room, change);
  if(!imp.lines.length) return null;
  return `${what}，會改到這些房客的水電費：\n\n・${imp.lines.join('\n・')}\n\n`
    + (imp.archived ? '⚠ 其中有已經結清（已歸檔、合約已完成）的帳，改了之後他的帳就對不起來了，可能要補收或退款。\n\n' : '')
    + ask;
}
function confirmMeterChange(kind, room, change, what){
  const txt = meterImpactText(kind, room, change, `修改 ${roomCode(room)} ${kind === 'elec' ? '電表' : '水表'}的${what}`, '初始度數／初始日期只在第一次設定表的時候填。確定要修改嗎？');
  return !txt || confirm(txt);
}
const domId = (kind, id) => kind + '_' + roomList().concat([publicMeterKey('elec'), publicMeterKey('water')]).indexOf(id);
// 一列抄表紀錄（卡片和歷史視窗共用）
//   billed：billedReadings() 的結果（標出沒有向房客收費的期間）；inHistory：在歷史視窗裡（編輯完回到歷史視窗）
let meterBilled = null;
// 每季／每半年結算：這筆是不是結算、按鈕（退租那筆一律結算，不能改）
function settleTag(kind, id, r, inHistory){
  const si = settleInfo(kind, id, r);
  if(!si) return { tag:'', btn:'' };
  const tag = si.eff ? `<div class="small util-tag" style="color:var(--ok,#2e7d32)">✓ 結算${si.out ? '（退租）' : si.auto ? '' : '（手動）'}：這次和之前還沒結算的一起收</div>`
                     : (!si.auto && r.settle === false ? '<div class="small muted util-tag">已取消結算</div>' : '');
  const btn = si.out ? '' : `<button class="btn sm" data-act="toggleSettle" data-kind="${kind}" data-meter="${id}" data-id="${r.id}" ${inHistory ? 'data-back="1"' : ''}
      title="${UTIL_MODE[si.mode]}">${si.eff ? '取消結算' : '改成結算'}</button>`;
  return { tag, btn };
}
function readingRow(kind, id, r, inHistory){
  const b = meterBilled, key = kind + '|' + id + '|' + r.id, pend = b && b.pending && b.pending.has(key);
  const free = b && !pend && roomList().includes(id) && r.usage > 0 && b.rooms.has(kind + '|' + id) && !b.set.has(key);
  const st = settleTag(kind, id, r, inHistory);
  const pendTag = pend ? '<div class="small util-tag" style="color:#b26a00" title="這段用量先記著，下一次結算抄表時一起收">待結算（下次結算一起收）</div>' : '';
  const acts = `<td class="row-acts">${st.btn}<button class="btn sm" data-act="${r.swap ? 'editSwap' : 'editReading'}" data-kind="${kind}" data-meter="${id}" data-id="${r.id}" ${inHistory ? 'data-back="1"' : ''}>編輯</button>
      <button class="btn sm danger" data-act="deleteReading" data-kind="${kind}" data-meter="${id}" data-id="${r.id}">刪除</button></td>`;
  if(r.swap) return `<tr class="swap-row"><td>${esc(r.date)}</td><td class="num">舊 ${r.oldValue}<br>新 ${r.value}</td>
    <td class="num">🔄 換表${r.swapCut ? `<div>${r.usage} 度</div><div class="period">${periodText(r)}（交接日，換表當天切一期）</div>`
      : r.swapOld != null ? `<div class="period">舊表最後 ${r.swapOld} 度，併到下一次抄表一起算</div>` : '<div class="period">從這裡開始算</div>'}
      ${r.note ? `<div class="small muted">${esc(r.note)}</div>` : ''}${st.tag}${pendTag}${free ? '<div class="small muted">沒有向房客收費</div>' : ''}</td>${acts}</tr>`;
  return `<tr><td>${esc(r.date)}</td><td class="num">${r.value}</td>
    <td class="num">${r.usage==null ? '—' : r.usage<0 ? '<span class="warn">比上次小</span>' : r.usage+' 度'}
      ${r.usage!=null ? `<div class="period">${periodText(r)}</div>` : ''}${st.tag}${pendTag}
      ${r.note ? `<div class="small muted reading-note">📝 ${esc(r.note)}</div>` : ''}
      ${free ? '<div class="small muted" title="這段期間沒有房客（空房、舊房客搬走到新房客入住之間），由房東自行負擔">沒有向房客收費</div>' : ''}</td>
    ${acts}</tr>`;
}
const readingHead = kind => `<thead><tr><th>抄表日期</th><th class="num">度數</th><th class="num">${METER_KINDS[kind].usageName}</th><th></th></tr></thead>`;
function renderMeterPage(kind){
  const K = METER_KINDS[kind];
  meterBilled = billedReadings();
  const due = settleDueIssues().filter(i => i.kind === kind);
  const cards = K.list.map(id => {
    const m = meterOf(kind, id), rows = meterRows(m), last = rows[rows.length-1], d = domId(kind, id);
    return `
    <div class="meter">
      <div class="meter-head">
        <div class="room-title" style="margin:0">${K.label(id)}</div>
        <button class="btn sm" data-act="meterHistory" data-kind="${kind}" data-meter="${id}">歷史紀錄</button>
      </div>

      <div class="form meter-form">
        ${initialFields(kind, id, m)}
        <label>抄表日期<input type="date" id="md_${d}" value="${today()}"></label>
        <label>抄表度數<input type="number" min="0" id="mv_${d}" data-kind="${kind}" data-meter="${id}" placeholder="輸入度數"></label>
        <label class="full">備註<input id="mn_${d}" data-kind="${kind}" data-meter="${id}" placeholder="選填，例如：表面起霧、房客不在家由管理員陪同"></label>
      </div>
      ${m.initial !== '' && m.initial != null && !m.initialDate ? '<div class="warn small" style="margin-top:6px">⚠ 有初始度數但沒填初始日期：第一期不知道從哪天算起，無法計費</div>'
        : m.initial === '' && m.readings.length ? '<div class="warn small" style="margin-top:6px">⚠ 沒有初始度數：第一筆抄表算不出用量，不會計費</div>' : ''}${due.filter(i => i.room === id).map(i => `<div class="warn small" style="margin-top:6px">⚠ ${esc(settleIssueText(i))}</div>`).join('')}
      <div style="display:flex;gap:6px;justify-content:flex-end;margin-top:10px">
        <button class="btn sm" data-act="openSwap" data-kind="${kind}" data-meter="${id}" title="換新表、跳表歸零時用">🔄 換表</button>
        <button class="btn primary sm" data-act="addReading" data-kind="${kind}" data-meter="${id}">＋ 新增抄表</button></div>

      <div class="latest-label">最新抄表</div>
      ${last ? `<div class="tbl-wrap"><table class="mtable">${readingHead(kind)}<tbody>${readingRow(kind, id, last)}</tbody></table></div>`
             : '<div class="small muted" style="padding:8px 0">尚無抄表紀錄</div>'}
    </div>`;
  }).join('');
  return `
    <div class="toolbar"><h2>${K.page}</h2><span class="muted small">共 ${K.list.length} 個${K.title}</span></div>${settleDueBox(due)}
    <div class="meter-grid">${cards}</div>`;
}
// 歷史抄表紀錄視窗
function openMeterHistory(kind, id){
  const K = METER_KINDS[kind], m = meterOf(kind, id), rows = meterRows(m);
  meterBilled = billedReadings();
  const total = rows.reduce((a,r)=> a + (r.usage>0 ? r.usage : 0), 0);
  openModal(`
    <h3>${K.label(id)} 歷史抄表紀錄</h3>
    ${rows.length ? `
      <div class="small muted" style="margin-bottom:8px">共 ${rows.length} 筆${m.initial!=='' ? `・初始度數 ${m.initial}${m.initialDate ? `（${m.initialDate}）` : ''}` : ''}・累計${K.usageName} ${total} 度</div>
      <div class="tbl-wrap"><table class="mtable">${readingHead(kind)}<tbody>${rows.slice().reverse().map(r => readingRow(kind, id, r, true)).join('')}</tbody></table></div>`
      : '<div class="muted" style="padding:20px 0;text-align:center">尚無抄表紀錄</div>'}
    <div class="form-actions"><button class="btn" data-act="closeModal">關閉</button></div>`);
}
function addReading(kind, id){
  const d = domId(kind, id), date = $('#md_'+d).value, val = $('#mv_'+d).value, note = ($('#mn_'+d) ? $('#mn_'+d).value : '').trim();
  if(!date){ alert('請選擇抄表日期'); return; }
  if(val === ''){ alert('請輸入抄表度數'); return; }
  const m = meterOf(kind, id), why = readingDateBlock(m, date);
  if(why){ alert(why); return; }
  const value = Number(val), warn = readingValueWarn(m, date, value);
  if(warn && !confirm(`${date} 的度數 ${value} ${warn}，可能打錯了。\n\n確定要存嗎？`)) return;
  const rec = { id:'r'+Date.now(), date, value, ...(note ? { note } : {}) };   // 備註：這次抄表的狀況（選填）
  if(m.readings.some(r => r.date > date)){              // 補登在兩筆舊抄表中間：會改到已經算好的水電費，先列出影響
    const txt = meterImpactText(kind, id, () => { m.readings.push(rec); }, `補登 ${roomCode(id)} ${date} 的抄表（${val} 度）`, '確定要補登嗎？');
    if(txt && !confirm(txt)) return;
  }
  m.readings.push(rec);
  save(); render();
}
// 編輯抄表：改日期、度數（存檔前先檢查，並列出會改到哪些房客的水電費）
function openEditReading(kind, id, rid, back){
  const m = meterOf(kind, id), r = m.readings.find(x => x.id === rid);
  openModal(`
    <h3>編輯抄表・${METER_KINDS[kind].label(id)}</h3>
    <div class="small muted" style="margin-bottom:10px">改了之後，這一筆和下一筆的用量會重算；會改到房客水電費的話，存檔前會先列出來。</div>
    <div class="form">
      <label>抄表日期<input type="date" id="er_date" value="${esc(r.date)}" ${m.initialDate ? `min="${esc(addDays(m.initialDate, 1))}"` : ''}></label>
      <label>度數<input type="number" min="0" id="er_value" value="${esc(r.value)}"></label>
      <label class="full">備註<input id="er_note" value="${esc(r.note || '')}" placeholder="選填，記錄這次抄表的狀況"></label>
    </div>
    <div class="form-actions">
      <button class="btn" data-act="${back ? 'meterHistory' : 'closeModal'}" data-kind="${kind}" data-meter="${id}">取消</button>
      <button class="btn primary" data-act="saveReading" data-kind="${kind}" data-meter="${id}" data-id="${rid}" ${back ? 'data-back="1"' : ''}>儲存</button>
    </div>`);
}
function saveReading(kind, id, rid, back){
  const m = meterOf(kind, id), r = m.readings.find(x => x.id === rid), date = $('#er_date').value, val = $('#er_value').value, note = $('#er_note').value.trim();
  const done = () => { if(back) openMeterHistory(kind, id); else closeModal(); };
  const setNote = x => { if(note) x.note = note; else delete x.note; };
  if(val === ''){ alert('請輸入度數'); return; }
  const why = readingDateBlock(m, date, rid);
  if(why){ alert(why); return; }
  const value = Number(val);
  if(date === r.date && value === r.value){                    // 只改備註：不影響用量、水電費，直接存
    if(note !== (r.note || '')){ setNote(r); save(); render(); }
    done(); return;
  }
  const warn = readingValueWarn(m, date, value, rid);
  if(warn && !confirm(`${date} 的度數 ${value} ${warn}，可能打錯了。\n\n確定要存嗎？`)) return;
  const from = `${r.date}・${r.value} 度`;
  const edit = () => { const x = m.readings.find(x => x.id === rid); x.date = date; x.value = value; setNote(x); };   // 試算會換掉物件，每次重新找
  const txt = meterImpactText(kind, id, edit, `把 ${roomCode(id)} 的抄表 ${from} 改成 ${date}・${value} 度`, '確定要修改嗎？');
  if(txt && !confirm(txt)) return;
  edit();
  save(); render(); done();
}
function deleteReading(kind, id, rid){
  const m = meterOf(kind, id), r = m.readings.find(x => x.id === rid);
  const what = r.swap ? `換表紀錄（舊表 ${r.oldValue} → 新表 ${r.value}）` : `抄表紀錄（${r.value} 度）`;
  const txt = meterImpactText(kind, id, () => { m.readings = m.readings.filter(x => x.id !== rid); },
    `刪除 ${roomCode(id)} ${r.date} 的${what}`, '確定要刪除嗎？');
  if(!confirm(txt || `確定刪除 ${r.date} 的${what}？`)) return;
  m.readings = m.readings.filter(x => x.id !== rid);
  save(); render();
  if(!$('#modal').classList.contains('hidden')) openMeterHistory(kind, id);   // 在歷史視窗裡刪除，就更新視窗
}

// ---------- 換表（換新表、跳表歸零）----------
//   記一筆「換表」：換表日期、舊表最後度數、新表起始度數、備註（新表號等）
//   不切一期：舊表最後一段的用量併到下一次抄表一起算；換表日剛好是房客交接日才切（見 meterRows）
function openSwap(kind, id, rid, back){
  const m = meterOf(kind, id), r = rid ? m.readings.find(x => x.id === rid) : null;
  openModal(`
    <h3>🔄 換表・${METER_KINDS[kind].label(id)}</h3>
    <div class="small muted" style="margin-bottom:10px;line-height:1.6">換新表、跳表歸零時用。拆下舊表前先抄舊表的度數，再記新表的起始度數（通常是 0）。<br>
      舊表最後一段的用量會併到下一次抄表一起算，不會多一筆帳；換表那天剛好有房客搬入、搬出的話，會在換表當天切開，讓前後兩位各付各的。</div>
    <div class="form">
      <label>換表日期<input type="date" id="sw_date" value="${esc(r ? r.date : today())}" ${m.initialDate ? `min="${esc(addDays(m.initialDate, 1))}"` : ''}></label>
      <span></span>
      <label>舊表最後度數<input type="number" min="0" id="sw_old" value="${r ? esc(r.oldValue) : ''}" placeholder="拆下來前抄的"></label>
      <label>新表起始度數<input type="number" min="0" id="sw_new" value="${r ? esc(r.value) : 0}"></label>
      <label class="full">備註<input id="sw_note" value="${r ? esc(r.note || '') : ''}" placeholder="例如：新表號 12345678、台電換表"></label>
    </div>
    <div class="form-actions">
      <button class="btn" data-act="${back ? 'meterHistory' : 'closeModal'}" data-kind="${kind}" data-meter="${id}">取消</button>
      <button class="btn primary" data-act="saveSwap" data-kind="${kind}" data-meter="${id}" ${rid ? `data-id="${rid}"` : ''} ${back ? 'data-back="1"' : ''}>儲存</button>
    </div>`);
}
function saveSwap(kind, id, rid, back){
  const m = meterOf(kind, id), date = $('#sw_date').value, ov = $('#sw_old').value, nv = $('#sw_new').value, note = $('#sw_note').value.trim();
  const done = () => { if(back) openMeterHistory(kind, id); else closeModal(); };
  const why = readingDateBlock(m, date, rid);
  if(why){ alert(why); return; }
  if(ov === '' || nv === ''){ alert('請填舊表最後度數和新表起始度數'); return; }
  const oldValue = Number(ov), value = Number(nv);
  if(!(oldValue >= 0) || !(value >= 0)){ alert('度數要是 0 以上的數字'); return; }
  // 舊表最後度數跟前一筆比、新表起始度數跟後一筆比（不能比後一筆大）
  const others = m.readings.filter(r => r.id !== rid).sort((a,b) => a.date < b.date ? -1 : 1);
  const prev = others.filter(r => r.date < date).pop(), next = others.find(r => r.date > date);
  const pv = prev ? prev.value : (m.initial !== '' && m.initial != null ? Number(m.initial) : null);
  const warn = [pv != null && oldValue < pv ? `舊表最後度數 ${oldValue} 比前一筆（${prev ? prev.date : '初始度數'} ${pv} 度）小` : '',
                next && value > (next.swap ? Number(next.oldValue) : next.value) ? `新表起始度數 ${value} 比後一筆（${next.date}）大` : ''].filter(Boolean).join('；');
  if(warn && !confirm(`${warn}，可能打錯了。\n\n確定要存嗎？`)) return;
  const rec = { id: rid || 'r' + Date.now(), date, value, swap: true, oldValue, note };
  const change = () => { m.readings = m.readings.filter(x => x.id !== rec.id).concat([rec]); };
  const txt = meterImpactText(kind, id, change, `${rid ? '修改' : '記錄'} ${roomCode(id)} ${date} 換表（舊表 ${oldValue} → 新表 ${value}）`, '確定要存嗎？');
  if(txt && !confirm(txt)) return;
  change();
  save(); render(); done();
}

// ---------- 每季、每半年結算 ----------
// 結算月還沒抄表的提醒框（抄表頁、帳款明細共用）
const settleDueBox = list => list.length ? `<div class="hint-box" style="border-color:#b26a00"><b style="color:#b26a00">📅 結算月要抄表</b>
  <div class="small">${list.map(i => esc(settleIssueText(i))).join('<br>')}</div>
  <div class="small muted">每月／每季／每半年結算的房客：結算月抄的第一筆自動算結算，跟之前還沒結算的用量一起收（應收日＝抄表那天）。</div></div>` : '';
// 改成結算／取消結算：跟預設一樣就不記（回到「照預設」）
function toggleSettle(kind, id, rid, back){
  const m = meterOf(kind, id), row = meterRows(m).find(x => x.id === rid), si = row && settleInfo(kind, id, row);
  if(!si || si.out) return;
  const want = !si.eff;
  const change = () => { const x = m.readings.find(x => x.id === rid); if(want === si.auto) delete x.settle; else x.settle = want; };   // 試算會換掉物件，每次重新找
  const txt = meterImpactText(kind, id, change, `把 ${roomCode(id)} ${row.date} 的抄表${want ? '改成結算' : '取消結算'}`, '確定要改嗎？');
  if(txt && !confirm(txt)) return;
  change();
  save(); render();
  if(back) openMeterHistory(kind, id);
}

// ---------- 初始度數、初始日期 ----------
//   還沒填：直接輸入；填好之後變灰、不能直接改（避免不小心改到），要按「修改」開視窗改
const hasInitial = m => m.initial !== '' && m.initial != null;
function initialFields(kind, id, m){
  const lockV = hasInitial(m), lockD = !!m.initialDate;
  const btn = lockV || lockD ? `<button class="btn sm init-edit" data-act="editInitial" data-kind="${kind}" data-meter="${id}" title="修改初始度數、初始日期">修改</button>` : '';
  return `<label>初始度數${lockV ? `<input type="number" class="locked" value="${esc(m.initial)}" disabled title="要改請按「修改」">`
      : `<input type="number" min="0" data-chg="initial" data-kind="${kind}" data-meter="${id}" value="" placeholder="例如 1200">`}</label>
    <label><span>初始日期${btn}</span>${lockD ? `<input type="date" class="locked" value="${esc(m.initialDate)}" disabled title="要改請按「修改」">`
      : `<input type="date" data-chg="initialDate" data-kind="${kind}" data-meter="${id}" value="">`}</label>`;
}
// 第一筆抄表（換表那筆不算）：改初始度數會重算它的用量
const firstReading = m => [...m.readings].sort((a, b) => a.date < b.date ? -1 : 1)[0] || null;
function openEditInitial(kind, id){
  const m = meterOf(kind, id), K = METER_KINDS[kind];
  openModal(`
    <h3>修改初始度數・${K.label(id)}</h3>
    <div class="small muted" style="margin-bottom:10px;line-height:1.6">初始度數、初始日期只在第一次設定這個表的時候填，是第一期用量的起算點。<br>
      改了只會重算<b>第一期</b>的用量（之後每一期都是跟前一筆抄表比，不受影響）；會改到房客的水電費的話，存檔前會先列出來。</div>
    <div class="form">
      <label>初始度數<input type="number" min="0" id="ei_value" value="${esc(m.initial)}" placeholder="例如 1200"></label>
      <label>初始日期<input type="date" id="ei_date" value="${esc(m.initialDate || '')}"></label>
    </div>
    <div id="ei_preview" class="hint-box small" style="margin-top:10px">${initialPreview(m, m.initial, m.initialDate)}</div>
    <div class="form-actions">
      <button class="btn" data-act="closeModal">取消</button>
      <button class="btn primary" data-act="saveInitial" data-kind="${kind}" data-meter="${id}">儲存</button>
    </div>`);
  $('#ei_value').dataset.kind = kind; $('#ei_value').dataset.meter = id;
}
// 預覽：目前第一期 → 改完的第一期
function initialPreview(m, value, date){
  const f = firstReading(m);
  if(!f) return '這個表還沒有抄表紀錄，改了不影響任何用量。';
  const v = value === '' || value == null ? null : Number(value);
  const cur = meterRows(m).find(r => r.id === f.id);
  const base = f.swap ? Number(f.oldValue) : f.value;                       // 第一筆是換表：跟舊表最後度數比
  const now = cur && cur.usage != null ? `${cur.usage} 度・${periodText(cur)}` : '算不出來（沒有初始度數或日期）';
  const after = v == null ? '算不出來（沒有初始度數）' : !date ? `${base - v} 度，但沒有初始日期，第一期無法計費` : `${base - v} 度・${md(date)}～${md(f.date)}（${daysBetween(date, f.date)} 天）`;
  return `第一筆抄表：${esc(f.date)}・${f.swap ? `換表（舊表最後 ${f.oldValue} 度）` : f.value + ' 度'}<br>第一期用量：目前 ${esc(now)} → 改完 <b>${esc(after)}</b>`
    + (v != null && base - v < 0 ? '<br><span class="warn">⚠ 初始度數比第一筆抄表大，第一期會變成負數、不會計費</span>' : '');
}
function updateInitialPreview(){
  const el = $('#ei_value'); if(!el) return;
  const m = meterOf(el.dataset.kind, el.dataset.meter);
  $('#ei_preview').innerHTML = initialPreview(m, $('#ei_value').value, $('#ei_date').value);
}
function saveInitial(kind, id){
  const m = meterOf(kind, id), raw = $('#ei_value').value, date = $('#ei_date').value;
  const value = raw === '' ? '' : Number(raw);
  if(raw !== '' && !(value >= 0)){ alert('初始度數要是 0 以上的數字'); return; }
  const first = m.readings.map(r => r.date).sort()[0];
  if(date && first && date >= first){ alert(`初始日期要早於第一筆抄表 ${first}`); return; }
  if(value === m.initial && date === (m.initialDate || '')){ closeModal(); return; }
  if(value === '' && m.readings.length && !confirm('清掉初始度數後，第一筆抄表算不出用量，不會計費。確定嗎？')) return;
  const what = [value !== m.initial ? `初始度數 ${m.initial === '' ? '（空白）' : m.initial} → ${value === '' ? '（空白）' : value}` : '',
                date !== (m.initialDate || '') ? `初始日期 ${m.initialDate || '（空白）'} → ${date || '（空白）'}` : ''].filter(Boolean).join('、');
  const change = () => { m.initial = value; m.initialDate = date; };
  const txt = meterImpactText(kind, id, change, `修改 ${roomCode(id)} ${kind === 'elec' ? '電表' : '水表'}：${what}`, '確定要修改嗎？');
  if(!confirm(txt || `修改 ${roomCode(id)} ${kind === 'elec' ? '電表' : '水表'}：${what}\n\n不會改到任何房客的水電費。確定要修改嗎？`)) return;
  change();
  save(); closeModal(); render();
}
