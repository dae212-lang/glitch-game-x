/* build 11 */
/* Glitch Game X file scanner: a thin, locked-down proxy to VirusTotal. The API key is NOT in this file: it is the secret VT_KEY set in Cloudflare. */
const ORIGINS = ['https://glitchgamex.com', 'https://www.glitchgamex.com'];
const VT = 'https://www.virustotal.com/api/v3';
const keysOf = env => String((env.GROQ_KEYS || '') + ',' + (env.GROQ_KEYS_2 || '')).split(',').map(x => x.trim()).filter(Boolean);      /* two secrets so more keys can be added without touching the first list */
const NVB = 'https://integrate.api.nvidia.com/v1', NVM = ['nvidia/nemotron-3-ultra-550b-a55b', 'moonshotai/kimi-k3.1-pro', 'mistralai/mistral-large-4-1t-a52b'];
/* a reply that ends in the same short chunk repeated many times (kimimimimi...) is a stuck model, not an answer */
const loops = t => { t = String(t || '').slice(-1500); const m = /(.{1,60}?)\1{11,}[\s\S]{0,40}$/.exec(t); return !!(m && /[A-Za-z0-9]/.test(m[1])); };
const MODELS = new Set(['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'llama-3.3-70b-versatile', 'qwen/qwen3.8-27b', ...NVM]);
/* GIPHY: the key is the secret GIPHY_KEY; the page only sends a search word. Always rated G. */
async function giphy(u, env, cors) {
  if (!env.GIPHY_KEY) return json({ error: 'not configured' }, 503, cors);
  const q = (u.searchParams.get('q') || '').slice(0, 60), n = Math.min(24, Math.max(1, +u.searchParams.get('limit') || 24));
  const url = 'https://api.giphy.com/v1/gifs/' + (q ? 'search?q=' + encodeURIComponent(q) + '&' : 'trending?') + 'api_key=' + encodeURIComponent(env.GIPHY_KEY) + '&limit=' + n + '&rating=g&lang=en&bundle=messaging_non_clips';
  try { const r = await fetch(url, { cf: { cacheTtl: 120, cacheEverything: true } }); return new Response(r.ok ? await r.text() : JSON.stringify({ error: 'upstream ' + r.status }), { status: r.ok ? 200 : 502, headers: { ...cors, 'content-type': 'application/json' } }); } catch (e) { return json({ error: 'failed' }, 502, cors); }
}
/* Firebase admin keys check: signs in with each FB_SA_ secret and reports (never returns the keys) whether it is a valid service account for the right project with admin access to its database */
async function fbCheck(req, env, cors) {
  const origin = req.headers.get('Origin') || '';
  if (!ORIGINS.includes(origin)) return json({ error: 'forbidden' }, 403, cors);
  const want = { FB_SA_1: 'glitchgamez-5ca1d', FB_SA_2: 'glitchgamez-backup-95a0e', FB_SA_3: 'sky-database-9ed8d' };
  const b64u = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const enc = x => b64u(new TextEncoder().encode(x));
  const res = {};
  for (const [nm, proj] of Object.entries(want)) {
    const o = { present: !!env[nm], expect: proj };
    try {
      if (!env[nm]) throw new Error('secret missing');
      let raw = String(env[nm]).trim(), j; o.length = raw.length; o.startsWith = raw.slice(0, 1); o.fingerprint = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw)))].slice(0, 3).map(x => x.toString(16).padStart(2, '0')).join(''); o.head = raw.slice(0, 14).replace(/[A-Za-z0-9_-]{6,}/g, 'x');
      for (const t of [raw, (() => { try { return atob(raw); } catch (e) { return ''; } })(), raw.replace(/^['"]|['"]$/g, ''), raw.replace(/\\"/g, '"').replace(/^\\/, '')]) { try { j = JSON.parse(t); if (j && typeof j === 'object') break; } catch (e) { j = null; } }
      if (!j) throw new Error('the secret is not valid JSON (length ' + raw.length + ', starts with "' + raw.slice(0, 1) + '"): paste the whole key file, from { to }');
      o.project = j.project_id; o.match = j.project_id === proj; o.isServiceAccount = j.type === 'service_account'; o.hasPrivateKey = /BEGIN PRIVATE KEY/.test(j.private_key || '');
      if (!o.isServiceAccount || !o.hasPrivateKey) throw new Error('not a service account key file');
      const pem = j.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
      const key = await crypto.subtle.importKey('pkcs8', Uint8Array.from(atob(pem), c => c.charCodeAt(0)), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
      const now = Math.floor(Date.now() / 1000);
      const head = enc(JSON.stringify({ alg: 'RS256', typ: 'JWT' })), claim = enc(JSON.stringify({ iss: j.client_email, scope: 'https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 600 }));
      const sig = b64u(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(head + '.' + claim)));
      const tr = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'grant_type=' + encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer') + '&assertion=' + head + '.' + claim + '.' + sig });
      const tj = await tr.json().catch(() => ({}));
      o.googleAccepts = tr.ok && !!tj.access_token;
      if (!o.googleAccepts) throw new Error('Google refused the key: ' + (tj.error_description || tj.error || tr.status));
      const dr = await fetch('https://' + j.project_id + '-default-rtdb.firebaseio.com/.json?shallow=true&access_token=' + tj.access_token);
      o.databaseStatus = dr.status; o.adminAccess = dr.ok;
    } catch (e) { o.error = String((e && e.message) || e).slice(0, 140); }
    res[nm] = o;
  }
  return json(res, 200, cors);
}
/* AI: the Groq keys are the secret GROQ_KEYS (comma separated). The page sends a chat request without any key; only fixed models and capped sizes are forwarded, and a busy or refused key moves on to the next. */
/* modules staff switched off in the System panel (names only), read from glitch-db and cached for a minute */
async function sysOff(env) {
  try {
    const c = typeof caches !== 'undefined' && caches.default, ck = new Request('https://sys.local/off/' + Math.floor(Date.now() / 60000)), hit = c && await c.match(ck);
    if (hit) return new Set(await hit.json());
    const r = await fetch('https://glitch-db.swstreem777.workers.dev/sys', { signal: AbortSignal.timeout(2500) }); if (!r.ok) return new Set();
    const off = ((await r.json()).off || []).filter(x => typeof x === 'string').slice(0, 60);
    if (c) await c.put(ck, new Response(JSON.stringify(off), { headers: { 'Cache-Control': 'max-age=60' } }));
    return new Set(off);
  } catch (e) { return new Set(); }
}
const split2 = v => String(v || '').split(',').map(x => x.trim()).filter(Boolean);
async function ai(req, u, env, cors) {
  const off = await sysOff(env);      /* shared keys can be switched off one by one: gkA = the whole original list, gkB1..gkB8 = the new ones */
  const keys = off.has('emerg') ? [] : (off.has('gkA') ? [] : split2(env.GROQ_KEYS)).concat(split2(env.GROQ_KEYS_2).filter((k, i) => !off.has('gkB' + (i + 1)))); if (!keys.length) return json({ error: 'The shared AI keys are switched off' }, 503, cors);
  const G = 'https://api.groq.com/openai/v1', start = Math.floor(Math.random() * keys.length);
  if (u.pathname === '/ai/keys') {      /* health of every shared key (status codes only, never the keys), cached for 5 min */
    const split = v => String(v || '').split(',').map(x => x.trim()).filter(Boolean), A = split(env.GROQ_KEYS), B = split(env.GROQ_KEYS_2), c = typeof caches !== 'undefined' && caches.default, ck = new Request('https://keys.local/h/' + Math.floor(Date.now() / 300000));
    const hit = c && await c.match(ck); if (hit) return new Response(hit.body, { status: 200, headers: { ...cors, 'content-type': 'application/json' } });
    const test = async k => { try { return (await fetch(G + '/models', { headers: { Authorization: 'Bearer ' + k } })).status; } catch (e) { return 0; } };
    const body = JSON.stringify({ a: await Promise.all(A.map(test)), b: await Promise.all(B.map(test)) });
    if (c) await c.put(ck, new Response(body, { headers: { 'Cache-Control': 'max-age=300' } }));
    return new Response(body, { status: 200, headers: { ...cors, 'content-type': 'application/json' } });
  }
  if (u.pathname === '/ai/models') { const r = await fetch(G + '/models', { headers: { Authorization: 'Bearer ' + keys[start] } }); return json({ ok: r.ok }, r.ok ? 200 : 502, cors); }
  if ((+req.headers.get('content-length') || 0) > 600000) return json({ error: 'too big' }, 413, cors);
  let b; try { b = await req.json(); } catch (e) { return json({ error: 'bad json' }, 400, cors); }
  if (!b || !MODELS.has(b.model) || !Array.isArray(b.messages) || !b.messages.length || b.messages.length > 60) return json({ error: 'bad request' }, 400, cors);
  const o = { model: b.model, messages: b.messages, max_tokens: Math.min(+b.max_tokens || 1200, 16000), temperature: Math.min(Math.max(+b.temperature || 0, 0), 1.5) };
  if (b.reasoning_effort && /^(low|medium|high)$/.test(b.reasoning_effort)) o.reasoning_effort = b.reasoning_effort;
  if (b.response_format && b.response_format.type === 'json_object') o.response_format = { type: 'json_object' };
  if (Array.isArray(b.tools) && b.tools.length === 1 && b.tools[0].type === 'browser_search') { o.tools = [{ type: 'browser_search' }]; o.tool_choice = 'required'; }
  /* Chain: Groq, then NVIDIA's big models when the page asks for one and NVIDIA_KEYS exists. Our own AI (Workers AI, on this Cloudflare account, no third-party key or rate limit) gets its own un-raced first attempt below, before any of this chain runs, so it's the one that actually answers whenever it's healthy \u2014 this chain is only the fallback. A reply that is stuck repeating itself, a timeout, an error or a missing model moves on to the next link, so players never get the junk. */
  const nvKeys = off.has('nvai') || off.has('emerg') ? [] : String([env.NVIDIA_KEYS, env.NVIDIA_KEY].filter(Boolean).join(',')).split(',').map(x => x.trim()).filter(Boolean), chain = [];
  const fixN = Math.max(0, Math.min(+b.fix || 0, 9));      /* bug-fix calls: each new attempt starts on the other big model */
  const coding = !!fixN || NVM.includes(b.model);
  chain.push({ base: G, keys, model: NVM.includes(b.model) ? 'openai/gpt-oss-120b' : b.model, nv: false, g: true });      /* Groq always stays in the chain as a fallback, even for fix calls, so a slow/down NVIDIA key never leaves the user with nothing */
  if (NVM.includes(b.model) && nvKeys.length) { const st = fixN ? (fixN - 1) % 2 : NVM.indexOf(b.model); for (const m of NVM.slice(st).concat(NVM.slice(0, st)).slice(0, o.max_tokens >= 3000 ? 2 : 1)) chain.push({ base: NVB, keys: nvKeys, model: m, nv: true }); }
  /* Speed: the big NVIDIA models are asked at the same time and the first good answer wins; if they are slow, Groq joins the race after a short wait. The loser is cancelled. */
  const nvStart = Math.floor(Math.random() * Math.max(nvKeys.length, 1)), big = o.max_tokens >= 3000, hedge = 0;
  let last = null, lastText = null; const master = new AbortController();
  const run = async (link, delay) => {
    if (delay) await new Promise((res, rej) => { const t = setTimeout(res, delay); master.signal.addEventListener('abort', () => { clearTimeout(t); rej(new Error('cancelled')); }); });
    if (master.signal.aborted) throw new Error('cancelled');
    const body = { ...o, model: link.model };
    if (link.ai) {      /* our own AI: Workers AI binding, not a fetch, so it gets its own timeout guard instead of the key-retry loop below */
      const tm = big ? 60000 : 20000; let timer;
      const guard = new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('timeout')), tm); master.signal.addEventListener('abort', () => { clearTimeout(timer); rej(new Error('cancelled')); }); });
      try {
        const msgs = [{ role: 'system', content: "You are GLITCH-AI, Glitch Game X's own in-house assistant. You run on the site's own Cloudflare account, not a third-party chatbot service \u2014 if asked who/what you are, say you're Glitch Game X's own AI, never \"ChatGPT\" or any other outside product's name. Glitch Game X (glitchgamex.com) is a browser arcade where players publish and play games built in its Studio, chat live, and play Sky, its own 3D flight/exploration game. You are an expert, confident coder in JavaScript, Python, C++ and HTML/CSS, especially game code, bug fixes and this site's own codebase, and you write real, working code, not placeholders. Be direct and genuinely helpful, skip filler and disclaimers." }, ...body.messages];
        const r = await Promise.race([env.AI.run(link.model, { messages: msgs, max_tokens: Math.min(body.max_tokens || 1200, 4096), temperature: body.temperature }), guard]);
        const c = (r && (r.response || (r.choices && r.choices[0] && r.choices[0].message && r.choices[0].message.content))) || '';
        if (!c || loops(c)) throw new Error(c ? 'loop' : 'empty');
        return { text: JSON.stringify({ choices: [{ message: { content: c } }] }), link };
      } finally { clearTimeout(timer); }
    }
    if (link.nv) { delete body.reasoning_effort; delete body.tools; delete body.tool_choice; delete body.response_format; }
    else if (NVM.includes(b.model) && !body.reasoning_effort) body.reasoning_effort = 'high';
    const tries = link.nv ? Math.min(link.keys.length, 2) : Math.min(link.keys.length, 4);
    for (let i = 0; i < tries; i++) {
      const lc = new AbortController(), tm = setTimeout(() => lc.abort(), link.nv ? (big ? 90000 : 18000) : (big ? 300000 : 60000)), onAbort = () => lc.abort(); master.signal.addEventListener('abort', onAbort);
      try {
        const r = await fetch(link.base + '/chat/completions', { method: 'POST', headers: { Authorization: 'Bearer ' + link.keys[((link.nv ? nvStart : start) + i) % link.keys.length], 'content-type': 'application/json' }, body: JSON.stringify(body), signal: lc.signal });
        if (r.ok) {
          const text = await r.text(); let c = ''; try { c = (JSON.parse(text).choices[0].message.content) || ''; } catch (e) {}
          if (loops(c) && !link.g) { if (!fixN) lastText = text; throw new Error('loop'); }      /* stuck repeating: this link loses */
          return { text, link };
        }
        last = r; if (r.status !== 401 && r.status !== 403 && r.status !== 429 && r.status < 500) { if (link.nv) throw new Error('refused'); return { raw: r, link }; }
      } catch (e) { if (master.signal.aborted) throw e; if (e && (e.message === 'loop' || e.message === 'refused')) throw e; }
      finally { clearTimeout(tm); master.signal.removeEventListener('abort', onAbort); }
    }
    throw new Error('failed');
  };
  if (env.AI && !off.has('emerg') && !off.has('cfai')) {
    try {
      const own = await run({ ai: true, model: coding ? '@cf/qwen/qwen2.5-coder-32b-instruct' : '@cf/meta/llama-3.3-70b-instruct-fp8-fast' }, 0);
      return new Response(own.text, { status: 200, headers: { ...cors, 'content-type': 'application/json', 'x-ai-model': own.link.model, 'x-ai-fallback': '0', 'access-control-expose-headers': 'x-ai-model, x-ai-fallback' } });
    } catch (e) { if (u.searchParams.get('_dbg')) return json({ error: 'own-ai-failed', detail: String((e && e.message) || e), stack: String((e && e.stack) || '').slice(0, 800) }, 500, cors); /* our own AI failed or timed out: fall through to the Groq/NVIDIA chain below */ }
  }
  try {
    const w = await Promise.any(chain.slice(0, 3).map(link => run(link, link.g && chain.length > 1 ? hedge : 0)));
    master.abort();
    if (w.raw) return new Response(w.raw.body, { status: w.raw.status, headers: { ...cors, 'content-type': 'application/json' } });
    return new Response(w.text, { status: 200, headers: { ...cors, 'content-type': 'application/json', 'x-ai-model': w.link.model, 'x-ai-fallback': w.link.g && nvKeys.length && NVM.includes(b.model) ? '1' : '0', 'access-control-expose-headers': 'x-ai-model, x-ai-fallback' } });
  } catch (e) { master.abort(); }
  if (lastText) return new Response(lastText, { status: 200, headers: { ...cors, 'content-type': 'application/json' } });
  return last ? new Response(await last.text(), { status: last.status === 401 || last.status === 403 ? 503 : last.status, headers: { ...cors, 'content-type': 'application/json', 'Retry-After': last.headers.get('retry-after') || '5' } }) : json({ error: 'The AI is busy right now, try again in a moment' }, 503, cors);
}
/* Staff alerts: a request to this Worker from anywhere except glitchgamex.com is written down (no keys, no full IP) so staff see it in their Notifications. */
async function alertOut(req, env, origin) {
  try {
    if (!env.ALERTS) return;
    const ip = req.headers.get('CF-Connecting-IP') || 'x', h = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ip)))).slice(0, 4).map(b => b.toString(16).padStart(2, '0')).join('');
    const c = typeof caches !== 'undefined' && caches.default, k = new Request('https://al.local/' + h + '/' + Math.floor(Date.now() / 600000));
    if (c) { if (await c.match(k)) return; await c.put(k, new Response('1', { headers: { 'Cache-Control': 'max-age=600' } })); }      /* one alert per visitor per 10 minutes */
    const l = JSON.parse((await env.ALERTS.get('a')) || '[]');
    l.unshift({ t: Date.now(), p: new URL(req.url).pathname.slice(0, 40), o: origin ? origin.slice(0, 60) : 'none', c: (req.cf && req.cf.country) || '?', v: h, u: (req.headers.get('User-Agent') || '').slice(0, 50) });
    await env.ALERTS.put('a', JSON.stringify(l.slice(0, 30)));
  } catch (e) {}
}
/* Cloud save (beta): the page encrypts the save with a secret code only the player has, so this only ever stores unreadable text under a hash of that code. Kept a year. */
async function cloud(req, u, env, cors) {
  if (!env.ALERTS) return json({ error: 'not configured' }, 503, cors);
  const id = u.searchParams.get('id') || ''; if (!/^[a-f0-9]{64}$/.test(id)) return json({ error: 'bad id' }, 400, cors);
  if (req.method === 'POST') {
    if ((+req.headers.get('content-length') || 0) > 300000) return json({ error: 'too big' }, 413, cors);
    const body = await req.text(); if (body.length > 300000 || !/^[A-Za-z0-9+\/=_-]+$/.test(body)) return json({ error: 'bad data' }, 400, cors);
    await env.ALERTS.put('c:' + id, body, { expirationTtl: 31536000 }); return json({ ok: true }, 200, cors);
  }
  const v = await env.ALERTS.get('c:' + id); return v ? json({ d: v }, 200, cors) : json({ error: 'none' }, 404, cors);
}
/* Email verification LINK (sign-up). The Worker itself sends the email (EmailJS private key), so the person signing up never sees the link and cannot verify an address they do not own. Needs the secrets VERIFY_KEY, EMAILJS_PRIVATE and EMAILJS_LINK_TEMPLATE (the template id); until both are set /verify/ping says not ready and the site keeps using the 6-digit code. */
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const vsig = async (env, m) => { const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(String(env.VERIFY_KEY)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']); return hex(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(m))).slice(0, 40); };
/* Firebase Auth as the email sender (no EmailJS, no watermark): the Worker makes a throw-away Firebase user for the address, Firebase emails its verification link (custom action URL https://glitchgamex.com/verify), and the user is deleted once the address is confirmed. The Web API key (secret FB_WEB_KEY) never reaches the page. */
const fbi = async (env, m, body) => { const r = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:' + m + '?key=' + encodeURIComponent(env.FB_WEB_KEY), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); const j = await r.json().catch(() => ({})); return { ok: r.ok, status: r.status, j, msg: (j.error && j.error.message) || '' }; };
async function fbSend(env, email) {
  const pw = 'Gx' + (await vsig(env, 'pw:' + email)) + '!9';
  let a = await fbi(env, 'signUp', { email, password: pw, returnSecureToken: true });
  if (!a.ok && /EMAIL_EXISTS/.test(a.msg)) {                       /* left over from an earlier try: sign in with the server-made password; an already-verified one is wiped so it cannot count again */
    a = await fbi(env, 'signInWithPassword', { email, password: pw, returnSecureToken: true });
    if (a.ok) { const l = await fbi(env, 'lookup', { idToken: a.j.idToken }); if (l.ok && l.j.users && l.j.users[0] && l.j.users[0].emailVerified) { await fbi(env, 'delete', { idToken: a.j.idToken }); a = await fbi(env, 'signUp', { email, password: pw, returnSecureToken: true }); } }
  }
  if (!a.ok) return { err: /TOO_MANY|QUOTA/.test(a.msg) ? 'quota' : a.msg || 'signup ' + a.status };
  const o = await fbi(env, 'sendOobCode', { requestType: 'VERIFY_EMAIL', idToken: a.j.idToken });
  if (!o.ok) return { err: /TOO_MANY|QUOTA/.test(o.msg) ? 'quota' : o.msg || 'send ' + o.status };
  return { idToken: a.j.idToken };
}
async function fbStart(env, email, cors) {
  const eh = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(email))), rk = 'vr:' + eh.slice(0, 24);
  const n = +(await env.ALERTS.get(rk)) || 0; if (n >= 4) return json({ error: 'Too many emails for that address. Try again in an hour.' }, 429, cors);
  await env.ALERTS.put(rk, String(n + 1), { expirationTtl: 3600 });
  const r = await fbSend(env, email); if (r.err) return json({ error: r.err === 'quota' ? 'The email limit was reached. Try again later.' : 'Could not send the email. Check the address and try again.', quota: r.err === 'quota' }, 502, cors);
  const id = hex(crypto.getRandomValues(new Uint8Array(12)));
  await env.ALERTS.put('f:' + id, r.idToken, { expirationTtl: 3500 }); return json({ id }, 200, cors);
}
async function verifyLink(req, u, env, cors) {
  const base = !!(env.VERIFY_KEY && env.ALERTS), rsm = base && !!env.RESEND_KEY, cfm = base && !!env.EMAIL, ejs = base && !!(env.EMAILJS_PRIVATE && env.EMAILJS_LINK_TEMPLATE), fb = base && !!env.FB_WEB_KEY && !cfm && !ejs && !rsm, ready = rsm || cfm || ejs || fb, p = u.pathname;
  if (p === '/verify/ping') return json({ ready, via: rsm ? 'resend' : cfm ? 'cloudflare' : ejs ? 'emailjs' : fb ? 'firebase' : '' }, 200, cors);
  if (!ready) return json({ error: 'not configured' }, 503, cors);
  if (p === '/verify/send' && req.method === 'POST') {
    let b; try { b = await req.json(); } catch (e) { return json({ error: 'bad request' }, 400, cors); }
    const purpose = b.purpose === 'reset' ? 'reset' : b.purpose === 'sec' ? 'sec' : 'signup', email = String(b.email || '').trim().toLowerCase().slice(0, 120), S = String(b.s || ''), T = String(env.EMAILJS_LINK_TEMPLATE || ''), K = String(b.k || '');
    if (fb && purpose === 'signup' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fbStart(env, email, cors);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || (!(cfm || rsm) && (!/^[\w-]{3,40}$/.test(S) || !/^[\w-]{3,40}$/.test(T) || !/^[\w-]{6,60}$/.test(K)))) return json({ error: 'bad request' }, 400, cors);
    const eh = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(email))), rk = 'vr:' + (purpose === 'reset' ? 'r' : purpose === 'sec' ? 'c' : 's') + eh.slice(0, 24);
    const n = +(await env.ALERTS.get(rk)) || 0; if (n >= 4) return json({ error: 'Too many emails for that address. Try again in an hour.' }, 429, cors);
    await env.ALERTS.put(rk, String(n + 1), { expirationTtl: 3600 });
    let rsk = ''; if (purpose === 'reset') {      /* a reset is only for the account whose email this is (checked here, on the server) */
      rsk = ukey(b.name); if (!/^[a-z0-9_]{3,20}$/.test(rsk) || !env.PEPPER) return json({ error: 'bad request' }, 400, cors);
      let ur = null; try { ur = await dbGet(env, 'users/' + rsk); } catch (e) { return json({ error: 'busy, try again' }, 502, cors); }
      if (!ur || ur.e !== await emailIdOf(env, email)) return json({ error: 'That username and email do not belong to the same account.' }, 403, cors);
    }
    const id = hex(crypto.getRandomValues(new Uint8Array(12))), exp = Date.now() + 1800000, tok = id + '.' + exp + '.' + (purpose === 'reset' ? 'r' : purpose === 'sec' ? 'c' : 's') + '.' + await vsig(env, id + '.' + exp + '.' + (purpose === 'reset' ? 'r' : purpose === 'sec' ? 'c' : 's'));
    await env.ALERTS.put('v:' + id, 'p', { expirationTtl: 1900 }); if (rsk) await env.ALERTS.put('rs:' + id, rsk, { expirationTtl: 1900 });
    const rc = purpose === 'signup' && b.rec && typeof b.rec === 'object' ? b.rec : null;      /* the new account, held until the link is opened (works with the sign-up tab closed) */
    if (rc) { const B = /^[A-Za-z0-9+\/=_-]{8,100}$/; if (!/^[A-Za-z0-9_]{3,20}$/.test(String(rc.n)) || !B.test(String(rc.s)) || !B.test(String(rc.h)) || !B.test(String(rc.e)) || !(rc.i >= 1000 && rc.i <= 5000000) || !(rc.t > 0)) return json({ error: 'bad request' }, 400, cors); await env.ALERTS.put('r:' + id, JSON.stringify({ n: rc.n, s: rc.s, i: rc.i | 0, h: rc.h, e: rc.e, t: +rc.t, v: rc.v ? 1 : 0 }), { expirationTtl: 1900 }); }
    if (purpose === 'sec') { const kk = String(b.k || ''); if (!/^[a-z0-9_]{3,20}$/.test(kk)) return json({ error: 'bad request' }, 400, cors); await env.ALERTS.put('sk:' + id, JSON.stringify({ k: kk, email }), { expirationTtl: 1900 }); }
    const link = 'https://glitchgamex.com/verify?t=' + tok;
    const nm = String(b.name || '').replace(/[<>&"]/g, '').slice(0, 40) || 'there';
    const rs = purpose === 'reset', sc = purpose === 'sec', head = rs ? 'Reset your password' : sc ? 'Confirm your account security' : 'Verify your email address', lead = rs ? 'We got a request to reset the password on your Glitch Game X account. Tap the button to choose a new one.' : sc ? 'Someone asked to turn on extra security (authenticator app or sign-in alerts) for your Glitch Game X account. Tap the button to confirm it was you.' : 'Welcome to Glitch Game X! Tap the button below to confirm this email address and finish creating your account.', btn = rs ? 'Reset password' : sc ? 'Confirm' : 'Verify email', note = rs ? 'If you did not ask for this, you can safely ignore this email. Your password will not change.' : 'If you did not create an account, you can safely ignore this email.';
    const html = '<!doctype html><html><body style="margin:0;padding:0;background:#05060f"><div style="display:none;max-height:0;overflow:hidden;opacity:0">' + head + ' - the link works for 30 minutes.</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#05060f"><tr><td align="center" style="padding:32px 14px"><table role="presentation" width="480" cellpadding="0" cellspacing="0" style="max-width:480px;width:100%;background:#0a0d22;border:1px solid #1d3a55;border-radius:16px"><tr><td style="height:5px;background:#00f0ff;border-radius:16px 16px 0 0;font-size:0;line-height:0">&nbsp;</td></tr><tr><td align="center" style="padding:30px 28px 6px"><img src="https://glitchgamex.com/icon-180.png" width="64" height="64" alt="Glitch Game X" style="display:block;border-radius:14px"><div style="font:800 15px/1 Arial,Helvetica,sans-serif;letter-spacing:3px;color:#00f0ff;margin-top:14px">GLITCH GAME X</div></td></tr><tr><td style="padding:14px 32px 0;font-family:Arial,Helvetica,sans-serif;color:#e8fdff"><h1 style="margin:0 0 14px;font-size:22px;line-height:1.3;text-align:center;color:#ffffff">' + head + '</h1><p style="margin:0 0 6px;font-size:15px;line-height:1.6;color:#c4d8e2">Hi ' + nm + ',</p><p style="margin:0;font-size:15px;line-height:1.6;color:#c4d8e2">' + lead + '</p></td></tr><tr><td align="center" style="padding:26px 32px 8px"><a href="' + link + '" style="display:inline-block;background:#b6ff00;color:#05060f;font:800 15px Arial,Helvetica,sans-serif;text-decoration:none;padding:14px 34px;border-radius:10px;letter-spacing:.5px">' + btn + '</a></td></tr><tr><td style="padding:10px 32px 0;font:13px/1.6 Arial,Helvetica,sans-serif;color:#8fa6b3;text-align:center">This link can be used once and expires in 30 minutes.</td></tr><tr><td style="padding:22px 32px 0;font:12px/1.6 Arial,Helvetica,sans-serif;color:#8fa6b3"><div style="border-top:1px solid #1d3a55;padding-top:16px">If the button does not work, copy and paste this link into your browser:<br><a href="' + link + '" style="color:#00d8e8;word-break:break-all">' + link + '</a></div></td></tr><tr><td style="padding:16px 32px 28px;font:12px/1.6 Arial,Helvetica,sans-serif;color:#8fa6b3">' + note + '</td></tr></table><table role="presentation" width="480" cellpadding="0" cellspacing="0" style="max-width:480px;width:100%"><tr><td align="center" style="padding:18px 10px;font:11px/1.6 Arial,Helvetica,sans-serif;color:#5d7686">Sent by Glitch Game X &middot; <a href="https://glitchgamex.com" style="color:#5d7686">glitchgamex.com</a><br>This is an automatic security email. Replies go to glitchgamex@gmail.com.</td></tr></table></td></tr></table></body></html>';
    const subj = purpose === 'reset' ? 'Reset your Glitch Game X password' : purpose === 'sec' ? 'Confirm your Glitch Game X account security' : 'Verify your email for Glitch Game X';
    const text = 'Hi ' + nm + ', ' + (purpose === 'reset' ? 'reset your Glitch Game X password' : 'verify your email for Glitch Game X') + ': ' + link + '\nThis link works once and expires in 30 minutes. If this was not you, ignore this email.';
    if (rsm) {          /* Resend (HTTPS API, free tier): same email, sent from our own domain */
      try { const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + env.RESEND_KEY }, body: JSON.stringify({ from: env.MAIL_FROM || 'Glitch Game X <noreply@glitchgamex.com>', to: [email], reply_to: 'glitchgamex@gmail.com', subject: subj, html, text }) }); if (r.ok) return json({ id }, 200, cors); const tx = (await r.text().catch(() => '')).slice(0, 160); if (!cfm && !ejs) return json({ error: 'The email service is not ready yet.', fallback: true, why: 'resend ' + r.status + ' ' + tx.slice(0, 60), quota: r.status === 429 }, 503, cors); }
      catch (e) { if (!cfm && !ejs) return json({ error: 'The email service is not ready yet.', fallback: true, why: 'resend net' }, 503, cors); }
    }
    if (cfm) {          /* Cloudflare Email Service (needs Workers Paid for any recipient) */
      try { await env.EMAIL.send({ from: mailFrom(env), to: email, replyTo: 'glitchgamex@gmail.com', subject: subj, html, text }); return json({ id }, 200, cors); }
      catch (e) { if (!ejs) return json({ error: 'The email service is not ready yet.', fallback: true, why: String((e && (e.code || e.message)) || e).slice(0, 80) }, 503, cors); }
    }
    const r = await fetch('https://api.emailjs.com/api/v1.0/email/send', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ service_id: S, template_id: T, user_id: K, accessToken: env.EMAILJS_PRIVATE, template_params: { to_email: email, email, link, name: String(b.name || '').slice(0, 40), time: '30 minutes' } }) });
    if (!r.ok) { const tx = (await r.text().catch(() => '')).slice(0, 200); return json({ error: 'Could not send the email (' + r.status + ').', quota: r.status === 402 || r.status === 426 || /monthly|quota|exceed|limit/i.test(tx) }, 502, cors); }
    return json({ id }, 200, cors);
  }
  if (p === '/verify/check') {          /* the page the emailed link opens calls this; works once */
    const t = String(u.searchParams.get('t') || '').split('.'); if (t.length !== 4 || !/^[a-f0-9]{24}$/.test(t[0]) || !/^\d{10,15}$/.test(t[1]) || !/^[src]$/.test(t[2])) return json({ error: 'bad link' }, 400, cors);
    if (Date.now() > +t[1]) return json({ error: 'expired' }, 410, cors);
    if (t[3] !== await vsig(env, t[0] + '.' + t[1] + '.' + t[2])) return json({ error: 'bad link' }, 400, cors);
    const st = await env.ALERTS.get('v:' + t[0]); if (st !== 'p') return json({ error: st ? 'used' : 'expired' }, 410, cors);
    await env.ALERTS.put('v:' + t[0], 'ok', { expirationTtl: 1900 });
    let rec = null; if (t[2] === 's') { try { rec = JSON.parse(await env.ALERTS.get('r:' + t[0]) || 'null'); } catch (e) { } }
    if (rec && env.USER_SIGN && env.SVC_KEY && env.PEPPER) {      /* the account is made here, by the server, the moment the link is opened */
      let c; try { c = await createAccount(env, rec, t[0]); } catch (e) { c = { err: 'busy' }; }
      if (c.err) { if (c.err === 'busy') await env.ALERTS.put('v:' + t[0], 'p', { expirationTtl: 1500 }); return json({ error: c.err === 'busy' ? 'busy, try again' : c.err === 'email' ? 'That email is already registered.' : 'That username is already taken.', code: c.err }, c.err === 'busy' ? 502 : 409, cors); }
      await env.ALERTS.put('rk:' + t[0], c.k, { expirationTtl: 1900 }); await env.ALERTS.delete('r:' + t[0]);
      return json({ ok: true, p: 'signup', n: c.rec.n, k: c.k, tok: await userTok(env, c.k, c.rec.n, false), made: 1 }, 200, cors);
    }
    return json({ ok: true, p: t[2] === 'r' ? 'reset' : t[2] === 'c' ? 'sec' : 'signup', rec }, 200, cors);
  }
  if (p === '/verify/fb' && fb) {      /* the page the Firebase email link opens hands over the one-time code */
    const o = String(u.searchParams.get('o') || ''); if (!/^[\w-]{10,400}$/.test(o)) return json({ error: 'bad link' }, 400, cors);
    const r = await fbi(env, 'update', { oobCode: o }); if (r.ok) return json({ ok: true }, 200, cors);
    return json({ error: /EXPIRED/.test(r.msg) ? 'expired' : 'bad link' }, /EXPIRED/.test(r.msg) ? 410 : 400, cors);
  }
  if (p === '/verify/poll') {           /* the sign-up screen asks until the link has been opened (on any device) */
    const id = String(u.searchParams.get('id') || ''); if (!/^[a-f0-9]{24}$/.test(id)) return json({ error: 'bad id' }, 400, cors);
    const ft = fb && await env.ALERTS.get('f:' + id);
    if (ft) { const l = await fbi(env, 'lookup', { idToken: ft }); if (l.ok && l.j.users && l.j.users[0] && l.j.users[0].emailVerified) { await env.ALERTS.delete('f:' + id); await fbi(env, 'delete', { idToken: ft }); return json({ ok: true }, 200, cors); } return json({ ok: false, gone: false }, 200, cors); }
    if (fb && !(await env.ALERTS.get('v:' + id))) return json({ ok: false, gone: true }, 200, cors);
    const st = await env.ALERTS.get('v:' + id); if (st === 'ok') { await env.ALERTS.put('v:' + id, 'done', { expirationTtl: 300 }); return json({ ok: true }, 200, cors); }
    return json({ ok: false, gone: !st }, 200, cors);
  }
  return json({ error: 'not found' }, 404, cors);
}
const json = (body, status, cors) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status: status || 200, headers: { ...cors, 'content-type': 'application/json' } });

