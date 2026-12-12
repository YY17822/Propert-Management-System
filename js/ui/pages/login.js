/* =========================================================
   登入畫面＋右上角的使用者
     目前 config.js 的 auth 是 'local'（不需要登入），不會出現登入畫面
   ========================================================= */
function renderLogin(msg){
  $('#tabs').innerHTML = '';
  $('#userChip').innerHTML = '';
  $('#view').innerHTML = `
    <div class="login-box">
      <h2>登入</h2>
      <div class="form">
        <label class="full">Email<input type="email" id="login_email" autocomplete="username"></label>
        <label class="full">密碼<input type="password" id="login_pw" autocomplete="current-password"></label>
      </div>
      ${msg ? `<div class="warn small" style="margin-top:8px">${esc(msg)}</div>` : ''}
      <div class="form-actions"><button class="btn primary" data-act="doLogin">登入</button></div>
    </div>`;
}
async function doLogin(){
  const email = $('#login_email').value.trim(), pw = $('#login_pw').value;
  if(!email || !pw){ renderLogin('請輸入 Email 和密碼'); return; }
  const btn = $('[data-act="doLogin"]'); if(btn){ btn.disabled = true; btn.textContent = '登入中…'; }   // 連線要一點時間：先讓使用者知道有在動、不要重複按
  try{ await Auth.login(email, pw); }
  catch(e){ renderLogin(e.message || '登入失敗'); $('#login_email').value = email; return; }
  await startApp();
}
async function doLogout(){
  if(!confirm('確定要登出嗎？')) return;
  await flushSave();               // 先把還在排隊的存檔寫完
  await Auth.logout();
  data = null; closeModal();
  renderStatus();
  renderLogin();
}
// 右上角：目前使用者（需要登入的方式才顯示「登出」）
function renderUserChip(){
  const u = Auth.currentUser();
  $('#userChip').innerHTML = u ? `<span title="${esc(u.email || '')}">👤 ${esc(u.name || u.email)}</span>`
    + (Auth.requiresLogin() ? ` <a class="user-logout" data-act="logout" title="登出後可以用別的帳號登入">登出／切換帳號</a>` : '') : '';
}
