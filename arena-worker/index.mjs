/* Real-time multiplayer ARENA server.
   Players connect with a WebSocket to  /ws?room=CODE&name=NAME . Each room is one Durable Object.
   The server decides who picks up what (so nobody can cheat), broadcasts the world 20 times a second,
   and saves a player's score to the D1 database when they leave.
   To build a different game: change `Room` (the rules) and the page in public/. The plumbing stays. */

const W = 800, H = 500, MAX_SPEED = 420, PICKUP = 24, MAX_PLAYERS = 12, MAX_ORBS = 6, TICK_MS = 50;
const COLORS = ['#00f0ff', '#ff2bd6', '#b6ff00', '#ffd400', '#ff6b35', '#7b61ff', '#2bff88', '#ff3860'];
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const cleanName = s => String(s || '').replace(/[^\w \-]/g, '').trim().slice(0, 16) || 'Player';
const rid = () => Math.random().toString(36).slice(2, 8);

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === '/ws') {
      const o = req.headers.get('Origin') || ''; if (o !== 'https://glitchgamex.com' && o !== 'https://www.glitchgamex.com') return new Response('forbidden', { status: 403 });      // only the site may open a room
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('expected a WebSocket', { status: 426 });
      const room = String(url.searchParams.get('room') || 'main').toLowerCase();
      if (!/^[a-z0-9_-]{1,24}$/.test(room)) return new Response('bad room code', { status: 400 });
      return env.ROOM.get(env.ROOM.idFromName(room)).fetch(req);          // hand the connection to that room
    }
    if (url.pathname === '/ping') return new Response(JSON.stringify({ ok: true, rooms: !!env.ROOM, scores: !!env.DB }), { headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' } });      // for the System panel
    if (url.pathname === '/top' && env.DB) {                                 // the all-time top 10 (public, read-only)
      const { results } = await env.DB.prepare('SELECT name, score FROM arena_scores ORDER BY score DESC LIMIT 10').all();
      return new Response(JSON.stringify(results), { headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' } });
    }
    return new Response('not found', { status: 404 });                       // (the page itself is served from public/)
  }
};

export class Room {
  constructor(state, env) { this.state = state; this.env = env; this.orbs = []; this.joins = []; }

  async fetch(req) {
    const url = new URL(req.url), sockets = this.state.getWebSockets();
    const now = Date.now(); this.joins = this.joins.filter(t => now - t < 10000);
    if (sockets.length >= MAX_PLAYERS) return new Response('room is full', { status: 503 });
    if (this.joins.length >= 30) return new Response('too many joins, wait a moment', { status: 429 });
    this.joins.push(now);
    const pair = new WebSocketPair(), [client, server] = Object.values(pair);
    const me = { id: rid(), name: cleanName(url.searchParams.get('name')), color: COLORS[sockets.length % COLORS.length], x: W / 2, y: H / 2, score: 0, t: now };
    this.state.acceptWebSocket(server);
    server.serializeAttachment(me);
    server.send(JSON.stringify({ t: 'welcome', id: me.id, w: W, h: H }));
    this.fill();
    if (!(await this.state.storage.getAlarm())) await this.state.storage.setAlarm(Date.now() + TICK_MS);
    return new Response(null, { status: 101, webSocket: client });
  }

  fill() { while (this.orbs.length < MAX_ORBS) this.orbs.push({ id: rid(), x: 30 + Math.random() * (W - 60), y: 30 + Math.random() * (H - 60) }); }

  async webSocketMessage(ws, data) {
    let m; try { m = JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data)); } catch (e) { return; }
    const me = ws.deserializeAttachment(); if (!me || !m || m.t !== 'move') return;
    const x = Number(m.x), y = Number(m.y); if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const now = Date.now(), dt = Math.max(0.016, (now - me.t) / 1000), reach = MAX_SPEED * dt + 6;     // speed limit: no teleporting
    const dx = x - me.x, dy = y - me.y, d = Math.hypot(dx, dy), k = d > reach ? reach / d : 1;
    me.x = clamp(me.x + dx * k, 0, W); me.y = clamp(me.y + dy * k, 0, H); me.t = now;
    ws.serializeAttachment(me);
  }

  async alarm() {
    const sockets = this.state.getWebSockets(); if (!sockets.length) return;
    const players = sockets.map(s => ({ s, p: s.deserializeAttachment() })).filter(o => o.p);
    for (const o of players) {                                                        // who touches an orb?
      for (let i = this.orbs.length - 1; i >= 0; i--) if (Math.hypot(o.p.x - this.orbs[i].x, o.p.y - this.orbs[i].y) < PICKUP) { this.orbs.splice(i, 1); o.p.score++; o.s.serializeAttachment(o.p); }
    }
    this.fill();
    const msg = JSON.stringify({ t: 'state', players: players.map(o => ({ id: o.p.id, name: o.p.name, color: o.p.color, x: Math.round(o.p.x), y: Math.round(o.p.y), score: o.p.score })), orbs: this.orbs.map(o => ({ x: Math.round(o.x), y: Math.round(o.y) })) });
    for (const o of players) { try { o.s.send(msg); } catch (e) {} }
    await this.state.storage.setAlarm(Date.now() + TICK_MS);
  }

  async webSocketClose(ws) { await this.leave(ws); }
  async webSocketError(ws) { await this.leave(ws); }
  async leave(ws) {                                                                     // save the score when someone leaves
    try { const me = ws.deserializeAttachment(); if (me && me.score > 0 && this.env.DB) await this.env.DB.prepare('INSERT INTO arena_scores (name, score, room) VALUES (?, ?, ?)').bind(me.name, me.score, String(this.state.id && this.state.id.name || 'room')).run(); } catch (e) {}
    try { ws.close(1000, 'bye'); } catch (e) {}
  }
}
