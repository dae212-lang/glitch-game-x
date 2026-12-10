/* GLITCH BROWSER: one file. A real Chromium browser (through Electron) with a glitch / gaming look.
   Run it:   npm i -g electron   then   electron glitch-browser.js      (or:  npx electron glitch-browser.js)
   Features: tabs, search/address bar, back/forward/reload, bookmarks bar, history, side panel with an AI helper
   that can read the page you are on, tracker blocker, glitch theme, keyboard shortcuts.
   The AI uses YOUR key (any OpenAI-style service: NVIDIA, Groq, OpenAI...). Settings are stored on this computer only. */
const { app, BrowserWindow, ipcMain, session, shell } = require('electron');
const fs = require('fs'), path = require('path');

/* ------------------------------------------------------------------ the page the window shows ------------------------------------------------------------------ */
const HTML = String.raw`<!doctype html><html><head><meta charset="utf-8"><title>Glitch Browser</title>
<meta http-equiv="Content-Security-Policy" content="default-src 'self' 'unsafe-inline'; img-src * data:; frame-src *;">
<style>
:root{--bg:#07070d;--bg2:#0e0e18;--bd:#2a1f3d;--tx:#e8e8f4;--dim:#8a86a3;--p:#ff2e6e;--c:#00e5ff;--g:#b6ff3c}
*{box-sizing:border-box}html,body{margin:0;height:100%;background:var(--bg);color:var(--tx);font:13px/1.35 "Segoe UI",system-ui,sans-serif;overflow:hidden}
button,input,select,textarea{font:inherit;color:inherit}
#app{display:grid;grid-template-columns:52px 1fr auto;grid-template-rows:auto auto 1fr;height:100%}
#side{grid-row:1/4;background:var(--bg2);border-right:1px solid var(--bd);display:flex;flex-direction:column;align-items:center;padding:8px 0;gap:6px}
#side .logo{font-weight:900;font-size:18px;letter-spacing:-1px;color:var(--p);text-shadow:2px 0 var(--c),-2px 0 var(--g);animation:gl 3s infinite;margin-bottom:6px;user-select:none}
@keyframes gl{0%,92%,100%{transform:none}93%{transform:translate(2px,-1px) skewX(6deg)}95%{transform:translate(-2px,1px)}97%{transform:translate(1px,0) skewX(-6deg)}}
.sb{width:38px;height:38px;border:1px solid transparent;border-radius:10px;background:none;cursor:pointer;font-size:17px;display:grid;place-items:center}
.sb:hover{background:#1a1428;border-color:var(--bd)}.sb.on{border-color:var(--p);box-shadow:0 0 10px #ff2e6e55 inset}
#tabs{display:flex;gap:4px;padding:6px 8px 0;background:var(--bg);overflow-x:auto;grid-column:2/4}
#tabs::-webkit-scrollbar{height:0}
.tab{display:flex;align-items:center;gap:6px;min-width:120px;max-width:200px;padding:7px 8px;background:var(--bg2);border:1px solid var(--bd);border-bottom:none;border-radius:9px 9px 0 0;cursor:pointer;flex:0 0 auto}
.tab.on{background:#17102a;border-color:var(--p);box-shadow:0 -2px 12px #ff2e6e44}
.tab span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1}.tab img{width:14px;height:14px}.tab b{opacity:.5;cursor:pointer;padding:0 3px}.tab b:hover{opacity:1;color:var(--p)}
.plus{padding:6px 11px;border:1px solid var(--bd);border-radius:8px;background:var(--bg2);cursor:pointer;align-self:center}
#bar{grid-column:2/4;display:flex;gap:6px;align-items:center;padding:6px 8px;background:#17102a;border-bottom:1px solid var(--bd)}
.nb{background:none;border:1px solid transparent;border-radius:8px;width:32px;height:30px;cursor:pointer;font-size:15px}.nb:hover{background:#241a3a;border-color:var(--bd)}
#url{flex:1;background:var(--bg);border:1px solid var(--bd);border-radius:16px;padding:7px 14px;outline:none}#url:focus{border-color:var(--c);box-shadow:0 0 8px #00e5ff55}
#bm{display:flex;gap:6px;overflow:hidden}#bm a{white-space:nowrap;padding:4px 9px;border:1px solid var(--bd);border-radius:12px;color:var(--dim);cursor:pointer;font-size:12px;max-width:130px;overflow:hidden;text-overflow:ellipsis}#bm a:hover{color:var(--c);border-color:var(--c)}
#views{grid-column:2/3;position:relative;background:#000}
webview{position:absolute;inset:0;width:100%;height:100%;display:none}webview.on{display:flex}
#panel{grid-column:3/4;width:0;overflow:hidden;background:var(--bg2);border-left:1px solid var(--bd);display:flex;flex-direction:column;transition:width .15s}
#panel.open{width:340px}#panel .in{width:340px;display:flex;flex-direction:column;height:100%}
#ph{padding:10px;border-bottom:1px solid var(--bd);font-weight:700;color:var(--c);letter-spacing:1px}
#pb{flex:1;overflow:auto;padding:10px;display:flex;flex-direction:column;gap:8px}
.m{padding:8px 10px;border-radius:10px;border:1px solid var(--bd);white-space:pre-wrap;word-break:break-word}.m.u{background:#1c1330;align-self:flex-end;border-color:var(--p)}.m.a{background:#0b1a22;border-color:#134}
#pf{display:flex;gap:6px;padding:8px;border-top:1px solid var(--bd)}#pf textarea{flex:1;resize:none;height:44px;background:var(--bg);border:1px solid var(--bd);border-radius:8px;padding:6px;outline:none}
.btn{background:#241a3a;border:1px solid var(--p);border-radius:8px;padding:6px 10px;cursor:pointer}.btn:hover{background:var(--p);color:#000}
.row{display:flex;gap:6px;flex-wrap:wrap}.li{padding:7px 9px;border:1px solid var(--bd);border-radius:8px;cursor:pointer;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.li:hover{border-color:var(--c)}
label{display:block;color:var(--dim);margin:8px 0 3px}.f{width:100%;background:var(--bg);border:1px solid var(--bd);border-radius:8px;padding:7px}
#scan{position:fixed;inset:0;pointer-events:none;background:repeating-linear-gradient(0deg,rgba(0,0,0,0) 0 2px,rgba(0,0,0,.12) 2px 3px);mix-blend-mode:multiply;z-index:9}
</style></head><body><div id="scan"></div>
<div id="app">
 <div id="side"><div class="logo">GX</div>
  <button class="sb" id="sAi" title="AI helper (Ctrl+J)">🤖</button><button class="sb" id="sBm" title="Bookmarks">⭐</button><button class="sb" id="sHi" title="History (Ctrl+H)">🕘</button>
  <button class="sb" id="sGm" title="Glitch Game X">🎮</button><div style="flex:1"></div><button class="sb" id="sSe" title="Settings">⚙️</button></div>
 <div id="tabs"></div>
 <div id="bar"><button class="nb" id="bk">◀</button><button class="nb" id="fw">▶</button><button class="nb" id="rl">⟳</button>
  <input id="url" placeholder="Search or type a website" spellcheck="false" autocomplete="off"><button class="nb" id="star" title="Bookmark this page (Ctrl+D)">☆</button><div id="bm"></div></div>
 <div id="views"></div>
 <div id="panel"><div class="in"><div id="ph"></div><div id="pb"></div><div id="pf" style="display:none"><textarea id="pi" placeholder="Ask about this page, or anything..."></textarea><button class="btn" id="ps">Send</button></div></div></div>
</div>
<script>
const $=s=>document.querySelector(s),LS={get:(k,d)=>{try{return JSON.parse(localStorage.getItem(k))??d}catch(e){return d}},set:(k,v)=>localStorage.setItem(k,JSON.stringify(v))};
const ENG={duckduckgo:'https://duckduckgo.com/?q=',google:'https://www.google.com/search?q=',bing:'https://www.bing.com/search?q=',brave:'https://search.brave.com/search?q='};
const S=()=>Object.assign({engine:'duckduckgo',home:'https://glitchgamex.com',base:'https://integrate.api.nvidia.com/v1',model:'nvidia/nemotron-3-ultra-550b-a55b',key:'',block:true},LS.get('set',{}));
let tabs=[],cur=null,n=0;
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function toUrl(t){t=t.trim();if(!t)return S().home;if(/^[a-z][a-z0-9+.-]*:\/\//i.test(t))return t;if(/^(localhost|[\w-]+(\.[\w-]+)+)(:\d+)?(\/.*)?$/i.test(t)&&!/\s/.test(t))return 'https://'+t;return (ENG[S().engine]||ENG.duckduckgo)+encodeURIComponent(t)}
function newTab(u){const id=++n,w=document.createElement('webview');w.setAttribute('src',toUrl(u||S().home));w.setAttribute('allowpopups','');w.setAttribute('partition','persist:gx');$('#views').appendChild(w);
 const t={id,w,title:'New tab',icon:''};tabs.push(t);
 w.addEventListener('page-title-updated',e=>{t.title=e.title;draw()});w.addEventListener('page-favicon-updated',e=>{t.icon=e.favicons[0]||'';draw()});
 const nav=e=>{if(cur===t){$('#url').value=e.url||w.getURL();star()}};w.addEventListener('did-navigate',e=>{nav(e);hist(t,e.url)});w.addEventListener('did-navigate-in-page',nav);
 w.addEventListener('new-window',e=>{newTab(e.url)});w.addEventListener('did-fail-load',e=>{if(e.errorCode!==-3&&e.isMainFrame){const pg='<body style="background:#07070d;color:#ff2e6e;font:20px monospace;padding:40px">// SIGNAL LOST<br><small style="color:#8a86a3">'+esc(e.errorDescription+' ('+e.validatedURL+')')+'</small>';w.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(pg))}});
 pick(t);return t}
function pick(t){cur=t;tabs.forEach(x=>x.w.classList.toggle('on',x===t));draw();try{$('#url').value=t.w.getURL()||''}catch(e){$('#url').value=''}star()}
function close(t){const i=tabs.indexOf(t);t.w.remove();tabs.splice(i,1);if(!tabs.length)return newTab();if(cur===t)pick(tabs[Math.max(0,i-1)]);else draw()}
function draw(){const el=$('#tabs');el.innerHTML='';tabs.forEach(t=>{const d=document.createElement('div');d.className='tab'+(t===cur?' on':'');d.innerHTML=(t.icon?'<img src="'+esc(t.icon)+'">':'')+'<span>'+esc(t.title)+'</span><b>✕</b>';d.onclick=()=>pick(t);d.querySelector('b').onclick=e=>{e.stopPropagation();close(t)};d.onauxclick=e=>{if(e.button===1)close(t)};el.appendChild(d)});
 const p=document.createElement('div');p.className='plus';p.textContent='+';p.onclick=()=>{newTab();$('#url').focus()};el.appendChild(p)}
function go(t){cur&&cur.w.loadURL(toUrl(t))}
$('#url').addEventListener('keydown',e=>{if(e.key==='Enter'){go(e.target.value);e.target.blur()}});$('#url').addEventListener('focus',e=>e.target.select());
$('#bk').onclick=()=>cur&&cur.w.canGoBack()&&cur.w.goBack();$('#fw').onclick=()=>cur&&cur.w.canGoForward()&&cur.w.goForward();$('#rl').onclick=()=>cur&&cur.w.reload();
/* bookmarks + history */
const bms=()=>LS.get('bm',[]);function star(){const u=cur&&cur.w.getURL?(()=>{try{return cur.w.getURL()}catch(e){return ''}})():'';$('#star').textContent=bms().some(b=>b.u===u)?'★':'☆'}
function bmBar(){const b=$('#bm');b.innerHTML='';bms().slice(0,8).forEach(x=>{const a=document.createElement('a');a.textContent=x.t||x.u;a.title=x.u;a.onclick=()=>go(x.u);b.appendChild(a)})}
$('#star').onclick=()=>{if(!cur)return;const u=cur.w.getURL();let l=bms();if(l.some(b=>b.u===u))l=l.filter(b=>b.u!==u);else l.unshift({u,t:cur.title});LS.set('bm',l);star();bmBar();if(pm==='bm')panel('bm')};
function hist(t,u){if(!/^https?:/.test(u))return;const l=LS.get('hi',[]).filter(x=>x.u!==u);l.unshift({u,t:t.title,d:Date.now()});LS.set('hi',l.slice(0,300))}
/* side panel */
let pm=null;const P=$('#panel');
function panel(m){if(pm===m&&P.classList.contains('open')&&arguments[1]!==true){P.classList.remove('open');pm=null;document.querySelectorAll('.sb').forEach(b=>b.classList.remove('on'));return}
 pm=m;P.classList.add('open');document.querySelectorAll('.sb').forEach(b=>b.classList.remove('on'));({ai:'#sAi',bm:'#sBm',hi:'#sHi',se:'#sSe'}[m]&&$({ai:'#sAi',bm:'#sBm',hi:'#sHi',se:'#sSe'}[m]).classList.add('on'));
 const h=$('#ph'),b=$('#pb');$('#pf').style.display=m==='ai'?'flex':'none';
 if(m==='ai'){h.textContent='// AI HELPER';b.innerHTML='';if(!S().key)say('a','Add your AI key in Settings first (⚙️). Any OpenAI-style service works, for example NVIDIA or Groq. Then ask me anything, or press "Summarize page".');
  const r=document.createElement('div');r.className='row';r.innerHTML='<button class="btn" id="q1">Summarize page</button><button class="btn" id="q2">Explain simply</button><button class="btn" id="q3">Find key facts</button>';b.appendChild(r);
  $('#q1').onclick=()=>ask('Summarize this page in 6 short bullet points.',true);$('#q2').onclick=()=>ask('Explain what this page is about as if I was 12.',true);$('#q3').onclick=()=>ask('List the most important facts, numbers and names on this page.',true)}
 if(m==='bm'){h.textContent='// BOOKMARKS';b.innerHTML='';bms().forEach(x=>{const d=document.createElement('div');d.className='li';d.textContent=(x.t||x.u)+' — '+x.u;d.onclick=()=>go(x.u);b.appendChild(d)});if(!bms().length)b.textContent='Nothing yet. Press the star (Ctrl+D) on a page.'}
 if(m==='hi'){h.textContent='// HISTORY';b.innerHTML='';const c=document.createElement('button');c.className='btn';c.textContent='Clear history';c.onclick=()=>{LS.set('hi',[]);panel('hi',true)};b.appendChild(c);LS.get('hi',[]).slice(0,100).forEach(x=>{const d=document.createElement('div');d.className='li';d.textContent=(x.t||'')+' — '+x.u;d.onclick=()=>go(x.u);b.appendChild(d)})}
 if(m==='se'){h.textContent='// SETTINGS';const s=S();b.innerHTML='<label>Search engine</label><select class="f" id="e">'+Object.keys(ENG).map(k=>'<option'+(k===s.engine?' selected':'')+'>'+k+'</option>').join('')+'</select><label>Home page</label><input class="f" id="hm" value="'+esc(s.home)+'"><label>AI service address (OpenAI style)</label><input class="f" id="ab" value="'+esc(s.base)+'"><label>AI model</label><input class="f" id="am" value="'+esc(s.model)+'"><label>AI key (stays on this computer)</label><input class="f" id="ak" type="password" value="'+esc(s.key)+'" placeholder="nvapi-... or gsk_..."><label><input type="checkbox" id="bl"'+(s.block?' checked':'')+'> Block trackers and ad servers</label><br><button class="btn" id="sv">Save</button>';
  $('#sv').onclick=()=>{LS.set('set',{engine:$('#e').value,home:$('#hm').value.trim()||'https://glitchgamex.com',base:$('#ab').value.trim().replace(/\/$/,''),model:$('#am').value.trim(),key:$('#ak').value.trim(),block:$('#bl').checked});gx.setBlock($('#bl').checked);$('#sv').textContent='Saved ✓'}}}
$('#sAi').onclick=()=>panel('ai');$('#sBm').onclick=()=>panel('bm');$('#sHi').onclick=()=>panel('hi');$('#sSe').onclick=()=>panel('se');$('#sGm').onclick=()=>newTab('https://glitchgamex.com');
/* AI helper: the request is made by the app itself (not a web page), with your own key */
function say(c,t){const d=document.createElement('div');d.className='m '+c;d.textContent=t;$('#pb').appendChild(d);$('#pb').scrollTop=1e9;return d}
let hx=[];async function ask(q,withPage){const s=S();if(!s.key){say('a','No key yet. Open Settings (⚙️) and add one.');return}say('u',q);const w=say('a','…thinking');
 let ctx='';if(withPage&&cur){try{ctx=await cur.w.executeJavaScript('document.title+"\\n"+location.href+"\\n\\n"+document.body.innerText.slice(0,12000)')}catch(e){}}
 const m=[{role:'system',content:'You are GLITCH, the AI helper inside the Glitch Browser. Be clear, short and useful.'+(ctx?' The user is looking at this page:\\n'+ctx:'')}].concat(hx.slice(-8),[{role:'user',content:q}]);
 try{const r=await gx.ai({base:s.base,key:s.key,body:{model:s.model,messages:m,max_tokens:1500,temperature:.5}});const t=r.choices&&r.choices[0]&&r.choices[0].message&&r.choices[0].message.content||'(no answer)';w.textContent=t;hx.push({role:'user',content:q},{role:'assistant',content:t})}catch(e){w.textContent='Error: '+e.message}}
$('#ps').onclick=()=>{const v=$('#pi').value.trim();if(!v)return;$('#pi').value='';ask(v,/page|this|site|here/i.test(v))};$('#pi').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();$('#ps').click()}});
/* shortcuts */
addEventListener('keydown',e=>{const c=e.ctrlKey||e.metaKey;if(!c)return;const k=e.key.toLowerCase();
 if(k==='t'){e.preventDefault();newTab();$('#url').focus()}else if(k==='w'){e.preventDefault();cur&&close(cur)}else if(k==='l'){e.preventDefault();$('#url').focus()}else if(k==='r'){e.preventDefault();cur&&cur.w.reload()}
 else if(k==='d'){e.preventDefault();$('#star').click()}else if(k==='h'){e.preventDefault();panel('hi')}else if(k==='j'){e.preventDefault();panel('ai')}else if(k==='tab'){e.preventDefault();const i=(tabs.indexOf(cur)+(e.shiftKey?-1:1)+tabs.length)%tabs.length;pick(tabs[i])}});
gx.setBlock(S().block);bmBar();newTab();
</script></body></html>`;

