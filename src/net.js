// Player-hosted online multiplayer: one player hosts a room, friends join with a
// 5-letter code or an invite link. Peer-to-peer over WebRTC (PeerJS), so it
// needs no game server and works on any static host (GitHub Pages, CrazyGames).
// PeerJS's free public broker only introduces the players to each other; its
// STUN/TURN servers help connections through home routers.
//
// The host runs the real match; joiners send their stick + dash input and draw
// what the host sends back.
//
// When a direct link fails (mobile data, strict routers), players are joined
// through a relay instead: a free public message broker over a secure
// WebSocket (see relay.js). The host listens on both, so either works.
//
// A second transport, 'local', connects tabs of the same browser through a
// BroadcastChannel. The automated browser tests use it so they do not depend
// on the internet; players always use 'peer'.

import { MqttLink, RELAY_BROKERS } from './relay.js';
import { useDb, releaseDb, firebaseEnabled, timeout as fbTimeout } from './firebase.js';
import { DirectLink, directLinksSupported } from './rtc.js';

export const NET_VERSION = 1;
export const MAX_PLAYERS = 4;
const ID_PREFIX = 'pushit3d-room-';
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I/L
const JOIN_TIMEOUT_MS = 15000;
const DIRECT_TIMEOUT_MS = 8000; // then fall back to the relay
const RELAY_PREFIX = 'pushit3d/v1/';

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
    this.onStatus = () => {};
    this.links = []; // relay connections
    this.via = null; // joiner: 'direct' | 'relay'
    this.seq = 0; // numbers reliable messages, so a copy that came both ways is used once
  }

  /** True when every player is on a direct browser-to-browser link (fast path). */
  allDirect() {
    if (!this.conns.size) return false;
    for (const c of this.conns.values()) if (!c.link || !c.link.ready) return false;
    return true;
  }

  // ---------------- host ----------------
  /** Opens a room. Resolves with the room code; retries if a code is taken. */
  async host() {
    this.role = 'host';
    for (let attempt = 0; attempt < 4; attempt++) {
      const code = makeRoomCode();
      if (this.transport === 'local') {
        await this.localOpen(code);
        this.code = code;
        return code;
      }
      const forced = this.transport === 'relay' || this.transport === 'firebase';
      let taken = false;
      let directErr = null;
      // the direct-link service is slow to answer: start it now, but open the
      // room as soon as the Firebase database (or a relay) is ready
      const direct = forced
        ? Promise.resolve(false)
        : this.peerOpen(ID_PREFIX + code).then(
          () => true,
          (err) => {
            if (err.code === 'taken') taken = true;
            else directErr = err;
            this.destroyPeer();
            return false;
          },
        );
      // backup relays also start now; they finish in the background
      const relaysP = this.transport === 'firebase' ? Promise.resolve(0) : this.relayHost(code);
      const fb = firebaseEnabled()
        ? await this.fbHost(code).then(() => 1, (err) => {
          console.warn('[net] Firebase relay unavailable', err && err.message);
          return 0;
        })
        : 0;
      // without Firebase, the direct link and the relays are the way in: wait for them
      const relays = fb ? 0 : await relaysP;
      const directOk = fb ? false : await direct;
      if (taken) {
        this.fbCleanup(true);
        for (const l of this.links) l.close();
        this.links = [];
        continue;
      }
      if (!directOk && relays + fb === 0) throw directErr || netError('server', 'Could not reach the online service. Check your connection and try again.');
      this.code = code;
      return code;
    }
    throw netError('server', 'Could not create a room. Please try again.');
  }

  // ---------------- join ----------------
  async join(code) {
    this.role = 'client';
    this.code = code;
    if (this.transport === 'local') return this.localJoin(code);
    // 1) the Firebase database: quick to reach from any network
    let fbErr = null;
    if (firebaseEnabled() && this.transport !== 'relay') {
      try {
        await this.fbJoin(code);
        this.via = 'firebase';
        return undefined;
      } catch (err) {
        fbErr = err;
        this.fbCleanup();
        if (this.transport === 'firebase' || this.closed) throw err;
      }
      this.onStatus('Trying another way to connect...');
    }
    // 2) a direct link between the two players
    let directErr = null;
    if (this.transport !== 'relay') {
      try {
        await withTimeout(this.peerJoin(code), DIRECT_TIMEOUT_MS, () => netError('timeout', 'Could not reach that room.'));
        this.via = 'direct';
        return undefined;
      } catch (err) {
        directErr = err;
        this.pendingJoinReject = null;
        this.destroyPeer();
      }
    }
    // 3) the public relay brokers
    try {
      await this.relayJoin(code);
      this.via = 'relay';
      return undefined;
    } catch (err) {
      const best = [fbErr, directErr, err].find((e) => e && e.code === 'notfound');
      throw best || err;
    }
  }

  async peerJoin(code) {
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
    const fast = msg.t === 's';
    msg = fast ? { ...msg, ts: Date.now() } : { ...msg, _n: ++this.seq };
    // relay joiners share one "everyone" topic per relay: send once each
    const sent = new Set();
    for (const [id, c] of this.conns) {
      if (c.link && c.link.send(msg, fast)) continue; // straight to that player
      if (c.fb) {
        if (sent.has(c.fb)) continue;
        sent.add(c.fb);
        this.fbBroadcast(msg);
      } else if (c.link) {
        if (sent.has(c.link)) continue;
        sent.add(c.link);
        c.link.publish(`${RELAY_PREFIX}${this.code}/all`, { k: 'msg', m: msg });
      } else this.send(id, msg);
    }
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
    this.destroyPeer();
    for (const l of this.links) l.close();
    this.links = [];
    this.fbCleanup(true);
    if (this.channel) {
      this.channel.postMessage({ kind: 'gone', from: this.selfId });
      this.channel.close();
    }
  }

  destroyPeer() {
    if (!this.peer) return;
    try {
      this.peer.destroy();
    } catch (_) {
      /* ignore */
    }
    this.peer = null;
  }

  // ---------------- relay transport ----------------
  // Topics: <room>/h to the host, <room>/c/<id> to one joiner, <room>/all to every joiner.
  relayConn(link, sendTopic, closeTopic, from) {
    const handlers = {};
    return {
      link: from ? null : link, // host-side conns are grouped for broadcast
      send: (m) => link.publish(sendTopic, from ? { k: 'msg', f: from, m } : { k: 'msg', m }),
      close: () => link.publish(closeTopic, from ? { k: 'close', f: from } : { k: 'close' }),
      on: (ev, fn) => {
        handlers[ev] = fn;
      },
      fire: (ev, arg) => handlers[ev] && handlers[ev](arg),
    };
  }

  /** Host: listen on every relay. Resolves with how many are open. */
  async relayHost(code) {
    const room = `${RELAY_PREFIX}${code}`;
    const results = await Promise.allSettled(RELAY_BROKERS.map(async (url) => {
      const link = new MqttLink(url);
      await link.connect();
      await link.subscribe(`${room}/h`);
      link.onMessage = (topic, msg) => {
        if (this.closed || typeof msg.f !== 'string' || msg.f.length > 40) return;
        const id = `r:${msg.f}`;
        if (msg.k === 'connect') {
          if (this.conns.has(id)) return;
          link.publish(`${room}/c/${msg.f}`, { k: 'accept' });
          const conn = this.relayConn(link, `${room}/c/${msg.f}`, `${room}/c/${msg.f}`, null);
          conn.link = link;
          this.attach(id, conn);
        } else {
          const c = this.conns.get(id);
          if (c && msg.k === 'msg') c.fire('data', msg.m);
          else if (c && msg.k === 'close') c.fire('close');
        }
      };
      link.onClose = () => {
        for (const [id, c] of [...this.conns]) if (c.link === link) c.fire('close');
        this.links = this.links.filter((l) => l !== link);
      };
      this.links.push(link);
    }));
    return results.filter((r) => r.status === 'fulfilled').length;
  }

  /** Joiner: try each relay until the host answers. */
  async relayJoin(code) {
    const room = `${RELAY_PREFIX}${code}`;
    const me = Math.random().toString(36).slice(2, 12);
    for (const url of RELAY_BROKERS) {
      if (this.closed) break;
      const link = new MqttLink(url);
      try {
        await link.connect();
        await link.subscribe(`${room}/c/${me}`);
        await link.subscribe(`${room}/all`);
        const conn = this.relayConn(link, `${room}/h`, `${room}/h`, me);
        await new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(netError('notfound', 'Room not found. Check the code - the host may have left.')), 5000);
          link.onMessage = (topic, msg) => {
            if (msg.k === 'accept' && timer) {
              clearTimeout(timer);
              resolve();
            } else if (msg.k === 'msg') conn.fire('data', msg.m);
            else if (msg.k === 'close' && topic.endsWith(`/c/${me}`)) conn.fire('close');
          };
          link.publish(`${room}/h`, { k: 'connect', f: me });
        });
        link.onClose = () => conn.fire('close');
        this.links.push(link);
        this.attach('host', conn);
        return;
      } catch (err) {
        link.close();
      }
    }
    throw netError('notfound', 'Room not found. Check the code - the host may have left.');
  }

  // ---------------- Firebase relay ----------------
  // rooms/<code>: open (host alive), h (to host), c/<id> (to one joiner),
  // all (to every joiner), snap (latest world), in/<id> (joiner input),
  // gone/<id> (joiner left). The host's disconnect removes the room.
  // Messages travel as JSON text: the database would silently drop empty lists
  // (and turn some lists into objects) if we stored them as plain values.
  fbPack(m) {
    return JSON.stringify(m);
  }

  fbUnpack(v) {
    if (typeof v !== 'string') return v;
    try {
      return JSON.parse(v);
    } catch (_) {
      return null;
    }
  }

  // the database's clock, so a receiver can tell how old an update is
  fbClock(fb) {
    fb.offset = 0;
    fb.offs.push(fb.api.onValue(fb.api.ref(fb.db, '.info/serverTimeOffset'), (s) => {
      fb.offset = Number(s.val()) || 0;
    }));
  }

  /**
   * Writes the newest value to a path with only one write in flight: a newer
   * value replaces one still waiting, so a slow connection never builds a backlog.
   */
  // Keeps the stream flowing (several writes on the way at once, so 20 updates a second
  // survive a slow round trip) but never builds a backlog: past MAX unconfirmed writes,
  // only the newest waiting value is kept.
  fbLatest(fb, key, path, value, max = 6) {
    const slot = (fb.latest = fb.latest || {})[key] || (fb.latest[key] = { flying: 0, next: null });
    if (slot.flying >= max) {
      slot.next = value;
      return;
    }
    slot.flying++;
    fb.api.set(fb.at(path), value).catch(() => {}).finally(() => {
      slot.flying--;
      if (slot.next != null && this.fb === fb) {
        const v = slot.next;
        slot.next = null;
        this.fbLatest(fb, key, path, v, max);
      }
    });
  }

  /**
   * A database connection to one player. Once a direct link opens, messages go that
   * way; until then (or if it never opens) through the database. A message may come
   * both ways while switching: numbered ones and older snapshots are dropped.
   */
  fbConn(dbSend, dbClose) {
    const handlers = {};
    const seen = new Set();
    let lastTs = 0;
    const conn = {
      link: null,
      send: (m) => {
        const fast = m.t === 's' || m.t === 'in';
        if (!fast && m._n == null) m = { ...m, _n: ++this.seq };
        if (fast && m.t === 's' && !m.ts) m = { ...m, ts: Date.now() };
        if (conn.link && conn.link.send(m, fast)) return;
        dbSend(m);
      },
      close: () => {
        if (conn.link) conn.link.close();
        dbClose();
      },
      on: (ev, fn) => {
        handlers[ev] = fn;
      },
      fire: (ev, m) => {
        if (ev === 'data') {
          if (!m || typeof m !== 'object') return;
          if (m._n != null) {
            if (seen.has(m._n)) return;
            seen.add(m._n);
            if (seen.size > 500) seen.delete(seen.values().next().value);
          }
          if (m.t === 's' && m.ts) {
            if (m.ts <= lastTs) return; // an older world than one we already have
            lastTs = m.ts;
            m.gap = Date.now() - m.ts; // our clock minus the host's: skew + travel time
          }
        }
        if (ev === 'close' && conn.link) conn.link.close();
        if (handlers[ev]) handlers[ev](m);
      },
    };
    return conn;
  }

  // swaps connection details through the database; game traffic then goes direct
  fbLink(conn, signal) {
    if (!directLinksSupported()) return null;
    try {
      conn.link = new DirectLink(
        (desc) => signal(JSON.stringify(desc)),
        (m) => conn.fire('data', m),
        (ready) => console.info(ready ? '[net] direct link open' : '[net] direct link closed, using the database'),
      );
    } catch (err) {
      console.warn('[net] no direct link', err && err.message);
      conn.link = null;
    }
    return conn.link;
  }

  // the room holds the database connection from here until fbCleanup()
  async fbHost(code) {
    const using = useDb();
    let fb = null;
    try {
      fb = await this.fbHostOpen(code, using);
    } finally {
      if (!fb) using.then(() => releaseDb(0), () => {});
    }
  }

  async fbHostOpen(code, using) {
    const { db, api } = await fbTimeout(using, 8000, 'database');
    const room = api.ref(db, `rooms/${code}`);
    const at = (p) => api.child(room, p);
    await fbTimeout(api.set(at('open'), { t: api.serverTimestamp(), v: NET_VERSION }), 8000, 'room');
    api.onDisconnect(room).remove();
    if (this.closed) throw new Error('closed');
    const fb = { api, db, room, at, offs: [], host: true };
    this.fb = fb;
    this.fbClock(fb);
    const connFor = (f) => {
      const conn = this.fbConn(
        (m) => api.push(at(`c/${f}`), { k: 'msg', m: this.fbPack(m) }),
        () => api.push(at(`c/${f}`), { k: 'close' }),
      );
      conn.fb = fb;
      return conn;
    };
    fb.offs.push(api.onChildAdded(at('h'), (snap) => {
      const msg = snap.val();
      api.remove(snap.ref);
      if (this.closed || !msg || typeof msg.f !== 'string' || msg.f.length > 40) return;
      const id = `f:${msg.f}`;
      if (msg.k === 'connect') {
        if (this.conns.has(id)) return;
        api.push(at(`c/${msg.f}`), { k: 'accept' });
        this.attach(id, connFor(msg.f));
      } else if (msg.k === 'msg') {
        const c = this.conns.get(id);
        const m = this.fbUnpack(msg.m);
        if (c && m) c.fire('data', m);
      } else if (msg.k === 'rtc') {
        const c = this.conns.get(id);
        if (!c) return;
        const link = c.link || this.fbLink(c, (d) => api.push(at(`c/${msg.f}`), { k: 'rtc', s: d }));
        if (link) link.receive(this.fbUnpack(msg.s)).catch((err) => console.warn('[net] direct link', err && err.message));
      }
    }));
    const onInput = (snap) => {
      const c = this.conns.get(`f:${snap.key}`);
      const v = this.fbUnpack(snap.val());
      if (c && v) c.fire('data', v);
    };
    fb.offs.push(api.onChildAdded(at('in'), onInput));
    fb.offs.push(api.onChildChanged(at('in'), onInput));
    fb.offs.push(api.onChildAdded(at('gone'), (snap) => {
      const f = snap.key;
      const c = this.conns.get(`f:${f}`);
      if (c) c.fire('close');
      for (const p of [`c/${f}`, `in/${f}`, `gone/${f}`]) api.remove(at(p));
    }));
    return fb;
  }

  fbBroadcast(msg) {
    const fb = this.fb;
    if (!fb || !fb.host) return;
    const { api, at } = fb;
    if (msg.t === 's') {
      // only the latest world matters; stamp it with the database clock
      this.fbLatest(fb, 'snap', 'snap', this.fbPack(msg));
      return;
    }
    const ref = api.push(at('all'), { m: this.fbPack(msg) });
    setTimeout(() => api.remove(ref), 15000); // keep the room small
  }

  async fbJoin(code) {
    const using = useDb();
    let held = false; // once this.fb is set, fbCleanup() gives the connection back
    try {
      await this.fbJoinOpen(code, using, () => (held = true));
    } finally {
      if (!held) using.then(() => releaseDb(0), () => {});
    }
  }

  async fbJoinOpen(code, using, hold) {
    const { db, api } = await fbTimeout(using, 8000, 'database');
    const room = api.ref(db, `rooms/${code}`);
    const at = (p) => api.child(room, p);
    const open = await fbTimeout(api.get(at('open')), 8000, 'room');
    if (!open.exists()) throw netError('notfound', 'Room not found. Check the code - the host may have left.');
    const me = api.push(at('h')).key; // a unique, time-ordered id
    const fb = { api, db, room, at, offs: [], host: false, me };
    this.fb = fb;
    this.fbClock(fb);
    hold();
    const conn = this.fbConn(
      (m) => (m && m.t === 'in' ? this.fbLatest(fb, 'in', `in/${me}`, this.fbPack(m)) : api.push(at('h'), { k: 'msg', f: me, m: this.fbPack(m) })),
      () => api.set(at(`gone/${me}`), true),
    );
    api.onDisconnect(at(`gone/${me}`)).set(true);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(netError('notfound', 'The host did not answer. Try again.')), 8000);
      let accepted = false;
      fb.offs.push(api.onChildAdded(at(`c/${me}`), (snap) => {
        const v = snap.val() || {};
        if (v.k === 'accept' && !accepted) {
          accepted = true;
          clearTimeout(timer);
          resolve();
        } else if (v.k === 'msg') {
          const m = this.fbUnpack(v.m);
          if (m) conn.fire('data', m);
        } else if (v.k === 'rtc' && conn.link) {
          conn.link.receive(this.fbUnpack(v.s)).catch((err) => console.warn('[net] direct link', err && err.message));
        }
        else if (v.k === 'close') conn.fire('close');
      }));
      api.push(at('h'), { k: 'connect', f: me });
    });
    // messages to everyone, from now on only
    fb.offs.push(api.onChildAdded(api.query(at('all'), api.orderByKey(), api.startAfter(me)), (snap) => {
      const v = snap.val();
      const m = v && this.fbUnpack(v.m);
      if (m) conn.fire('data', m);
    }));
    fb.offs.push(api.onValue(at('snap'), (snap) => {
      const v = this.fbUnpack(snap.val());
      if (v) conn.fire('data', v);
    }));
    fb.offs.push(api.onValue(at('open'), (snap) => {
      if (!snap.exists()) conn.fire('close');
    }));
    this.attach('host', conn);
    // now try a direct link; the database carries the game until it opens
    const link = this.fbLink(conn, (d) => api.push(at('h'), { k: 'rtc', f: me, s: d }));
    if (link) link.start().catch((err) => console.warn('[net] direct link', err && err.message));
  }

  fbCleanup(closing = false) {
    const fb = this.fb;
    if (!fb) return;
    this.fb = null;
    for (const off of fb.offs) {
      try {
        off();
      } catch (_) {
        /* ignore */
      }
    }
    try {
      if (fb.host && closing) fb.api.remove(fb.room);
      else if (!fb.host && fb.me) fb.api.set(fb.at(`gone/${fb.me}`), true);
    } catch (_) {
      /* ignore */
    }
    releaseDb(); // closes the connection once no room uses it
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

function withTimeout(promise, ms, makeErr) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(makeErr()), ms);
    promise.then((v) => {
      clearTimeout(t);
      resolve(v);
    }, (e) => {
      clearTimeout(t);
      reject(e);
    });
  });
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
export function encodeSnapshot(sim, events, acks = null) {
  const snap = {
    t: 's',
    tm: r2(sim.time),
    fr: sim.frozen ? 1 : 0,
    f: sim.fighters.map((f) => [
      r2(f.x), r2(f.z), r2(f.y), r2(f.vx), r2(f.vz), r2(f.facing),
      STATE_CODES[f.state] ?? 0, r2(f.radius), r2(f.squash), r2(f.ghost), r2(f.mega), r2(f.turbo), r2(f.dashT),
      r2(f.inputX || 0), r2(f.inputZ || 0), // the stick, so a joiner can run the movement forward
    ]),
    sw: sim.sweeper ? r2(sim.sweeper.angle) : 0,
    b: sim.bumpers.map((b) => (b.alive ? r2(b.pulse) : -1)),
    p: sim.powerups.map((p) => [p.id, p.kind, r2(p.x), r2(p.z), r2(p.age)]),
    e: events.filter((e) => !LOCAL_EVENTS.has(e.type)),
  };
  // per player: [their clock when they sent the input in use, ms the host has used it]
  if (acks) snap.a = acks;
  return snap;
}

export function decodeFighter(a) {
  return {
    x: a[0], z: a[1], y: a[2], vx: a[3], vz: a[4], facing: a[5],
    state: STATE_NAMES[a[6]] || 'alive', radius: a[7], squash: a[8], ghost: a[9], mega: a[10], turbo: a[11], dashT: a[12],
    ix: a[13] || 0, iz: a[14] || 0,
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
