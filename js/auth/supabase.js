/* =========================================================
   登入實作：supabase（第 6 階段 6b）
   ---------------------------------------------------------
   ・用 Supabase 的帳號密碼登入（帳號在 Supabase 後台建立，不開放自己註冊）
   ・登入後還要在「使用者名單」（rental_management.members）裡、而且是啟用中，才能使用
   ・登入狀態存在這台裝置的瀏覽器，下次打開不用重新登入
   ・sbClient()：連線物件，之後存資料（storage/supabase.js）也用同一個，才會帶著登入的身分
   需要：index.html 先載入 js/vendor/supabase.js（官方程式庫），config.js 的 CONFIG.supabase
   ========================================================= */
let _sbClient = null;
// 這個分頁的識別：每次連線都帶著（X-Client-Info 的 suite=…），資料庫的變動記錄靠它分辨「是不是別的裝置／分頁寫的」
const SB_CLIENT_ID = ((typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36)).replace(/[^A-Za-z0-9_-]/g, '');
function sbClient(){
  if(_sbClient) return _sbClient;
  const c = CONFIG.supabase || {};
  if(typeof supabase === 'undefined' || !supabase.createClient) throw new Error('找不到 Supabase 程式庫（js/vendor/supabase.js 沒有載入）');
  if(!c.url || !c.key) throw new Error('config.js 還沒設定 Supabase 的網址和金鑰');
  _sbClient = supabase.createClient(c.url, c.key, {
    db: { schema: c.schema },
    auth: { persistSession: true, autoRefreshToken: true, storageKey: 'suite-auth' },
    global: { clientInfo: { suite: SB_CLIENT_ID } }
  });
  return _sbClient;
}

// Supabase 回傳的錯誤 → 看得懂的中文
function sbErrorText(e){
  const m = String((e && (e.message || e.error_description || e.msg)) || e || ''), code = e && e.code;
  if(/Invalid login credentials/i.test(m)) return '帳號或密碼錯誤';
  if(/Email not confirmed/i.test(m)) return '這個信箱還沒完成驗證（請到信箱點驗證信，或在 Supabase 後台確認這個使用者）';
  if(/Failed to fetch|NetworkError|Load failed|network/i.test(m)) return '連不到資料庫，請檢查網路後再試一次';
  if(code === 'PGRST106' || /schema must be one of|Invalid schema/i.test(m))
    return `資料庫還沒開放 ${CONFIG.supabase.schema}（請到 Supabase 後台 Data API 設定的 Exposed schemas 加上它）`;
  if(code === 'PGRST205' || code === '42P01' || /Could not find the table|does not exist/i.test(m))
    return '資料庫裡還沒有資料表（請到 Supabase 的 SQL Editor 執行 supabase/schema.sql）';
  if(code === '42501' || /permission denied/i.test(m)) return '資料庫的權限設定不完整（請重新執行 supabase/schema.sql）';
  if(/rate limit|too many/i.test(m)) return '嘗試次數太多，請稍等幾分鐘再試';
  return m || '登入失敗';
}

AUTH_PROVIDERS.supabase = {
  requiresLogin: true,
  user: null,
  async init(){
    const sb = sbClient();
    const { data: { session } } = await sb.auth.getSession();
    this.user = null;
    if(session){
      try{ this.user = await this.memberOf(session.user); }
      catch(e){ this.user = null; }          // 名單有問題：回到登入畫面，登入時會顯示原因
    }
    // 在別的分頁登出、或登入過期：回到登入畫面
    sb.auth.onAuthStateChange(ev => {
      if(ev === 'SIGNED_OUT' && this.user){ this.user = null; this.onSignedOut(); }
    });
  },
  currentUser(){ return this.user; },
  onSignedOut(){ location.reload(); },      // 別處登出：重新整理回到登入畫面
  // 確認這個帳號在使用者名單裡（不在就登出）
  async memberOf(u){
    const sb = sbClient();
    const { data: rows, error } = await sb.from('members').select('id, display_name, email, active, deleted_at').eq('user_id', u.id);
    if(error) throw new Error(sbErrorText(error));
    const m = (rows || []).find(r => r.active && !r.deleted_at);
    if(!m){ await sb.auth.signOut(); throw new Error('這個帳號沒有使用權限（不在使用者名單，或已經停用）'); }
    return { id: u.id, memberId: m.id, name: m.display_name || u.email, email: u.email || m.email, role: 'owner' };
  },
  async login(email, password){
    const sb = sbClient();
    let res;
    try{ res = await sb.auth.signInWithPassword({ email, password }); }
    catch(e){ throw new Error(sbErrorText(e)); }
    if(res.error) throw new Error(sbErrorText(res.error));
    try{ this.user = await this.memberOf(res.data.user); }
    catch(e){ await sb.auth.signOut().catch(() => {}); throw e; }   // 名單查不到或資料庫沒設定好：不留下登入狀態
    return this.user;
  },
  async logout(){
    const u = this.user; this.user = null;
    if(u) await sbClient().auth.signOut().catch(() => {});
  }
};
