import { Arena, TILE } from './arena.js';
import { createRng } from './rng.js';
import { createBrain, thinkBot } from './ai.js';
import { SUDDEN_DEATH_AFTER, DIFFICULTY } from './levels.js';
import { decodeFighter } from '../net.js';

// All gameplay physics lives here, independent of rendering, so it can run in
// tests and at a fixed timestep (identical behaviour at 60, 144 or 165 Hz).
export const PHYS = {
  accel: 30,
  dashImpulse: 12.5,
  dashTime: 0.28,
  dashCooldown: 1.15,
  restitution: 1.08,
  dashHitBonus: 10,
  gravity: 34,
  maxSpeed: 19,
  baseRadius: 0.8,
  playerMass: 1.25, // the player is a bit heavier than bots: harder to shove
  outY: -24,
  koCreditWindow: 3.5,
  megaTime: 7,
  turboTime: 7,
  ghostTime: 3,
  respawnDelay: 1.3,
  powerupLife: 12,
  powerupInterval: 7.5,
  shockRadius: 7.5,
};

export const POWERUP_KINDS = ['mega', 'turbo', 'shock'];

const BOT_NAMES = [
  'Bonk', 'Wobbles', 'Squish', 'Thud', 'Boing', 'Pebble', 'Mochi', 'Gizmo', 'Noodle', 'Tumble',
  'Rumble', 'Bloop', 'Zippy', 'Dumpling', 'Bumper', 'Pudding', 'Waffles', 'Sprout', 'Rocket', 'Biscuit',
];

export const BOT_COLORS = [
  0x4fc3f7, 0xba68c8, 0xffb74d, 0x81c784, 0xf06292, 0x9575cd, 0x4db6ac, 0xe57373, 0xaed581, 0xffd54f, 0x7986cb, 0xa1887f,
];
export const BOT_ACCESSORIES = ['none', 'horns', 'antenna', 'cap', 'band', 'bow', 'none'];

function makeFighter(id, opts) {
  return {
    id,
    isPlayer: !!opts.isPlayer, // the single player of a solo level
    human: !!opts.human, // any human-controlled blob (solo player or party player)
    playerIndex: opts.playerIndex ?? -1,
    name: opts.name,
    skin: opts.skin, // renderer description {color, acc, ...}
    x: opts.x, z: opts.z, y: 0,
    vx: 0, vz: 0, vy: 0,
    facing: opts.facing || 0,
    radius: PHYS.baseRadius,
    mass: 1,
    baseMass: opts.human ? PHYS.playerMass : 1,
    state: 'alive', // alive | falling | out | respawning
    dashT: 0,
    dashCd: 0,
    mega: 0,
    turbo: 0,
    ghost: 0,
    lastHitBy: -1,
    lastHitTime: -99,
    squash: 0,
    kos: 0,
    respawnT: 0,
    inputX: 0,
    inputZ: 0,
    ai: null,
  };
}

export class Sim {
  /**
   * @param {object} o
   * @param {object} o.level        level definition from getLevel()
   * @param {object} [o.playerSkin] skin description for the player
   * @param {object[]} [o.botSkins] optional skins for the bots
   * @param {number} [o.lives]      player lives
   * @param {boolean} [o.attract]   menu background mode: every fighter is a bot
   * @param {number} [o.seed]
   */
  constructor(o) {
    this.level = o.level;
    this.attract = !!o.attract;
    // solo: one player with lives vs bots. party: 2-4 local humans (+ bots), one life per round
    this.mode = o.party ? 'party' : this.attract ? 'attract' : 'solo';
    this.party = this.mode === 'party';
    this.winner = null; // party round winner: playerIndex or 'draw'
    this.suddenDeathAfter = o.suddenDeathAfter ?? SUDDEN_DEATH_AFTER;
    // online joiner: no physics, follows the host's snapshots (see applySnapshot)
    this.mirror = !!o.mirror;
    // online joiner: index of its own player, moved locally at once (prediction)
    this.predictIdx = o.mirror && o.predict != null ? o.predict : null;
    this.predClock = 0; // ms of play on the joiner's own clock
    this.predHist = []; // recent predicted states: {t, x, z, vx, vz}
    this.corrX = 0; // position error still to ease out
    this.corrZ = 0;
    this.predOk = false; // true once the host has answered one of our inputs
    this.targets = null;
    this.snapAge = 0;
    this.rng = createRng(o.seed ?? (Date.now() & 0xffffffff));
    this.arena = new Arena(this.level);
    this.time = 0; // time since play began (after countdown)
    this.frozen = true;
    this.events = [];
    this.fighters = [];
    this.powerups = [];
    this.bumpers = [];
    this.sweeper = null;
    this.nextPowerupAt = 4.5;
    this.powerupId = 0;
    this.diff = o.difficulty || DIFFICULTY.normal;
    this.introTime = 0; // counts up during the countdown (drop-in animation)
    this.lives = o.lives ?? 3;
    this.livesLostThisLevel = 0;
    this.result = null; // 'cleared' | 'failed' | 'attractDone'
    this.resultDelay = 0;
    this.pendingResult = null;
    this.suddenDeath = false;

    this.buildHazards();
    this.spawnFighters(o);
  }

