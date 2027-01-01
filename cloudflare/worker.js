// Mar de Calaveras — Puente multijugador Co-op + PvE en Cloudflare Workers + Durable Objects
// Mantiene el juego web en GitHub Pages y usa este Worker como árbitro autoritativo por sala.

const CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET,POST,OPTIONS',
  'access-control-allow-headers': 'content-type',
};

const FIRE_COOLDOWN_MS = 800;
const CANNON_RANGE = 110;
// El cliente actual representa un solo compañero remoto; límite coherente de dos jugadores.
const MAX_PLAYERS = 2;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...CORS_HEADERS },
  });
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function sanitizeInput(raw) {
  return {
    moveX: clamp(Number(raw?.moveX) || 0, -1, 1),
    moveY: clamp(Number(raw?.moveY) || 0, -1, 1),
    yaw: Number.isFinite(Number(raw?.yaw)) ? Number(raw.yaw) : 0,
    fire: Boolean(raw?.fire),
    jump: Boolean(raw?.jump),
    sword: Boolean(raw?.sword),
  };
}

export class GameRoom {
  constructor(state) {
    this.state = state;
    this.tick = 0;
    this.nextEnemyId = 1;
    this.sharedLoot = 0;
    this.shipsSunk = 0;
    this.players = new Map();
    this.sockets = new Map();
    this.socketMode = 'coop';
    this.enemies = [this.spawnEnemy(0), this.spawnEnemy(1)];
  }

  spawnEnemy(index) {
    const angle = (index * 2.1 + this.tick * 0.01) % (Math.PI * 2);
    const dist = 48 + (index % 3) * 18;
    return {
      id: `pve-${this.nextEnemyId++}`,
      name: index % 2 === 0 ? 'Bergantín Corsario' : 'Balandra de Sombras',
      x: Math.round(Math.cos(angle) * dist * 100) / 100,
      z: Math.round(Math.sin(angle) * dist * 100) / 100,
      yaw: angle + Math.PI,
      hp: 4,
      maxHp: 4,
      sunk: false,
    };
  }

  snapshot(roomId) {
    return {
      tick: this.tick,
      roomId,
      mode: 'coop-pve',
      sharedLoot: this.sharedLoot,
      shipsSunk: this.shipsSunk,
      players: [...this.players.values()].map((p) => ({
        id: p.id,
        name: p.name,
        x: Math.round(p.x * 100) / 100,
        z: Math.round(p.z * 100) / 100,
        yaw: Math.round(p.yaw * 1000) / 1000,
        sword: p.input.sword,
        hp: p.hp,
      })),
      enemies: this.enemies
        .filter((e) => !e.sunk)
        .map((e) => ({
          id: e.id,
          name: e.name,
          x: Math.round(e.x * 100) / 100,
          z: Math.round(e.z * 100) / 100,
          yaw: Math.round(e.yaw * 1000) / 1000,
          hp: e.hp,
          maxHp: e.maxHp,
        })),
    };
  }

  broadcastSocket(message, exceptId = null) {
    const payload = typeof message === 'string' ? message : JSON.stringify(message);
    for (const [id, peer] of this.sockets) {
      if (id === exceptId) continue;
      try { peer.ws.send(payload); } catch { this.sockets.delete(id); }
    }
  }

  socketMessage(id, raw, roomId) {
    const peer = this.sockets.get(id);
    if (!peer) return;
    let message;
    try { message = JSON.parse(String(raw)); } catch { return; }
    if (message.t === 'state') {
      const number = (value, fallback = 0) => Number.isFinite(Number(value)) ? clamp(Number(value), -100000, 100000) : fallback;
      const state = {
        t: 'state',
        x: number(message.x), z: number(message.z), h: number(message.h),
        man: Array.isArray(message.man) ? [number(message.man[0]), number(message.man[1])] : [0, 0],
        yaw: number(message.yaw), away: Array.isArray(message.away) ? message.away.slice(0, 3).map(v => number(v)) : null,
        life: clamp(number(message.life, 100), 0, 100), loot: clamp(number(message.loot), 0, 100000),
      };
      if (peer.host && Array.isArray(message.foes)) {
        state.foes = message.foes.slice(0, 8).map((foe) => Array.isArray(foe) ? [
          number(foe[0]), number(foe[1]), number(foe[2]), number(foe[3]), clamp(number(foe[4]), 0, 100),
        ] : null).filter(Boolean);
      }
      peer.state = state;
      this.broadcastSocket(state, id);
      return;
    }
    if (message.t === 'fire') {
      this.broadcastSocket({
        t: 'fire', x: clamp(Number(message.x) || 0, -100000, 100000),
        z: clamp(Number(message.z) || 0, -100000, 100000),
        tx: clamp(Number(message.tx) || 0, -100000, 100000),
        tz: clamp(Number(message.tz) || 0, -100000, 100000),
      }, id);
      return;
    }
    if (message.t === 'loot' && !peer.host) {
      this.broadcastSocket({ t: 'loot', d: clamp(Number(message.d) || 0, -1000, 1000), roomId }, id);
    }
  }

