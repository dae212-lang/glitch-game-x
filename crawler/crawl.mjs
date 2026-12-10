#!/usr/bin/env node
/* GlitchBot Crawler: a polite crawler that follows the rules.
   - reads robots.txt of every host first and obeys Disallow/Allow and Crawl-delay (for its own name, then "*")
   - waits between requests to the same host (at least 1 s, or the site's Crawl-delay if longer)
   - stays on the hosts you list, never follows links off them
   - sends a clear User-Agent with a contact page, honours noindex / nofollow, skips non-HTML
   - writes what it found to a JSON file and reports broken links
   Usage:  node crawl.mjs https://glitchgamex.com [--max 200] [--depth 4] [--delay 1000] [--out crawl-out.json] [--hosts a.com,b.com]
*/
import { writeFileSync } from 'node:fs';
const UA_NAME = 'GlitchBotCrawler', UA = UA_NAME + '/1.0 (+https://glitchgamex.com/privacy.html)';
const args = process.argv.slice(2), seeds = args.filter(a => /^https?:\/\//.test(a));
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };
const MAX = +opt('max', 200), DEPTH = +opt('depth', 4), DELAY = +opt('delay', 1000), OUT = opt('out', 'crawl-out.json');
if (!seeds.length) { console.error('Give at least one start URL, e.g. node crawl.mjs https://glitchgamex.com'); process.exit(1); }
const hosts = new Set((opt('hosts', '') ? opt('hosts', '').split(',') : seeds.map(s => new URL(s).host)));
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---- robots.txt ---- */
const robots = new Map();      /* host -> { rules: [{allow, path}], delay, sitemaps } */
function parseRobots(txt) {
  const groups = []; let cur = null, lastWasAgent = false; const sitemaps = [];
  for (let line of String(txt).split(/\r?\n/)) {
    line = line.replace(/#.*/, '').trim(); const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line); if (!m) continue;
    const k = m[1].toLowerCase(), v = m[2].trim();
    if (k === 'user-agent') { if (!lastWasAgent) { cur = { agents: [], rules: [], delay: 0 }; groups.push(cur); } cur.agents.push(v.toLowerCase()); lastWasAgent = true; continue; }
    lastWasAgent = false;
    if (k === 'sitemap') sitemaps.push(v);
    else if (!cur) continue;
    else if (k === 'disallow') { if (v) cur.rules.push({ allow: false, path: v }); }
    else if (k === 'allow') { if (v) cur.rules.push({ allow: true, path: v }); }
    else if (k === 'crawl-delay') cur.delay = Math.max(0, +v || 0);
  }
  const mine = groups.filter(g => g.agents.some(a => a !== '*' && UA_NAME.toLowerCase().includes(a)));
  const use = mine.length ? mine : groups.filter(g => g.agents.includes('*'));
  return { rules: use.flatMap(g => g.rules), delay: Math.max(0, ...use.map(g => g.delay), 0) * 1000, sitemaps };
}
const rx = p => new RegExp('^' + p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$'));
function allowed(r, path) {      /* longest matching rule wins, allow wins a tie */
  let best = null; for (const x of r.rules) if (rx(x.path).test(path) && (!best || x.path.length > best.path.length || (x.path.length === best.path.length && x.allow))) best = x;
  return !best || best.allow;
}
async function robotsFor(u) {
  if (robots.has(u.host)) return robots.get(u.host);
  let r = { rules: [], delay: 0, sitemaps: [] };
  try { const res = await fetch(u.origin + '/robots.txt', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10000) });
    if (res.ok) r = parseRobots(await res.text()); else if (res.status === 401 || res.status === 403) r = { rules: [{ allow: false, path: '/' }], delay: 0, sitemaps: [] };      /* locked robots = stay out */
  } catch (e) {}
  robots.set(u.host, r); return r;
}