  emit(type, data) {
    this.events.push({ type, ...data });
  }

  drainEvents() {
    const e = this.events;
    this.events = [];
    return e;
  }

  // ---------- setup ----------
  buildHazards() {
    const L = this.level;
    if (L.sweeper) {
      this.sweeper = {
        angle: this.rng() * Math.PI,
        speed: L.sweeper,
        length: L.size * 0.92,
        barRadius: 0.38,
      };
      // the pivot behaves like a soft bumper
      this.bumpers.push({ x: 0, z: 0, r: 0.75, strength: 5, pivot: true, alive: true, pulse: 0 });
    }
    if (L.bumpers > 0) {
      const ringR = Math.min(L.size * 0.55, Math.max(3.2, L.size * 0.45));
      const offset = this.rng() * Math.PI * 2;
      for (let k = 0; k < L.bumpers; k++) {
        const a = offset + (k / L.bumpers) * Math.PI * 2;
        const t = this.nearestTile(Math.cos(a) * ringR, Math.sin(a) * ringR, this.arena.tiles);
        if (!t) continue;
        this.bumpers.push({ x: t.x, z: t.z, r: 0.75, strength: 11, pivot: false, alive: true, pulse: 0 });
      }
    }
  }

  nearestTile(x, z, list) {
    let best = null;
    let bd = Infinity;
    for (const t of list) {
      if (t.state !== 'solid') continue;
      const d = (t.x - x) ** 2 + (t.z - z) ** 2;
      if (d < bd && !this.blocked(t.x, t.z)) {
        bd = d;
        best = t;
      }
    }
    return best;
  }

  blocked(x, z) {
    for (const b of this.bumpers) if (Math.hypot(b.x - x, b.z - z) < b.r + 1.0) return true;
    return false;
  }

  spawnFighters(o) {
    const L = this.level;
    const names = [...BOT_NAMES];
    const pickName = () => names.splice(Math.floor(this.rng() * names.length), 1)[0] || 'Blob';
    const humans = this.party ? o.party.humans : this.attract ? [] : [{ skin: o.playerSkin, name: 'You' }];
    const total = L.bots + (this.attract ? 1 : humans.length);
    // humans are spread evenly around the circle with bots between them
    const humanSlot = new Map();
    humans.forEach((h, i) => humanSlot.set(Math.round((i * total) / humans.length) % total, i));
    const spawnR = L.shape === 'ring' ? L.size * 0.68 : L.size * 0.55;
    const tiles = this.arena.tiles;
    const used = [];
    const place = (x, z) => {
      const avail = tiles.filter((t) => !used.includes(t));
      const t = this.nearestTile(x, z, avail) || tiles[0];
      used.push(t);
      return t;
    };

    // bots never wear a colour that could be mistaken for a player's
    const humanColors = humans.map((h) => h.skin && h.skin.color).filter((c) => c != null);
    let palette = BOT_COLORS.filter((c) => humanColors.every((hc) => colorDistance(c, hc) > 110));
    if (palette.length < 3) palette = BOT_COLORS;

    // player at the "south" spot (or centre on full shapes), bots around
    const startAngle = Math.PI / 2;
    for (let k = 0; k < total; k++) {
      const hi = humanSlot.has(k) ? humanSlot.get(k) : -1;
      const human = hi >= 0;
      const isPlayer = human && !this.party;
      let x;
      let z;
      if (isPlayer && L.shape !== 'ring') {
        x = 0;
        z = L.size * 0.25;
      } else {
        const a = startAngle + (k / total) * Math.PI * 2;
        x = Math.cos(a) * spawnR;
        z = Math.sin(a) * spawnR;
      }
      const t = place(x, z);
      const skin = human
        ? humans[hi].skin
        : (o.botSkins && o.botSkins[k]) || {
          color: palette[(k * 5 + L.number) % palette.length],
          acc: BOT_ACCESSORIES[(k * 3 + L.number) % BOT_ACCESSORIES.length],
        };
      const f = makeFighter(k, {
        isPlayer,
        human,
        playerIndex: hi,
        name: human ? humans[hi].name : pickName(),
        skin,
        x: t.x,
        z: t.z,
        facing: Math.atan2(-t.x, -t.z), // look at the centre
      });
      if (!human) {
        const skillJitter = (this.rng() - 0.5) * 0.12;
        const skill = this.attract ? 0.35 + this.rng() * 0.4 : Math.max(0.02, Math.min(0.97, L.skill * this.diff.skillMul + skillJitter * L.skill));
        f.ai = createBrain(skill, this.rng);
      }
      this.fighters.push(f);
    }
    this.player = this.fighters.find((f) => f.isPlayer) || null;
    this.humans = this.fighters.filter((f) => f.human).sort((a, b) => a.playerIndex - b.playerIndex);
  }

  // ---------- main step ----------
  start() {
    this.frozen = false;
  }

