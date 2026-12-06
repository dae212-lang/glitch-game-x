/* build 10 */
/* Glitch Game X file scanner: a thin, locked-down proxy to VirusTotal. The API key is NOT in this file: it is the secret VT_KEY set in Cloudflare. */
const ORIGINS = ['https://glitchgamex.com', 'https://www.glitchgamex.com'];
const VT = 'https://www.virustotal.com/api/v3';
const json = (body, status, cors) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status: status || 200, headers: { ...cors, 'content-type': 'application/json' } });

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || '';
    const cors = { 'Access-Control-Allow-Origin': ORIGINS.includes(origin) ? origin : ORIGINS[0], 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS', Vary: 'Origin' };
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (!ORIGINS.includes(origin)) return json({ error: 'forbidden' }, 403, cors);
    /* per-visitor limits so nobody can burn the free VirusTotal quota (counted per minute in Cloudflare's cache) */
    const path0 = new URL(req.url).pathname, ip = req.headers.get('CF-Connecting-IP') || 'x', lim = { '/file': 30, '/analysis': 40, '/upload': 4, '/ping': 30 }[path0];
    if (lim) {
      const key = new Request('https://rl.local/' + path0 + '/' + ip + '/' + Math.floor(Date.now() / 60000)), c = typeof caches !== 'undefined' && caches.default;
      if (c) { const hit = await c.match(key); const n = hit ? +(await hit.text()) || 0 : 0; if (n >= lim) return json({ error: 'slow down' }, 429, { ...cors, 'Retry-After': '60' }); await c.put(key, new Response(String(n + 1), { headers: { 'Cache-Control': 'max-age=70' } })); }
    }
    if (new URL(req.url).pathname === '/ping') return json({ ok: true, keyed: !!env.VT_KEY }, 200, cors);   /* for the System panel: no VirusTotal lookup is used */
    if (!env.VT_KEY) return json({ error: 'not configured' }, 503, cors);
    const u = new URL(req.url), h = { 'x-apikey': env.VT_KEY };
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