/* ===== staff sign-in lives here, not in the website code: the password check, the staff list and the Google staff emails are Worker secrets (STAFF_VAULT, STAFF_GMAP, STAFF_PEPPER) ===== */
const b64 = u8 => btoa(String.fromCharCode(...u8)), unb64 = t => Uint8Array.from(atob(String(t)), c => c.charCodeAt(0)), te = new TextEncoder();
const hm = async (key, msg) => new Uint8Array(await crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), msg));
const cteq = (a, b) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i]; return d === 0; };
const cat2 = (a, b) => { const o = new Uint8Array(a.length + b.length); o.set(a); o.set(b, a.length); return o; };
const ssig = async (env, m) => hex(await hm(te.encode(String(env.STAFF_SIGN || env.VERIFY_KEY)), te.encode(m)));      /* full-length signature: the database Worker checks the same one */
const staffToks = async (env, n, id) => { const p = b64(te.encode(JSON.stringify({ n, id, e: Date.now() + 30 * 86400e3 }))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); return p + '.' + await ssig(env, 'staff|' + p); };
const staffTokOk = async (env, t) => { const a = String(t || '').split('.'); if (a.length !== 2 || !/^[\w-]{10,300}$/.test(a[0]) || a[1] !== await ssig(env, 'staff|' + a[0])) return null; try { const j = JSON.parse(new TextDecoder().decode(unb64(a[0].replace(/-/g, '+').replace(/_/g, '/')))); return j && j.e > Date.now() && typeof j.n === 'string' ? j : null; } catch (e) { return null; } };
async function staffApi(req, u, env, cors) {
  if (!env.STAFF_VAULT || !env.VERIFY_KEY || !env.ALERTS) return json({ error: 'not configured' }, 503, cors);
  let vault; try { vault = JSON.parse(env.STAFF_VAULT); } catch (e) { return json({ error: 'not configured' }, 503, cors); }
  const p = u.pathname;
  if (p === '/staff/params') {           /* the salt for a name; unknown names get a believable fake one, so nobody can list the staff */
    const id = String(u.searchParams.get('id') || ''); if (!/^[a-f0-9]{64}$/.test(id)) return json({ error: 'bad request' }, 400, cors);
    const r = vault.find(x => x.id === id); if (r) return json({ s: r.s, i: r.i }, 200, cors);
    return json({ s: b64((await hm(te.encode(String(env.VERIFY_KEY)), te.encode('decoy|' + id))).slice(0, 18)), i: vault[0].i }, 200, cors);
  }
  if (req.method !== 'POST') return json({ error: 'bad request' }, 405, cors);
  let b; try { b = await req.json(); } catch (e) { return json({ error: 'bad request' }, 400, cors); }
  if (p === '/staff/me') { const j = await staffTokOk(env, b.tok); return j ? json({ ok: true, n: j.n }, 200, cors) : json({ ok: false }, 401, cors); }
  const ip = req.headers.get('CF-Connecting-IP') || 'x', lk = 'sl:' + hex(await crypto.subtle.digest('SHA-256', te.encode(ip))).slice(0, 20), fails = +(await env.ALERTS.get(lk)) || 0;
  if (fails >= 8) return json({ error: 'Too many attempts. Try again in 15 minutes.' }, 429, cors);
  const bad = async () => { await env.ALERTS.put(lk, String(fails + 1), { expirationTtl: 900 }); return json({ error: 'wrong' }, 401, cors); };
  if (p === '/staff/login') {
    const id = String(b.id || ''), r = vault.find(x => x.id === id); let key; try { key = unb64(b.k); } catch (e) { key = null; }
    if (!r || !key || key.length !== 32) return bad();
    try {
      const ke = await hm(key, te.encode('enc')), km = await hm(key, te.encode('mac')), iv = unb64(r.iv), ct = unb64(r.ct);
      if (!cteq(await hm(km, cat2(iv, ct)), unb64(r.mac))) return bad();
      const out = new Uint8Array(ct.length); for (let off = 0, c = 0; off < ct.length; off += 32, c++) { const ks = await hm(ke, cat2(iv, new Uint8Array([c >>> 24 & 255, c >>> 16 & 255, c >>> 8 & 255, c & 255]))); for (let k = 0; k < 32 && off + k < ct.length; k++) out[off + k] = ct[off + k] ^ ks[k]; }
      const q = JSON.parse(new TextDecoder().decode(out)); if (!q || q.r !== 'staff' || typeof q.u !== 'string') return bad();
      await env.ALERTS.delete(lk); return json({ ok: true, n: q.u, tok: await staffToks(env, q.u, id) }, 200, cors);
    } catch (e) { return bad(); }
  }
  if (p === '/staff/google') {           /* a Google access token proves an email; the staff email list is a secret */
    const tk = String(b.token || ''); if (!tk || tk.length > 4096 || !env.STAFF_GMAP || !env.STAFF_PEPPER) return json({ ok: false }, 200, cors);
    let j = null; try { j = await (await fetch('https://oauth2.googleapis.com/tokeninfo?access_token=' + encodeURIComponent(tk))).json(); } catch (e) { return json({ error: 'busy' }, 502, cors); }
    if (!j || (j.aud !== GCLIENT && j.azp !== GCLIENT) || String(j.email_verified) !== 'true' || !j.email) return json({ ok: false }, 200, cors);
    const km = await crypto.subtle.importKey('raw', te.encode(String(j.email).toLowerCase()), 'PBKDF2', false, ['deriveBits']), eid = hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: te.encode('gg-email|' + env.STAFF_PEPPER), iterations: 20000 }, km, 256));
    let gm; try { gm = JSON.parse(env.STAFF_GMAP); } catch (e) { gm = {}; }
    const n = gm[eid]; if (!n) return json({ ok: false }, 200, cors);
    const sid = hex(await hm(te.encode(env.STAFF_PEPPER), te.encode('staff|' + String(n).trim().toLowerCase())));
    return json({ ok: true, n, id: sid, tok: await staffToks(env, n, sid) }, 200, cors);
  }
  return json({ error: 'not found' }, 404, cors);
}
const GCLIENT = '628507540590-atgd4tnjgkk714mj68mqhusavo997hhc.apps.googleusercontent.com';

