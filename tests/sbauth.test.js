// 第 6 階段 6b：Supabase 登入（js/auth/supabase.js）
//   用假的 Supabase 程式庫（不連網路）測：登入、密碼錯、不在名單、資料庫沒設定好、連不到、記住登入、登出、試用開關
//   node tests/sbauth.test.js
const fs = require('fs'), os = require('os'), path = require('path');
const ROOT = path.resolve(__dirname, '..'), TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'suite-sbauth-'));
['index.html', 'css', 'js'].forEach(f => fs.cpSync(path.join(ROOT, f), path.join(TMP, f), { recursive: true }));
fs.writeFileSync(TMP + '/js/vendor/supabase.js', `// 假的 Supabase：帳號 a@b.c／1234（在名單）、x@b.c／1234（不在名單）、off@b.c／1234（名單停用）
window.__sb = { mode: 'ok', calls: [], listeners: [] };
window.supabase = { createClient(url, key, opts){
  __sb.calls.push(['createClient', url, key, opts.db.schema]);
  const USERS = { 'a@b.c': 'u1', 'x@b.c': 'u2', 'off@b.c': 'u3' };
  const MEMBERS = [{ id:'m1', user_id:'u1', display_name:'楊先生', email:'a@b.c', active:true, deleted_at:null },
                   { id:'m3', user_id:'u3', display_name:'停用', email:'off@b.c', active:false, deleted_at:null }];
  const sess = () => { const s = localStorage.getItem('mock-session'); return s ? JSON.parse(s) : null; };
  const emit = ev => __sb.listeners.forEach(f => f(ev, sess()));
  return {
    auth: {
      async getSession(){ return { data: { session: sess() } }; },
      onAuthStateChange(f){ __sb.listeners.push(f); return { data: { subscription: { unsubscribe(){} } } }; },
      async signInWithPassword({ email, password }){
        __sb.calls.push(['signIn', email]);
        if(__sb.mode === 'net') throw new TypeError('Failed to fetch');
        if(!USERS[email] || password !== '1234') return { data: {}, error: { message: 'Invalid login credentials' } };
        const s = { user: { id: USERS[email], email } }; localStorage.setItem('mock-session', JSON.stringify(s)); emit('SIGNED_IN');
        return { data: s, error: null };
      },
      async signOut(){ __sb.calls.push(['signOut']); localStorage.removeItem('mock-session'); emit('SIGNED_OUT'); return { error: null }; }
    },
    from(t){ return { select(){ return { async eq(col, v){
      __sb.calls.push(['select', t, col, v]);
      if(__sb.mode === 'noschema') return { data: null, error: { code: 'PGRST106', message: 'The schema must be one of the following: public' } };
      if(__sb.mode === 'notable') return { data: null, error: { code: 'PGRST205', message: "Could not find the table 'rental_management.members'" } };
      return { data: MEMBERS.filter(m => m[col] === v), error: null };
    } }; } }; }
  };
} };
`);
const { JSDOM, VirtualConsole } = require('jsdom'); const serve = require('./serve');
let pass = 0, fail = 0;
const ok = (c, m) => { if(c) pass++; else { fail++; console.log('✗', m); } };
(async () => {
  const S = await serve(TMP), errs = [];
  const open = async (q, store) => {
    const vc = new VirtualConsole(); vc.on('jsdomError', e => errs.push(String(e.message || e)));
    const dom = await JSDOM.fromURL(S.url('index.html' + (q || '')), { runScripts: 'dangerously', resources: 'usable', virtualConsole: vc,
      beforeParse(w){ w.confirm = () => true; w.alert = m => errs.push('ALERT ' + m); w.indexedDB = { open(){ return {}; } };
        w.HTMLElement.prototype.getBoundingClientRect = () => ({ top: 0 });
        if(store) Object.entries(store).forEach(([k, v]) => w.localStorage.setItem(k, v));
        } });
    await new Promise(r => dom.window.addEventListener('load', r));
    dom.window.eval("if(AUTH_PROVIDERS.supabase) AUTH_PROVIDERS.supabase.onSignedOut = () => { window.__reloaded = true; }");
    await dom.window.appReady; return dom.window;
  };
  const tick = () => new Promise(r => setTimeout(r, 50));
  const helpers = w => { const q = s => w.document.querySelector(s);
    return { q, txt: s => q(s) ? q(s).textContent.replace(/\s+/g, ' ').trim() : '',
      login: async (e, p) => { q('#login_email').value = e; q('#login_pw').value = p; q('[data-act="doLogin"]').dispatchEvent(new w.MouseEvent('click', { bubbles: true })); await tick(); } }; };

  // 【1】沒開試用開關：還是本機、不用登入
  let w = await open('');
  ok(w.eval('CONFIG.auth') === 'local' && !w.document.querySelector('#login_email'), '【1】預設不用登入');
  ok(w.eval('CONFIG.supabase.schema') === 'rental_management' && w.eval('CONFIG.supabase.bucket') === 'rental-management', '【1】連線設定');

  // 【2】?auth=supabase：出現登入畫面、記住開關
  w = await open('?auth=supabase'); let h = helpers(w);
  ok(w.eval('CONFIG.auth') === 'supabase', '【2】試用開關生效');
  ok(w.localStorage.getItem('cfg:auth') === 'supabase', '【2】開關記在這台瀏覽器');
  ok(!!h.q('#login_email') && w.eval('data') == null, '【2】沒登入 → 登入畫面、不讀資料');
  ok(w.__sb.calls.some(c => c[0] === 'createClient' && c[3] === 'rental_management' && /supabase\.co$/.test(c[1])), '【2】用 rental_management 連線');

  // 【3】各種錯誤
  await h.login('a@b.c', '0000');
  ok(h.txt('.login-box .warn') === '帳號或密碼錯誤', '【3】密碼錯：' + h.txt('.login-box .warn'));
  ok(h.q('#login_email').value === 'a@b.c', '【3】Email 保留');
  await h.login('x@b.c', '1234');
  ok(/沒有使用權限/.test(h.txt('.login-box .warn')), '【3】不在名單：' + h.txt('.login-box .warn'));
  ok(w.__sb.calls.slice(-1)[0][0] === 'signOut' && !w.localStorage.getItem('mock-session'), '【3】不在名單 → 立刻登出');
  await h.login('off@b.c', '1234');
  ok(/沒有使用權限/.test(h.txt('.login-box .warn')), '【3】名單停用也不行');
  w.__sb.mode = 'noschema'; await h.login('a@b.c', '1234');
  ok(/Exposed schemas/.test(h.txt('.login-box .warn')), '【3】schema 沒開放：' + h.txt('.login-box .warn'));
  w.__sb.mode = 'notable'; await h.login('a@b.c', '1234');
  ok(/schema\.sql/.test(h.txt('.login-box .warn')), '【3】沒建表：' + h.txt('.login-box .warn'));
  w.__sb.mode = 'net'; await h.login('a@b.c', '1234');
  ok(/連不到資料庫/.test(h.txt('.login-box .warn')), '【3】連不到：' + h.txt('.login-box .warn'));
  ok(!w.localStorage.getItem('mock-session'), '【3】失敗都沒有留下登入狀態');

  // 【4】登入成功
  w.__sb.mode = 'ok'; await h.login('a@b.c', '1234'); await w.eval('flushSave()');
  ok(/楊先生/.test(h.txt('#userChip')) && /登出／切換帳號/.test(h.txt('#userChip')), '【4】右上角：' + h.txt('#userChip'));
  ok(w.eval('Auth.currentUser().id') === 'u1' && w.eval('Auth.currentUser().memberId') === 'm1', '【4】使用者編號＝Supabase 帳號（異動紀錄用）');
  ok(w.eval('!!data') && !h.q('#login_email'), '【4】進入程式');
  ok(!w.__reloaded, '【4】登入不會重新整理');
  const store = { ...Object.fromEntries(Object.keys(w.localStorage).map(k => [k, w.localStorage.getItem(k)])) };

  // 【5】重新開啟：記得登入，不用再登入（沒有 ?auth 也記得開關）
  w = await open('', store); h = helpers(w);
  ok(w.eval('CONFIG.auth') === 'supabase' && !h.q('#login_email') && /楊先生/.test(h.txt('#userChip')), '【5】記得登入');

  // 【6】登出
  h.q('[data-act="logout"]').dispatchEvent(new w.MouseEvent('click', { bubbles: true })); await tick();
  ok(!!h.q('#login_email') && w.eval('data') == null, '【6】登出 → 登入畫面');
  ok(!w.localStorage.getItem('mock-session') && !w.__reloaded, '【6】登入狀態清掉、不會多重新整理一次');

  // 【7】在別的分頁登出：這頁回到登入畫面（重新整理）
  await h.login('a@b.c', '1234'); w.__reloaded = false;
  w.__sb.listeners.forEach(f => f('SIGNED_OUT', null));
  ok(w.__reloaded === true, '【7】別處登出 → 重新整理');

  // 【8】?auth=local：改回不用登入
  w = await open('?auth=local', store);
  ok(w.eval('CONFIG.auth') === 'local' && !w.localStorage.getItem('cfg:auth') && !w.document.querySelector('#login_email'), '【8】改回本機');

  // 【9】上線的網址（GitHub Pages）：一律用 Supabase，不能用 ?auth=local 切回本機
  const vm = require('vm'), cfg = fs.readFileSync(path.join(ROOT, 'js/config.js'), 'utf8');
  const cfgOf = (href, stored) => { const u = new URL(href), ls = new Map(stored ? [['cfg:auth', stored]] : []);
    const ctx = { location: { protocol: u.protocol, hostname: u.hostname, search: u.search }, URLSearchParams,
      localStorage: { getItem: k => ls.has(k) ? ls.get(k) : null, setItem: (k, v) => ls.set(k, v), removeItem: k => ls.delete(k) } };
    vm.runInNewContext(cfg + '\n;this.out = CONFIG;', ctx); return ctx.out; };
  let c = cfgOf('https://yy17822.github.io/Propert-Management-System-for-Yuanhou-St./');
  ok(c.storage === 'supabase' && c.auth === 'supabase', '【9】GitHub Pages：Supabase');
  c = cfgOf('https://yy17822.github.io/x/?auth=local');
  ok(c.storage === 'supabase' && c.auth === 'supabase', '【9】GitHub Pages 加 ?auth=local 也還是 Supabase');
  c = cfgOf('http://127.0.0.1:8080/index.html'); ok(c.storage === 'local', '【9】自己電腦開：預設本機');
  c = cfgOf('http://localhost:8080/index.html', 'supabase'); ok(c.storage === 'supabase', '【9】自己電腦開、開過開關：Supabase');
  c = cfgOf('file:///Users/yang/x/index.html'); ok(c.storage === 'local', '【9】直接開檔案：預設本機');

  const js = errs.filter(e => !e.startsWith('ALERT'));
  ok(js.length === 0, 'JS 錯誤：' + js.slice(0, 2).join(' / '));
  console.log(`sbauth.test：${pass} 項通過${fail ? `，${fail} 項失敗` : ''}`);
  if(fail) process.exitCode = 1;
  S.close(); process.exit(process.exitCode || 0);   // 頁面上有定時檢查（每 30 秒），不關掉不會結束
})();
