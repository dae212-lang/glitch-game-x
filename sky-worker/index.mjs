/* Sky database + realtime: a Firebase-style "name.json" API on Cloudflare D1.
   /main/<name>.json and /backup/<name>.json are Sky's own two D1 databases; /live is a WebSocket (Durable Object) that shares player positions in real time. GET, PUT, PATCH (multi-location update) and DELETE work like the old Firebase address, so the site's sync code is unchanged.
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
export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || '', cors = { 'Access-Control-Allow-Origin': ORIGINS.includes(origin) ? origin : ORIGINS[0], 'Access-Control-Allow-Headers': 'content-type,accept', 'Access-Control-Allow-Methods': 'GET,PUT,PATCH,POST,DELETE,OPTIONS', Vary: 'Origin' };
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    const u = new URL(req.url);
    if (u.pathname === '/ping') return out({ ok: true, main: !!env.MAIN, backup: !!env.BACKUP, live: !!env.HUB }, 200, cors);
    if (u.pathname === '/who') { if (!ORIGINS.includes(origin)) return out({ error: 'forbidden' }, 403, cors); return env.HUB.get(env.HUB.idFromName('sky')).fetch(new Request('https://hub/who')).then(async r => out(await r.text(), 200, cors)); }
    if (u.pathname === '/live') { if (!ORIGINS.includes(origin)) return out({ error: 'forbidden' }, 403, cors); if (req.headers.get('Upgrade') !== 'websocket') return out({ error: 'websocket only' }, 426, cors); return env.HUB.get(env.HUB.idFromName('sky')).fetch(req); }
    if (!ORIGINS.includes(origin)) return out({ error: 'forbidden' }, 403, cors);
    const m = /^\/(main|backup)\/([A-Za-z0-9_-]{1,40})((?:\/[^\/]{1,200}){0,12})\.json$/.exec(u.pathname); if (!m) return out({ error: 'not found' }, 404, cors);
    const db = m[1] === 'main' ? env.MAIN : env.BACKUP, name = m[2], sub = m[3].replace(/^\//, ''); if (!db) return out({ error: 'not configured' }, 503, cors);
    if (sub && sub.split('/').some(x => !SEG.test(decodeURIComponent(x)))) return out({ error: 'bad path' }, 400, cors);
    const write = req.method !== 'GET'; if (await limited(req, write ? 'w' : 'r', write ? 240 : 480)) return out({ error: 'slow down' }, 429, { ...cors, 'Retry-After': '30' });
    /* read, change, write back only if nobody else wrote in between (a version number), and try again if someone did */
    const mutate = async fn => {
      for (let at = 0; at < 10; at++) {
        if (at) await new Promise(r => setTimeout(r, 15 + Math.random() * 60 * at));
        const r = await db.prepare('SELECT body, v FROM docs WHERE name = ?').bind(name).first(); let doc = r ? JSON.parse(r.body) : {}; if (!doc || typeof doc !== 'object' || Array.isArray(doc)) doc = {};
        fn(doc); const s = JSON.stringify(doc); if (s.length > MAX * 2) return 413;
        const res = r ? await db.prepare('UPDATE docs SET body = ?, v = v + 1, t = ? WHERE name = ? AND v = ?').bind(s, Date.now(), name, r.v).run() : await db.prepare('INSERT OR IGNORE INTO docs (name, body, v, t) VALUES (?, ?, 1, ?)').bind(name, s, Date.now()).run();
        if (res.meta && res.meta.changes) return 200;
      }
      return 409;
    };
    try {
      if (req.method === 'GET') {
        const r = await db.prepare('SELECT body FROM docs WHERE name = ?').bind(name).first(); if (!r) return out('null', 200, cors);
        let v = JSON.parse(r.body); for (const k of sub ? sub.split('/').map(decodeURIComponent) : []) { v = v && typeof v === 'object' ? v[k] : undefined; }
        if (v === undefined) return out('null', 200, cors);
        const ob = u.searchParams.get('orderBy'), lim = +u.searchParams.get('limitToLast') || 0;
        if (ob && v && typeof v === 'object') {      /* Firebase-style leaderboard query: the top N children by one field */
          const f = JSON.parse(ob); const rows = Object.entries(v).filter(([, x]) => x && typeof x === 'object' && typeof x[f] === 'number').sort((a, b) => a[1][f] - b[1][f]);
          return out(Object.fromEntries(lim ? rows.slice(-lim) : rows), 200, cors);
        }
        if (u.searchParams.get('shallow') === 'true') return out(v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).map(k => [k, true])) : v, 200, cors);
        return out(sub ? JSON.stringify(v) : r.body, 200, cors);
      }
      if (req.method === 'DELETE') { if (!sub) { await db.prepare('DELETE FROM docs WHERE name = ?').bind(name).run(); return out('null', 200, cors); } const c = await mutate(d => setPath(d, sub, null)); return out(c === 200 ? 'null' : { error: c === 413 ? 'too big' : 'busy, try again' }, c, cors); }
      if ((+req.headers.get('content-length') || 0) > MAX) return out({ error: 'too big' }, 413, cors);
      const txt = await req.text(); if (txt.length > MAX) return out({ error: 'too big' }, 413, cors);
      let body; try { body = JSON.parse(txt); } catch (e) { return out({ error: 'bad json' }, 400, cors); }
      if (req.method === 'PUT') {
        if (!sub) {
                    if (body === null) { await db.prepare('DELETE FROM docs WHERE name = ?').bind(name).run(); return out('null', 200, cors); }
          await db.prepare('INSERT INTO docs (name, body, v, t) VALUES (?1, ?2, 1, ?3) ON CONFLICT(name) DO UPDATE SET body = ?2, v = v + 1, t = ?3').bind(name, JSON.stringify(body), Date.now()).run(); return out(txt, 200, cors);
        }
        const c = await mutate(d => setPath(d, sub, body)); return out(c === 200 ? txt : { error: c === 413 ? 'too big' : 'busy, try again' }, c, cors);
      }
      if (req.method === 'POST') {      /* Firebase "push": a new child with a time-ordered key */
        const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8), c = await mutate(d => setPath(d, (sub ? sub + '/' : '') + id, body)); return out(c === 200 ? { name: id } : { error: 'busy, try again' }, c, cors);
      }
      if (req.method === 'PATCH') {      /* multi-location update: { "games/abc": {...}, "votes/x": null } changes only those records, so two devices writing at once do not overwrite each other */
        if (!body || typeof body !== 'object' || Array.isArray(body)) return out({ error: 'invalid' }, 400, cors);
        const c = await mutate(d => { for (const k of Object.keys(body)) setPath(d, (sub ? sub + '/' : '') + k, body[k]); }); return out(c === 200 ? txt : { error: c === 413 ? 'too big' : 'busy, try again' }, c, cors);
      }
    } catch (e) { return out({ error: 'failed' }, 500, cors); }
    return out({ error: 'not allowed' }, 405, cors);
  }
};

