/* =========================================================
   Service worker（第 6 階段 6d PWA）：讓手機可以「加到主畫面」，像 App 一樣打開
   ---------------------------------------------------------
   只管這個網站自己的檔案（網頁、程式、樣式、圖示）；Supabase 的資料、登入、上傳的檔案一律不碰
   一律先上網拿最新的（每次都跟伺服器確認有沒有更新），拿到了順便存一份：
     ・不會卡在舊版程式（改了程式、推上 GitHub 後，重新打開就是新版）
     ・沒網路時用存著的那份打開畫面（資料要連得到 Supabase 才讀得到，燈號會是紅的）
   改了這個檔的快取方式才需要改 CACHE 的名字（舊的會在啟用時清掉）
   ========================================================= */
const CACHE = 'suite-shell-v1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())
));

self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if(req.method !== 'GET' || url.origin !== self.location.origin) return;    // 別的網站（Supabase）、寫入：不管，照瀏覽器原本的方式
  e.respondWith((async () => {
    try{
      const res = await fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' });   // no-cache：每次跟伺服器確認（沒改就很快）
      if(res.ok){ const copy = res.clone(); caches.open(CACHE).then(c => c.put(req.url, copy)).catch(() => {}); }
      return res;
    }catch(err){                                                               // 沒網路：用存著的
      const hit = await caches.match(req.url, { ignoreSearch: true });
      if(hit) return hit;
      if(req.mode === 'navigate'){
        const page = await caches.match(new URL('./index.html', self.registration.scope).href) || await caches.match(self.registration.scope);
        if(page) return page;
      }
      throw err;
    }
  })());
});
