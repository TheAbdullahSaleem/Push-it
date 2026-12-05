// Online rooms: hosting, joining, the lobby and keeping a match in sync.
// The host's game runs the real match (the same code as local Party mode);
// joiners send their input and draw the host's snapshots. See net.js.

import { NetSession, NET_VERSION, MAX_PLAYERS, cleanRoomCode, isRoomCode, cleanName, randomName, encodeSnapshot } from './net.js';
import { platform } from './platform.js';
import { getSkin, SKINS } from './skins.js';
import { THEMES, THEME_ORDER } from './sim/levels.js';
import { colorDistance } from './sim/sim.js';

const SNAP_INTERVAL = 1 / 20; // host -> joiners, world snapshots
const INPUT_INTERVAL = 1 / 30; // joiner -> host, stick input
const PING_MS = 1500;
const SILENT_MS = 10000; // no message for this long: the link is dead
const SPARE_SKINS = ['ocean', 'bubblegum', 'sprout', 'coral', 'imp', 'royal', 'tangerine', 'mint'];

const $ = (id) => document.getElementById(id);

// Everyone keeps their own skin unless it looks too much like an earlier player's.
export function distinctSkins(wanted) {
  const out = [];
  for (const id of wanted) {
    let s = getSkin(id);
    const clash = (c) => out.some((o) => o.id === c.id || colorDistance(o.color, c.color) < 110);
    if (clash(s)) s = SPARE_SKINS.map(getSkin).find((c) => !clash(c)) || s;
    out.push(s);
  }
  return out.map((s) => s.id);
}

export class Online {
  constructor(game) {
    this.game = game;
    this.session = null;
    this.role = null; // 'host' | 'client'
    this.code = null;
    this.players = []; // host: [{id, name, skin, input, dashSeen, dashPending, lastSeen, left}]
    this.me = 0;
    this.inMatch = false;
    this.busy = false;
    this.events = [];
    this.snapAcc = 0;
    this.lastInputSent = 0;
    this.dashCount = 0;
    this.lastSent = '';
    this.lockedName = null; // CrazyGames username, when signed in
    // automated tests connect tabs of one browser instead of using the internet
    // (?net=relay forces the relay fallback, for testing it)
    const net = new URLSearchParams(window.location.search).get('net');
    this.transport = ['local', 'relay', 'firebase'].includes(net) ? net : 'peer';
    this.bindUi();
  }

  get active() {
    return !!this.session;
  }

  get isHost() {
    return this.role === 'host';
  }

  get cfg() {
    return this.game.save.data.online;
  }

