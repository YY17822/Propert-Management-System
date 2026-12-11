/* =========================================================
   筆記本分頁：備忘錄、合約書、雜項檔案
   ========================================================= */
const MAX_FILE_MB = 50;
const fileSize = b => b >= 1048576 ? (b/1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b/1024)) + ' KB';
const fileIcon = (name, type) => /pdf/i.test(type) || /\.pdf$/i.test(name) ? '📕' : /word|officedocument\.wordprocessing/i.test(type) || /\.docx?$/i.test(name) ? '📘'
  : /sheet|excel/i.test(type) || /\.xlsx?$/i.test(name) ? '📗' : /^image\//.test(type) ? '🖼️' : '📄';
const isImage = f => /^image\//.test(f.type);
// 圖片：產生小縮圖（存在清單資料裡，畫面不用每次讀檔）；可選擇把大照片壓縮後再存
function imageTo(file, maxW, quality){
  return new Promise(res => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const w = Math.min(maxW, img.width), h = Math.round(img.height * w / img.width);
      const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url); c.toBlob(b => res({ blob:b, dataUrl: maxW <= 300 ? c.toDataURL('image/jpeg', quality) : '' }), 'image/jpeg', quality);
    };
    img.onerror = () => { URL.revokeObjectURL(url); res(null); };
    img.src = url;
  });
}
async function storeFile(file, compressPhotos){
  if(file.size > MAX_FILE_MB * 1048576) throw new Error(`「${file.name}」超過 ${MAX_FILE_MB} MB`);
  const id = 'f' + Date.now() + Math.random().toString(36).slice(2,6);
  let blob = file, thumb = '', type = file.type || '', name = file.name;
  if(isImage(file)){
    const t = await imageTo(file, 240, 0.7); thumb = t ? t.dataUrl : '';
    if(compressPhotos && file.size > 400 * 1024 && !/gif|svg/.test(type)){
      const big = await imageTo(file, 1600, 0.82);
      if(big && big.blob && big.blob.size < file.size){ blob = big.blob; type = 'image/jpeg'; name = name.replace(/\.(heic|png|jpe?g|webp)$/i, '') + '.jpg'; }
    }
  }
  await Files.put(id, blob);
  return { fileId:id, fileName:name, fileType:type, fileSize:blob.size, thumb, uploadedAt: today(), uploadedTs: Date.now() };
}
async function openStoredFile(rec, download){
  let blob;
  try{ blob = await Files.get(rec.fileId); }catch(e){}
  if(!blob){ alert('找不到這個檔案（可能是在別台電腦或別的瀏覽器上傳的）。'); return; }
  const url = URL.createObjectURL(new Blob([blob], { type: rec.fileType || blob.type }));
  const canView = /pdf|^image\//.test(rec.fileType || '');
  if(!download && canView){ window.open(url, '_blank'); }
  else { const a = document.createElement('a'); a.href = url; a.download = rec.fileName; document.body.appendChild(a); a.click(); a.remove(); }
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
let noteQuery = '', contractQuery = '';
// 上傳時間（舊資料沒有 uploadedTs，就用 id 裡的時間）
const uploadTs = r => r.uploadedTs || parseInt(String(r.id).replace(/\D/g, '').slice(0, 13)) || 0;
// 模糊搜尋：關鍵字用空白分開，每個字都要出現；不用連在一起，只要照順序出現即可（例如「冷師」找得到「冷氣師傅」）
const isSubseq = (q, text) => { let i = 0; for(const ch of text){ if(ch === q[i]) i++; if(i === q.length) return true; } return q.length === 0; };
function fuzzyScore(text, query){
  const t = text.toLowerCase().replace(/\s+/g, ''), toks = query.toLowerCase().split(/\s+/).filter(Boolean);
  let score = 0;
  for(const k of toks){
    if(t.includes(k)) score += 10;          // 連續出現：分數高
    else if(isSubseq(k, t)) score += 1;     // 照順序出現：分數低
    else return 0;                          // 找不到：不顯示
  }
  return score;
}
function renderNotebook(){
  const q = noteQuery.trim().toLowerCase();
  const onlyPinned = !!data.settings.noteOnlyPinned, compact = !!data.settings.noteCompact;
  const scored = data.notes.map(n => ({ n, sc: q ? fuzzyScore(n.title + ' ' + n.content, q) : 1 }))
    .filter(x => x.sc > 0 && (!onlyPinned || x.n.pinned));
  const notes = scored.sort((a,b) => (b.n.pinned?1:0) - (a.n.pinned?1:0) || b.sc - a.sc || (b.n.updatedAt||'').localeCompare(a.n.updatedAt||'')).map(x => x.n);
  // 合約書：最新上傳的在最上面；有搜尋時，比對分數高的在前
  const cq = contractQuery.trim();
  const contracts = data.contracts
    .map(c => ({ c, sc: cq ? fuzzyScore([c.title, c.fileName, c.relate, c.signDate, c.endDate, c.note].join(' '), cq) : 1 }))
    .filter(x => x.sc > 0)
    .sort((a,b) => b.sc - a.sc || uploadTs(b.c) - uploadTs(a.c)).map(x => x.c);
  const misc = data.misc.slice().sort((a,b) => (b.uploadedAt||'').localeCompare(a.uploadedAt||'') || b.fileId.localeCompare(a.fileId));
  const totalBytes = [...data.contracts, ...data.misc].reduce((s,f) => s + (f.fileSize||0), 0);
  const now = today();
  return `
    <div class="toolbar"><h2>📒 筆記本</h2><span class="small muted">已上傳檔案共 ${fileSize(totalBytes)}</span></div>

    <div class="person nb-block">
      <div class="nb-head"><div class="section" style="margin:0;border:none">📝 備忘錄 <span class="small muted" style="font-weight:400;letter-spacing:0">${notes.length} / ${data.notes.length}</span></div>
        <input id="noteQuery" class="tool-select" placeholder="🔍 模糊搜尋（可用空白分隔多個關鍵字）" value="${esc(noteQuery)}" style="width:260px">
        <span class="seg">
          <button class="${onlyPinned ? '' : 'on'}" data-act="noteFilter" data-v="all">全部</button>
          <button class="${onlyPinned ? 'on' : ''}" data-act="noteFilter" data-v="pinned">📌 只看釘選</button></span>
        <span class="seg">
          <button class="${compact ? '' : 'on'}" data-act="noteView" data-v="full">展開內容</button>
          <button class="${compact ? 'on' : ''}" data-act="noteView" data-v="compact">只顯示標題</button></span>
        <button class="btn primary sm" data-act="newNote">＋ 新增備忘錄</button></div>
      ${notes.length ? `<div class="note-scroll ${compact ? 'compact' : ''}"><div class="note-grid">${notes.map(n => `
        <div class="note ${n.pinned ? 'pinned' : ''}" data-act="editNote" data-id="${n.id}" style="border-top-color:${n.color || '#d6cab8'}" title="${esc(n.title || '')}">
          <div class="note-title">${n.pinned ? '📌 ' : ''}${esc(n.title || '（無標題）')}</div>
          ${compact ? '' : `<div class="note-body">${esc(n.content)}</div>
          <div class="note-date">${esc(n.updatedAt)}</div>`}
        </div>`).join('')}</div></div>`
        : `<div class="small muted" style="padding:10px 0">${q || onlyPinned ? '沒有符合條件的備忘錄' : '還沒有備忘錄，按「＋ 新增備忘錄」開始記錄。'}</div>`}
    </div>

    <div class="person nb-block">
      <div class="nb-head"><div class="section" style="margin:0;border:none">📑 合約書 <span class="small muted" style="font-weight:400;letter-spacing:0">${contracts.length} / ${data.contracts.length}</span></div>
        <input id="contractQuery" class="tool-select" placeholder="🔍 模糊搜尋（名稱、關聯、日期、備註）" value="${esc(contractQuery)}" style="width:260px">
        <span class="small muted">Word、PDF，單檔上限 ${MAX_FILE_MB} MB</span>
        <button class="btn primary sm" data-act="newContract">＋ 上傳合約</button></div>
      ${contracts.length ? `<div class="tbl-wrap contract-scroll"><table class="mtable">
        <thead><tr><th></th><th>合約名稱</th><th>關聯</th><th>簽約日</th><th>到期日</th><th>上傳日</th><th class="num">大小</th><th></th></tr></thead>
        <tbody>${contracts.map(c => { const left = c.endDate ? daysBetween(now, c.endDate) : null; return `<tr>
          <td style="font-size:20px">${fileIcon(c.fileName, c.fileType)}</td>
          <td class="desc-strong"><b>${esc(c.title)}</b><div class="small muted">${esc(c.fileName)}</div>${c.note ? `<div class="small muted pre">${esc(c.note)}</div>` : ''}</td>
          <td>${show(c.relate)}</td><td>${show(c.signDate)}</td>
          <td>${show(c.endDate)}${left != null && left >= 0 && left <= 60 ? `<div class="small warn">剩 ${left} 天</div>` : left != null && left < 0 ? '<div class="small muted">已到期</div>' : ''}</td>
          <td>${show(c.uploadedAt)}</td>
          <td class="num">${fileSize(c.fileSize)}</td>
          <td class="nb-act"><button class="btn sm" data-act="openFile" data-list="contracts" data-id="${c.id}">開啟</button>
            <button class="btn sm" data-act="downloadFile" data-list="contracts" data-id="${c.id}">下載</button>
            <button class="btn sm" data-act="editContract" data-id="${c.id}">編輯</button></td></tr>`; }).join('')}</tbody></table></div>`
        : `<div class="small muted" style="padding:10px 0">${cq ? '沒有符合的合約書' : '還沒有合約書。'}</div>`}
    </div>

    <div class="person nb-block">
      <div class="nb-head"><div class="section" style="margin:0;border:none">🗂️ 雜項</div>
        <label class="small check"><input type="checkbox" id="miscCompress" ${data.settings.miscCompress === false ? '' : 'checked'}> 大照片自動壓縮</label>
        <label class="btn primary sm" style="cursor:pointer">＋ 上傳檔案<input type="file" id="miscInput" multiple hidden></label></div>
      <div class="dropzone" id="miscDrop">把照片、Word、PDF 等檔案拖曳到這裡，或按「＋ 上傳檔案」（可一次選多個）</div>
      ${misc.length ? `<div class="misc-grid">${misc.map(m => `
        <div class="misc">
          <div class="misc-thumb" data-act="openFile" data-list="misc" data-id="${m.id}" title="開啟">
            ${m.thumb ? `<img src="${m.thumb}" alt="">` : `<span>${fileIcon(m.fileName, m.fileType)}</span>`}</div>
          <div class="misc-name" title="${esc(m.fileName)}">${esc(m.title || m.fileName)}</div>
          <div class="small muted">${esc(m.uploadedAt)}・${fileSize(m.fileSize)}</div>
          ${m.note ? `<div class="small muted pre misc-note">${esc(m.note)}</div>` : ''}
          <div class="misc-act"><button class="btn sm" data-act="downloadFile" data-list="misc" data-id="${m.id}">下載</button>
            <button class="btn sm" data-act="editMisc" data-id="${m.id}">編輯</button></div>
        </div>`).join('')}</div>` : ''}
    </div>
    <div class="small muted" style="margin-top:8px">Demo 版的檔案存在這台電腦的瀏覽器裡（換電腦或清除瀏覽器資料就會不見）；正式版會改放 Supabase Storage。</div>`;
}
// ---------- 備忘錄 ----------
const NOTE_COLORS = ['#d6cab8','#a9583a','#d88a1c','#3b7a37','#2b6a99','#7d4fa8'];
function openNoteForm(n){
  n = n || { color: NOTE_COLORS[0] };
  openModal(`
    <h3>${n.id ? '編輯備忘錄' : '新增備忘錄'}</h3>
    <div class="form" style="margin-top:12px">
      <label class="full">標題<input id="n_title" value="${esc(n.title)}" placeholder="例如：冷氣師傅聯絡方式"></label>
      <label class="full">內容<textarea id="n_content" class="note-area">${esc(n.content)}</textarea></label>
      <label>顏色<span class="color-row">${NOTE_COLORS.map(c => `<button type="button" class="color-dot ${ (n.color||NOTE_COLORS[0])===c ? 'on' : ''}" data-act="pickNoteColor" data-v="${c}" style="background:${c}"></button>`).join('')}</span></label>
      <label class="inline-check" style="align-self:end"><input type="checkbox" id="n_pinned" ${n.pinned ? 'checked' : ''}><span>釘選在最前面</span></label>
    </div>
    <input type="hidden" id="n_color" value="${esc(n.color || NOTE_COLORS[0])}">
    <div class="form-actions">
      ${n.id ? `<button class="btn danger" style="margin-right:auto" data-act="deleteNote" data-id="${n.id}">刪除</button>` : ''}
      <button class="btn" data-act="closeModal">取消</button>
      <button class="btn primary" data-act="saveNote" data-id="${n.id || ''}">儲存</button>
    </div>`);
  setTimeout(() => $('#n_title') && !n.id && $('#n_title').focus(), 50);
}
function saveNote(id){
  const title = $('#n_title').value.trim(), content = $('#n_content').value;
  if(!title && !content.trim()){ alert('請輸入標題或內容'); return; }
  const rec = { title, content, color: $('#n_color').value, pinned: $('#n_pinned').checked, updatedAt: today() };
  if(id) Object.assign(data.notes.find(n => n.id === id), rec);
  else data.notes.push({ id:'n'+Date.now(), createdAt: today(), ...rec });
  save(); closeModal(); render();
}
function deleteNote(id){
  const n = data.notes.find(x => x.id === id);
  if(!confirm(`確定刪除備忘錄「${n.title || '（無標題）'}」？`)) return;
  data.notes = data.notes.filter(x => x.id !== id); save(); closeModal(); render();
}
// ---------- 合約書 ----------
function relateOptions(cur){
  const opts = ['', ...roomList().map(r => isGarage(r) ? roomCode(r) : roomCode(r) + ' 房'), '公共區域',   // 合約書的對象（存成文字）
    ...data.tenants.map(t => `${t.name}（${roomCode(t.roomId || t.lastRoomId) || '未入住'}${t.archived ? '・歷史' : ''}）`)];
  if(cur && !opts.includes(cur)) opts.push(cur);
  return opts.map(o => `<option value="${esc(o)}" ${o===cur?'selected':''}>${o ? esc(o) : '（不指定）'}</option>`).join('');
}
function openContractForm(c){
  const isNew = !c;
  c = c || {};
  openModal(`
    <h3>${isNew ? '上傳合約書' : '編輯合約書'}</h3>
    <div class="form" style="margin-top:12px">
      ${isNew ? `<label class="full"><span>檔案（Word、PDF） <span class="req">*</span></span><input type="file" id="c_file" accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"></label>`
              : `<div class="full small muted">檔案：${fileIcon(c.fileName, c.fileType)} ${esc(c.fileName)}（${fileSize(c.fileSize)}，${esc(c.uploadedAt)} 上傳）</div>`}
      <label class="full"><span>合約名稱 <span class="req">*</span></span><input id="c_title" value="${esc(c.title)}" placeholder="例如：101 王小明 租賃契約"></label>
      <label>關聯房間／房客<select id="c_relate">${relateOptions(c.relate || '')}</select></label>
      <span></span>
      <label>簽約日<input type="date" id="c_signDate" value="${esc(c.signDate)}"></label>
      <label>到期日<input type="date" id="c_endDate" value="${esc(c.endDate)}"></label>
      <label class="full">備註<textarea id="c_note">${esc(c.note)}</textarea></label>
    </div>
    <div class="form-actions">
      ${!isNew ? `<button class="btn danger" style="margin-right:auto" data-act="deleteStored" data-list="contracts" data-id="${c.id}">刪除</button>` : ''}
      <button class="btn" data-act="closeModal">取消</button>
      <button class="btn primary" data-act="saveContract" data-id="${c.id || ''}">${isNew ? '上傳' : '儲存'}</button>
    </div>`);
}
async function saveContract(id){
  const title = $('#c_title').value.trim();
  const meta = { title, relate: $('#c_relate').value, signDate: $('#c_signDate').value, endDate: $('#c_endDate').value, note: $('#c_note').value };
  if(id){ if(!title){ alert('請輸入合約名稱'); return; } Object.assign(data.contracts.find(c => c.id === id), meta); save(); closeModal(); render(); return; }
  const file = $('#c_file').files[0];
  if(!file){ alert('請選擇檔案'); return; }
  if(!/\.(pdf|docx?)$/i.test(file.name)){ alert('合約書只能上傳 Word 或 PDF 檔'); return; }
  if(!title) meta.title = file.name.replace(/\.[^.]+$/, '');
  const btn = $('[data-act=saveContract]'); btn.disabled = true; btn.textContent = '上傳中…';
  try{
    const info = await storeFile(file, false);
    data.contracts.push({ id:'c'+Date.now(), ...meta, ...info }); save(); closeModal(); render();
  }catch(e){ alert(e.message || '上傳失敗（瀏覽器不支援在本機存放檔案）'); btn.disabled = false; btn.textContent = '上傳'; }
}
// ---------- 雜項 ----------
async function uploadMisc(files){
  const list = [...files]; if(!list.length) return;
  const compress = data.settings.miscCompress !== false, errors = [];
  for(const f of list){
    try{ const info = await storeFile(f, compress); data.misc.push({ id:'m'+Date.now()+Math.random().toString(36).slice(2,5), title:'', note:'', ...info }); }
    catch(e){ errors.push(e.message || f.name); }
  }
  save(); render();
  if(errors.length) alert('以下檔案沒有上傳：\n' + errors.join('\n'));
}
function openMiscForm(m){
  openModal(`
    <h3>編輯雜項檔案</h3>
    <div class="small muted" style="margin:6px 0">${fileIcon(m.fileName, m.fileType)} ${esc(m.fileName)}（${fileSize(m.fileSize)}，${esc(m.uploadedAt)} 上傳）</div>
    ${m.thumb ? `<img src="${m.thumb}" style="max-width:240px;border-radius:8px;display:block;margin-bottom:10px">` : ''}
    <div class="form">
      <label class="full">顯示名稱<input id="x_title" value="${esc(m.title)}" placeholder="${esc(m.fileName)}"></label>
      <label class="full">備註<textarea id="x_note">${esc(m.note)}</textarea></label>
    </div>
    <div class="form-actions">
      <button class="btn danger" style="margin-right:auto" data-act="deleteStored" data-list="misc" data-id="${m.id}">刪除</button>
      <button class="btn" data-act="openFile" data-list="misc" data-id="${m.id}">開啟</button>
      <button class="btn" data-act="closeModal">取消</button>
      <button class="btn primary" data-act="saveMisc" data-id="${m.id}">儲存</button>
    </div>`);
}
async function deleteStored(list, id){
  const rec = data[list].find(x => x.id === id);
  if(!confirm(`確定刪除「${rec.title || rec.fileName}」？檔案會一起刪除。`)) return;
  try{ await Files.del(rec.fileId); }catch(e){}
  data[list] = data[list].filter(x => x.id !== id); save(); closeModal(); render();
}
