/* Link previews for glitchgamex.com/play/<game-name>: Discord, Twitter, WhatsApp etc. read the page's title and image tags, so this Worker fills them in for the game in the link.
   It only touches GET pages under /play/ and the image under /og/. If anything goes wrong it just passes the request through, so the site never breaks because of it. */
const SLUG = t => String(t || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'game';
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let CACHE = { t: 0, d: null };
async function data(env) {
  if (CACHE.d && Date.now() - CACHE.t < 60000) return CACHE.d;
  const r = await env.MAIN.prepare("SELECT body FROM docs WHERE name = 'glitchgamez'").first(); if (!r) return null;
  CACHE = { t: Date.now(), d: JSON.parse(r.body) }; return CACHE.d;
}
/* only games that are fine for everybody get a preview with their own title and picture */
const open = g => g && !g.ng && (g.ma == null || g.ma <= 12);
export default {
  async fetch(req, env) {
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') return fetch(req);
      const u = new URL(req.url);
      const im = /^\/og\/([A-Za-z0-9_-]{1,40})\.jpg$/.exec(u.pathname);
      if (im) {
        const d = await data(env), g = d && d.games && d.games[im[1]], m = open(g) && typeof g.th === 'string' && /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+\/=]+)$/.exec(g.th);
        if (!m) return new Response('not found', { status: 404 });
        const bin = Uint8Array.from(atob(m[2]), c => c.charCodeAt(0));
        return new Response(bin, { headers: { 'content-type': 'image/' + m[1], 'cache-control': 'public, max-age=3600' } });
      }
      const pm = /^\/play\/([a-z0-9-]{1,60})\/?$/.exec(u.pathname);
      if (!pm) return fetch(req);
      const slug = pm[1], d = await data(env), games = d && d.games ? Object.values(d.games) : [];
      const g = games.find(x => x && open(x) && typeof x.ti === 'string' && SLUG(x.ti) === slug);
      const res = await fetch(req);
      if (!g || !(res.headers.get('content-type') || '').includes('text/html')) return res;
      const plays = Object.values((d.plays || {})[g.id] || {}).reduce((a, b) => a + (+b || 0), 0);
      const title = g.ti.slice(0, 80) + ' | Glitch Game X', desc = ('Play "' + g.ti.slice(0, 80) + '" by @' + String(g.an || '').slice(0, 24) + ' on Glitch Game X' + (plays ? ' - ' + plays + ' plays' : '') + '. Free to play in your browser.');
      const url = 'https://glitchgamex.com/play/' + slug, img = typeof g.th === 'string' && g.th.startsWith('data:image/') ? 'https://glitchgamex.com/og/' + g.id + '.jpg' : '';
      const tags = '<meta property="og:type" content="website"><meta property="og:site_name" content="Glitch Game X"><meta property="og:title" content="' + esc(title) + '"><meta property="og:description" content="' + esc(desc) + '"><meta property="og:url" content="' + url + '">'
        + (img ? '<meta property="og:image" content="' + img + '"><meta name="twitter:image" content="' + img + '">' : '') + '<meta name="twitter:card" content="' + (img ? 'summary_large_image' : 'summary') + '"><meta name="twitter:title" content="' + esc(title) + '"><meta name="twitter:description" content="' + esc(desc) + '">';
      const out = new HTMLRewriter()
        .on('title', { element(e) { e.setInnerContent(title); } })
        .on('meta[name="description"]', { element(e) { e.setAttribute('content', desc); } })
        .on('link[rel="canonical"]', { element(e) { e.setAttribute('href', url); } })
        .on('head', { element(e) { e.append(tags, { html: true }); } })
        .transform(res);
      return new Response(out.body, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300' } });
    } catch (e) { return fetch(req); }
  }
};
