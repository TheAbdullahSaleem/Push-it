// The arena is a grid of square tiles. Tiles are the single source of truth for
// "is there floor here?" so what the player sees always matches the physics.

export const TILE = 1.6;
export const WARN_TIME = 1.6; // seconds a tile flashes before it drops
const FALL_TIME = 3.0;

export function inShape(shape, size, x, z) {
  const ax = Math.abs(x);
  const az = Math.abs(z);
  const d = Math.hypot(x, z);
  switch (shape) {
    case 'square':
      return Math.max(ax, az) <= size * 0.82;
    case 'octagon':
      return Math.max(ax, az) <= size * 0.9 && ax + az <= size * 1.25;
    case 'ring':
      return d <= size && d >= size * 0.36;
    case 'plus':
      return (ax <= size * 0.4 || az <= size * 0.4) && Math.max(ax, az) <= size;
    case 'diamond':
      return ax + az <= size * 1.08;
    case 'twin': {
      // two round islands joined by a three-tile bridge
      const cx = size * 0.52;
      const r = size * 0.5;
      return Math.hypot(ax - cx, z) <= r || (az <= 1.7 && ax <= cx);
    }
    case 'circle':
    default:
      return d <= size;
  }
}

export class Arena {
  constructor(level) {
    this.level = level;
    this.tiles = [];
    this.map = new Map();
    this.version = 0; // bumps whenever a tile changes state (renderer + AI cache)
    this.shrinking = false;
    const n = Math.ceil(level.size / TILE) + 1;
    for (let i = -n; i <= n; i++) {
      for (let j = -n; j <= n; j++) {
        const x = i * TILE;
        const z = j * TILE;
        if (!inShape(level.shape, level.size, x, z)) continue;
        const tile = {
          index: this.tiles.length,
          i, j, x, z,
          d: Math.hypot(x, z),
          state: 'solid', // solid -> warn -> falling -> gone
          dieAt: Infinity,
          fallT: 0,
          seed: ((i * 73856093) ^ (j * 19349663)) >>> 0,
        };
        this.tiles.push(tile);
        this.map.set(this.key(i, j), tile);
      }
    }
    this.maxD = this.tiles.reduce((m, t) => Math.max(m, t.d), 0);
    this.centerX = 0;
    this.centerZ = 0;
    this.radius = this.maxD;
    this.recomputeCenter();
  }

  key(i, j) {
    return i * 1000 + j;
  }

  tileAt(x, z) {
    return this.map.get(this.key(Math.round(x / TILE), Math.round(z / TILE)));
  }

  supported(x, z) {
    const t = this.tileAt(x, z);
    return !!t && (t.state === 'solid' || t.state === 'warn');
  }

  startShrink(now, speed, minR) {
    if (this.shrinking) return;
    this.shrinking = true;
    for (const t of this.tiles) {
      if (t.d > minR && t.state === 'solid') {
        t.dieAt = now + WARN_TIME + (this.maxD - t.d) / speed;
      }
    }
  }

  // returns {warned, dropped} counts for audio feedback
  update(now, dt) {
    let warned = 0;
    let dropped = 0;
    let changed = false;
    for (const t of this.tiles) {
      if (t.state === 'solid' && now >= t.dieAt - WARN_TIME) {
        t.state = 'warn';
        warned++;
        changed = true;
      } else if (t.state === 'warn' && now >= t.dieAt) {
        t.state = 'falling';
        t.fallT = 0;
        dropped++;
        changed = true;
      } else if (t.state === 'falling') {
        t.fallT += dt;
        if (t.fallT > FALL_TIME) {
          t.state = 'gone';
          changed = true;
        }
      }
    }
    if (changed) {
      this.version++;
      this.recomputeCenter();
    }
    return { warned, dropped };
  }

  recomputeCenter() {
    let sx = 0;
    let sz = 0;
    let c = 0;
    let r = 0;
    for (const t of this.tiles) {
      if (t.state !== 'solid') continue;
      sx += t.x;
      sz += t.z;
      c++;
    }
    if (c > 0) {
      this.centerX = sx / c;
      this.centerZ = sz / c;
      for (const t of this.tiles) {
        if (t.state === 'solid') r = Math.max(r, Math.hypot(t.x - this.centerX, t.z - this.centerZ));
      }
      this.radius = r + TILE * 0.5;
    }
    this.solidCount = c;
    this.computeSafety();
  }

  // Multi-source BFS: how many tiles away is the nearest hole/edge? Bots use it
  // to retreat toward genuinely safe ground (works for rings and crosses too).
  computeSafety() {
    const solid = (t) => t && t.state === 'solid';
    const queue = [];
    for (const t of this.tiles) {
      t.safety = -1;
      if (!solid(t)) continue;
      let edge = false;
      for (let di = -1; di <= 1 && !edge; di++) {
        for (let dj = -1; dj <= 1; dj++) {
          if (!di && !dj) continue;
          if (!solid(this.map.get(this.key(t.i + di, t.j + dj)))) {
            edge = true;
            break;
          }
        }
      }
      if (edge) {
        t.safety = 1;
        queue.push(t);
      }
    }
    let maxS = 1;
    for (let q = 0; q < queue.length; q++) {
      const t = queue[q];
      for (let di = -1; di <= 1; di++) {
        for (let dj = -1; dj <= 1; dj++) {
          const n = this.map.get(this.key(t.i + di, t.j + dj));
          if (solid(n) && n.safety < 0) {
            n.safety = t.safety + 1;
            maxS = Math.max(maxS, n.safety);
            queue.push(n);
          }
        }
      }
    }
    this.maxSafety = maxS;
  }

  safetyAt(x, z) {
    const t = this.tileAt(x, z);
    return t && t.state === 'solid' ? Math.max(0, t.safety) : 0;
  }

  // the safest tile within reach of (x, z): where a bot should retreat to
  safestNear(x, z, reach = 3) {
    const ci = Math.round(x / TILE);
    const cj = Math.round(z / TILE);
    let best = null;
    let bestScore = -Infinity;
    for (let di = -reach; di <= reach; di++) {
      for (let dj = -reach; dj <= reach; dj++) {
        const t = this.map.get(this.key(ci + di, cj + dj));
        if (!t || t.state !== 'solid') continue;
        const score = t.safety * 2 - Math.hypot(di, dj) * 0.6;
        if (score > bestScore) {
          bestScore = score;
          best = t;
        }
      }
    }
    return best;
  }

  // Tiles still safe to stand on (not warning), for spawns and power-ups.
  safeTiles() {
    return this.tiles.filter((t) => t.state === 'solid' && t.dieAt === Infinity);
  }
}