/* ---- polite fetching ---- */
const lastHit = new Map();
async function polite(u, r) { const wait = Math.max(DELAY, r.delay), t = lastHit.get(u.host) || 0, d = t + wait - Date.now(); if (d > 0) await sleep(d); lastHit.set(u.host, Date.now()); }
const norm = (href, base) => { try { const u = new URL(href, base); u.hash = ''; if (!/^https?:$/.test(u.protocol)) return null; return u; } catch (e) { return null; } };

/* ---- crawl ---- */
const queue = seeds.map(s => ({ u: norm(s), d: 0, from: null })), seen = new Set(), pages = [], broken = [], skipped = [];
for (const s of seeds) { const u = norm(s), r = await robotsFor(u); for (const sm of r.sitemaps) { try { await polite(u, r); const t = await (await fetch(sm, { headers: { 'User-Agent': UA } })).text(); for (const m of t.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)) { const x = norm(m[1], sm); if (x && hosts.has(x.host)) queue.push({ u: x, d: 1, from: sm }); } } catch (e) {} } }
while (queue.length && pages.length < MAX) {
  const { u, d, from } = queue.shift(); if (!u) continue; const key = u.origin + u.pathname + u.search; if (seen.has(key) || u.pathname.startsWith('/cdn-cgi/')) continue; seen.add(key);
  if (!hosts.has(u.host)) continue;
  const r = await robotsFor(u); if (!allowed(r, u.pathname + u.search)) { skipped.push({ url: key, why: 'robots.txt' }); continue; }
  await polite(u, r);
  let res; try { res = await fetch(key, { headers: { 'User-Agent': UA, Accept: 'text/html' }, redirect: 'follow', signal: AbortSignal.timeout(15000) }); } catch (e) { broken.push({ url: key, from, status: 0 }); continue; }
  if (res.status === 429 || res.status === 503) { const ra = +res.headers.get('retry-after') || 30; console.error('Site asked us to slow down, waiting ' + ra + 's'); await sleep(Math.min(ra, 120) * 1000); queue.push({ u, d, from }); seen.delete(key); continue; }
  if (!res.ok) { broken.push({ url: key, from, status: res.status }); continue; }
  const type = res.headers.get('content-type') || ''; if (!/text\/html|application\/xhtml/.test(type)) { skipped.push({ url: key, why: 'not html' }); continue; }
  const html = (await res.text()).slice(0, 2e6);
  const meta = n => { const m = new RegExp('<meta[^>]+name=["\']' + n + '["\'][^>]*>', 'i').exec(html); const c = m && /content=["']([^"']*)["']/i.exec(m[0]); return c ? c[1] : ''; };
  const robotsMeta = (meta('robots') + ' ' + (res.headers.get('x-robots-tag') || '')).toLowerCase();
  const title = ((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html) || [])[1] || '').replace(/\s+/g, ' ').trim().slice(0, 160);
  if (!/noindex|none/.test(robotsMeta)) pages.push({ url: key, status: res.status, title, description: meta('description').slice(0, 300), depth: d });
  if (d < DEPTH && !/nofollow|none/.test(robotsMeta)) for (const m of html.matchAll(/<a\s[^>]*href=["']([^"'#][^"']*)["'][^>]*>/gi)) { if (/rel=["'][^"']*nofollow/i.test(m[0])) continue; const x = norm(m[1], key); if (x && hosts.has(x.host)) queue.push({ u: x, d: d + 1, from: key }); }
  process.stderr.write('\r' + pages.length + ' pages, ' + queue.length + ' queued   ');
}
writeFileSync(OUT, JSON.stringify({ crawledAt: new Date().toISOString(), agent: UA, pages, broken, skipped }, null, 1));
console.log('\nDone: ' + pages.length + ' pages, ' + broken.length + ' broken, ' + skipped.length + ' skipped (robots/not html). Saved to ' + OUT);
for (const b of broken.slice(0, 15)) console.log('  BROKEN ' + b.status + ' ' + b.url + (b.from ? '  (linked from ' + b.from + ')' : ''));