  /**
   * @param {number} dt fixed step
   * @param {{x:number,z:number,dash:boolean}|Array} input one input (solo) or one per playerIndex (party)
   */
  step(dt, input) {
    if (this.mirror) {
      this.mirrorStep(dt, input);
      return;
    }
    if (this.frozen) {
      this.introTime += dt;
      for (const f of this.fighters) f.squash = Math.max(0, f.squash - dt * 3);
      return;
    }
    this.time += dt;
    this.updateArena(dt);
    this.updatePowerups(dt);
    this.stepFighters(dt, input);
  }

  // ---------- online joiner ----------
  /** Takes a snapshot from the host (see encodeSnapshot in net.js). */
  applySnapshot(s) {
    if (this.frozen && !s.fr) this.frozen = false;
    if (!this.frozen) {
      // follow the host's clock; jump if far off, otherwise ease in
      const d = s.tm - this.time;
      this.time = Math.abs(d) > 0.3 ? s.tm : this.time + d * 0.2;
    }
    this.targets = s.f.map(decodeFighter);
    this.snapAge = 0;
    // how old the host's world already was when it reached us (null if unknown)
    this.snapLag = this.updateAge(s);
    // the host's world is already this old: run the others' movement forward to now
    const ahead = Math.round(Math.min(this.snapLag || 0, 0.3) * 120);
    const own = this.ownFighter();
    this.targets.forEach((t, i) => {
      const f = this.fighters[i];
      if (f && f !== own) for (let n = 0; n < ahead; n++) this.advance(t, f, 1 / 120);
    });
    this.targets.forEach((t, i) => {
      const f = this.fighters[i];
      if (!f) return;
      if (f === own && this.reconcile(f, t, s.a && s.a[this.predictIdx])) return;
      // before the host has used any of our input, keep moving on our own
      if (f === own && !this.predOk && f.state === 'alive' && t.state === 'alive' && this.predClock < 1500) return;
      if (f === own) this.resetPrediction();
      const was = f.state;
      f.state = t.state;
      f.radius = t.radius;
      f.ghost = t.ghost;
      f.mega = t.mega;
      f.turbo = t.turbo;
      f.dashT = t.dashT;
      f.squash = Math.max(f.squash, t.squash);
      f.vx = t.vx;
      f.vz = t.vz;
      if (was !== t.state || Math.hypot(t.x - f.x, t.z - f.z) > 4) {
        f.x = t.x;
        f.z = t.z;
        f.y = t.y;
      }
    });
    if (this.sweeper) this.sweeper.angle = s.sw;
    (s.b || []).forEach((p, i) => {
      const b = this.bumpers[i];
      if (!b) return;
      b.alive = p >= 0;
      if (p > b.pulse) b.pulse = p;
    });
    const keep = new Map(this.powerups.map((p) => [p.id, p]));
    this.powerups = (s.p || []).map(([id, kind, x, z, age]) => {
      const p = keep.get(id) || { id, kind, alive: true };
      Object.assign(p, { x, z, age, alive: true });
      return p;
    });
    for (const e of s.e || []) {
      // our own dash was already shown when we pressed it
      if (own && e.type === 'dash' && e.id === own.id) continue;
      this.events.push(e);
    }
  }

  ownFighter() {
    if (this.predictIdx == null) return null;
    return this.fighters.find((f) => f.human && f.playerIndex === this.predictIdx) || null;
  }

  /**
   * How old (s) the host's world in this update is. Clocks on two devices disagree, so:
   * gap = our clock - host clock at sending = clock skew + travel time. The smallest
   * recent gap is skew + the quickest trip; the quickest trip is about half the round
   * trip we measure from the host's acks. Returns null when unknown.
   */
  updateAge(s) {
    const a = s.a && s.a[this.predictIdx];
    if (Array.isArray(a) && this.predClock > 0) {
      const rtt = this.predClock - a[0] - a[1];
      if (rtt > 0 && rtt < 3000) this.rtts = [...(this.rtts || []).slice(-39), rtt];
    }
    if (!Number.isFinite(s.gap)) return Number.isFinite(s.age) ? s.age / 1000 : null;
    this.gaps = [...(this.gaps || []).slice(-59), s.gap];
    const minGap = Math.min(...this.gaps);
    const trip = this.rtts && this.rtts.length ? Math.min(...this.rtts) / 2 : 60;
    return Math.max(0, Math.min(2000, s.gap - minGap + trip)) / 1000;
  }

  resetPrediction() {
    this.predHist = [];
    this.corrX = 0;
    this.corrZ = 0;
    this.predOk = false;
  }