/* Realtime room: one Durable Object holds everyone's latest position and pushes the whole picture to every player ~4 times a second. */
export class Hub {
  constructor(state) { this.state = state; this.p = {}; this.ws = new Set(); this.timer = null; }
  async fetch(req) {
    if (new URL(req.url).pathname === '/who') { const o = {}, now = Date.now(); for (const k of Object.keys(this.p)) if (now - this.p[k].t < 20000) o[k] = this.p[k].t; return new Response(JSON.stringify(o)); }
    if (this.ws.size >= 80) return new Response('full', { status: 503 });
    const pair = new WebSocketPair(), [cl, sv] = Object.values(pair); sv.accept(); this.ws.add(sv); let key = null, last = 0, n = 0, win = Date.now();
    sv.addEventListener('message', e => {
      const now = Date.now(); if (now - win > 1000) { win = now; n = 0; } if (++n > 12) return;
      let m; try { m = JSON.parse(e.data); } catch (x) { return; }
      if (m && m.t === 'me' && m.k && /^[A-Za-z0-9_-]{1,40}$/.test(m.k) && m.r && typeof m.r === 'object' && typeof m.r.x === 'number') {
        key = m.k; const r = m.r; this.p[key] = { n: String(r.n || '').slice(0, 24), k: r.k | 0, q: r.q | 0, s: r.s ? 1 : 0, x: +r.x || 0, y: +r.y || 0, z: +r.z || 0, r: r.r | 0, w: r.w | 0, h: r.h | 0, a: +r.a || 0, f: r.f ? 1 : 0, t: now, em: String(r.em || '').slice(0, 8), et: +r.et || 0 };
        if (!this.timer) this.timer = setTimeout(() => this.flush(), 250);
      } else if (m && m.t === 'bye' && key) { delete this.p[key]; key = null; this.flush(); }
    });
    const gone = () => { this.ws.delete(sv); if (key) { delete this.p[key]; if (!this.timer) this.timer = setTimeout(() => this.flush(), 250); } try { sv.close(); } catch (x) {} };
    sv.addEventListener('close', gone); sv.addEventListener('error', gone);
    return new Response(null, { status: 101, webSocket: cl });
  }
  flush() {
    this.timer = null; const now = Date.now(); for (const k of Object.keys(this.p)) if (now - this.p[k].t > 20000) delete this.p[k];
    const msg = JSON.stringify({ t: 'p', p: this.p, n: this.ws.size }); for (const w of this.ws) { try { w.send(msg); } catch (x) { this.ws.delete(w); } }
    if (this.ws.size && !this.timer) this.timer = setTimeout(() => this.flush(), 1000);
  }
}
