/* 第 6 階段 6d：PWA（手機加到主畫面）
   檢查 manifest、圖示、index.html 的連結，以及 sw.js 的行為（用假的 fetch／caches 跑）：
     自己網站的檔案：先上網拿最新的（不用瀏覽器的舊快取）、拿到存一份；沒網路時用存著的；網址帶 ?auth=… 也找得到
     Supabase（別的網站）、寫入（POST…）：不管
     啟用時清掉舊版的快取
   執行：node tests/pwa.test.js */
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
const ok = (c, m) => { if(c) pass++; else { fail++; console.log('✗', m); } };
const pngSize = f => { const b = fs.readFileSync(f); return b.slice(1, 4).toString() === 'PNG' ? [b.readUInt32BE(16), b.readUInt32BE(20)] : null; };

// ---------- manifest、圖示 ----------
const man = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8'));
ok(man.name === '園後街套房管理' && man.short_name === '套房管理', 'manifest：名稱');
ok(man.start_url === './' && man.scope === './' && man.display === 'standalone', 'manifest：從這個資料夾開始（GitHub Pages 的子路徑也對）、像 App 一樣全螢幕');
ok(man.theme_color === '#e8dcc9' && man.background_color === '#f4eee4', 'manifest：顏色跟畫面一樣（暖沙色）');
for(const ic of man.icons){
  const f = path.join(ROOT, ic.src), [w, h] = (fs.existsSync(f) && pngSize(f)) || [];
  ok(`${w}x${h}` === ic.sizes, `圖示 ${ic.src}：${ic.sizes}（實際 ${w}x${h}）`);
}
ok(man.icons.some(i => i.sizes === '192x192') && man.icons.some(i => i.sizes === '512x512' && i.purpose === 'maskable'), 'manifest：有 192、512 和 Android 可裁切（maskable）的圖示');
ok(String(pngSize(path.join(ROOT, 'icons/apple-touch-icon.png'))) === '180,180' && String(pngSize(path.join(ROOT, 'icons/favicon-32.png'))) === '32,32', 'iPhone 圖示 180、瀏覽器分頁圖示 32');

// ---------- index.html ----------
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const hrefs = [...html.matchAll(/<link[^>]+href="([^"]+)"/g)].map(m => m[1]);
ok(['manifest.webmanifest', 'icons/apple-touch-icon.png', 'icons/favicon-32.png'].every(h => hrefs.includes(h)), 'index.html：連到 manifest、iPhone 圖示、分頁圖示');
ok(hrefs.every(h => fs.existsSync(path.join(ROOT, h))), 'index.html 連到的檔案都在');
ok(/<meta name="theme-color" content="#e8dcc9">/.test(html) && /apple-mobile-web-app-capable/.test(html), 'index.html：主題色、iPhone 加到主畫面');
ok(/<title>園後街套房管理<\/title>/.test(html), '標題拿掉 Demo2');
const app = fs.readFileSync(path.join(ROOT, 'js/ui/app.js'), 'utf8');
ok(/serviceWorker\.register\('sw\.js'\)/.test(app) && /location\.protocol === 'https:'/.test(app), 'app.js：只在 https（正式網址）註冊 sw.js');

// ---------- sw.js ----------
const ORIGIN = 'https://yy17822.github.io', SCOPE = ORIGIN + '/repo/';
function makeSW(){
  const store = new Map(), names = new Set(['suite-shell-v0', 'other-old']), handlers = {}, fetched = [];
  const net = { online: true };
  const res = (body, status = 200) => ({ ok: status < 400, status, body, clone(){ return res(body, status); } });
  const cache = { put: async (k, v) => { store.set(String(k), v); }, };
  const ctx = {
    URL, console, Promise,
    self: { location: { origin: ORIGIN }, registration: { scope: SCOPE }, skipWaiting(){}, clients: { claim: async () => {} },
            addEventListener: (t, f) => { handlers[t] = f; } },
    fetch: async (u, opts) => { fetched.push([u, opts]); if(!net.online) throw new TypeError('Failed to fetch'); return res('NEW:' + u); },
    caches: {
      open: async n => { names.add(n); return cache; },
      keys: async () => [...names], delete: async n => names.delete(n),
      match: async (u, o) => { const k = String(u); if(store.has(k)) return store.get(k);
        if(o && o.ignoreSearch){ const base = k.split('?')[0]; for(const [kk, v] of store) if(kk.split('?')[0] === base) return v; } return undefined; }
    }
  };
  ctx.self.caches = ctx.caches;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8').replace(/\bself\.addEventListener/g, 'self.addEventListener'), ctx);
  // 跑一次 fetch 事件：回傳 { handled, response }
  const fire = async (url, { method = 'GET', mode = 'cors' } = {}) => {
    let p = null; handlers.fetch({ request: { url, method, mode }, respondWith: x => { p = x; } });
    if(!p) return { handled: false };
    try{ return { handled: true, response: await p }; }catch(e){ return { handled: true, error: e }; }
  };
  return { ctx, store, names, handlers, fetched, net, fire };
}
(async () => {
  const S = makeSW();
  ok(S.handlers.install && S.handlers.activate && S.handlers.fetch, 'sw.js：有 install、activate、fetch');
  let waited; S.handlers.activate({ waitUntil: p => { waited = p; } }); await waited;
  ok(!S.names.has('suite-shell-v0') && !S.names.has('other-old'), '啟用時清掉舊版的快取');

  let r = await S.fire(SCOPE + 'js/ui/app.js');
  ok(r.handled && r.response.body === 'NEW:' + SCOPE + 'js/ui/app.js', '有網路：拿網路上最新的');
  ok(S.fetched[0][1] && S.fetched[0][1].cache === 'no-cache', '每次跟伺服器確認有沒有更新（no-cache，不會卡在舊版）');
  await new Promise(x => setTimeout(x, 5));
  ok(S.store.has(SCOPE + 'js/ui/app.js'), '拿到的存一份（沒網路時用）');
  await S.fire(SCOPE + 'index.html', { mode: 'navigate' }); await new Promise(x => setTimeout(x, 5));

  S.net.online = false;
  r = await S.fire(SCOPE + 'js/ui/app.js');
  ok(r.response && r.response.body === 'NEW:' + SCOPE + 'js/ui/app.js', '沒網路：用存著的');
  r = await S.fire(SCOPE + 'index.html?auth=supabase', { mode: 'navigate' });
  ok(r.response && r.response.body === 'NEW:' + SCOPE + 'index.html', '沒網路、網址帶 ?auth=…：還是打得開');
  r = await S.fire(SCOPE, { mode: 'navigate' });
  ok(r.response && r.response.body === 'NEW:' + SCOPE + 'index.html', '沒網路、打開資料夾網址（/repo/）：用存著的 index.html');
  r = await S.fire(SCOPE + 'never.js');
  ok(r.error, '沒網路又沒存過：照常失敗（不會拿錯的檔案）');
  S.net.online = true;

  const n = S.fetched.length;
  r = await S.fire('https://abc.supabase.co/rest/v1/tenants?select=*');
  ok(!r.handled && S.fetched.length === n, 'Supabase（別的網站）：不管，也不存');
  r = await S.fire(SCOPE + 'index.html', { method: 'POST' });
  ok(!r.handled, '寫入（POST）：不管');
  ok(![...S.store.keys()].some(k => /supabase/.test(k)), '快取裡沒有資料庫的資料');

  console.log(`pwa.test：${pass} 項通過${fail ? `，${fail} 項失敗` : ''}`);
  if(fail) process.exitCode = 1;
})();