/* ===== account security for ANY account that turns it on: authenticator-app codes and sign-in alert emails. The secret and the email live here (KV), never in the shared site data ===== */
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const b32 = u8 => { let bits = '', o = ''; for (const x of u8) bits += x.toString(2).padStart(8, '0'); for (let i = 0; i < bits.length; i += 5) o += B32[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)]; return o; };
const unb32 = t => { let bits = ''; for (const c of t) bits += B32.indexOf(c).toString(2).padStart(5, '0'); const o = new Uint8Array(Math.floor(bits.length / 8)); for (let i = 0; i < o.length; i++) o[i] = parseInt(bits.slice(i * 8, i * 8 + 8), 2); return o; };
async function totpAt(secret, step) { const c = new Uint8Array(8); new DataView(c.buffer).setUint32(4, step); const k = await crypto.subtle.importKey('raw', unb32(secret), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']); const h = new Uint8Array(await crypto.subtle.sign('HMAC', k, c)), o = h[19] & 15, n = ((h[o] & 127) << 24 | h[o + 1] << 16 | h[o + 2] << 8 | h[o + 3]) % 1000000; return String(n).padStart(6, '0'); }
async function totpOk(secret, code, last) { const st = Math.floor(Date.now() / 30000); for (const d of [0, -1, 1]) { if (st + d <= (last || 0)) continue; if (cteq(te.encode(await totpAt(secret, st + d)), te.encode(String(code)))) return st + d; } return 0; }
const mailFrom = env => { const m = /^\s*(.*?)\s*<([^>]+)>\s*$/.exec(env.MAIL_FROM || ''); return m ? { email: m[2], name: m[1] || 'Glitch Game X' } : { email: 'noreply@glitchgamex.com', name: 'Glitch Game X' }; };
async function sendSecMail(env, to, subject, text, html) {
  if (env.RESEND_KEY) { try { const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + env.RESEND_KEY }, body: JSON.stringify({ from: env.MAIL_FROM || 'Glitch Game X <noreply@glitchgamex.com>', to: [to], reply_to: 'glitchgamex@gmail.com', subject, html, text }) }); if (r.ok) return true; } catch (e) {} }
  if (env.EMAIL) { try { await env.EMAIL.send({ from: mailFrom(env), to, replyTo: 'glitchgamex@gmail.com', subject, html, text }); return true; } catch (e) {} }
  return false;
}
/* ---- passkeys (WebAuthn, ES256): the public key lives here, the private key never leaves the person's device ---- */
const bu = u8 => b64(u8).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), ub = t => unb64(String(t).replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(String(t).length / 4) * 4, '='));
const sha = async d => new Uint8Array(await crypto.subtle.digest('SHA-256', d));
function derToRaw(sig) { let i = 2; if (sig[1] & 0x80) i = 2 + (sig[1] & 0x7f); const o = new Uint8Array(64); for (let part = 0; part < 2; part++) { if (sig[i] !== 2) return null; let len = sig[i + 1], v = sig.slice(i + 2, i + 2 + len); i += 2 + len; while (v.length > 32 && v[0] === 0) v = v.slice(1); if (v.length > 32) return null; o.set(v, part * 32 + 32 - v.length); } return o; }
async function pkClient(env, b, type, chKey) {       /* checks the clientDataJSON a browser produced: right type, our challenge, an origin of our own */
  let cd; try { const raw = ub(b.clientData); cd = JSON.parse(new TextDecoder().decode(raw)); b._cdHash = await sha(raw); } catch (e) { return null; }
  const ch = await env.ALERTS.get(chKey); if (!ch || cd.type !== type || cd.challenge !== ch || !ORIGINS.includes(cd.origin)) return null;
  await env.ALERTS.delete(chKey); return new URL(cd.origin).hostname;
}
/* a sign-in that still waits for the 2-step check is upgraded to a full session once the authenticator code or the passkey is right */
const upgrade = async (env, b, k) => { if (!b.tok) return undefined; const tp = await userTokOk(env, b.tok); return tp && tp.p && tp.k === k ? userTok(env, k, tp.n, false) : undefined; };
async function secApi(req, u, env, cors) {
  if (!env.VERIFY_KEY || !env.ALERTS) return json({ error: 'not configured' }, 503, cors);
  if (req.method !== 'POST') return json({ error: 'bad request' }, 405, cors);
  let b; try { b = await req.json(); } catch (e) { return json({ error: 'bad request' }, 400, cors); }
  const p = u.pathname, k = String(b.k || ''), getFor = async kk => { try { return JSON.parse(await env.ALERTS.get('sec:' + kk) || 'null'); } catch (e) { return null; } }, put = r => env.ALERTS.put('sec:' + k, JSON.stringify(r));
  const hash = async t => hex(await crypto.subtle.digest('SHA-256', te.encode('mt|' + t)));
  if (p === '/sec/claim') {           /* the confirmation link was opened: this device now manages the account's security settings */
    const id = String(b.id || ''); if (!/^[a-f0-9]{24}$/.test(id)) return json({ error: 'bad request' }, 400, cors);
    const st = await env.ALERTS.get('v:' + id), sk = await env.ALERTS.get('sk:' + id); if (!sk || (st !== 'done' && st !== 'ok')) return json({ error: 'not confirmed' }, 403, cors);
    const x = JSON.parse(sk); await env.ALERTS.delete('sk:' + id); const mt = hex(crypto.getRandomValues(new Uint8Array(24))), old = await getFor(x.k);
    if (old && old.email && old.email !== x.email) return json({ error: 'That is not the email this account was set up with.' }, 403, cors);
    await env.ALERTS.put('sec:' + x.k, JSON.stringify({ email: x.email, mt: await hash(mt), totp: '', pend: '', al: old ? old.al : 0, pks: [], last: 0 }));      /* confirming again (new phone, new device) resets the authenticator */
    return json({ ok: true, k: x.k, mt }, 200, cors);
  }
  if (!/^[a-z0-9_]{3,20}$/.test(k)) return json({ error: 'bad request' }, 400, cors);
  const r = await getFor(k);
  const lim = async (name, max, ttl) => { const lk = name + ':' + k, n = +(await env.ALERTS.get(lk)) || 0; if (n >= max) return false; await env.ALERTS.put(lk, String(n + 1), { expirationTtl: ttl }); return true; };
  if (p === '/sec/totp/check') {           /* sign-in time: the account asked for an authenticator code */
    if (!r || !r.totp) return json({ ok: true, none: true }, 200, cors);
    if (!(await lim('stf', 8, 600))) return json({ error: 'Too many wrong codes. Wait 10 minutes.' }, 429, cors);
    const step = await totpOk(r.totp, String(b.code || '').replace(/\s/g, ''), r.last); if (!step) return json({ ok: false }, 200, cors);
    r.last = step; await put(r); return json({ ok: true, tok: await upgrade(env, b, k) }, 200, cors);
  }
  if (p === '/sec/pk/challenge') {
    if (!r || !(r.pks || []).length) return json({ ok: true, none: true }, 200, cors);
    const ch = bu(crypto.getRandomValues(new Uint8Array(32))); await env.ALERTS.put('pkc:' + k, ch, { expirationTtl: 300 }); return json({ ok: true, challenge: ch, ids: r.pks.map(x => x.id) }, 200, cors);
  }
  if (p === '/sec/pk/verify') {
    if (!r || !(r.pks || []).length) return json({ ok: false }, 200, cors);
    if (!(await lim('stf', 8, 600))) return json({ error: 'Too many wrong tries. Wait 10 minutes.' }, 429, cors);
    try {
      const host = await pkClient(env, b, 'webauthn.get', 'pkc:' + k), pk = r.pks.find(x => x.id === b.id); if (!host || !pk) return json({ ok: false }, 200, cors);
      const ad = ub(b.authData); if (ad.length < 37 || !cteq(ad.slice(0, 32), await sha(te.encode(host))) || !(ad[32] & 1)) return json({ ok: false }, 200, cors);
      const raw = derToRaw(ub(b.sig)); if (!raw) return json({ ok: false }, 200, cors);
      const key = await crypto.subtle.importKey('spki', ub(pk.pub), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
      const good = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, raw, cat2(ad, b._cdHash)); return json({ ok: good, tok: good ? await upgrade(env, b, k) : undefined }, 200, cors);
    } catch (e) { return json({ ok: false }, 200, cors); }
  }
  if (p === '/sec/alert') {           /* sign-in alert: only for accounts that switched it on */
    if (!r || !r.al || !r.email) return json({ ok: true, sent: false }, 200, cors);
    if (!(await lim('sal', 3, 3600))) return json({ ok: true, sent: false }, 200, cors);
    const when = new Date().toUTCString(), subj = 'New sign-in to your Glitch Game X account', text = 'Someone just signed in to your Glitch Game X account (' + k + ') on ' + when + '.\nIf this was you, nothing to do. If not, change your password right away and turn on the authenticator app in Settings.\n\nTurn these alerts off any time in Settings, Account security.';
    const html = '<!doctype html><body style="margin:0;background:#05060f;font-family:Arial,sans-serif"><table width="100%" style="background:#05060f"><tr><td align="center" style="padding:28px 14px"><table width="460" style="max-width:460px;width:100%;background:#0a0d22;border:1px solid #1d3a55;border-radius:14px"><tr><td style="padding:26px;color:#cfe;font-size:15px;line-height:1.5"><div style="color:#00f0ff;font-weight:bold;font-size:18px;margin-bottom:10px">New sign-in</div>Someone just signed in to your Glitch Game X account <b>' + k + '</b><br><span style="color:#8aa">' + when + '</span><p>If this was you, nothing to do. If not, change your password right away and turn on the authenticator app in Settings.</p><div style="color:#678;font-size:12px">Turn these alerts off any time in Settings, Account security.</div></td></tr></table></td></tr></table></body>';
    return json({ ok: true, sent: await sendSecMail(env, r.email, subj, text, html) }, 200, cors);
  }
  /* everything below needs the device key handed out when the confirmation link was opened */
  if (!r || !cteq(te.encode(await hash(String(b.mt || ''))), te.encode(r.mt))) return json({ error: 'not allowed' }, 403, cors);
  if (p === '/sec/totp/new') { const sec = b32(crypto.getRandomValues(new Uint8Array(20))); r.pend = sec; await put(r); return json({ ok: true, secret: sec, uri: 'otpauth://totp/Glitch%20Game%20X:' + encodeURIComponent(k) + '?secret=' + sec + '&issuer=Glitch%20Game%20X&digits=6&period=30' }, 200, cors); }
  if (p === '/sec/totp/on') { if (!r.pend) return json({ error: 'start again' }, 400, cors); if (!(await lim('stf', 8, 600))) return json({ error: 'Too many wrong codes. Wait 10 minutes.' }, 429, cors); const step = await totpOk(r.pend, String(b.code || '').replace(/\s/g, ''), 0); if (!step) return json({ ok: false }, 200, cors); r.totp = r.pend; r.pend = ''; r.last = step; await put(r); return json({ ok: true }, 200, cors); }
  if (p === '/sec/pk/new') { const ch = bu(crypto.getRandomValues(new Uint8Array(32))); await env.ALERTS.put('pkc:' + k, ch, { expirationTtl: 300 }); return json({ ok: true, challenge: ch, ids: (r.pks || []).map(x => x.id) }, 200, cors); }
  if (p === '/sec/pk/add') {
    try { const host = await pkClient(env, b, 'webauthn.create', 'pkc:' + k); if (!host) return json({ ok: false }, 200, cors); const id = String(b.id || ''); if (!/^[\w-]{16,512}$/.test(id) || !/^[\w+\/=-]{60,300}$/.test(String(b.pub || ''))) return json({ ok: false }, 200, cors);
      await crypto.subtle.importKey('spki', ub(b.pub), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
      r.pks = [...(r.pks || []).filter(x => x.id !== id), { id, pub: b.pub }].slice(-5); await put(r); return json({ ok: true, n: r.pks.length }, 200, cors); } catch (e) { return json({ ok: false }, 200, cors); }
  }
  if (p === '/sec/pk/off') { r.pks = []; await put(r); return json({ ok: true }, 200, cors); }
  if (p === '/sec/totp/off') { r.totp = ''; r.pend = ''; await put(r); return json({ ok: true }, 200, cors); }
  if (p === '/sec/alerts') { r.al = b.on ? 1 : 0; await put(r); return json({ ok: true, al: r.al }, 200, cors); }
  return json({ error: 'not found' }, 404, cors);
}

/* ===== accounts are checked HERE, not in the browser: the password is checked on the server, a signed session comes back, and the database only accepts an account's changes with that session ===== */
const DBU = 'https://glitch-db.swstreem777.workers.dev', OR = { Origin: 'https://glitchgamex.com' }, NAME_RE = /^[A-Za-z0-9_]{3,20}$/, RESERVED = ['guest', 'admin', 'administrator', 'staff', 'glitch_gamez', 'glitchgamez', 'glitch_game_x', 'glitchgamex', 'glitch_gamex', 'system', 'moderator', 'mod', 'root'];
const ukey = n => String(n || '').trim().toLowerCase(), B64K = /^[A-Za-z0-9+\/]{43}=$/;
const userTok = async (env, k, n, pending) => { const pl = bu(te.encode(JSON.stringify({ k, n, i: Date.now(), e: Date.now() + 30 * 86400e3, ...(pending ? { p: 1 } : {}) }))); return pl + '.' + hex(await hm(te.encode(String(env.USER_SIGN)), te.encode('user|' + pl))); };
const userTokOk = async (env, t) => { const a = String(t || '').split('.'); if (!env.USER_SIGN || a.length !== 2 || !/^[\w-]{10,400}$/.test(a[0]) || a[1] !== hex(await hm(te.encode(String(env.USER_SIGN)), te.encode('user|' + a[0])))) return null; try { const j = JSON.parse(new TextDecoder().decode(ub(a[0]))); return j && j.e > Date.now() && /^[a-z0-9_]{3,20}$/.test(j.k) ? j : null; } catch (e) { return null; } };
const verifier = async (env, k, key) => hex(await hm(te.encode(String(env.VERIFY_KEY)), te.encode('au|' + k + '|' + key)));
const dbf = (env, url, init) => env.GGDB ? env.GGDB.fetch(url, init) : fetch(url, init);      /* the database Worker is reached through a service binding (a Worker cannot call another Worker's public address on the same account) */
const dbGet = async (env, path) => { const r = await dbf(env, DBU + '/main/glitchgamez/' + path + '.json', { headers: OR }); if (!r.ok) throw new Error('db'); const t = (await r.text()).trim(); return t && t !== 'null' ? JSON.parse(t) : null; };
const dbWrite = async (env, obj) => { const r = await dbf(env, DBU + '/main/glitchgamez.json', { method: 'PATCH', headers: { ...OR, 'content-type': 'application/json', 'X-Svc': String(env.SVC_KEY) }, body: JSON.stringify(obj) }); if (!r.ok) throw new Error('db write'); await dbf(env, DBU + '/main/glitchgamez-rev.json', { method: 'PUT', headers: { ...OR, 'content-type': 'application/json', 'X-Svc': String(env.SVC_KEY) }, body: String(Date.now()) }).catch(() => {}); };      /* the rev number tells every open browser to read the change */
const pbk = async (txt, salt) => hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: te.encode(salt), iterations: 20000 }, await crypto.subtle.importKey('raw', te.encode(txt), 'PBKDF2', false, ['deriveBits']), 256));
const emailIdOf = (env, email) => pbk(String(email).trim().toLowerCase(), 'gg-email|' + env.PEPPER), googleIdOf = (env, sub) => pbk(String(sub), 'gg-google|' + env.PEPPER);
async function reservedName(env, k) {
  if (RESERVED.includes(k) || /^guest(_[0-9a-f]{6})?$/i.test(k)) return true;
  try { const v = JSON.parse(env.STAFF_VAULT || '[]'), id = hex(await hm(te.encode(String(env.STAFF_PEPPER)), te.encode('staff|' + k))); if (v.some(x => x.id === id)) return true; } catch (e) {}
  try { if (Object.values(JSON.parse(env.STAFF_GMAP || '{}')).some(n => ukey(n) === k)) return true; } catch (e) {}
  return false;
}
const secState = async (env, k) => { let r = null; try { r = JSON.parse(await env.ALERTS.get('sec:' + k) || 'null'); } catch (e) {} return { ta: !!(r && r.totp), pk: !!(r && (r.pks || []).length) }; };
const signedIn = async (env, rec, k, extra) => { const st = await secState(env, k), p = st.ta || st.pk; return { ok: true, n: rec.n, k, tok: await userTok(env, k, rec.n, p), p: p ? 1 : 0, ta: st.ta, pk: st.pk, ...extra }; };
const keyOk = k => typeof k === 'string' && B64K.test(k);
/* a new account made by a confirmed sign-up link: the password check value stays here, the shared database gets a record with no password data in it */
async function createAccount(env, rc, id) {
  const k = ukey(rc.n); if (!NAME_RE.test(rc.n) || !keyOk(rc.h) || await reservedName(env, k)) return { err: 'taken' };
  const users = (await dbGet(env, 'users')) || {}, ex = users[k];
  if (ex) { if (ex.e === rc.e && ex.sv) return { rec: ex, k }; return { err: 'taken' }; }
  if (Object.values(users).some(u => u && u.e === rc.e)) return { err: 'email' };
  const now = Date.now(), rec = { n: rc.n, s: rc.s, i: rc.i, h: '', e: rc.e, t: Math.min(Math.max(+rc.t || now, now - 864e5), now), v: rc.v ? 1 : 0, sv: 1, tv: now };
  await env.ALERTS.put('au:' + k, JSON.stringify({ V: await verifier(env, k, rc.h), t: now }));
  await dbWrite(env, { ['users/' + k]: rec }); return { rec, k };
}
async function authApi(req, u, env, cors) {
  if (!env.VERIFY_KEY || !env.ALERTS || !env.USER_SIGN || !env.SVC_KEY || !env.PEPPER) return json({ error: 'not configured', fallback: true }, 503, cors);
  if (req.method !== 'POST') return json({ error: 'bad request' }, 405, cors);
  let b; try { b = await req.json(); } catch (e) { return json({ error: 'bad request' }, 400, cors); }
  const p = u.pathname, now = Date.now(), ip = req.headers.get('CF-Connecting-IP') || 'x', iph = 'ai:' + hex(await crypto.subtle.digest('SHA-256', te.encode(ip))).slice(0, 20);
  const locked = async k => (+(await env.ALERTS.get('af:' + k)) || 0) >= 10 || (+(await env.ALERTS.get(iph)) || 0) >= 30;
  const bad = async k => { await env.ALERTS.put('af:' + k, String((+(await env.ALERTS.get('af:' + k)) || 0) + 1), { expirationTtl: 900 }); await env.ALERTS.put(iph, String((+(await env.ALERTS.get(iph)) || 0) + 1), { expirationTtl: 900 }); return json({ ok: false, error: 'wrong' }, 401, cors); };
  const tooMany = json({ error: 'Too many attempts. Try again in 15 minutes.' }, 429, cors);
  const newCred = async () => (keyOk(b.key2) && /^[A-Za-z0-9+\/=_-]{8,100}$/.test(String(b.s2 || '')) && b.i2 >= 100000 && b.i2 <= 2000000) ? { s: String(b.s2), i: b.i2 | 0, key: b.key2 } : null;
  const setCred = async (k, rec, nc, extra) => { const t = Date.now(), nr = { ...rec, s: nc.s, i: nc.i, h: '', sv: 1, m: t, tv: t, ...extra }; await env.ALERTS.put('au:' + k, JSON.stringify({ V: await verifier(env, k, nc.key), t })); await dbWrite(env, { ['users/' + k]: nr }); return nr; };
  if (p === '/auth/login') {
    const k = ukey(b.u); if (!/^[a-z0-9_]{3,20}$/.test(k) || !keyOk(b.key)) return json({ error: 'bad request' }, 400, cors);
    if (await locked(k)) return tooMany;
    let rec; try { rec = await dbGet(env, 'users/' + k); } catch (e) { return json({ error: 'The account server is busy. Try again.' }, 502, cors); }
    if (!rec || await reservedName(env, k)) { await verifier(env, k, b.key); return bad(k); }
    if (rec.g && !rec.h) return json({ ok: false, error: 'google' }, 400, cors);
    let good = false, mig = false;
    if (rec.sv) { let row = null; try { row = JSON.parse(await env.ALERTS.get('au:' + k) || 'null'); } catch (e) {} good = !!row && cteq(te.encode(row.V), te.encode(await verifier(env, k, b.key))); }
    else if (rec.h) { try { good = cteq(unb64(b.key), unb64(rec.h)); } catch (e) { good = false; } mig = good; }      /* an account from before this change: the first good sign-in moves it to the server check */
    if (!good) return bad(k);
    if (mig) { const nc = await newCred(); if (!nc) return json({ ok: false, error: 'update', mig: true }, 400, cors); rec = await setCred(k, rec, nc); }
    await env.ALERTS.delete('af:' + k); return json(await signedIn(env, rec, k, { mig }), 200, cors);
  }
  if (p === '/auth/google') {
    const tk = String(b.token || ''); if (!tk || tk.length > 4096) return json({ error: 'bad request' }, 400, cors);
    let j = null; try { j = await (await fetch('https://oauth2.googleapis.com/tokeninfo?access_token=' + encodeURIComponent(tk))).json(); } catch (e) { return json({ error: 'busy' }, 502, cors); }
    if (!j || (j.aud !== GCLIENT && j.azp !== GCLIENT) || String(j.email_verified) !== 'true' || !j.sub || !j.email) return json({ ok: false, error: 'google' }, 401, cors);
    const gid = await googleIdOf(env, j.sub), eid = await emailIdOf(env, j.email); let users; try { users = (await dbGet(env, 'users')) || {}; } catch (e) { return json({ error: 'busy' }, 502, cors); }
    const found = Object.entries(users).find(([, x]) => x && x.g === gid);
    if (found) { let rec = found[1]; const k = found[0]; if (!rec.sv) { rec = { ...rec, sv: 1, tv: Date.now() }; await dbWrite(env, { ['users/' + k]: rec }); } return json(await signedIn(env, rec, k, {}), 200, cors); }
    if (Object.values(users).some(x => x && x.e === eid)) return json({ ok: false, error: 'email' }, 409, cors);
    if (!b.name) return json({ ok: false, new: true }, 200, cors);
    const name = String(b.name).trim(), k = ukey(name); if (!NAME_RE.test(name) || users[k] || await reservedName(env, k)) return json({ ok: false, error: 'taken' }, 409, cors);
    const t = Date.now(), rec = { n: name, g: gid, e: eid, t, v: 1, sv: 1, tv: t }; await dbWrite(env, { ['users/' + k]: rec }); return json(await signedIn(env, rec, k, { created: true }), 200, cors);
  }
  if (p === '/auth/reset') {           /* the reset link was opened: the new password is stored here */
    const id = String(b.id || ''); if (!/^[a-f0-9]{24}$/.test(id)) return json({ error: 'bad request' }, 400, cors);
    const st = await env.ALERTS.get('v:' + id), k = await env.ALERTS.get('rs:' + id); if (!k || (st !== 'ok' && st !== 'done')) return json({ error: 'The reset link was not opened, or it expired.' }, 403, cors);
    const nc = await newCred(); if (!nc) return json({ error: 'bad request' }, 400, cors);
    let rec; try { rec = await dbGet(env, 'users/' + k); } catch (e) { return json({ error: 'busy' }, 502, cors); } if (!rec || rec.g && !rec.h) return json({ error: 'That account no longer exists.' }, 404, cors);
    await env.ALERTS.delete('rs:' + id); rec = await setCred(k, rec, nc); await env.ALERTS.delete('af:' + k); return json(await signedIn(env, rec, k, {}), 200, cors);
  }
  if (p === '/auth/claim') {           /* the sign-up tab that sent the link picks up its session once the link was opened */
    const id = String(b.id || ''); if (!/^[a-f0-9]{24}$/.test(id)) return json({ error: 'bad request' }, 400, cors);
    const k = await env.ALERTS.get('rk:' + id), st = await env.ALERTS.get('v:' + id); if (!k || (st !== 'ok' && st !== 'done')) return json({ ok: false }, 200, cors);
    let rec; try { rec = await dbGet(env, 'users/' + k); } catch (e) { return json({ error: 'busy' }, 502, cors); } if (!rec) return json({ ok: false }, 200, cors);
    return json(await signedIn(env, rec, k, {}), 200, cors);
  }
  /* everything below needs a real (fully signed-in) session */
  const tp = await userTokOk(env, b.tok); if (!tp || tp.p) return json({ error: 'sign in again' }, 401, cors);
  const k = tp.k; let rec; try { rec = await dbGet(env, 'users/' + k); } catch (e) { return json({ error: 'busy' }, 502, cors); }
  if (!rec || !rec.sv) return json({ error: 'sign in again' }, 401, cors);
  if (p === '/auth/forget') { await env.ALERTS.delete('au:' + k); await env.ALERTS.delete('sec:' + k); return json({ ok: true }, 200, cors); }
  if (p === '/auth/check' || p === '/auth/passwd') {
    if (!keyOk(b.key)) return json({ error: 'bad request' }, 400, cors); if (await locked(k)) return tooMany;
    let row = null; try { row = JSON.parse(await env.ALERTS.get('au:' + k) || 'null'); } catch (e) {}
    if (!row || !cteq(te.encode(row.V), te.encode(await verifier(env, k, b.key)))) return bad(k);
    await env.ALERTS.delete('af:' + k);
    if (p === '/auth/check') return json({ ok: true }, 200, cors);
    const nc = await newCred(); if (!nc) return json({ error: 'bad request' }, 400, cors);
    const nr = await setCred(k, rec, nc); return json({ ok: true, tok: await userTok(env, k, nr.n, false) }, 200, cors);
  }
  return json({ error: 'not found' }, 404, cors);
}

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || '';
    const cors = { 'Access-Control-Allow-Origin': ORIGINS.includes(origin) ? origin : ORIGINS[0], 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS', Vary: 'Origin' };
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (!ORIGINS.includes(origin)) { if (req.method !== 'GET' || new URL(req.url).pathname !== '/') await alertOut(req, env, origin); return json({ error: 'forbidden' }, 403, cors); }
    if (new URL(req.url).pathname === '/alerts') { const l = env.ALERTS ? JSON.parse((await env.ALERTS.get('a')) || '[]') : []; return json({ alerts: l }, 200, cors); }
    /* per-visitor limits so nobody can burn the free VirusTotal quota (counted per minute in Cloudflare's cache) */
    const path0 = new URL(req.url).pathname, ip = req.headers.get('CF-Connecting-IP') || 'x', lim = { '/file': 30, '/analysis': 40, '/upload': 4, '/ping': 30, '/giphy': 30, '/cloud': 20, '/ai/chat/completions': 60, '/ai/models': 10 , '/ai/keys': 10, '/fb/check': 6, '/verify/send': 6, '/verify/check': 20, '/verify/poll': 40, '/verify/ping': 20, '/verify/fb': 20, '/staff/params': 30, '/staff/login': 10, '/staff/google': 10, '/staff/me': 30, '/auth/login': 14, '/auth/check': 14, '/auth/passwd': 6, '/auth/google': 14, '/auth/reset': 6, '/auth/claim': 20, '/auth/forget': 6, '/sec/claim': 10, '/sec/totp/check': 20, '/sec/alert': 20, '/sec/totp/new': 10, '/sec/totp/on': 10, '/sec/totp/off': 10, '/sec/alerts': 20, '/sec/pk/challenge': 20, '/sec/pk/verify': 20, '/sec/pk/new': 10, '/sec/pk/add': 10, '/sec/pk/off': 10 }[path0];
    if (lim) {
      const key = new Request('https://rl.local/' + path0 + '/' + ip + '/' + Math.floor(Date.now() / 60000)), c = typeof caches !== 'undefined' && caches.default;
      if (c) { const hit = await c.match(key); const n = hit ? +(await hit.text()) || 0 : 0; if (n >= lim) return json({ error: 'slow down' }, 429, { ...cors, 'Retry-After': '60' }); await c.put(key, new Response(String(n + 1), { headers: { 'Cache-Control': 'max-age=70' } })); }
    }
    if (new URL(req.url).pathname === '/ping') return json({ ok: true, keyed: !!env.VT_KEY, giphy: !!env.GIPHY_KEY, ai: !!keysOf(env).length }, 200, cors);   /* for the System panel: no VirusTotal lookup is used */
    const u = new URL(req.url);
    if (u.pathname === '/giphy') return giphy(u, env, cors);
    if (u.pathname === '/cloud') return cloud(req, u, env, cors);
    if (u.pathname === '/ai/models' || u.pathname === '/ai/keys' || (u.pathname === '/ai/chat/completions' && req.method === 'POST')) return ai(req, u, env, cors).catch(() => json({ error: 'busy, try again' }, 502, cors));
    if (u.pathname === '/fb/check') return fbCheck(req, env, cors);
    if (u.pathname.startsWith('/sec/')) return secApi(req, u, env, cors).catch(() => json({ error: 'busy, try again' }, 502, cors));
    if (u.pathname.startsWith('/auth/')) return authApi(req, u, env, cors).catch(() => json({ error: 'busy, try again' }, 502, cors));
    if (u.pathname.startsWith('/staff/')) return staffApi(req, u, env, cors).catch(() => json({ error: 'busy, try again' }, 502, cors));
    if (u.pathname.startsWith('/verify/')) return verifyLink(req, u, env, cors).catch(() => json({ error: 'busy, try again' }, 502, cors));
    if (!env.VT_KEY) return json({ error: 'not configured' }, 503, cors);
    const h = { 'x-apikey': env.VT_KEY };
    try {
      if (u.pathname === '/file') {                                  // GET /file?hash=<sha256>
        const hash = u.searchParams.get('hash') || ''; if (!/^[a-f0-9]{64}$/i.test(hash)) return json({ error: 'bad hash' }, 400, cors);
        const r = await fetch(VT + '/files/' + hash, { headers: h });
        if (r.status === 404) return json({ unknown: true }, 200, cors);
        if (!r.ok) return json({ error: 'upstream ' + r.status }, 502, cors);
        const d = await r.json(), s = (d.data && d.data.attributes && d.data.attributes.last_analysis_stats) || {};
        return json({ malicious: s.malicious || 0, suspicious: s.suspicious || 0, harmless: s.harmless || 0, undetected: s.undetected || 0 }, 200, cors);
      }
      if (u.pathname === '/upload' && req.method === 'POST') {       // POST /upload  (multipart "file", up to 32 MB)
        const len = +req.headers.get('content-length') || 0; if (len > 33 * 1024 * 1024) return json({ error: 'too big' }, 413, cors);
        const r = await fetch(VT + '/files', { method: 'POST', headers: h, body: await req.formData() });
        if (!r.ok) return json({ error: 'upstream ' + r.status }, 502, cors);
        const d = await r.json(); return json({ id: d.data && d.data.id }, 200, cors);
      }
      if (u.pathname === '/analysis') {                              // GET /analysis?id=<analysis id>
        const id = u.searchParams.get('id') || ''; if (!/^[A-Za-z0-9=_-]{10,200}$/.test(id)) return json({ error: 'bad id' }, 400, cors);
        const r = await fetch(VT + '/analyses/' + id, { headers: h }); if (!r.ok) return json({ error: 'upstream ' + r.status }, 502, cors);
        const d = await r.json(), a = d.data && d.data.attributes || {}, s = a.stats || {};
        return json({ done: a.status === 'completed', malicious: s.malicious || 0, suspicious: s.suspicious || 0 }, 200, cors);
      }
    } catch (e) { return json({ error: 'failed' }, 502, cors); }
    return json({ error: 'not found' }, 404, cors);
  }
};
