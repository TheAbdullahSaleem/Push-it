// Player-hosted online multiplayer: one player hosts a room, friends join with a
// 5-letter code or an invite link. Peer-to-peer over WebRTC (PeerJS), so it
// needs no game server and works on any static host (GitHub Pages, CrazyGames).
// PeerJS's free public broker only introduces the players to each other; its
// STUN/TURN servers help connections through home routers.
//
// The host runs the real match; joiners send their stick + dash input and draw
// what the host sends back.
//
// A second transport, 'local', connects tabs of the same browser through a
// BroadcastChannel. The automated browser tests use it so they do not depend
// on the internet; players always use 'peer'.

export const NET_VERSION = 1;
export const MAX_PLAYERS = 4;
const ID_PREFIX = 'pushit3d-room-';
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I/L
const JOIN_TIMEOUT_MS = 15000;

export function makeRoomCode(rnd = Math.random) {
  let s = '';
  for (let i = 0; i < 5; i++) s += CODE_CHARS[Math.floor(rnd() * CODE_CHARS.length)];
  return s;
}

export function cleanRoomCode(text) {
  return String(text || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
}

export function isRoomCode(code) {
  return /^[A-Z0-9]{5}$/.test(code);
}

/**
 * A network session. Events (set as properties):
 *   onPeerJoin(id), onPeerLeave(id), onMessage(id, msg), onClosed(reason)
 * Host: ids are the joiners' connection ids. Joiner: the only id is 'host'.
 */
export class NetSession {
  constructor(transport = 'peer') {
    this.transport = transport;
    this.role = null;
    this.code = null;
    this.conns = new Map(); // id -> connection
    this.closed = false;
    this.onPeerJoin = () => {};
    this.onPeerLeave = () => {};
    this.onMessage = () => {};
    this.onClosed = () => {};
  }

  // ---------------- host ----------------
  /** Opens a room. Resolves with the room code; retries if a code is taken. */
  async host() {
    this.role = 'host';
    for (let attempt = 0; attempt < 4; attempt++) {
      const code = makeRoomCode();
      try {
        if (this.transport === 'local') await this.localOpen(code);
        else await this.peerOpen(ID_PREFIX + code);
        this.code = code;
        return code;
      } catch (err) {
        if (err.code !== 'taken') throw err;
      }
    }
    throw netError('server', 'Could not create a room. Please try again.');
  }

  // ---------------- join ----------------
  async join(code) {
    this.role = 'client';
    this.code = code;
    if (this.transport === 'local') return this.localJoin(code);
    await this.peerOpen(null);
    return new Promise((resolve, reject) => {
      const conn = this.peer.connect(ID_PREFIX + code, { reliable: true, serialization: 'json' });
      const timer = setTimeout(() => reject(netError('timeout', 'Could not reach that room. Check the code and try again.')), JOIN_TIMEOUT_MS);
      this.pendingJoinReject = (err) => {
        clearTimeout(timer);
        reject(err);
      };
      conn.on('open', () => {
        clearTimeout(timer);
        this.pendingJoinReject = null;
        this.attach('host', conn);
        resolve();
      });
    });
  }

  // ---------------- sending ----------------
  send(id, msg) {
    const c = this.conns.get(id);
    if (!c) return;
    try {
      c.send(msg);
    } catch (err) {
      console.warn('[net] send failed', err);
    }
  }

  broadcast(msg) {
    for (const id of this.conns.keys()) this.send(id, msg);
  }

  drop(id) {
    const c = this.conns.get(id);
    if (!c) return;
    this.conns.delete(id);
    try {
      c.close();
    } catch (_) {
      /* already closed */
    }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    for (const id of [...this.conns.keys()]) this.drop(id);
    if (this.peer) {
      try {
        this.peer.destroy();
      } catch (_) {
        /* ignore */
      }
    }
    if (this.channel) {
      this.channel.postMessage({ kind: 'gone', from: this.selfId });
      this.channel.close();
    }
  }

  // ---------------- PeerJS transport ----------------
  async peerOpen(id) {
    const { Peer } = await import('peerjs');
    return new Promise((resolve, reject) => {
      let opened = false;
      const peer = id ? new Peer(id, { debug: 0 }) : new Peer({ debug: 0 });
      this.peer = peer;
      peer.on('open', () => {
        opened = true;
        resolve();
      });
      peer.on('connection', (conn) => {
        if (this.role !== 'host') return;
        conn.on('open', () => this.attach(conn.connectionId || conn.peer, conn));
      });
      peer.on('error', (err) => {
        const type = err && err.type;
        let e;
        if (type === 'unavailable-id') e = netError('taken', 'Room code taken');
        else if (type === 'peer-unavailable') e = netError('notfound', 'Room not found. Check the code - the host may have left.');
        else if (type === 'browser-incompatible') e = netError('browser', 'This browser does not support online play.');
        else e = netError('server', 'Could not reach the online service. Check your connection and try again.');
        if (!opened) reject(e);
        else if (this.pendingJoinReject) this.pendingJoinReject(e);
        else if (type === 'network' || type === 'server-error' || type === 'socket-error') {
          // the broker dropped: existing peer-to-peer links keep working
          console.warn('[net] broker connection lost', type);
        }
      });
      peer.on('disconnected', () => {
        // keep the room reachable for new joiners
        if (!this.closed && this.role === 'host') {
          try {
            peer.reconnect();
          } catch (_) {
            /* ignore */
          }
        }
      });
    });
  }

  attach(id, conn) {
    this.conns.set(id, conn);
    conn.on('data', (msg) => {
      if (msg && typeof msg === 'object') this.onMessage(id, msg);
    });
    const gone = () => {
      if (!this.conns.has(id)) return;
      this.conns.delete(id);
      if (this.role === 'client') this.onClosed('host-left');
      else this.onPeerLeave(id);
    };
    conn.on('close', gone);
    conn.on('error', gone);
    if (this.role === 'host') this.onPeerJoin(id);
  }

  // ---------------- local (test) transport ----------------
  localSetup() {
    this.selfId = `p${Math.random().toString(36).slice(2, 10)}`;
    this.channel = new BroadcastChannel('pushit3d-net-test');
    this.channel.onmessage = (ev) => this.localReceive(ev.data);
  }

  localConn(peerId) {
    const self = this;
    const handlers = {};
    const conn = {
      send: (msg) => self.channel.postMessage({ kind: 'msg', from: self.selfId, to: peerId, msg }),
      close: () => self.channel.postMessage({ kind: 'close', from: self.selfId, to: peerId }),
      on: (ev, fn) => {
        handlers[ev] = fn;
      },
      fire: (ev, arg) => handlers[ev] && handlers[ev](arg),
    };
    return conn;
  }

  async localOpen(code) {
    this.localSetup();
    this.localCode = code;
  }

  async localJoin(code) {
    this.localSetup();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(netError('notfound', 'Room not found. Check the code - the host may have left.')), 4000);
      this.localJoinResolve = () => {
        clearTimeout(timer);
        resolve();
      };
      this.channel.postMessage({ kind: 'connect', from: this.selfId, code });
    });
  }

  localReceive(m) {
    if (!m || m.from === this.selfId || this.closed) return;
    if (m.kind === 'connect' && this.role === 'host' && m.code === this.localCode) {
      const conn = this.localConn(m.from);
      this.channel.postMessage({ kind: 'accept', from: this.selfId, to: m.from });
      this.attach(m.from, conn);
      return;
    }
    if (m.to !== this.selfId) {
      if (m.kind === 'gone') this.localGone(m.from);
      return;
    }
    if (m.kind === 'accept' && this.role === 'client' && this.localJoinResolve) {
      this.hostLocalId = m.from;
      this.attach('host', this.localConn(m.from));
      this.localJoinResolve();
      this.localJoinResolve = null;
    } else if (m.kind === 'msg') {
      const id = this.role === 'client' ? 'host' : m.from;
      const c = this.conns.get(id);
      if (c) c.fire('data', m.msg);
    } else if (m.kind === 'close') {
      this.localGone(m.from);
    }
  }

  localGone(fromId) {
    const id = this.role === 'client' ? (fromId === this.hostLocalId ? 'host' : null) : fromId;
    const c = id && this.conns.get(id);
    if (c) c.fire('close');
  }
}