  bindUi() {
    const ui = this.game.ui;
    ui.on('online', () => this.open());
    ui.on('online-host', () => this.host());
    ui.on('online-join', () => this.join($('online-code').value));
    ui.on('online-back', () => this.game.toMenu());
    ui.on('online-leave', () => this.game.toMenu());
    ui.on('lobby-start', () => this.startMatch());
    ui.on('lobby-copy', () => this.copyLink());
    ui.on('lobby-set', (btn) => this.setOption(btn.dataset.key, btn.dataset.value));
    ui.on('lobby-arena', () => this.cycleArena());
    const code = $('online-code');
    code.addEventListener('input', () => {
      const c = cleanRoomCode(code.value);
      if (c !== code.value) code.value = c;
    });
    code.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this.join(code.value);
    });
    $('online-name').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') e.target.blur();
    });
    $('online-name').addEventListener('change', () => this.myName());
  }

  // ---------------- screens ----------------
  async open() {
    const g = this.game;
    g.enterMenuWorld();
    g.state = 'online';
    g.returnTo = 'menu';
    this.status('');
    g.ui.show('online');
    const input = $('online-name');
    const data = g.save.data;
    if (!data.name) {
      data.name = randomName();
      g.save.save();
    }
    input.value = data.name;
    // CrazyGames multiplayer games show the player's CrazyGames username
    const cg = await platform.getUsername();
    if (cg) {
      this.lockedName = cleanName(cg, data.name);
      input.value = this.lockedName;
      input.disabled = true;
    }
  }

  myName() {
    const g = this.game;
    if (this.lockedName) return this.lockedName;
    const input = $('online-name');
    const name = cleanName(input.value, g.save.data.name || randomName());
    input.value = name;
    if (name !== g.save.data.name) {
      g.save.data.name = name;
      g.save.save();
    }
    return name;
  }

  status(text, error = false) {
    const el = $('online-status');
    el.textContent = text;
    el.classList.toggle('error', error);
  }

  // opened from an invite link (?room=CODE or a CrazyGames invite)
  async openAndJoin(code) {
    if (this.active) {
      if (this.code === cleanRoomCode(code)) return;
      this.leave();
    }
    await this.open();
    $('online-code').value = cleanRoomCode(code);
    this.join(code);
  }

  async openAndHost() {
    await this.open();
    this.host();
  }

  // ---------------- hosting ----------------
  async host() {
    if (this.busy || this.active) return;
    const g = this.game;
    const name = this.myName();
    this.busy = true;
    this.status('Creating a room...');
    const s = new NetSession(this.transport);
    try {
      const code = await s.host();
      if (g.state !== 'online') throw Object.assign(new Error(''), { code: 'cancelled' });
      this.attach(s, 'host');
      this.code = code;
      this.me = 0;
      this.players = [{ id: 'self', name, skin: g.save.data.skin, lastSeen: Date.now() }];
      platform.updateRoom(code, true);
      this.showLobby();
    } catch (err) {
      s.close();
      if (err.code !== 'cancelled') this.status(err.message || 'Could not create a room.', true);
    } finally {
      this.busy = false;
    }
  }

  // ---------------- joining ----------------
  async join(text) {
    if (this.busy || this.active) return;
    const g = this.game;
    const code = cleanRoomCode(text);
    if (!isRoomCode(code)) {
      this.status('Enter the 5-letter room code from your friend.', true);
      return;
    }
    const name = this.myName();
    this.busy = true;
    this.status(`Joining room ${code}...`);
    const s = new NetSession(this.transport);
    s.onStatus = (text) => this.status(text);
    try {
      await s.join(code);
      if (g.state !== 'online') throw Object.assign(new Error(''), { code: 'cancelled' });
      this.attach(s, 'client');
      this.code = code;
      this.lastHeard = Date.now();
      s.send('host', { t: 'hello', v: NET_VERSION, name, skin: g.save.data.skin });
      this.status('Connected! Waiting for the host...');
      this.welcomeTimer = setTimeout(() => {
        if (this.role === 'client' && !this.welcomed) this.fail('The host did not answer. Try again.');
      }, 8000);
    } catch (err) {
      s.close();
      if (err.code !== 'cancelled') this.status(err.message || 'Could not join that room.', true);
    } finally {
      this.busy = false;
    }
  }

  attach(s, role) {
    this.session = s;
    this.role = role;
    this.welcomed = role === 'host';
    this.inMatch = false;
    this.events = [];
    s.onPeerJoin = (id) => this.pending(id);
    s.onPeerLeave = (id) => this.playerLeft(id);
    s.onMessage = (id, msg) => {
      try {
        if (this.role === 'host') this.hostMessage(id, msg);
        else this.clientMessage(msg);
      } catch (err) {
        console.error('[online] bad message', err);
      }
    };
    s.onClosed = () => this.hostGone('The host left the game.');
    clearInterval(this.heartbeat);
    this.heartbeat = setInterval(() => this.beat(), PING_MS);
  }

  // a failed join after connecting: back to the Online screen with a message
  fail(text) {
    this.leave();
    if (this.game.state !== 'online') this.game.ui.show('online');
    this.game.state = 'online';
    this.status(text, true);
  }

  hostGone(text) {
    const g = this.game;
    const wasWaiting = !this.welcomed;
    this.leave();
    if (wasWaiting && g.state === 'online') {
      this.status(text, true);
      return;
    }
    g.toMenu();
    g.ui.toast(text, 3500);
  }

  /** Leaves the room (and closes it, for the host). Safe to call twice. */
  leave() {
    const s = this.session;
    if (!s) return;
    if (this.role === 'client') s.send('host', { t: 'bye' });
    else s.broadcast({ t: 'closed' });
    s.onPeerJoin = s.onPeerLeave = s.onMessage = s.onClosed = () => {};
    setTimeout(() => s.close(), 150); // let the goodbye go out first
    this.session = null;
    this.role = null;
    this.code = null;
    this.players = [];
    this.inMatch = false;
    this.welcomed = false;
    clearInterval(this.heartbeat);
    clearTimeout(this.welcomeTimer);
    platform.leftRoom();
  }

  // ---------------- heartbeat ----------------
  beat() {
    const s = this.session;
    if (!s) return;
    const now = Date.now();
    if (this.isHost) {
      s.broadcast({ t: 'ping' });
      for (const p of this.players) {
        if (p.id !== 'self' && !p.left && now - p.lastSeen > SILENT_MS) {
          s.drop(p.id);
          this.playerLeft(p.id);
        }
      }
      for (const [id, since] of this.waiting || []) {
        if (now - since > SILENT_MS) {
          s.drop(id);
          this.waiting.delete(id);
        }
      }
    } else {
      s.send('host', { t: 'ping' });
      if (now - this.lastHeard > SILENT_MS) this.hostGone('Lost the connection to the host.');
    }
  }

  // ---------------- host side ----------------
  pending(id) {
    // connected, but not a player until it says hello
    (this.waiting = this.waiting || new Map()).set(id, Date.now());
  }

  hostMessage(id, msg) {
    const p = this.players.find((q) => q.id === id);
    if (p) p.lastSeen = Date.now();
    switch (msg.t) {
      case 'hello':
        this.onHello(id, msg);
        break;
      case 'in':
        if (p && !p.left) {
          p.input = { x: clamp1(msg.x), z: clamp1(msg.z) };
          if (Number.isFinite(msg.c)) {
            p.ackT = msg.c; // the joiner's prediction clock when this input began
            p.ackAt = performance.now();
          }
          const d = Number(msg.d) || 0;
          if (d > (p.dashSeen || 0)) {
            p.dashPending = true;
            p.dashSeen = d;
          }
        }
        break;
      case 'bye':
        this.session.drop(id);
        this.playerLeft(id);
        break;
      default:
        break;
    }
  }

  onHello(id, msg) {
    const s = this.session;
    if (this.waiting) this.waiting.delete(id);
    if (this.players.some((q) => q.id === id)) return;
    const reject = (reason) => {
      s.send(id, { t: 'reject', reason });
      setTimeout(() => s.drop(id), 300);
    };
    if (msg.v !== NET_VERSION) return reject('That room runs a different version of the game. Both players should reload the page.');
    if (this.inMatch) return reject('That match has already started. Try again when it ends.');
    const live = this.players.filter((q) => !q.left);
    if (live.length >= MAX_PLAYERS) return reject('That room is full (4 players).');
    const taken = new Set(live.map((q) => q.name));
    let name = cleanName(msg.name, `Player ${live.length + 1}`);
    if (taken.has(name)) name = `${name.slice(0, 12)} ${live.length + 1}`;
    const skin = SKINS.some((k) => k.id === msg.skin) ? msg.skin : 'ocean';
    this.players = live;
    this.players.push({ id, name, skin, input: { x: 0, z: 0 }, dashSeen: 0, lastSeen: Date.now() });
    this.sendWelcomes();
    this.game.ui.toast(`${name} joined!`);
    this.game.audio.play('life');
    this.refreshLobby();
  }

  sendWelcomes() {
    this.players.forEach((p, idx) => {
      if (p.id !== 'self') this.session.send(p.id, { t: 'welcome', idx });
    });
  }

  playerLeft(id) {
    if (this.waiting) this.waiting.delete(id);
    const idx = this.players.findIndex((q) => q.id === id);
    if (idx < 0) return;
    const p = this.players[idx];
    if (p.left) return;
    this.game.ui.toast(`${p.name} left.`);
    if (this.inMatch) {
      // keep everyone's numbers during the match; the leaver just drops out
      p.left = true;
      const f = this.game.sim && this.game.sim.party ? this.game.sim.humans[idx] : null;
      if (f && f.state !== 'out') f.state = 'out';
      return;
    }
    this.players.splice(idx, 1);
    this.sendWelcomes();
    this.refreshLobby();
  }

  lobbyView() {
    const players = this.players.filter((p) => !p.left).map((p) => ({ name: p.name, skin: p.skin }));
    return { t: 'lobby', code: this.code, players, cfg: { ...this.cfg } };
  }

  refreshLobby() {
    if (!this.isHost) return;
    const view = this.lobbyView();
    this.session.broadcast(view);
    this.lobby = view;
    if (this.game.state === 'lobby') this.renderLobby();
  }

  setOption(key, value) {
    if (!this.isHost || !['bots', 'botSkill', 'rounds'].includes(key)) return;
    this.cfg[key] = typeof this.cfg[key] === 'number' ? Number(value) : value;
    this.game.save.save();
    this.refreshLobby();
  }

  cycleArena() {
    if (!this.isHost) return;
    const list = ['random', ...THEME_ORDER];
    this.cfg.arena = list[(list.indexOf(this.cfg.arena) + 1) % list.length];
    this.game.save.save();
    this.refreshLobby();
  }

  startMatch() {
    const g = this.game;
    if (!this.isHost || this.inMatch) return;
    this.players = this.players.filter((p) => !p.left);
    if (this.players.length < 2) {
      g.ui.toast('Wait for at least one friend to join.');
      return;
    }
    this.sendWelcomes();
    for (const p of this.players) {
      p.input = { x: 0, z: 0 };
      p.dashPending = false;
    }
    this.inMatch = true;
    platform.updateRoom(this.code, false);
    const { bots, botSkill, rounds, arena } = this.cfg;
    this.matchSpec = {
      cfg: { bots, botSkill, rounds, arena },
      names: this.players.map((p) => p.name),
      skins: distinctSkins(this.players.map((p) => p.skin)),
    };
    g.startOnlineMatch({ ...this.matchSpec, me: 0 });
    g.startRound();
  }

  // called by the game when the host starts a round
  roundStarted(seed) {
    const g = this.game;
    const m = g.match;
    for (const p of this.players) {
      p.dashPending = false;
      p.ackT = null; // each round the joiner's prediction clock starts again
    }
    this.events = [];
    this.snapAcc = SNAP_INTERVAL;
    this.session.broadcast({
      t: 'round', ...this.matchSpec, round: m.round, seed, calm: !!g.testCalm, wins: m.wins, kos: m.kos,
    });
  }

  roundOver(winner) {
    const m = this.game.match;
    this.flushSnapshot();
    this.session.broadcast({ t: 'roundOver', winner, wins: m.wins, kos: m.kos });
  }

  matchOver() {
    const m = this.game.match;
    this.session.broadcast({ t: 'match', wins: m.wins, kos: m.kos });
    this.inMatch = false;
    platform.updateRoom(this.code, true);
  }

  // events the host's world produced, sent with the next snapshot
  collect(events) {
    if (this.isHost && this.inMatch) for (const e of events) this.events.push(e);
  }

  flushSnapshot() {
    const sim = this.game.sim;
    if (!sim || !this.session) return;
    const now = performance.now();
    const acks = this.players.map((p) => (p.ackT != null && !p.left ? [p.ackT, Math.round(now - p.ackAt)] : 0));
    this.session.broadcast(encodeSnapshot(sim, this.events, acks));
    this.events = [];
    this.snapAcc = 0;
  }

  // ---------------- client side ----------------
  clientMessage(msg) {
    const g = this.game;
    this.lastHeard = Date.now();
    switch (msg.t) {
      case 'welcome':
        this.me = Number(msg.idx) || 0;
        if (!this.welcomed) {
          this.welcomed = true;
          clearTimeout(this.welcomeTimer);
          this.showLobby();
        }
        break;
      case 'reject':
        this.fail(String(msg.reason || 'Could not join that room.').slice(0, 120));
        break;
      case 'closed':
        this.hostGone('The host closed the room.');
        break;
      case 'lobby':
        this.lobby = {
          code: this.code,
          players: (msg.players || []).slice(0, MAX_PLAYERS).map((p, i) => ({ name: cleanName(p.name, `Player ${i + 1}`), skin: getSkin(p.skin).id })),
          cfg: msg.cfg || {},
        };
        if (g.state === 'lobby') this.renderLobby();
        break;
      case 'round': {
        if (!this.welcomed) break;
        const names = (msg.names || []).slice(0, MAX_PLAYERS).map((n, i) => cleanName(n, `Player ${i + 1}`));
        const skins = (msg.skins || []).map((id) => getSkin(id).id);
        const fresh = !g.match || !g.match.online || msg.round === 1;
        if (fresh) g.startOnlineMatch({ cfg: msg.cfg, names, skins, me: this.me });
        g.match.wins = [...msg.wins];
        g.match.kos = [...msg.kos];
        this.inMatch = true;
        g.testCalm = !!msg.calm;
        g.startRound({ round: msg.round, seed: msg.seed });
        break;
      }
      case 's':
        if (g.match && g.match.online && g.sim && g.sim.mirror) g.sim.applySnapshot(msg);
        break;
      case 'roundOver':
        if (g.match && g.match.online && g.state !== 'roundEnd') g.onRoundOver(msg);
        break;
      case 'match':
        this.inMatch = false;
        if (g.match && g.match.online) g.onMatchOver(msg);
        break;
      case 'toLobby':
        this.inMatch = false;
        if (g.state !== 'lobby' && g.state !== 'online') this.showLobby();
        break;
      default:
        break;
    }
  }

  // ---------------- per frame ----------------
  /** Input for the host's world (one per player), or [] on a joiner (sent to the host). */
  readInput() {
    const g = this.game;
    const paused = g.state !== 'playing';
    let x = 0;
    let z = 0;
    let dash = false;
    if (!paused) {
      const mv = g.input.getMove();
      x = mv.x;
      z = mv.z;
      dash = g.input.consumeDash();
    } else g.input.clearDash();
    // the camera is turned to each player's side: turn the controls with it, so
    // 'up' always moves away from you on screen
    const yaw = (g.sim && g.sim.viewYaw) || 0;
    if (yaw) {
      const c = Math.cos(yaw);
      const s = Math.sin(yaw);
      const wx = x * c + z * s;
      z = -x * s + z * c;
      x = wx;
    }
    if (!this.isHost) {
      this.sendInput(x, z, dash);
      // the joiner moves its own fighter at once (prediction); the host corrects it
      const own = [];
      own[this.me] = { x, z, dash };
      return own;
    }
    return this.players.map((p, i) => {
      if (i === 0) return { x, z, dash };
      if (p.left) return { x: 0, z: 0, dash: false };
      const d = !!p.dashPending;
      p.dashPending = false;
      return { x: p.input.x, z: p.input.z, dash: d };
    });
  }

  sendInput(x, z, dash) {
    if (!this.session) return;
    if (dash) this.dashCount++;
    const now = performance.now() / 1000;
    const key = `${x.toFixed(2)},${z.toFixed(2)},${this.dashCount}`;
    const relay = this.session.via === 'relay' || this.session.via === 'firebase';
    // on a direct link, send steadily (a lost packet is never resent, the next one fixes it)
    const direct = this.session.allDirect();
    const due = now - this.lastInputSent >= (direct ? 1 / 30 : relay ? 1 / 20 : INPUT_INTERVAL);
    if (dash || (due && (direct || key !== this.lastSent || now - this.lastInputSent > 0.25))) {
      const sim = this.game.sim;
      const c = sim && sim.mirror ? Math.round(sim.predClock) : undefined;
      this.session.send('host', { t: 'in', x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100, d: this.dashCount, c });
      this.lastInputSent = now;
      this.lastSent = key;
    }
  }

  tick(dt) {
    if (!this.isHost || !this.inMatch || !this.session) return;
    if (!['countdown', 'playing', 'paused', 'roundEnd'].includes(this.game.state)) return;
    this.snapAcc += dt;
    // everyone on direct links: 30 updates a second, else 20 (database writes)
    if (this.snapAcc >= (this.session.allDirect() ? 1 / 30 : SNAP_INTERVAL)) this.flushSnapshot();
  }

  // ---------------- lobby ----------------
  showLobby() {
    const g = this.game;
    g.enterMenuWorld(true);
    g.state = 'lobby';
    g.returnTo = 'menu';
    if (this.isHost) {
      this.inMatch = false;
      this.session.broadcast({ t: 'toLobby' });
      this.refreshLobby();
    }
    this.renderLobby();
    g.ui.show('lobby');
  }

  renderLobby() {
    const g = this.game;
    const view = this.isHost ? this.lobbyView() : this.lobby || { players: [], cfg: {} };
    const cfg = view.cfg || {};
    const players = view.players.map((p, i) => ({
      name: p.name,
      color: getSkin(p.skin).color,
      host: i === 0,
      you: i === this.me,
    }));
    const arena = cfg.arena && cfg.arena !== 'random' && THEMES[cfg.arena] ? THEMES[cfg.arena].name : 'Random';
    const opts = {
      bots: [0, 1, 2, 3].map((n) => [n, String(n)]),
      botSkill: [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']],
      rounds: [[3, '3 wins'], [5, '5 wins'], [7, '7 wins']],
    };
    const n = players.length;
    let note;
    if (this.isHost) note = n < 2 ? 'Waiting for friends to join...' : `${n} players ready. Press Start when everyone is in!`;
    else note = this.inMatch ? 'A match is running. You will join the next one.' : 'Waiting for the host to start the match...';
    const summary = `${cfg.bots ?? 0} bots (${cfg.botSkill || 'normal'}), first to ${cfg.rounds || 3} wins, arena: ${arena}`;
    g.ui.renderLobby({
      code: this.code,
      link: platform.inviteLink(this.code),
      players,
      max: MAX_PLAYERS,
      host: this.isHost,
      cfg,
      opts,
      arena,
      summary,
      note,
      canStart: this.isHost && n >= 2,
    });
  }

  async copyLink() {
    const link = $('lobby-link').value;
    let ok = false;
    try {
      await navigator.clipboard.writeText(link);
      ok = true;
    } catch (_) {
      const el = $('lobby-link');
      el.select();
      try {
        ok = document.execCommand('copy');
      } catch (__) {
        ok = false;
      }
    }
    this.game.ui.toast(ok ? 'Invite link copied! Send it to your friends.' : 'Select the link and copy it.');
  }

  snapshot() {
    return {
      role: this.role,
      code: this.code,
      me: this.me,
      inMatch: this.inMatch,
      players: this.isHost ? this.players.filter((p) => !p.left).map((p) => p.name) : (this.lobby ? this.lobby.players.map((p) => p.name) : []),
      transport: this.transport,
      via: this.session ? this.session.via : null,
      direct: this.session ? this.session.allDirect() : false,
      lag: this.game.sim && this.game.sim.mirror ? this.game.sim.snapLag : null, // joiner: age of the host's last update (s)
    };
  }
}

function clamp1(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(-1, Math.min(1, n)) : 0;
}