  /**
   * Compares the host's view of our fighter with where we had predicted it at
   * the same moment, and eases out the difference. Returns false when the
   * fighter should simply follow the host (not alive, or no input used yet).
   */
  reconcile(f, t, ack) {
    if (t.state !== 'alive' || f.state !== 'alive' || !ack || !this.predHist.length) return false;
    f.radius = t.radius;
    f.ghost = t.ghost;
    f.mega = t.mega;
    f.turbo = t.turbo;
    f.squash = Math.max(f.squash, t.squash);
    const at = ack[0] + ack[1];
    const hist = this.predHist;
    let h = hist[hist.length - 1];
    for (let k = hist.length - 1; k >= 0; k--) {
      h = hist[k];
      if (hist[k].t <= at) break;
    }
    const ex = t.x - h.x;
    const ez = t.z - h.z;
    const err = Math.hypot(ex, ez);
    this.predOk = true;
    if (err > 2.5) {
      // far off (a big hit, or a long hiccup): jump to the host's answer
      f.x += ex + this.corrX;
      f.z += ez + this.corrZ;
      f.vx = t.vx;
      f.vz = t.vz;
      for (const p of hist) {
        p.x += ex;
        p.z += ez;
      }
      this.corrX = 0;
      this.corrZ = 0;
      return true;
    }
    if (err > 0.04) {
      // the path from that moment on was off by (ex, ez): fix the record, so the
      // next update does not count the same error again, and ease it into view
      for (const p of hist) {
        if (p.t < at) continue;
        p.x += ex;
        p.z += ez;
      }
      this.corrX += ex;
      this.corrZ += ez;
    }
    // a push or bump only the host saw: take on its velocity change
    const evx = t.vx - h.vx;
    const evz = t.vz - h.vz;
    if (Math.hypot(evx, evz) > 2.5) {
      f.vx += evx;
      f.vz += evz;
      for (const p of hist) if (p.t >= at) {
        p.vx += evx;
        p.vz += evz;
      }
    }
    return true;
  }

  // the joiner's own fighter: same movement rules as the host, run at once
  predictOwn(f, dt, input) {
    const inp = Array.isArray(input) ? input[this.predictIdx] : null;
    let ix = inp?.x || 0;
    let iz = inp?.z || 0;
    const m = Math.hypot(ix, iz);
    if (m > 1) {
      ix /= m;
      iz /= m;
    }
    f.inputX = ix;
    f.inputZ = iz;
    if (inp?.dash) this.tryDash(f);
    this.integrate(f, dt);
    // ease out the last correction from the host
    const a = 1 - Math.exp(-dt * 12);
    f.x += this.corrX * a;
    f.z += this.corrZ * a;
    this.corrX -= this.corrX * a;
    this.corrZ -= this.corrZ * a;
    // do not sink into other fighters while waiting for the host's push
    for (const o of this.fighters) {
      if (o === f || o.state !== 'alive') continue;
      const dx = f.x - o.x;
      const dz = f.z - o.z;
      const d = Math.hypot(dx, dz);
      const min = f.radius + o.radius;
      if (d > 0.0001 && d < min) {
        f.x += (dx / d) * (min - d);
        f.z += (dz / d) * (min - d);
      }
    }
    const hist = this.predHist;
    // the record keeps where we really are, including the part still easing in
    hist.push({ t: this.predClock, x: f.x + this.corrX, z: f.z + this.corrZ, vx: f.vx, vz: f.vz });
    while (hist.length > 1 && hist[0].t < this.predClock - 2000) hist.shift();
  }

  mirrorStep(dt, input) {
    for (const f of this.fighters) f.squash = Math.max(0, f.squash - dt * 3);
    if (this.frozen) {
      this.introTime += dt;
      return;
    }
    this.time += dt;
    this.predClock += dt * 1000;
    this.updateArena(dt);
    for (const p of this.powerups) p.age += dt;
    const own = this.ownFighter();
    const predicting = own && own.state === 'alive';
    if (predicting) this.predictOwn(own, dt, input);
    if (!this.targets) return;
    this.snapAge += dt;
    const k = 1 - Math.exp(-dt * 20);
    this.targets.forEach((t, i) => {
      const f = this.fighters[i];
      if (!f) return;
      if (predicting && this.predOk && f === own && t.state === 'alive') return;
      // keep moving them with their last stick input until the next update
      if (this.snapAge <= 0.5) this.advance(t, f, dt);
      f.x += (t.x - f.x) * k;
      f.z += (t.z - f.z) * k;
      f.y += (t.y - f.y) * k;
      if (f.state === 'falling') f.y = Math.min(f.y, t.y);
      f.facing = lerpAngle(f.facing, t.facing, k);
    });
  }

  /**
   * Moves a fighter's last known state (from a snapshot) forward in time with
   * the same movement rules as integrate(), using its last stick input. No
   * collisions or events: the host decides those.
   */
  advance(t, f, dt) {
    if (t.state === 'alive') {
      const botPace = f.ai ? 0.78 + 0.22 * f.ai.skill : 1;
      const accel = PHYS.accel * this.level.accelScale * botPace * (t.turbo > 0 ? 1.55 : 1) * (t.mega > 0 ? 0.85 : 1);
      t.vx += (t.ix || 0) * accel * dt;
      t.vz += (t.iz || 0) * accel * dt;
      const damp = Math.exp(-this.level.friction * (t.dashT > 0 ? 0.3 : 1) * dt);
      t.vx *= damp;
      t.vz *= damp;
      const sp = Math.hypot(t.vx, t.vz);
      const cap = t.dashT > 0 ? PHYS.maxSpeed * 1.3 : PHYS.maxSpeed;
      if (sp > cap) {
        t.vx *= cap / sp;
        t.vz *= cap / sp;
      }
      t.dashT = Math.max(0, t.dashT - dt);
    } else if (t.state !== 'falling') return;
    t.x += t.vx * dt;
    t.z += t.vz * dt;
  }

