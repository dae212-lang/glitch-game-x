/* Glitch Game X database: a Firebase-style "name.json" API on Cloudflare D1.
   /main/<name>.json and /backup/<name>.json are two separate D1 databases. GET, PUT, PATCH (multi-location update) and DELETE work like the old Firebase address, so the site's sync code is unchanged.
   Only glitchgamex.com may call it, bodies are size-capped, and writes are rate-limited per visitor. */
const ORIGINS = ['https://glitchgamex.com', 'https://www.glitchgamex.com'];
const MAX = 1600000, SEG = /^[^.\/#$\[\]\s][^\/#$\[\]]{0,199}$/;
const out = (body, status, cors) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status: status || 200, headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'no-store' } });
async function limited(req, key, lim) {
  const c = typeof caches !== 'undefined' && caches.default; if (!c) return false;
  const ip = req.headers.get('CF-Connecting-IP') || 'x', k = new Request('https://rl.db/' + key + '/' + ip + '/' + Math.floor(Date.now() / 60000)), hit = await c.match(k), n = hit ? +(await hit.text()) || 0 : 0;
  if (n >= lim) return true; await c.put(k, new Response(String(n + 1), { headers: { 'Cache-Control': 'max-age=70' } })); return false;
}
function setPath(root, path, val) {
  const seg = path.split('/'); if (!seg.length || seg.some(s => !SEG.test(s))) throw new Error('bad path');
  const stack = []; let o = root;
  for (let i = 0; i < seg.length - 1; i++) { if (o[seg[i]] === null || typeof o[seg[i]] !== 'object' || Array.isArray(o[seg[i]])) { if (val === null) return; o[seg[i]] = {}; } stack.push([o, seg[i]]); o = o[seg[i]]; }
  const last = seg[seg.length - 1]; if (val === null) delete o[last]; else o[last] = val;
  for (let i = stack.length - 1; i >= 0; i--) { const [p, k] = stack[i]; if (p[k] && typeof p[k] === 'object' && !Object.keys(p[k]).length) delete p[k]; else break; }      /* like Firebase, empty branches disappear */
}
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
async function sign(env, t) { const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.PASS_KEY || ''), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']); return hex(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode('p' + t))); }
async function goodPass(env, p) { if (!env.PASS_KEY) return true; const [t, h] = String(p || '').split('.'); if (!/^\d{10,14}$/.test(t || '') || !h || Date.now() - +t > 600000 || +t > Date.now() + 60000) return false; return (await sign(env, t)) === h; }
/* ---- who is writing? Two signed sessions can come with a write: X-Staff (staff) and X-User (a signed-in account, made by the sign-in Worker after it checked the password on the server). ---- */
const hmacHex = async (secret, msg) => hex(await crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), new TextEncoder().encode(msg)));
async function signed(secret, prefix, tok) {
  const a = String(tok || '').split('.'); if (!secret || a.length !== 2 || !/^[\w-]{10,400}$/.test(a[0]) || (await hmacHex(secret, prefix + a[0])) !== a[1]) return null;
  try { const j = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(a[0].replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(a[0].length / 4) * 4, '=')), c => c.charCodeAt(0)))); return j && j.e > Date.now() ? j : null; } catch (e) { return null; }
}
async function staffOk(env, tok) { if (!env.STAFF_SIGN) return true; return !!(await signed(env.STAFF_SIGN, 'staff|', tok)); }
const same = (a, b) => { a = String(a || ''); b = String(b || ''); if (!a || a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
async function actorOf(env, req) {
  return { staff: await staffOk(env, req.headers.get('X-Staff')), svc: same(env.SVC_KEY, req.headers.get('X-Svc')), tp: env.USER_SIGN && req.headers.get('X-User') ? await signed(env.USER_SIGN, 'user|', req.headers.get('X-User')) : null };
}
/* The rules for the shared doc. A change the writer may not make is put back as it was stored (the write still answers OK, so a tampered browser just sees nothing change). */
const SECS = ['users', 'games', 'votes', 'gone', 'bans', 'profiles', 'follows', 'sys', 'plays', 'comments', 'reports', 'favs', 'stf', 'beta', 'act'], DEEP = ['votes', 'favs', 'plays', 'comments'], STAFFONLY = ['bans', 'sys', 'stf'];
const ukey = n => String(n || '').trim().toLowerCase(), J = JSON.stringify, isO = x => !!x && typeof x === 'object' && !Array.isArray(x), keysOf = o => isO(o) ? Object.keys(o) : [];
function guard(env, old, nw, act, touch) {
  if (act.staff || act.svc) return 0;
  const U = (old && old.users) || {}, G = (old && old.games) || {}, STRICT = !!env.AUTH_STRICT;
  let SN; try { SN = new Set(JSON.parse(env.STAFF_NAMES || '[]')); } catch (e) { SN = new Set(); }
  const enforced = k => SN.has(k) || !!(U[k] && (U[k].sv || STRICT));
  const tk = act.tp && !act.tp.p && U[act.tp.k] && act.tp.i >= (U[act.tp.k].tv || 0) ? act.tp.k : null;      /* the signed-in account, if the session is real and not older than the last password change */
  const okFor = k => !SN.has(k) && (tk === k || !enforced(k));      /* may this writer act for account k? staff names always need a staff session */
  const gameOk = gid => { const a = G[gid] && G[gid].a; return a ? okFor(a) : true; };
  const modq = !!(old && old.sys && old.sys.modq && old.sys.modq.off), CRED = ['n', 's', 'i', 'h', 'e', 'g', 't'];
  const decide = (sec, ids, ov, nv) => {
    const id = ids[0];
    if (STAFFONLY.includes(sec)) return false;
    if (sec === 'users') { if (nv && !!nv.sv !== !!(ov && ov.sv)) return false; if (!nv) return tk === id; if (ov && CRED.some(f => J(ov[f]) !== J(nv[f]))) return tk === id; return okFor(id); }
    if (sec === 'profiles' || (sec === 'act' && !id.startsWith('g:'))) return okFor(id);
    if (sec === 'act') return nv === undefined || Number.isFinite(nv);
    if (sec === 'beta') return okFor(id) && (nv === undefined || (isO(nv) && nv.s === 0));
    if (sec === 'games') { if (ov && nv && ov.a !== nv.a) return false; if (ov && ov.pq && !(nv && nv.pq)) return false; if (!ov && nv && modq && !nv.pq) nv.pq = 1; return okFor((ov || nv).a); }
    if (sec === 'follows') { const [a, b] = id.split('|'); return okFor(a) || (nv === undefined && okFor(b)); }
    if (sec === 'reports') return ov === undefined && isO(nv) && okFor(ukey(nv.by));
    if (sec === 'gone') { if (nv === undefined) return false; return id.startsWith('usr-') ? okFor(id.slice(4)) : gameOk(id); }
    if (sec === 'plays') return nv === undefined ? gameOk(id) : Number.isFinite(nv) && nv >= (ov || 0);
    if (sec === 'votes' || sec === 'favs') return okFor(ids[1]) || (nv === undefined && gameOk(id));
    if (sec === 'comments') { const c = ov || nv; if (!isO(c)) return false; if (ov && nv && ov.u !== nv.u) return false; return okFor(ukey(c.u)) || (isO(nv) && nv.x === 1 && gameOk(id)); }
    return false;
  };
  const get = (o, sec, ids) => { let v = o && o[sec]; for (const i of ids) v = isO(v) ? v[i] : undefined; return v; };
  const put = (sec, ids, v) => { const p = [sec, ...ids]; let o = nw; for (let i = 0; i < p.length - 1; i++) { if (!isO(o[p[i]])) { if (v === undefined) return; o[p[i]] = {}; } o = o[p[i]]; } const l = p[p.length - 1]; if (v === undefined) delete o[l]; else o[l] = v; if (v === undefined && p.length === 3 && !keysOf(nw[sec][ids[0]]).length) delete nw[sec][ids[0]]; };
  let rev = 0;
  const check = (sec, ids) => { const ov = get(old, sec, ids), nv = get(nw, sec, ids); if (ov === nv || J(ov) === J(nv)) return; if (!decide(sec, ids, ov, nv)) { put(sec, ids, ov); rev++; } };
  for (const sec of SECS) {
    const want = touch ? touch[sec] : '*'; if (!want) continue;
    if (nw[sec] !== undefined && !isO(nw[sec])) { if (old && old[sec] !== undefined) nw[sec] = old[sec]; else delete nw[sec]; rev++; continue; }
    const O = old && old[sec], N = nw[sec], ids = want === '*' ? new Set([...keysOf(O), ...keysOf(N)]) : want;
    for (const id of ids) {
      if (!DEEP.includes(sec)) { check(sec, [id]); continue; }
      const oo = O && O[id], nn = N && N[id];
      if (nn !== undefined && !isO(nn)) { put(sec, [id], oo); rev++; continue; }
      for (const l of new Set([...keysOf(oo), ...keysOf(nn)])) check(sec, [id, l]);
    }
  }
  for (const k of keysOf(nw)) if (k !== 'v' && !SECS.includes(k)) { const ov = old && old[k]; if (J(nw[k]) !== J(ov)) { if (ov === undefined) delete nw[k]; else nw[k] = ov; rev++; } }      /* the shared AI key and anything unknown: staff only */
  return rev;
}
/* which sections and ids a PATCH touches, so the check looks only there */
function touchOf(sub, keys) { const t = {}; for (const k of keys) { const p = ((sub ? sub + '/' : '') + k).split('/'); if (!SECS.includes(p[0])) continue; if (p.length === 1) t[p[0]] = '*'; else if (t[p[0]] !== '*') (t[p[0]] = t[p[0]] || new Set()).add(p[1]); } return t; }
const isNew = (doc, path) => { const s = path.split('/'); return s[0] === 'users' && s.length >= 2 && !(doc[s[0]] && doc[s[0]][s[1]]); };
function newIds(a, b) { const r = []; for (const k of ['users']) { const x = (a && a[k]) || {}, y = (b && b[k]) || {}; if (y && typeof y === 'object') for (const id of Object.keys(y)) if (!x[id]) r.push(k + '/' + id); } return r; }
const fbBases = env => String(env.FB_URLS || '').split(/[\s,]+/).map(x => x.split('|')).filter(([u]) => /^https:\/\/[a-z0-9-]+\.(firebaseio\.com|firebasedatabase\.app)$/.test(u));
/* off switch: staff can turn the Firebase mirror off in the System panel (sys.fbmir.off in the main doc); checked at most every 30 s */
let FBOFF = false, FBOFFT = 0, OFF = new Set();
const fbRefresh = async env => { if (Date.now() - FBOFFT < 30000) return; FBOFFT = Date.now(); try { const r = await env.MAIN.prepare("SELECT json_extract(body, '$.sys') AS s FROM docs WHERE name = 'glitchgamez'").first(); const sy = r && r.s ? JSON.parse(r.s) : {}; OFF = new Set(Object.keys(sy).filter(k => sy[k] && sy[k].off === 1)); FBOFF = OFF.has('fbmir'); } catch (e) {} };
const fbAll = (env, name) => { const b = fbBases(env).filter(([u]) => !FBPROJ.some(([id, p]) => OFF.has(id) && u.includes(p))); if (FBOFF || !b.length) return []; let h = 0; for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0; const i = h % b.length; return [...b.slice(i), ...b.slice(0, i)].map(([u, a]) => u + '/pieces/' + name + '.json' + ((a || env.FB_AUTH) ? '?auth=' + encodeURIComponent(a || env.FB_AUTH) : '')); };
const fbUrl = (env, name) => fbAll(env, name)[0] || null;
const FBPROJ = [['fb1', 'glitchgamez-5ca1d'], ['fb2', 'glitchgamez-backup-95a0e'], ['fb3', 'sky-database-9ed8d']];      /* staff can switch each Firebase and each D1 off in the System panel (sys.<id>.off) */
const fbAllD = env => [['d1f1', env.FB1], ['d1f2', env.FB2], ['d1f3', env.FB3], ['d1f4', env.FB4], ['d1f5', env.FB5]].filter(x => x[1]);
const fbd = env => fbAllD(env).filter(x => !OFF.has(x[0])).map(x => x[1]);      /* extra D1 databases: fallbacks for pieces when Firebase cannot take them */
const hs = x => { let h = 0; for (const c of x) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
const isPiece = n => /^gc[A-Za-z0-9]+_[a-z0-9]{1,3}$/.test(n);
export default {
  async fetch(req, env, ctx) {
    const origin = req.headers.get('Origin') || '', cors = { 'Access-Control-Allow-Origin': ORIGINS.includes(origin) ? origin : ORIGINS[0], 'Access-Control-Allow-Headers': 'content-type,accept,x-pass,x-staff,x-user', 'Access-Control-Allow-Methods': 'GET,PUT,PATCH,DELETE,OPTIONS', Vary: 'Origin' };
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    const u = new URL(req.url);
    if (u.pathname === '/sys') { await fbRefresh(env); return out({ off: [...OFF] }, 200, cors); }      /* which modules staff switched off (names only), for the other Workers */
    if (u.pathname === '/ping') {
      const want = !!u.searchParams.get('fb') && ORIGINS.includes(origin);      /* the detailed health report is for the site only */
      const t1 = () => Date.now();
      const fb = want ? await Promise.all(fbBases(env).map(async ([base, a]) => { const k = a || env.FB_AUTH; let st = 0; const t0 = t1(); try { st = (await fetch(base + '/pieces/gcprobe0_a.json' + (k ? '?auth=' + encodeURIComponent(k) : ''))).status; } catch (e) {} return { db: base.replace(/^https:\/\//, '').split('.')[0], secret: !!k, status: st, ms: t1() - t0 }; })) : undefined;
      const d1 = want ? Object.fromEntries(await Promise.all([['main', env.MAIN], ['backup', env.BACKUP], ['fb1', env.FB1], ['fb2', env.FB2], ['fb3', env.FB3], ['fb4', env.FB4], ['fb5', env.FB5]].map(async ([n, d]) => { let ok = false; const t0 = t1(); try { if (d) { await d.prepare('SELECT 1').first(); ok = true; } } catch (e) {} return [n, { ok, ms: t1() - t0 }]; }))) : undefined;
      let snap; if (want) { try { const r = await env.BACKUP.prepare('SELECT MAX(day) AS d FROM snaps').first(); snap = (r && r.d) || null; } catch (e) { snap = null; } }
      return out({ ok: true, main: !!env.MAIN, backup: !!env.BACKUP, fb, d1, snap, push: want ? !!(env.VAPID_PRIVATE && env.VAPID_PUBLIC) : undefined, turnstile: want ? !!env.TURNSTILE_SECRET : undefined }, 200, cors);
    }
    if (!ORIGINS.includes(origin)) return out({ error: 'forbidden' }, 403, cors);
    if (u.pathname === '/turnstile' && req.method === 'POST') {
      if (await limited(req, 't', 20)) return out({ error: 'slow down' }, 429, cors);
      let b = {}; try { b = await req.json(); } catch (e) {}
      if (b.gtoken && typeof b.gtoken === 'string' && b.gtoken.length < 4096) {
        let j = null; try { j = await (await fetch('https://oauth2.googleapis.com/tokeninfo?access_token=' + encodeURIComponent(b.gtoken))).json(); } catch (e) {}
        const CID = '628507540590-atgd4tnjgkk714mj68mqhusavo997hhc.apps.googleusercontent.com';
        if (!j || (j.aud !== CID && j.azp !== CID) || String(j.email_verified) !== 'true' || !j.sub) return out({ error: 'failed' }, 403, cors);
        const t = String(Date.now()); return out({ pass: t + '.' + await sign(env, t) }, 200, cors);
      } if (!b.token || typeof b.token !== 'string' || b.token.length > 4096 || !env.TURNSTILE_SECRET) return out({ error: 'bad' }, 400, cors);
      const f = new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: b.token, remoteip: req.headers.get('CF-Connecting-IP') || '' });
      let v = {}; try { v = await (await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: f })).json(); } catch (e) {}
      if (!v.success) return out({ error: 'failed' }, 403, cors);
      const t = String(Date.now()); return out({ pass: t + '.' + await sign(env, t) }, 200, cors);
    }
    if (u.pathname.startsWith('/push/') && req.method === 'POST') {
      if (await limited(req, 'p', 40)) return out({ error: 'slow down' }, 429, cors);
      let b = {}; try { b = await req.json(); } catch (e) {}
      const uk = String(b.u || ''); if (!/^[a-z0-9_]{3,40}$/.test(uk) || !env.MAIN || !env.VAPID_PRIVATE) return out({ error: 'bad' }, 400, cors);
      const OKH = /^https:\/\/(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9.-]+\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)\/[^\s]{5,500}$/;
      const load = async () => { const r = await env.MAIN.prepare("SELECT body, v FROM docs WHERE name = 'pushsubs'").first(); return { d: r ? JSON.parse(r.body) : {}, v: r ? r.v : 0, has: !!r }; };
      const save = async (d, v, has) => { const s = JSON.stringify(d); const x = has ? await env.MAIN.prepare("UPDATE docs SET body = ?, v = v + 1, t = ? WHERE name = 'pushsubs' AND v = ?").bind(s, Date.now(), v).run() : await env.MAIN.prepare("INSERT OR IGNORE INTO docs (name, body, v, t) VALUES ('pushsubs', ?, 1, ?)").bind(s, Date.now()).run(); return !!(x.meta && x.meta.changes); };
      const b64 = x => btoa(String.fromCharCode(...new Uint8Array(x))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), enc = s => b64(new TextEncoder().encode(s));
      if (u.pathname === '/push/sub') {
        const ep = String(b.e || ''); if (!OKH.test(ep)) return out({ error: 'bad endpoint' }, 400, cors);
        for (let i = 0; i < 6; i++) { const { d, v, has } = await load(); if (!d[uk] && Object.keys(d).length > 4000) return out({ error: 'full' }, 507, cors); d[uk] = [...(d[uk] || []).filter(x => x !== ep), ep].slice(-5); if (await save(d, v, has)) return out({ ok: true }, 200, cors); await new Promise(r => setTimeout(r, 20 + Math.random() * 80)); }
        return out({ error: 'busy' }, 409, cors);
      }
      if (u.pathname === '/push/off') { const ep = String(b.e || ''); for (let i = 0; i < 6; i++) { const { d, v, has } = await load(); if (!d[uk]) return out({ ok: true }, 200, cors); d[uk] = d[uk].filter(x => x !== ep); if (!d[uk].length) delete d[uk]; if (await save(d, v, has)) return out({ ok: true }, 200, cors); } return out({ error: 'busy' }, 409, cors); }
      if (u.pathname === '/push/send') {
        const ck = new Request('https://rl.db/pt/' + uk + '/' + Math.floor(Date.now() / 120000)), cc = caches.default;
        if (await cc.match(ck)) return out({ sent: 0, wait: true }, 200, cors); await cc.put(ck, new Response('1', { headers: { 'Cache-Control': 'max-age=130' } }));
        const { d, v, has } = await load(), eps = d[uk] || []; if (!eps.length) return out({ sent: 0 }, 200, cors);
        const key = await crypto.subtle.importKey('jwk', JSON.parse(env.VAPID_PRIVATE), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']); let sent = 0; const dead = [];
        for (const ep of eps) { try {
          const head = enc(JSON.stringify({ typ: 'JWT', alg: 'ES256' })) + '.' + enc(JSON.stringify({ aud: new URL(ep).origin, exp: Math.floor(Date.now() / 1000) + 43200, sub: 'https://glitchgamex.com' }));
          const sig = b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(head)));
          const r = await fetch(ep, { method: 'POST', headers: { Authorization: 'vapid t=' + head + '.' + sig + ', k=' + env.VAPID_PUBLIC, TTL: '86400' } });
          if (r.status === 404 || r.status === 410) dead.push(ep); else if (r.ok) sent++; } catch (e) {} }
        if (dead.length) for (let i = 0; i < 4; i++) { const L = await load(); L.d[uk] = (L.d[uk] || []).filter(x => !dead.includes(x)); if (!L.d[uk].length) delete L.d[uk]; if (await save(L.d, L.v, L.has)) break; }
        return out({ sent }, 200, cors);
      }
      return out({ error: 'not found' }, 404, cors);
    }
    const m = /^\/(main|backup)\/([A-Za-z0-9_-]{1,40})((?:\/[^\/]{1,200}){0,12})\.json$/.exec(u.pathname); if (!m) return out({ error: 'not found' }, 404, cors);
    await fbRefresh(env);
    const db = m[1] === 'main' ? env.MAIN : env.BACKUP, name = m[2], sub = m[3].replace(/^\//, ''); if (!db) return out({ error: 'not configured' }, 503, cors);
    if (sub && sub.split('/').some(x => !SEG.test(decodeURIComponent(x)))) return out({ error: 'bad path' }, 400, cors);
    const write = req.method !== 'GET'; if (await limited(req, write ? 'w' : 'r', write ? 240 : 480)) return out({ error: 'slow down' }, 429, { ...cors, 'Retry-After': '30' });
    /* read, change, write back only if nobody else wrote in between (a version number), and try again if someone did */
    const mutate = async (fn, gd) => {
      for (let at = 0; at < 10; at++) {
        if (at) await new Promise(r => setTimeout(r, 15 + Math.random() * 60 * at));
        const r = await db.prepare('SELECT body, v FROM docs WHERE name = ?').bind(name).first(); let doc = r ? JSON.parse(r.body) : {}; if (!doc || typeof doc !== 'object' || Array.isArray(doc)) doc = {};
        const before = gd ? JSON.parse(r ? r.body : '{}') : null; fn(doc); if (gd) guard(env, before && typeof before === 'object' ? before : {}, doc, gd.act, gd.touch); const s = JSON.stringify(doc); if (s.length > MAX * 2) return 413;
        const res = r ? await db.prepare('UPDATE docs SET body = ?, v = v + 1, t = ? WHERE name = ? AND v = ?').bind(s, Date.now(), name, r.v).run() : await db.prepare('INSERT OR IGNORE INTO docs (name, body, v, t) VALUES (?, ?, 1, ?)').bind(name, s, Date.now()).run();
        if (res.meta && res.meta.changes) return 200;
      }
      return 409;
    };
    const gate = name === 'glitchgamez' && write && req.method !== 'DELETE', pass = gate ? await goodPass(env, req.headers.get('X-Pass')) : true, NEED = () => { const e = new Error('verify'); e.verify = true; throw e; };
    const guarded = name === 'glitchgamez' && write, act = guarded ? await actorOf(env, req) : null, pass2 = gate && act.svc ? true : pass;      /* the shared doc: every write is checked against the signed sessions (staff, signed-in account, or the sign-in Worker itself) */
    if (name.startsWith('scores_') && write && (req.method !== 'PUT' || !sub || sub.includes('/'))) return out({ error: 'not allowed' }, 405, cors);
    try {
      if (req.method === 'GET') {
        const r = await db.prepare('SELECT body FROM docs WHERE name = ?').bind(name).first();
        if (!r) { if (!sub && isPiece(name) && m[1] === 'main' && await db.prepare('SELECT 1 AS x FROM docs WHERE name = ?').bind('~del:' + name).first().catch(() => null)) return out('null', 200, cors); if (!sub && isPiece(name)) for (const fu of fbAll(env, name)) { try { const f = await fetch(fu); const t = f.ok ? await f.text() : 'null'; if (t && t !== 'null') return out(t, 200, cors); } catch (e) {} } if (!sub && isPiece(name) && m[1] === 'main') for (const d of fbd(env)) { try { const x = await d.prepare('SELECT body FROM docs WHERE name = ?').bind(name).first(); if (x) return out(x.body, 200, cors); } catch (e) {} } return out('null', 200, cors); }
        let v = JSON.parse(r.body); for (const k of sub ? sub.split('/').map(decodeURIComponent) : []) { v = v && typeof v === 'object' ? v[k] : undefined; }
        if (v === undefined) return out('null', 200, cors);
        if (u.searchParams.get('shallow') === 'true') return out(v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).map(k => [k, true])) : v, 200, cors);
        return out(sub ? JSON.stringify(v) : r.body, 200, cors);
      }
      if (req.method === 'DELETE') { if (guarded && !sub && !act.staff && !act.svc) return out({ error: 'not allowed' }, 403, cors); if (!sub) { await db.prepare('DELETE FROM docs WHERE name = ?').bind(name).run(); if (m[1] === 'main' && isPiece(name)) await db.prepare("INSERT OR REPLACE INTO docs (name, body, v, t) VALUES (?, '1', 1, ?)").bind('~del:' + name, Date.now()).run().catch(() => {});      /* remembers the delete: the Firebase copy cannot be removed, so reads skip it */
          if (m[1] === 'main' && isPiece(name)) await Promise.all(fbAllD(env).map(x => x[1]).map(d => d.prepare('DELETE FROM docs WHERE name = ?').bind(name).run().catch(() => {})));      /* Firebase pieces are write-once and cannot be removed */
          return out('null', 200, cors); } const c = await mutate(d => setPath(d, sub, null), guarded && { act, touch: touchOf('', [sub]) }); return out(c === 200 ? 'null' : { error: c === 413 ? 'too big' : 'busy, try again' }, c, cors); }
      if ((+req.headers.get('content-length') || 0) > MAX) return out({ error: 'too big' }, 413, cors);
      let txt = await req.text(), txt2 = null; if (txt.length > MAX) return out({ error: 'too big' }, 413, cors);
      let body; try { body = JSON.parse(txt); } catch (e) { return out({ error: 'bad json' }, 400, cors); }
      if (name.startsWith('scores_') && !(body && typeof body === 'object' && typeof body.n === 'string' && body.n.length <= 24 && Number.isFinite(body.s) && body.s >= 0 && body.s <= 1e12 && Object.keys(body).length <= 3)) return out({ error: 'invalid' }, 400, cors);
      if (req.method === 'PUT') {
        if (!sub) {
          if (name === 'glitchgamez' && !(body && typeof body === 'object' && 'v' in body)) return out({ error: 'invalid' }, 400, cors);
          if (name.endsWith('-rev') && typeof body !== 'number') return out({ error: 'invalid' }, 400, cors);
          if (body === null) { await db.prepare('DELETE FROM docs WHERE name = ?').bind(name).run(); return out('null', 200, cors); }
          if (gate && !pass2) { const r0 = await db.prepare('SELECT body FROM docs WHERE name = ?').bind(name).first(); if (newIds(r0 ? JSON.parse(r0.body) : {}, body).length) NEED(); }
          if (guarded && body && typeof body === 'object') { const r1 = await db.prepare('SELECT body FROM docs WHERE name = ?').bind(name).first(); let st = {}; try { st = r1 ? JSON.parse(r1.body) : {}; } catch (e) {} if (guard(env, st, body, act, null)) txt2 = J(body); }
          if (m[1] === 'main' && isPiece(name)) await db.prepare('DELETE FROM docs WHERE name = ?').bind('~del:' + name).run().catch(() => {});
          if (m[1] === 'main' && isPiece(name) && fbUrl(env, name)) {      /* Firebase is the main store for pieces (write-once rules); D1 only takes a piece when Firebase cannot */
            let saved = false, clash = false;
            for (const fu of fbAll(env, name)) {
              try {
                const f = await fetch(fu, { method: 'PUT', body: txt }); if (f.ok) { saved = true; break; }
                const g = await (await fetch(fu)).json().catch(() => null);
                if (g) { if (JSON.stringify(g) === JSON.stringify(body)) saved = true; else clash = true; break; }      /* already there: same content counts as saved, a changed piece cannot overwrite it */
              } catch (e) {}
            }
            if (saved) { await db.prepare('DELETE FROM docs WHERE name = ?').bind(name).run().catch(() => {}); return out(txt, 200, cors); }
            const fd = fbd(env);
            if (!clash && fd.length) { try { await fd[hs(name) % fd.length].prepare('INSERT INTO docs (name, body, v, t) VALUES (?1, ?2, 1, ?3) ON CONFLICT(name) DO UPDATE SET body = ?2, v = v + 1, t = ?3').bind(name, JSON.stringify(body), Date.now()).run(); await db.prepare('DELETE FROM docs WHERE name = ?').bind(name).run().catch(() => {}); return out(txt, 200, cors); } catch (e) {} }
          }
          await db.prepare('INSERT INTO docs (name, body, v, t) VALUES (?1, ?2, 1, ?3) ON CONFLICT(name) DO UPDATE SET body = ?2, v = v + 1, t = ?3').bind(name, txt2 || JSON.stringify(body), Date.now()).run(); return out(txt, 200, cors);
        }
        const c = await mutate(d => { if (gate && !pass2 && body !== null && isNew(d, sub)) NEED(); setPath(d, sub, body); }, guarded && { act, touch: touchOf('', [sub]) }); return out(c === 200 ? txt : { error: c === 413 ? 'too big' : 'busy, try again' }, c, cors);
      }
      if (req.method === 'PATCH') {      /* multi-location update: { "games/abc": {...}, "votes/x": null } changes only those records, so two devices writing at once do not overwrite each other */
        if (!body || typeof body !== 'object' || Array.isArray(body)) return out({ error: 'invalid' }, 400, cors);
        const c = await mutate(d => { for (const k of Object.keys(body)) { if (gate && !pass2 && body[k] !== null && isNew(d, (sub ? sub + '/' : '') + k)) NEED(); setPath(d, (sub ? sub + '/' : '') + k, body[k]); } }, guarded && { act, touch: touchOf(sub, Object.keys(body)) }); return out(c === 200 ? txt : { error: c === 413 ? 'too big' : 'busy, try again' }, c, cors);
      }
    } catch (e) { if (e && e.verify) return out({ error: 'verify' }, 403, cors); return out({ error: 'failed' }, 500, cors); }
    return out({ error: 'not allowed' }, 405, cors);
  },
  /* once a day: copy the site data from the main database into a "snaps" table in the backup database and keep the last 7 days (big-game pieces and scores are left out) */
  async scheduled(event, env) {
    const day = new Date().toISOString().slice(0, 10);
    await env.BACKUP.prepare('CREATE TABLE IF NOT EXISTS snaps (day TEXT NOT NULL, name TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY (day, name))').run();
    const rows = await env.MAIN.prepare("SELECT name, body FROM docs WHERE substr(name, 1, 2) != 'gc' AND substr(name, 1, 7) != 'scores_'").all();
    for (const r of rows.results || []) { try { await env.BACKUP.prepare('INSERT OR REPLACE INTO snaps (day, name, body) VALUES (?, ?, ?)').bind(day, r.name, r.body).run(); } catch (e) {} }
    await env.BACKUP.prepare('DELETE FROM snaps WHERE day <= ?').bind(new Date(Date.now() - 7 * 86400e3).toISOString().slice(0, 10)).run();
  }
};
