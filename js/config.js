/* =========================================================
   設定：資料存在哪裡
     'local'    瀏覽器（localStorage＋IndexedDB），目前使用
     'supabase' Supabase 資料庫（第 6 階段 6c）
   設定：登入方式
     'local'    不需要登入（固定一位本機使用者）
     'supabase' 用 Supabase 帳號登入（第 6 階段 6b）
   試用開關（6b～6c 過渡用，6d 上線時拿掉、直接改成 'supabase'）：
     網址後面加 ?auth=supabase → 這台瀏覽器改用 Supabase：登入＋資料存在資料庫（記住，之後不用再加）
     網址後面加 ?auth=local    → 改回不需要登入、資料存在這台瀏覽器（本機的資料還在，不受影響）
   ========================================================= */
const CONFIG_TRY = (() => {
  try{
    const p = new URLSearchParams(location.search).get('auth');
    if(p === 'supabase') localStorage.setItem('cfg:auth', p);
    else if(p === 'local') localStorage.removeItem('cfg:auth');
    return localStorage.getItem('cfg:auth');
  }catch(e){ return null; }
})();
const CONFIG = {
  storage: CONFIG_TRY === 'supabase' ? 'supabase' : 'local',
  auth: CONFIG_TRY === 'supabase' ? 'supabase' : 'local',
  // Supabase 連線（publishable key 本來就會放在網頁裡，可以公開；資料安全靠資料庫的權限規則）
  //   不要把 service_role／secret key 放進程式
  supabase: {
    url:    'https://ojjplngsnovqeyuvagzi.supabase.co',
    key:    'sb_publishable_aghJ5ZyZnxphMiVri6zZcQ_Fm92pmMq',
    schema: 'rental_management',
    bucket: 'rental-management'
  }
};