  // arena shrink / sudden death, crumbling tiles, sweeper and bumpers
  updateArena(dt) {
    const L = this.level;
    if (L.shrink && !this.arena.shrinking && this.time >= L.shrink.start) {
      this.arena.startShrink(this.time, L.shrink.speed, L.shrink.minR);
      this.emit('shrinkStart', {});
    } else if (!L.shrink && !this.arena.shrinking && this.time >= this.suddenDeathAfter) {
      this.suddenDeath = true;
      this.arena.startShrink(this.time, 0.45, L.minR);
      this.emit('shrinkStart', { sudden: true });
    }
    const tileChanges = this.arena.update(this.time, dt);
    if (tileChanges.warned) this.emit('tileWarn', { count: tileChanges.warned });
    if (tileChanges.dropped) this.emit('tileDrop', { count: tileChanges.dropped });
    if (this.sweeper && !this.mirror) this.sweeper.angle += this.sweeper.speed * dt;
    for (const b of this.bumpers) {
      b.pulse = Math.max(0, b.pulse - dt * 4);
      if (b.alive && !b.pivot && !this.arena.supported(b.x, b.z)) b.alive = false;
    }
  }

  stepFighters(dt, input) {
    for (const f of this.fighters) {
      if (f.state !== 'alive') continue;
      let ix = 0;
      let iz = 0;
      let dash = false;
      if (f.human) {
        const inp = Array.isArray(input) ? input[f.playerIndex] : input;
        ix = inp?.x || 0;
        iz = inp?.z || 0;
        dash = !!inp?.dash;
      } else if (f.ai) {
        const cmd = thinkBot(this, f, dt);
        ix = cmd.x;
        iz = cmd.z;
        dash = cmd.dash;
      }
      const m = Math.hypot(ix, iz);
      if (m > 1) {
        ix /= m;
        iz /= m;
      }
      f.inputX = ix;
      f.inputZ = iz;
      if (dash) this.tryDash(f);
    }

    for (const f of this.fighters) this.integrate(f, dt);
    this.collideFighters();
    for (const f of this.fighters) this.collideHazards(f);
    for (const f of this.fighters) this.checkSupport(f);
    this.checkPickups();
    this.checkOutcome(dt);
  }

  tryDash(f) {
    if (f.dashCd > 0 || f.state !== 'alive') return;
    let dx = f.inputX;
    let dz = f.inputZ;
    let m = Math.hypot(dx, dz);
    if (m < 0.2) {
      dx = Math.sin(f.facing);
      dz = Math.cos(f.facing);
      m = 1;
    }
    dx /= m;
    dz /= m;
    const imp = PHYS.dashImpulse * (L_ICE_DASH(this.level));
    f.vx = f.vx * 0.4 + dx * imp;
    f.vz = f.vz * 0.4 + dz * imp;
    f.dashT = PHYS.dashTime;
    // clumsy bots recover from a dash more slowly than the player
    const botSlow = f.ai ? 1.7 - 0.6 * f.ai.skill : 1;
    f.dashCd = PHYS.dashCooldown * (f.turbo > 0 ? 0.45 : 1) * botSlow;
    f.facing = Math.atan2(dx, dz);
    f.squash = Math.max(f.squash, 0.35);
    this.emit('dash', { id: f.id, x: f.x, z: f.z, dx, dz });
  }

  integrate(f, dt) {
    f.dashCd = Math.max(0, f.dashCd - dt);
    f.dashT = Math.max(0, f.dashT - dt);
    f.ghost = Math.max(0, f.ghost - dt);
    f.squash = Math.max(0, f.squash - dt * 3);
    if (f.mega > 0) {
      f.mega = Math.max(0, f.mega - dt);
      if (f.mega === 0) this.emit('powerEnd', { id: f.id, kind: 'mega' });
    }
    if (f.turbo > 0) {
      f.turbo = Math.max(0, f.turbo - dt);
      if (f.turbo === 0) this.emit('powerEnd', { id: f.id, kind: 'turbo' });
    }
    const targetR = PHYS.baseRadius * (f.mega > 0 ? 1.45 : 1);
    f.radius += (targetR - f.radius) * Math.min(1, dt * 8);
    f.mass = f.mega > 0 ? 2.8 : f.baseMass;

    if (f.state === 'respawning') {
      f.respawnT -= dt;
      if (f.respawnT <= 0) this.respawn(f);
      return;
    }
    if (f.state === 'out') return;

    if (f.state === 'alive') {
      const botPace = f.ai ? 0.78 + 0.22 * f.ai.skill : 1; // weak bots are slower
      const accel = PHYS.accel * this.level.accelScale * botPace * (f.turbo > 0 ? 1.55 : 1) * (f.mega > 0 ? 0.85 : 1);
      f.vx += f.inputX * accel * dt;
      f.vz += f.inputZ * accel * dt;
      const fr = this.level.friction * (f.dashT > 0 ? 0.3 : 1);
      const damp = Math.exp(-fr * dt);
      f.vx *= damp;
      f.vz *= damp;
      // on slippery worlds the friction-limited top speed is too high, so cap it
      const sp = Math.hypot(f.vx, f.vz);
      const cap = f.dashT > 0 ? PHYS.maxSpeed * 1.3 : PHYS.maxSpeed;
      if (sp > cap) {
        f.vx *= cap / sp;
        f.vz *= cap / sp;
      }
      if (Math.hypot(f.inputX, f.inputZ) > 0.15) {
        const want = Math.atan2(f.inputX, f.inputZ);
        f.facing = lerpAngle(f.facing, want, Math.min(1, dt * 14));
      } else if (sp > 1) {
        f.facing = lerpAngle(f.facing, Math.atan2(f.vx, f.vz), Math.min(1, dt * 6));
      }
    } else if (f.state === 'falling') {
      f.vy -= PHYS.gravity * dt;
      f.y += f.vy * dt;
      f.vx *= Math.exp(-0.4 * dt);
      f.vz *= Math.exp(-0.4 * dt);
      if (f.y < PHYS.outY) this.eliminate(f);
    }
    f.x += f.vx * dt;
    f.z += f.vz * dt;
  }