function netError(code, message) {
  const e = new Error(message);
  e.code = code;
  return e;
}

// ---------------- snapshots ----------------
const STATE_CODES = { alive: 0, falling: 1, out: 2, respawning: 3 };
const STATE_NAMES = ['alive', 'falling', 'out', 'respawning'];
const r2 = (v) => Math.round(v * 100) / 100;
// tile and arena events are recreated by the joiner's own copy of the arena
const LOCAL_EVENTS = new Set(['tileWarn', 'tileDrop', 'shrinkStart', 'result']);

/** The host's world state, small enough to send 20 times a second. */
export function encodeSnapshot(sim, events) {
  return {
    t: 's',
    tm: r2(sim.time),
    fr: sim.frozen ? 1 : 0,
    f: sim.fighters.map((f) => [
      r2(f.x), r2(f.z), r2(f.y), r2(f.vx), r2(f.vz), r2(f.facing),
      STATE_CODES[f.state] ?? 0, r2(f.radius), r2(f.squash), r2(f.ghost), r2(f.mega), r2(f.turbo), r2(f.dashT),
    ]),
    sw: sim.sweeper ? r2(sim.sweeper.angle) : 0,
    b: sim.bumpers.map((b) => (b.alive ? r2(b.pulse) : -1)),
    p: sim.powerups.map((p) => [p.id, p.kind, r2(p.x), r2(p.z), r2(p.age)]),
    e: events.filter((e) => !LOCAL_EVENTS.has(e.type)),
  };
}

export function decodeFighter(a) {
  return {
    x: a[0], z: a[1], y: a[2], vx: a[3], vz: a[4], facing: a[5],
    state: STATE_NAMES[a[6]] || 'alive', radius: a[7], squash: a[8], ghost: a[9], mega: a[10], turbo: a[11], dashT: a[12],
  };
}

// ---------------- player names ----------------
const BLOCKED = ['fuck', 'shit', 'cunt', 'bitch', 'nigg', 'fag', 'rape', 'nazi', 'dick', 'pussy', 'whore', 'slut', 'cock', 'penis', 'sex'];

/** Letters, digits, space, dot, dash and underscore; 2-14 chars; no rude words. */
export function cleanName(text, fallback) {
  let s = String(text || '').replace(/[^A-Za-z0-9 ._-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 14);
  const flat = s.toLowerCase().replace(/[^a-z]/g, '');
  if (s.length < 2 || BLOCKED.some((w) => flat.includes(w))) s = fallback;
  return s;
}

export function randomName() {
  const a = ['Bouncy', 'Wobbly', 'Speedy', 'Mighty', 'Sneaky', 'Jolly', 'Turbo', 'Fuzzy', 'Brave', 'Lucky'];
  const b = ['Blob', 'Bumper', 'Pusher', 'Jelly', 'Bean', 'Gumdrop', 'Dasher', 'Pebble'];
  const base = `${a[Math.floor(Math.random() * a.length)]}${b[Math.floor(Math.random() * b.length)]}`;
  const full = `${base}${Math.floor(10 + Math.random() * 90)}`;
  return full.length <= 14 ? full : base.slice(0, 14); // names are at most 14 characters
}
