/* =========================================================
   對帳分頁
   ========================================================= */
let reconDate = today(), reconBankInput = '';
let [ledgerFrom, ledgerTo] = ['', ''];
const SRC_COLORS = { '房客收款':['#3b7a37','#e0f0dc'], '退款':['#2f7d7a','#dbefee'], '其他收入':['#2b6a99','#dcebf6'],
                     '設備':['#a66d12','#f8ebcf'], '維護整修':['#b2452e','#f8e0d9'], '管銷':['#a63f73','#f6dfeb'], '帳單':['#5b5fa8','#e4e5f6'], '其他支出':['#6e6458','#ebe5dc'] };
const srcChip = s => { const [fg,bg] = SRC_COLORS[s] || SRC_COLORS['其他支出']; return `<span class="type-chip" style="color:${fg};background:${bg}">${s}</span>`; };
let reconAccount = '', reconAdjIds = [];                 // 目前對帳的帳戶；這次在對帳畫面補的收支調整（存對帳時掛上去）
function renderRecon(){
  const accts = (data.bankAccounts || []).filter(a => a.active !== false);
  if(!accts.some(a => a.id === reconAccount)) reconAccount = defaultAccountId();
  const aid = reconAccount, ba = bankAccountById(aid), b = bankOf(aid);
  const book = bookBalance(reconDate, aid);
  const bankVal = reconBankInput === '' ? null : Number(reconBankInput), diff = bankVal == null ? null : Math.round((bankVal - book) * 100) / 100;
  const recons = (data.recons || []).filter(r => acctOf(r) === aid).sort((a,b2) => b2.date.localeCompare(a.date));
  // 流水帳：預設從上次對帳日的隔天開始
  const lastRecon = recons.find(r => r.date < reconDate);
  const from = ledgerFrom || (lastRecon ? addDays(lastRecon.date, 1) : (b.startDate || '')), to = ledgerTo || reconDate;
  const flows = bankFlows(aid);
  let run = Number(b.openingBalance || 0) + flows.filter(f => from && f.date < from).reduce((a,f) => a + f.amt, 0);
  const startBal = run;
  const rows = flows.filter(f => (!from || f.date >= from) && f.date <= to).map(f => { run += f.amt; return { ...f, bal: run }; });
  const inSum = rows.filter(r => r.amt > 0).reduce((a,r) => a + r.amt, 0), outSum = rows.filter(r => r.amt < 0).reduce((a,r) => a - r.amt, 0);
  const pending = (data.bankAdj || []).filter(a => reconAdjIds.includes(a.id));
  const adjOf = id => (data.bankAdj || []).filter(a => a.reconId === id);

  return `
    <div class="toolbar"><h2>對帳</h2>
      ${accts.length > 1 ? `<select id="reconAccount" class="tool-select">${accts.map(a => `<option value="${a.id}" ${a.id === aid ? 'selected' : ''}>🏦 ${esc(a.name || a.bankName || a.id)}</option>`).join('')}</select>` : ''}
      <button class="btn" data-act="newAdj">＋ 其他收支（利息、手續費、提領…）</button></div>

    <div class="recon-top">
      <div class="person">
        <div class="section" style="margin-top:0">帳戶</div>
        <div style="font-size:15px;margin-bottom:8px">🏦 ${esc([ba.bankName, ba.accountNo].filter(Boolean).join(' ') || '（請到「⚙ 設定」填寫收款帳號）')}${ba.holder ? `<span class="small muted">　戶名：${esc(ba.holder)}</span>` : ''}</div>
        <div class="form">
          <label>起始日（從這天開始記帳）<input type="date" data-bank="startDate" value="${esc(b.startDate)}"></label>
          <label>起始日前一天的銀行餘額<input type="number" data-bank="openingBalance" value="${esc(b.openingBalance)}"></label>
        </div>
        <div class="small muted" style="margin-top:10px">房客的每一筆收款（押金也算，押金是實際進出帳戶的錢）、退款（含退押金）都會算入；沒有指定帳戶的（含現金收款）算在收款帳戶，假設收到後都存進來。維護整修、管銷、帳單用付款紀錄，日期用付款日。</div>
      </div>

      <div class="person recon-box">
        <div class="section" style="margin-top:0">這次對帳</div>
        <div class="form">
          <label>對帳日期<input type="date" id="reconDate" value="${reconDate}"></label>
          <label>銀行存摺／網銀上的餘額<input type="number" id="reconBank" value="${esc(reconBankInput)}" placeholder="輸入銀行實際餘額"></label>
        </div>
        <div class="recon-result">
          <div><span class="small muted">系統帳上餘額</span><b>${money(book)}</b></div>
          <div><span class="small muted">銀行實際餘額</span><b>${bankVal == null ? '—' : money(bankVal)}</b></div>
          <div class="${diff == null ? '' : diff === 0 ? 'ok' : 'bad'}"><span class="small muted">差額（銀行－帳上）</span>
            <b>${diff == null ? '—' : diff === 0 ? '✓ 對得起來' : (diff > 0 ? '＋' : '－') + money(Math.abs(diff))}</b></div>
        </div>
        ${pending.length ? `<div class="small" style="margin-top:6px">這次補的：${pending.map(a => `${esc(a.item)} ${a.amount >= 0 ? '＋' : '－'}${money(Math.abs(a.amount))}`).join('、')}（存對帳時一起記下）</div>` : ''}
        ${diff ? `<div class="small" style="color:var(--bad);margin-top:6px">${diff > 0 ? '銀行比帳上多：可能有收款還沒記（房客匯款、利息…）' : '銀行比帳上少：可能有支出還沒記（手續費、提領、帳單扣款…），或收款記錯'}。
            知道原因的先用「補一筆收支」記下；找不到原因的，可以直接「補差額並儲存」，差額記成一筆收支調整，帳上就會跟存摺一樣。</div>
          <div class="form" style="margin-top:8px"><label>差額記成<input id="reconSettleItem" value="對帳差額（原因不明）"></label>
            <span style="align-self:end"><button class="btn sm" data-act="reconAdj">＋ 補一筆收支</button></span></div>` : ''}
        <div class="form-actions" style="margin-top:10px">
          <input id="reconNote" class="tool-select" placeholder="備註（選填）" style="flex:1">
          ${diff ? `<button class="btn" data-act="saveRecon">儲存（差額先不處理）</button><button class="btn primary" data-act="saveReconSettle">補差額並儲存</button>`
                 : `<button class="btn primary" data-act="saveRecon" ${bankVal == null ? 'disabled' : ''}>儲存這次對帳</button>`}
        </div>
      </div>
    </div>

    <div class="person" style="margin-top:16px">
      <div class="section" style="margin-top:0">對帳紀錄</div>
      ${recons.length ? `<div class="tbl-wrap"><table class="mtable recon-log">
        <thead><tr><th>對帳日期</th><th class="num">存摺餘額</th><th class="num">當時帳上</th><th class="num">當時差額</th><th>補的收支調整</th><th class="num">現在重算</th><th>備註</th><th></th></tr></thead>
        <tbody>${recons.map(r => { const adj = adjOf(r.id), then = r.bookBalance == null ? null : r.bankBalance - r.bookBalance, nowD = r.bankBalance - bookBalance(r.date, aid);
          const amt = d => d === 0 ? '<span class="paid-mark">✓ 0</span>' : `<span class="warn" style="font-size:14px">${d > 0 ? '＋' : '－'}${money(Math.abs(d))}</span>`;
          return `<tr>
          <td>${esc(r.date)}</td><td class="num">${money(r.bankBalance)}</td><td class="num">${r.bookBalance == null ? '—' : money(r.bookBalance)}</td>
          <td class="num">${then == null ? '—' : amt(then)}</td>
          <td class="desc">${adj.length ? adj.map(a => `${esc(a.item)} ${a.amount >= 0 ? '＋' : '－'}${money(Math.abs(a.amount))}`).join('<br>') : '<span class="muted">—</span>'}</td>
          <td class="num">${amt(nowD)}</td>
          <td class="desc">${show(r.note)}</td>
          <td><button class="btn sm danger" data-act="deleteRecon" data-id="${r.id}">刪除</button></td></tr>`; }).join('')}</tbody></table></div>
        <div class="small muted" style="margin-top:6px">「當時帳上」是那次對帳、補差額之前的帳上餘額；「現在重算」用目前的資料（含補的收支調整）重算存摺和帳上的差額，之後補記、改了資料都會反映在這裡，不是 0 就表示那天又對不上了。</div>`
      : '<div class="small muted">還沒有對帳紀錄。在上方輸入銀行餘額後按「儲存這次對帳」。</div>'}
    </div>

    <div class="person" style="margin-top:16px">
      <div class="section" style="margin-top:0">流水帳（對照銀行明細用）</div>
      <div class="filter-bar" style="margin:8px 0">
        <span class="small muted">期間</span>
        <input type="date" id="ledgerFrom" value="${from}"> <span class="muted">～</span> <input type="date" id="ledgerTo" value="${to}">
        ${ledgerFrom || ledgerTo ? '<button class="btn sm" data-act="ledgerReset">回到預設</button>' : '<span class="small muted">預設：上次對帳日隔天～這次對帳日</span>'}
      </div>
      <div class="sum-row four" style="margin-bottom:10px">
        <div>期初餘額<b>${money(startBal)}</b></div><div>收入<b style="color:#2f8a3a">${money(inSum)}</b></div>
        <div>支出<b class="owe-text">${money(outSum)}</b></div><div>期末帳上餘額<b>${money(startBal + inSum - outSum)}</b></div>
      </div>
      ${rows.length ? `<div class="tbl-wrap"><table class="mtable ledger">
        <thead><tr><th>日期</th><th>來源</th><th>說明</th><th class="num">存入</th><th class="num">支出</th><th class="num">餘額</th><th></th></tr></thead>
        <tbody>${rows.map(r => `<tr>
          <td>${esc(r.date)}</td><td>${srcChip(r.src)}</td><td class="desc">${esc(r.desc)}${r.reconId ? ' <span class="small muted">（對帳補差額）</span>' : ''}</td>
          <td class="num">${r.amt > 0 ? money(r.amt) : ''}</td><td class="num">${r.amt < 0 ? money(-r.amt) : ''}</td>
          <td class="num">${money(r.bal)}</td>
          <td>${r.manual ? `<button class="btn sm" data-act="editAdj" data-id="${r.id}">編輯</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`
        : '<div class="small muted" style="padding:8px 0">這段期間沒有金流</div>'}
    </div>`;
}
// 手動的其他收支（利息、手續費、房東存入／提領…）
const ADJ_PRESETS = [['利息', 1], ['房東存入', 1], ['其他收入', 1], ['手續費', -1], ['房東提領', -1], ['其他支出', -1]];
//   fromRecon：從「這次對帳」補的 → 預設日期＝對帳日、金額＝差額，存對帳時掛到那次對帳
let adjFromRecon = false;
function openAdjForm(a, fromRecon){
  adjFromRecon = !!fromRecon;
  a = a || { date: today(), amount: '' };
  const dir = a.amount === '' ? -1 : (a.amount >= 0 ? 1 : -1);
  openModal(`
    <h3>${a.id ? '編輯其他收支' : '新增其他收支'}</h3>
    <div class="small muted" style="margin:4px 0 10px">記錄不屬於房客、設備、維護、管銷、帳單的銀行進出，例如利息、跨行手續費、房東自己存入或提領。</div>
    <div class="ph-row">${ADJ_PRESETS.map(([n,d]) => `<button class="ph-chip" data-act="adjPreset" data-v="${n}" data-dir="${d}">${d > 0 ? '＋' : '－'} ${n}</button>`).join('')}</div>
    <div class="form">
      <label>日期<input type="date" id="a_date" value="${esc(a.date)}"></label>
      <label>收入或支出<select id="a_dir"><option value="1" ${dir>0?'selected':''}>存入（收入）</option><option value="-1" ${dir<0?'selected':''}>支出</option></select></label>
      <label><span>項目 <span class="req">*</span></span><input id="a_item" value="${esc(a.item)}" placeholder="例如：利息、手續費"></label>
      <label>金額<input type="number" min="0" id="a_amount" value="${a.amount === '' ? '' : Math.abs(a.amount)}"></label>
      <label class="full">備註<input id="a_note" value="${esc(a.note)}"></label>
    </div>
    <div class="form-actions">
      ${a.id ? `<button class="btn danger" style="margin-right:auto" data-act="deleteAdj" data-id="${a.id}">刪除</button>` : ''}
      <button class="btn" data-act="closeModal">取消</button>
      <button class="btn primary" data-act="saveAdj" data-id="${a.id || ''}">儲存</button>
    </div>`);
}
function saveAdj(id){
  const item = $('#a_item').value.trim(), amt = $('#a_amount').value, date = $('#a_date').value;
  if(!item){ alert('請輸入項目'); return; }
  if(amt === '' || Number(amt) <= 0){ alert('請輸入金額'); return; }
  if(!date){ alert('請選擇日期'); return; }
  const rec = { date, item, amount: Number(amt) * Number($('#a_dir').value), note: $('#a_note').value.trim() };
  data.bankAdj = data.bankAdj || [];
  if(id) Object.assign(data.bankAdj.find(a => a.id === id), rec);
  else { const nid = 'adj'+Date.now(); data.bankAdj.push({ id:nid, bankAccountId: reconAccount || defaultAccountId(), ...rec }); if(adjFromRecon) reconAdjIds.push(nid); }   // 記在目前對帳的帳戶
  adjFromRecon = false;
  save(); closeModal(); render();
}
function deleteAdj(id){
  const a = data.bankAdj.find(x => x.id === id);
  if(!confirm(`確定刪除「${a.date} ${a.item} ${money(Math.abs(a.amount))}」？`)) return;
  data.bankAdj = data.bankAdj.filter(x => x.id !== id);
  reconAdjIds = reconAdjIds.filter(x => x !== id);
  save(); closeModal(); render();
}
// 存這次對帳：settle＝還有差額時補一筆收支調整（項目名稱用「差額記成」欄）
function saveRecon(settle){
  if(reconBankInput === ''){ alert('請輸入銀行實際餘額'); return; }
  const aid = reconAccount || defaultAccountId();
  if((data.recons || []).some(r => acctOf(r) === aid && r.date === reconDate) && !confirm(`${reconDate} 已經對過帳，要用這次取代嗎？\n（那次補的收支調整會改記在這次）`)) return;
  const item = settle ? (($('#reconSettleItem') && $('#reconSettleItem').value.trim()) || '對帳差額（原因不明）') : '';
  recordRecon({ date: reconDate, bankAccountId: aid, bankBalance: Number(reconBankInput), note: $('#reconNote').value.trim() }, reconAdjIds, item);
  reconBankInput = ''; reconAdjIds = []; save(); render();
}
function confirmDeleteRecon(id){
  const n = (data.bankAdj || []).filter(a => a.reconId === id).length;
  if(!confirm('確定刪除這筆對帳紀錄？' + (n ? `\n\n這次補的 ${n} 筆收支調整會留著（只是不再屬於這次對帳），要拿掉請在流水帳裡編輯、刪除。` : ''))) return;
  deleteRecon(id); save(); render();
}