  canCollide(f) {
    return (f.state === 'alive' || (f.state === 'falling' && f.y > -0.9)) && f.ghost <= 0;
  }

  collideFighters() {
    const fs = this.fighters;
    for (let i = 0; i < fs.length; i++) {
      const a = fs[i];
      if (!this.canCollide(a)) continue;
      for (let j = i + 1; j < fs.length; j++) {
        const b = fs[j];
        if (!this.canCollide(b)) continue;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const minD = a.radius + b.radius;
        const d2 = dx * dx + dz * dz;
        if (d2 >= minD * minD) continue;
        const d = Math.sqrt(d2) || 0.0001;
        const nx = d2 > 0 ? dx / d : 1;
        const nz = d2 > 0 ? dz / d : 0;
        const ima = 1 / a.mass;
        const imb = 1 / b.mass;
        const overlap = minD - d;
        const sa = ima / (ima + imb);
        const sb = imb / (ima + imb);
        a.x -= nx * overlap * sa;
        a.z -= nz * overlap * sa;
        b.x += nx * overlap * sb;
        b.z += nz * overlap * sb;

        const rvx = b.vx - a.vx;
        const rvz = b.vz - a.vz;
        const vn = rvx * nx + rvz * nz;
        let power = 0;
        if (vn < 0) {
          const jImp = (-(1 + PHYS.restitution) * vn) / (ima + imb);
          a.vx -= jImp * ima * nx;
          a.vz -= jImp * ima * nz;
          b.vx += jImp * imb * nx;
          b.vz += jImp * imb * nz;
          power = -vn;
        }
        // dash smashes add a strong extra shove to the victim
        if (a.dashT > 0) power += this.smash(a, b, nx, nz);
        if (b.dashT > 0) power += this.smash(b, a, -nx, -nz);

        if (power > 2.5) {
          a.lastHitBy = b.id;
          a.lastHitTime = this.time;
          b.lastHitBy = a.id;
          b.lastHitTime = this.time;
          const s = Math.min(1, power / 14);
          a.squash = Math.max(a.squash, s);
          b.squash = Math.max(b.squash, s);
          this.emit('hit', {
            a: a.id, b: b.id,
            x: (a.x + b.x) / 2, z: (a.z + b.z) / 2,
            power,
          });
        }
      }
    }
  }

  smash(att, vic, nx, nz) {
    const ratio = Math.max(0.35, Math.min(2.6, att.mass / vic.mass));
    const knock = vic.human ? this.diff.playerKnock : 1;
    const bonus = PHYS.dashHitBonus * ratio * knock * L_ICE_DASH(this.level);
    vic.vx += nx * bonus;
    vic.vz += nz * bonus;
    att.vx *= 0.35;
    att.vz *= 0.35;
    att.dashT = 0;
    this.emit('smash', { att: att.id, vic: vic.id, x: vic.x, z: vic.z, power: bonus });
    return bonus;
  }