  async fetch(request) {
    const url = new URL(request.url);
    const roomId = url.searchParams.get('room') || 'default';

    if (request.method === 'GET' && url.pathname === '/ws' && request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      if (this.sockets.size >= MAX_PLAYERS) return json({ ok: false, error: 'Sala llena' }, 409);
      const requestedMode = url.searchParams.get('mode') === 'pve' ? 'pve' : 'coop';
      if (this.sockets.size === 0) this.socketMode = requestedMode;
      if (requestedMode !== this.socketMode) return json({ ok: false, error: 'El modo de la sala no coincide' }, 409);
      const pair = new WebSocketPair();
      const client = pair[0], server = pair[1];
      server.accept();
      const id = crypto.randomUUID(), host = this.sockets.size === 0;
      this.sockets.set(id, { ws: server, host, mode: this.socketMode, state: null });
      server.send(JSON.stringify({ t: 'welcome', host, mode: this.socketMode, id }));
      server.addEventListener('message', event => this.socketMessage(id, event.data, roomId));
      const cleanup = () => {
        const peer = this.sockets.get(id);
        if (!peer) return;
        this.sockets.delete(id);
        this.broadcastSocket({ t: 'bye', id });
        if (peer.host) {
          for (const other of this.sockets.values()) {
            try { other.ws.send(JSON.stringify({ t: 'bye', reason: 'host-left' })); other.ws.close(1000, 'El anfitrión salió'); } catch {}
          }
        }
        if (this.sockets.size === 0) this.socketMode = 'coop';
      };
      server.addEventListener('close', cleanup);
      server.addEventListener('error', cleanup);
      return new Response(null, { status: 101, webSocket: client });
    }

    if (request.method === 'POST' && url.pathname === '/api/join') {
      if (this.players.size >= MAX_PLAYERS) {
        return json({ ok: false, error: 'Sala llena' }, 409);
      }
      const body = await request.json().catch(() => ({}));
      const id = crypto.randomUUID();
      this.players.set(id, {
        id,
        name: String(body.name || 'Corsario').slice(0, 24),
        x: 0,
        z: 0,
        yaw: Math.PI,
        hp: 100,
        nextFireAt: 0,
        input: sanitizeInput({}),
      });
      return json({ ok: true, playerId: id, roomId, mode: 'coop-pve', snapshot: this.snapshot(roomId) }, 201);
    }

    if (request.method === 'POST' && url.pathname === '/api/input') {
      const body = await request.json().catch(() => ({}));
      const p = this.players.get(String(body.playerId || ''));
      if (!p) return json({ ok: false, error: 'Jugador no encontrado' }, 404);

      p.input = sanitizeInput(body.input);
      this.tick++;

      // Movimiento y combate validado en el Durable Object
      const dt = 0.05;
      const sin = Math.sin(p.input.yaw);
      const cos = Math.cos(p.input.yaw);
      p.x += (sin * p.input.moveY - cos * p.input.moveX) * 10 * dt;
      p.z += (cos * p.input.moveY + sin * p.input.moveX) * 10 * dt;
      p.yaw = p.input.yaw;

      const now = Date.now();
      if (p.input.fire && now >= p.nextFireAt) {
        p.nextFireAt = now + FIRE_COOLDOWN_MS;
        let best = null;
        let bestDist = CANNON_RANGE;
        for (const e of this.enemies) {
          if (e.sunk) continue;
          const d = Math.hypot(e.x - p.x, e.z - p.z);
          if (d < bestDist) {
            bestDist = d;
            best = e;
          }
        }
        if (best) {
          best.hp = Math.max(0, best.hp - 1);
          if (best.hp === 0 && !best.sunk) {
            best.sunk = true;
            this.shipsSunk++;
            this.sharedLoot += 5;
          }
        }
      }

      if (this.enemies.filter((e) => !e.sunk).length < 2) {
        this.enemies.push(this.spawnEnemy(this.nextEnemyId));
      }

      return json({ ok: true, snapshot: this.snapshot(roomId) });
    }

    return json({ ok: false, error: 'Ruta no encontrada' }, 404);
  }
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    if (url.pathname === '/health') {
      return json({ ok: true, service: 'mar-de-calaveras-bridge', mode: 'coop-pve' });
    }

    if (url.pathname === '/ws' || url.pathname === '/api/join' || url.pathname === '/api/input') {
      let roomId = url.searchParams.get('room') || 'default';
      if (url.pathname !== '/ws') {
        const clone = request.clone();
        const body = await clone.json().catch(() => ({}));
        roomId = body.roomId || roomId;
      }
      roomId = String(roomId).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'default';
      const stub = env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName(roomId));
      const fwdUrl = new URL(request.url);
      fwdUrl.searchParams.set('room', roomId);
      return stub.fetch(new Request(fwdUrl.toString(), request));
    }

    return json({ ok: false, error: 'Ruta no encontrada' }, 404);
  },
};
