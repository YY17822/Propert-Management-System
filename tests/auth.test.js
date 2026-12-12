// 登入流程測試：自動建立暫存複本，換成「需要登入」的假登入方式（帳號 a@b.c／密碼 1234），不動專案本身
//   node tests/auth.test.js
const fs=require('fs'), os=require('os');
const ROOT=require('path').resolve(__dirname,'..'), TMP=fs.mkdtempSync(require('path').join(os.tmpdir(),'suite-auth-'));
['index.html','css','js'].forEach(f=>fs.cpSync(require('path').join(ROOT,f), require('path').join(TMP,f), {recursive:true}));
fs.writeFileSync(TMP+'/js/auth/demo.js', `// 測試用的假登入方式：需要登入，帳號 a@b.c／密碼 1234
AUTH_PROVIDERS.demo = {
  requiresLogin: true, user: null,
  async init(){ const s = sessionStorage.getItem('demoUser'); this.user = s ? JSON.parse(s) : null; },
  currentUser(){ return this.user; },
  async login(email, pw){ if(email !== 'a@b.c' || pw !== '1234') throw new Error('帳號或密碼錯誤'); this.user = { id:'u1', name:'楊先生', email, role:'owner' }; sessionStorage.setItem('demoUser', JSON.stringify(this.user)); return this.user; },
  async logout(){ this.user = null; sessionStorage.removeItem('demoUser'); }
};
`);
fs.writeFileSync(TMP+'/js/config.js', fs.readFileSync(TMP+'/js/config.js','utf8').replace(/\n  auth: [^\n]*/, "\n  auth: 'demo',"));
fs.writeFileSync(TMP+'/index.html', fs.readFileSync(TMP+'/index.html','utf8').replace('<script src="js/auth/local.js"></script>','<script src="js/auth/local.js"></script>\n<script src="js/auth/demo.js"></script>'));
process.argv[2]=TMP+'/index.html';
const {JSDOM,VirtualConsole}=require('jsdom'); const serve=require('./serve'), path=require('path');
(async()=>{
  const S=await serve(path.dirname(process.argv[2])); const errs=[]; const vc=new VirtualConsole(); vc.on('jsdomError',e=>errs.push(String(e.message||e)));
  const dom=await JSDOM.fromURL(S.url('index.html'),{runScripts:'dangerously',resources:'usable',virtualConsole:vc,beforeParse(w){w.confirm=()=>true;w.alert=m=>errs.push('ALERT '+m);w.indexedDB={open(){return {}}};w.HTMLElement.prototype.getBoundingClientRect=()=>({top:0});}});
  await new Promise(r=>dom.window.addEventListener('load',r)); const w=dom.window; await w.appReady;
  const q=s=>w.document.querySelector(s), click=s=>q(s).dispatchEvent(new w.MouseEvent('click',{bubbles:true})), txt=s=>q(s).textContent.replace(/\s+/g,' ').trim();
  const tick=()=>new Promise(r=>setTimeout(r,50));
  console.log('1. 開啟 → 登入畫面:', !!q('#login_email'), '| 分頁列空白:', q('#tabs').innerHTML==='', '| 點店名沒反應:', (click('#brandLink'), !!q('#login_email')), '| data =', w.eval('data'));
  q('#login_email').value='a@b.c'; q('#login_pw').value='0000'; click('[data-act="doLogin"]'); await tick();
  console.log('2. 密碼錯誤:', txt('.login-box .warn'), '| Email 保留:', q('#login_email').value);
  q('#login_pw').value='1234'; q('#login_pw').dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',bubbles:true})); await tick(); await w.eval('flushSave()');
  console.log('3. 按 Enter 登入 → 右上角:', txt('#userChip'), '| 分頁:', txt('#tabs').slice(0,40));
  w.eval('loadSample()'); await w.eval('flushSave()'); console.log('   載入範例後 Room 頁:', txt('#view').slice(0,30));
  click('[data-act="logout"]'); await tick();
  console.log('4. 登出 → 登入畫面:', !!q('#login_email'), '| data =', w.eval('data'), '| 右上角:', JSON.stringify(txt('#userChip')));
  q('#login_email').value='a@b.c'; q('#login_pw').value='1234'; click('[data-act="doLogin"]'); await tick();
  console.log('5. 再登入 → 資料還在:', w.eval('data.tenants.length'), '位房客 | 帳款頁正常:', (w.eval("currentPage='account';render()"), txt('#view').includes('帳款')));
  console.log('JS 錯誤:', errs.filter(e=>!e.startsWith('ALERT')).length, errs.slice(0,2));
  S.close();
})();