  collideHazards(f) {
    if (!this.canCollide(f) || f.state !== 'alive') return;
    for (const b of this.bumpers) {
      if (!b.alive) continue;
      const dx = f.x - b.x;
      const dz = f.z - b.z;
      const minD = f.radius + b.r;
      const d = Math.hypot(dx, dz);
      if (d >= minD) continue;
      const nx = d > 0 ? dx / d : 1;
      const nz = d > 0 ? dz / d : 0;
      f.x = b.x + nx * minD;
      f.z = b.z + nz * minD;
      const vn = f.vx * nx + f.vz * nz;
      if (vn < 0) {
        f.vx -= 2 * vn * nx;
        f.vz -= 2 * vn * nz;
      }
      const out = f.vx * nx + f.vz * nz;
      const want = b.strength / Math.sqrt(f.mass);
      if (out < want) {
        f.vx += nx * (want - out);
        f.vz += nz * (want - out);
      }
      if (!b.pivot || Math.abs(vn) > 2) {
        b.pulse = 1;
        f.squash = Math.max(f.squash, 0.6);
        this.emit('bump', { x: f.x - nx * f.radius, z: f.z - nz * f.radius, id: f.id, pivot: b.pivot });
      }
    }
    const s = this.sweeper;
    if (s) {
      const ax = Math.cos(s.angle) * s.length;
      const az = Math.sin(s.angle) * s.length;
      // closest point on segment (-a .. +a)
      const t = Math.max(-1, Math.min(1, (f.x * ax + f.z * az) / (s.length * s.length)));
      const qx = ax * t;
      const qz = az * t;
      const dx = f.x - qx;
      const dz = f.z - qz;
      const d = Math.hypot(dx, dz);
      const minD = f.radius + s.barRadius;
      if (d < minD && d > 0.0001) {
        const nx = dx / d;
        const nz = dz / d;
        f.x = qx + nx * minD;
        f.z = qz + nz * minD;
        // velocity of the bar at the contact point
        const bvx = -s.speed * qz;
        const bvz = s.speed * qx;
        const rvn = (f.vx - bvx) * nx + (f.vz - bvz) * nz;
        if (rvn < 0) {
          f.vx -= 1.6 * rvn * nx;
          f.vz -= 1.6 * rvn * nz;
          const out = f.vx * nx + f.vz * nz;
          const want = (3.5 + Math.abs(s.speed * t * s.length) * 0.45) / Math.sqrt(f.mass);
          if (out < want) {
            f.vx += nx * (want - out);
            f.vz += nz * (want - out);
          }
          f.squash = Math.max(f.squash, 0.5);
          if (-rvn > 2) this.emit('sweep', { id: f.id, x: qx, z: qz, power: -rvn });
        }
      }
    }
  }

  checkSupport(f) {
    if (f.state !== 'alive') return;
    if (this.arena.supported(f.x, f.z)) return;
    // ledge grace: the player teeters on the edge instead of dropping instantly
    if (f.human && this.diff.edgeGrace > 0) {
      const g = this.diff.edgeGrace;
      const A = this.arena;
      if (A.supported(f.x + g, f.z) || A.supported(f.x - g, f.z) || A.supported(f.x, f.z + g) || A.supported(f.x, f.z - g)) return;
    }
    f.state = 'falling';
    f.vy = 1.5;
    f.dashT = 0;
    const credited = f.lastHitBy >= 0 && this.time - f.lastHitTime <= PHYS.koCreditWindow ? f.lastHitBy : -1;
    let by = credited;
    if (by >= 0) {
      const k = this.fighters[by];
      if (k && k !== f) k.kos++;
      else by = -1;
    }
    if (f.isPlayer) {
      this.lives = Math.max(0, this.lives - 1);
      this.livesLostThisLevel++;
    }
    this.emit('fall', { id: f.id, by, x: f.x, z: f.z, isPlayer: f.isPlayer, human: f.human, playerIndex: f.playerIndex });
  }

  eliminate(f) {
    f.vx = f.vz = f.vy = 0;
    if (f.isPlayer && this.lives > 0) {
      f.state = 'respawning';
      f.respawnT = PHYS.respawnDelay;
    } else {
      f.state = 'out';
    }
    this.emit('out', { id: f.id, isPlayer: f.isPlayer });
  }

  respawn(f) {
    const safe = this.arena.safeTiles().filter((t) => !this.blocked(t.x, t.z));
    const pool = safe.length ? safe : this.arena.tiles.filter((t) => t.state === 'solid');
    // pick a tile near the centre, away from enemies
    let best = pool[0];
    let bestScore = -Infinity;
    for (const t of pool) {
      let minE = 99;
      for (const o of this.fighters) {
        if (o === f || o.state !== 'alive') continue;
        minE = Math.min(minE, Math.hypot(o.x - t.x, o.z - t.z));
      }
      const centre = Math.hypot(t.x - this.arena.centerX, t.z - this.arena.centerZ);
      const score = Math.min(minE, 5) * 1.2 - centre * 0.8;
      if (score > bestScore) {
        bestScore = score;
        best = t;
      }
    }
    f.x = best.x;
    f.z = best.z;
    f.y = 0;
    f.vx = f.vz = f.vy = 0;
    f.state = 'alive';
    f.ghost = PHYS.ghostTime;
    f.spawnAt = this.time; // renderer drops the blob in from above
    f.mega = 0;
    f.turbo = 0;
    f.lastHitBy = -1;
    this.emit('respawn', { id: f.id, x: f.x, z: f.z });
  }