/* ------------------------------------------------------------------ a tiny bridge for the page (no Node access leaks to websites) ------------------------------------------------------------------ */
const PRELOAD = String.raw`const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('gx', { ai: o => ipcRenderer.invoke('ai', o), setBlock: b => ipcRenderer.send('block', !!b) });`;

/* ------------------------------------------------------------------ tracker / ad-server blocker (a short list of well-known domains) ------------------------------------------------------------------ */
const BLOCK = ['doubleclick.net', 'googlesyndication.com', 'googleadservices.com', 'google-analytics.com', 'googletagmanager.com', 'adservice.google.com', 'facebook.net', 'connect.facebook.net', 'scorecardresearch.com', 'quantserve.com', 'adnxs.com', 'taboola.com', 'outbrain.com', 'criteo.com', 'hotjar.com', 'mixpanel.com', 'amplitude.com', 'segment.io', 'moatads.com', 'rubiconproject.com', 'pubmatic.com', 'openx.net', 'adsrvr.org', 'zedo.com', 'popads.net', 'propellerads.com'];
let blocking = true;

app.whenReady().then(() => {
  const dir = app.getPath('userData'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), HTML); fs.writeFileSync(path.join(dir, 'preload.js'), PRELOAD);
  const ses = session.fromPartition('persist:gx');
  ses.webRequest.onBeforeRequest((d, cb) => { if (!blocking) return cb({}); let h = ''; try { h = new URL(d.url).hostname; } catch (e) {} cb({ cancel: BLOCK.some(b => h === b || h.endsWith('.' + b)) }); });
  ses.setPermissionRequestHandler((wc, perm, cb) => cb(['fullscreen', 'clipboard-sanitized-write', 'pointerLock'].includes(perm)));      /* camera, mic, location and notifications are refused */
  ipcMain.on('block', (e, b) => { blocking = b; });
  ipcMain.handle('ai', async (e, o) => {
    if (!o || !/^https:\/\//.test(o.base || '') || !o.key) throw new Error('AI address must start with https:// and a key is needed');
    const r = await fetch(o.base + '/chat/completions', { method: 'POST', headers: { Authorization: 'Bearer ' + o.key, 'content-type': 'application/json' }, body: JSON.stringify(o.body), signal: AbortSignal.timeout(90000) });
    const t = await r.text(); if (!r.ok) throw new Error('AI service said ' + r.status + ': ' + t.slice(0, 160)); return JSON.parse(t);
  });
  app.on('web-contents-created', (e, wc) => { if (wc.getType() === 'webview') { wc.setWindowOpenHandler(({ url }) => { wc.hostWebContents.executeJavaScript('newTab(' + JSON.stringify(url) + ')'); return { action: 'deny' }; }); } });
  const win = new BrowserWindow({ width: 1280, height: 800, backgroundColor: '#07070d', title: 'Glitch Browser', autoHideMenuBar: true, webPreferences: { preload: path.join(dir, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false, webviewTag: true } });
  win.loadFile(path.join(dir, 'index.html'));
});
app.on('window-all-closed', () => app.quit());
