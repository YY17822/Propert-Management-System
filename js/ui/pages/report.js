/* =========================================================
   報表分頁
   ========================================================= */
let rptBasis = 'accrual';
let [rptFrom, rptTo] = presetRange('year');
// 報表要看哪幾棟（第 4 階段 4e）：null＝跟著目前物件；選了就是那幾棟（單棟、幾棟合計、全部）。切換目前物件時回到 null
let rptProps = null;
const rptPids = () => { const all = (data.properties || []).map(p => p.id), sel = (rptProps || []).filter(id => all.includes(id));
  return sel.length ? sel : [curPid()]; };
function toggleRptProp(id){
  const all = (data.properties || []).map(p => p.id);
  if(id === 'all'){ rptProps = all; render(); return; }
  const cur = rptPids(), next = cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id];
  if(!next.length) return;                                         // 至少留一棟
  rptProps = all.filter(x => next.includes(x));                    // 照物件順序
  render();
}
const signMoney = v => `<span style="color:${v >= 0 ? '#2f8a3a' : 'var(--bad)'}">${v < 0 ? '－' : ''}${money(Math.abs(v))}</span>`;
function renderReport(){
  const EXP_KINDS = expKinds(), LK = locKinds();   // 支出種類（含新增的大類別）；比照維護整修的新增類別也列在各位置
  const pids = rptPids(), multi = pids.length > 1, pName = id => (propertyById(id) || {}).name || '';
  const all = reportEntries(rptBasis, pids);
  const list = all.filter(e => inRange(e.date, rptFrom, rptTo || today()));   // 沒有選結束日時，只算到今天（不把未來的房租算進來）
  const sum = (arr, f) => arr.filter(f).reduce((a,e) => a + e.amount, 0);
  const income = sum(list, e => isIncome(e.kind)), expense = sum(list, e => !isIncome(e.kind)), net = income - expense;
  const byKind = k => sum(list, e => e.kind === k);
  const subBreak = k => {
    const m = {}; list.filter(e => e.kind === k).forEach(e => m[e.sub] = (m[e.sub]||0) + e.amount);
    return Object.entries(m).sort((a,b) => b[1]-a[1]);
  };
  // 水電收支差額：向房客收的電費／水費 － 台電、自來水帳單
  const utilIn = k => sum(list, e => e.kind === 'util' && e.sub === k), billOut = k => sum(list, e => e.kind === 'bill' && e.sub === k);

  // 每月明細
  const dates = list.map(e => e.date).sort();
  let start = (rptFrom || dates[0] || today()).slice(0,7), end = (rptTo || dates[dates.length-1] || today()).slice(0,7);
  const months = []; for(let m = start; m <= end && months.length < 120; m = shiftMonth(m, 1)) months.push(m);
  const mRows = months.map(m => {
    const inM = list.filter(e => e.date.slice(0,7) === m);
    // 房租只算房租；違約金、押金扣款（現金看法再加預收款）放「其他收入」
    const r = { m, rent: sum(inM, e => e.kind==='rent'), other: sum(inM, e => e.kind==='prepaid' || e.kind==='other'), util: sum(inM, e => e.kind==='util') };
    EXP_KINDS.forEach(([k]) => r[k] = sum(inM, e => e.kind === k));
    r.inc = r.rent + r.util + r.other; r.exp = EXP_KINDS.reduce((a,[k]) => a + r[k], 0); r.net = r.inc - r.exp;
    return r;
  });
  const maxAbs = Math.max(1, ...mRows.map(r => Math.max(r.inc, r.exp)));

  // 各位置收支（管銷是全棟共同費用，另外列；位置是「全棟」的帳單也另外一列）；選了好幾棟：每棟各自的位置，前面加物件名稱
  const locs = pids.flatMap(pid => { const base = roomsOfProperty(pid).map(r => r.id);
    return [...base, ...new Set(list.filter(e => e.pid === pid && e.room && !base.includes(e.room)).map(e => e.room))].map(l => [pid, l]); });
  const roomRows = locs.map(([pid, l]) => {
    const inL = list.filter(e => e.room === l && e.pid === pid);
    const r = { l, label: (multi ? pName(pid) + ' ' : '') + roomCode(l), rent: sum(inL, e => e.kind==='rent'), other: sum(inL, e => e.kind==='prepaid' || e.kind==='other'), util: sum(inL, e => e.kind==='util'),
                eq: sum(inL, e => e.kind==='equip'), mt: sum(inL, e => e.kind==='maint'), bill: sum(inL, e => e.kind==='bill'), cx: LK.map(([k]) => sum(inL, e => e.kind === k)) };
    r.net = r.rent + r.util + r.other - r.eq - r.mt - r.bill - r.cx.reduce((a, v) => a + v, 0); return r;
  }).filter(r => r.rent || r.util || r.other || r.eq || r.mt || r.bill || r.cx.some(v => v));
  // 各物件收支（選了好幾棟才有）
  const propRows = multi ? pids.map(pid => { const inP = list.filter(e => e.pid === pid), inc = sum(inP, e => isIncome(e.kind)), exp = sum(inP, e => !isIncome(e.kind));
    return { pid, inc, exp, net: inc - exp }; }) : [];
  const propBar = (data.properties || []).length > 1 ? `
    <div class="filter-bar rpt-props"><span class="small muted">物件</span>
      <span class="seg">${data.properties.map(p => `<button class="${pids.includes(p.id) ? 'on' : ''}" data-act="rptProp" data-v="${esc(p.id)}">${esc(p.name)}</button>`).join('')}</span>
      <button class="btn sm ${pids.length === data.properties.length ? 'primary' : ''}" data-act="rptProp" data-v="all">全部合計</button>
      <span class="small muted">${multi ? `${pids.length} 棟合計` : '點其他物件可以加進來一起算'}</span></div>` : '';
  const otherHead = `<th class="num" title="違約金、押金扣款${rptBasis === 'cash' ? '；預收款（還沒對應到帳款的收款）' : ''}">${rptBasis === 'cash' ? '其他收入／預收' : '其他收入'}</th>`;

  const line = (label, v, cls='', extra='') => `<tr class="${cls}"><td>${label}${extra}</td><td class="num">${money(v)}</td></tr>`;
  const breakdown = k => { const b = subBreak(k); return b.length ? `<div class="rpt-sub">${b.map(([n,v]) => `${esc(n)} ${money(v)}`).join('　')}</div>` : ''; };
  const utilTypes = [...new Set([...list.filter(e => e.kind==='util').map(e => e.sub), ...list.filter(e => e.kind==='bill' && (e.sub==='電費' || e.sub==='水費')).map(e => e.sub)])];

  return `
    <div class="toolbar"><h2>報表</h2></div>
    <div class="filter-bar">
      ${rangeBar('rpt', rptFrom, rptTo, [['month','本月'],['year','今年'],['lastYear','去年'],['all','全部']])}
      <span class="small muted" style="margin-left:8px">看法</span>
      <span class="seg"><button class="${rptBasis==='accrual'?'on':''}" data-act="rptBasis" data-v="accrual">權責（按月攤提）</button><button class="${rptBasis==='due'?'on':''}" data-act="rptBasis" data-v="due">按應收日</button><button class="${rptBasis==='cash'?'on':''}" data-act="rptBasis" data-v="cash">實收實付（現金）</button></span>
    </div>${propBar}
    <div class="hint-box" style="margin:0 0 12px">${{
      accrual: '權責（按月攤提）：房租平均攤到它涵蓋的每個月（年繳分 12 個月、季繳分 3 個月，月中起租的跨月那期依天數拆）；向房客收的水電費依「抄表期間」天數攤到各月；帳單依「帳單期間」天數攤到各月；維護整修、管銷以紀錄金額、設備以購入金額，算在紀錄日期。都不管錢收了、付了沒。',
      due:     '按應收日：房租、水電費整筆算在「應收日」那個月（年繳房租全部算在起租月）；帳單算在帳單日期；維護整修、管銷以紀錄金額、設備以購入金額，算在紀錄日期。',
      cash:    '現金：房租、水電費以「實際收款日」計算（收款依先後沖銷帳款）；維護整修、管銷、帳單以「已付金額」計算；設備以購入日、購入金額計算。'
             + '押金不算收入；退押金時的扣款、抵扣欠款，以及換房轉押金時超過新押金的部分，會在那天轉成收入（錢其實是之前收押金時就進來的，那天銀行沒有進帳）。'
    }[rptBasis]}</div>
    <div class="sum-row four">
      <div>收入<span class="small">（${rangeText(rptFrom, rptTo || today())}${multi ? '・' + pids.map(pName).map(esc).join('＋') : ''}）</span><b style="color:#2f8a3a">${money(income)}</b></div>
      <div>支出<b class="owe-text">${money(expense)}</b></div>
      <div>淨額（收入－支出）<b>${signMoney(net)}</b></div>
      <div>支出占收入<b>${income ? Math.round(expense / income * 100) + '%' : '—'}</b></div>
    </div>

    ${multi ? `<div class="person" style="margin-bottom:16px">
      <div class="section" style="margin-top:0">各物件收支</div>
      <div class="tbl-wrap"><table class="mtable rpt-table"><thead><tr><th>物件</th><th class="num">收入</th><th class="num">支出</th><th class="num">淨額</th></tr></thead>
        <tbody>${propRows.map(r => `<tr><td>${esc(pName(r.pid))}</td><td class="num">${money(r.inc)}</td><td class="num">${money(r.exp)}</td><td class="num">${signMoney(r.net)}</td></tr>`).join('')}</tbody>
        <tfoot><tr><td>合計</td><td class="num">${money(income)}</td><td class="num">${money(expense)}</td><td class="num">${signMoney(net)}</td></tr></tfoot></table></div></div>
    ` : ''}<div class="rpt-grid">
      <div class="person">
        <div class="section" style="margin-top:0">收支總表</div>
        <div class="tbl-wrap"><table class="mtable rpt-table"><tbody>
          <tr class="grp"><td>收入</td><td></td></tr>
          ${line('　房租收入', byKind('rent'))}
          ${line('　水電費收入', byKind('util'), '', breakdown('util'))}
          ${byKind('other') ? line('　其他收入（押金扣款、違約金）', byKind('other')) : ''}
          ${rptBasis === 'cash' && byKind('prepaid') ? line('　預收款（尚未對應帳款）', byKind('prepaid')) : ''}
          ${line('收入合計', income, 'total')}
          <tr class="grp"><td>支出</td><td></td></tr>
          ${line('　' + esc(expCatLabel('equipment')), byKind('equip'), '', breakdown('equip'))}
          ${line('　' + esc(expCatLabel('maint')), byKind('maint'), '', breakdown('maint'))}
          ${line('　' + esc(expCatLabel('opex')), byKind('opex'), '', breakdown('opex'))}
          ${line('　' + esc(expCatLabel('bill')), byKind('bill'), '', breakdown('bill'))}${EXP_KINDS.slice(4).filter(([k]) => byKind(k)).map(([k, n]) => line('　' + esc(n), byKind(k), '', breakdown(k))).join('')}
          ${line('支出合計', expense, 'total')}
          <tr class="net"><td>淨額</td><td class="num">${signMoney(net)}</td></tr>
        </tbody></table></div>
        ${utilTypes.length ? `
        <div class="section">水電收支差額</div>
        <div class="tbl-wrap"><table class="mtable rpt-table">
          <thead><tr><th></th><th class="num">向房客收</th><th class="num">帳單</th><th class="num">差額</th></tr></thead>
          <tbody>${utilTypes.map(k => `<tr><td>${esc(k)}</td><td class="num">${money(utilIn(k))}</td><td class="num">${money(billOut(k))}</td><td class="num">${signMoney(utilIn(k) - billOut(k))}</td></tr>`).join('')}</tbody></table></div>
        <div class="small muted" style="margin-top:4px">差額是正的代表向房客收的水電費比帳單多（例如每度加價）；負的代表公共用電、用水等由房東吸收。</div>` : ''}
      </div>

      <div class="person">
        <div class="section" style="margin-top:0">各位置收支 <span class="small muted" style="font-weight:400">（管銷是全棟共同費用，不分攤到房間）</span></div>
        ${roomRows.length ? `<div class="tbl-wrap"><table class="mtable rpt-table">
          <thead><tr><th>位置</th><th class="num">房租</th><th class="num">水電收入</th>${otherHead}<th class="num">${esc(EXP_KINDS[0][1])}</th><th class="num">${esc(EXP_KINDS[1][1])}</th><th class="num">${esc(EXP_KINDS[3][1])}</th>${LK.map(([, n]) => `<th class="num">${esc(n)}</th>`).join('')}<th class="num">淨額</th></tr></thead>
          <tbody>${roomRows.map(r => `<tr><td>${esc(r.label)}</td><td class="num">${money(r.rent)}</td><td class="num">${money(r.util)}</td><td class="num">${money(r.other)}</td><td class="num">${money(r.eq)}</td><td class="num">${money(r.mt)}</td><td class="num">${money(r.bill)}</td>${r.cx.map(v => `<td class="num">${money(v)}</td>`).join('')}
            <td class="num">${signMoney(r.net)}</td></tr>`).join('')}</tbody></table></div>`
          : '<div class="small muted">這段期間沒有資料</div>'}
      </div>
    </div>

    <div class="person" style="margin-top:16px">
      <div class="section" style="margin-top:0">每月收支</div>
      ${mRows.length ? `<div class="tbl-wrap"><table class="mtable rpt-table month-table">
        <thead><tr><th>月份</th><th class="num">房租</th><th class="num">水電收入</th>${otherHead}${EXP_KINDS.map(([,n]) => `<th class="num">${n}</th>`).join('')}<th class="num">支出合計</th><th class="num">淨額</th><th style="width:22%"></th></tr></thead>
        <tbody>${mRows.map(r => `<tr><td>${ymText(r.m)}</td><td class="num">${money(r.rent)}</td><td class="num">${money(r.util)}</td><td class="num">${money(r.other)}</td>${EXP_KINDS.map(([k]) => `<td class="num">${money(r[k])}</td>`).join('')}
          <td class="num">${money(r.exp)}</td><td class="num">${signMoney(r.net)}</td>
          <td><div class="bar-pair"><i class="bar-in" style="width:${r.inc/maxAbs*100}%"></i><i class="bar-out" style="width:${r.exp/maxAbs*100}%"></i></div></td></tr>`).join('')}</tbody>
        <tfoot><tr><td>合計</td><td class="num">${money(byKind('rent'))}</td><td class="num">${money(byKind('util'))}</td><td class="num">${money(byKind('prepaid') + byKind('other'))}</td>${EXP_KINDS.map(([k]) => `<td class="num">${money(byKind(k))}</td>`).join('')}<td class="num">${money(expense)}</td>
          <td class="num">${signMoney(net)}</td><td class="small muted"><span class="lg in"></span>收入 <span class="lg out"></span>支出</td></tr></tfoot>
      </table></div>` : '<div class="small muted">沒有資料</div>'}
    </div>`;
}