  // ---------- power-ups ----------
  updatePowerups(dt) {
    if (!this.level.powerups) return;
    for (const p of this.powerups) {
      p.age += dt;
      if (p.age > PHYS.powerupLife || !this.arena.supported(p.x, p.z)) p.alive = false;
    }
    this.powerups = this.powerups.filter((p) => p.alive);
    if (this.time >= this.nextPowerupAt) {
      this.nextPowerupAt = this.time + PHYS.powerupInterval * (0.8 + this.rng() * 0.5);
      if (this.powerups.length < 2) {
        const safe = this.arena.safeTiles().filter((t) => {
          if (this.blocked(t.x, t.z)) return false;
          for (const f of this.fighters) if (f.state === 'alive' && Math.hypot(f.x - t.x, f.z - t.z) < 2) return false;
          return true;
        });
        if (safe.length) {
          const t = safe[Math.floor(this.rng() * safe.length)];
          const kind = POWERUP_KINDS[Math.floor(this.rng() * POWERUP_KINDS.length)];
          const p = { id: ++this.powerupId, kind, x: t.x, z: t.z, age: 0, alive: true };
          this.powerups.push(p);
          this.emit('powerupSpawn', { kind, x: p.x, z: p.z });
        }
      }
    }
  }

  checkPickups() {
    for (const p of this.powerups) {
      if (!p.alive) continue;
      for (const f of this.fighters) {
        if (f.state !== 'alive') continue;
        if (Math.hypot(f.x - p.x, f.z - p.z) < f.radius + 0.55) {
          p.alive = false;
          this.applyPowerup(f, p.kind);
          break;
        }
      }
    }
    this.powerups = this.powerups.filter((p) => p.alive);
  }

  applyPowerup(f, kind) {
    if (kind === 'mega') f.mega = PHYS.megaTime;
    else if (kind === 'turbo') {
      f.turbo = PHYS.turboTime;
      f.dashCd = 0;
    } else if (kind === 'shock') {
      for (const o of this.fighters) {
        if (o === f || !this.canCollide(o)) continue;
        const dx = o.x - f.x;
        const dz = o.z - f.z;
        const d = Math.hypot(dx, dz);
        if (d > PHYS.shockRadius || d < 0.001) continue;
        const k = (5 + 15 * (1 - d / PHYS.shockRadius)) / Math.sqrt(o.mass);
        o.vx += (dx / d) * k;
        o.vz += (dz / d) * k;
        o.lastHitBy = f.id;
        o.lastHitTime = this.time;
        o.squash = 0.8;
      }
    }
    this.emit('powerup', { id: f.id, kind, x: f.x, z: f.z });
  }

  // ---------- outcome ----------
  checkOutcome(dt) {
    if (this.result) return;
    if (this.pendingResult) {
      this.resultDelay -= dt;
      if (this.resultDelay <= 0) {
        this.result = this.pendingResult;
        this.emit('result', { result: this.result });
      }
      return;
    }
    if (this.party) {
      this.checkPartyOutcome();
      return;
    }
    if (this.attract) {
      const standing = this.fighters.filter((f) => f.state === 'alive' || f.state === 'falling');
      if (standing.filter((f) => f.state === 'alive').length <= 1 && standing.every((f) => f.state === 'alive')) {
        this.pendingResult = 'attractDone';
        this.resultDelay = 2;
      }
      return;
    }
    const p = this.player;
    if (p.state === 'out' && this.lives <= 0) {
      this.pendingResult = 'failed';
      this.resultDelay = 0.2;
      return;
    }
    const botsLeft = this.fighters.some((f) => !f.isPlayer && f.state !== 'out');
    if (!botsLeft && p.state === 'alive') {
      this.pendingResult = 'cleared';
      this.resultDelay = 0.6;
    }
  }

  // A party round ends when one player (or none) is left standing; bots are just
  // extra chaos. It waits until no player is mid-fall, so simultaneous falls draw.
  checkPartyOutcome() {
    if (this.humans.some((f) => f.state === 'falling')) return;
    const humansAlive = this.humans.filter((f) => f.state === 'alive');
    let winner = null;
    if (humansAlive.length === 0) winner = 'draw';
    else if (humansAlive.length === 1) winner = humansAlive[0].playerIndex;
    else if (this.time > this.suddenDeathAfter + 60) winner = 'draw'; // stalemate guard
    if (winner === null) return;
    this.winner = winner;
    this.pendingResult = 'roundOver';
    this.resultDelay = 1.0;
  }

  botsRemaining() {
    return this.fighters.filter((f) => !f.human && (f.state === 'alive')).length;
  }
}

// Drop-in animation during the countdown: fighters fall from the sky one by one.
export function introDrop(t, id) {
  const start = 0.3 + id * 0.13;
  const dur = 0.42;
  const k = (t - start) / dur;
  if (k <= 0) return { y: 16, landed: false, squash: 0 };
  if (k < 1) return { y: 16 * (1 - k * k), landed: false, squash: 0 };
  const after = (k - 1) * dur;
  return { y: 0, landed: true, squash: Math.max(0, 0.8 - after * 2.5) };
}

export function colorDistance(a, b) {
  const dr = ((a >> 16) & 255) - ((b >> 16) & 255);
  const dg = ((a >> 8) & 255) - ((b >> 8) & 255);
  const db = (a & 255) - (b & 255);
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function L_ICE_DASH(level) {
  // dashes on ice are slightly weaker so the slide does not become uncontrollable
  return level.friction < 1.5 ? 0.85 : 1;
}

export function lerpAngle(a, b, t) {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

export { TILE };
