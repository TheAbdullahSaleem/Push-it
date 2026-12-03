// Bot brains. Skill (0..1) controls reaction time, edge awareness, aim and how
// cleverly a bot lines up pushes toward the edge.

export function createBrain(skill, rng) {
  return {
    skill,
    rng,
    think: rng() * 0.3,
    targetId: -1,
    puId: -1,
    careful: true,
    aggression: 0.35 + rng() * 0.65,
    wobblePhase: rng() * Math.PI * 2,
    wobbleSpeed: 0.8 + rng() * 1.4,
    dashUrge: 0,
  };
}

function norm(x, z) {
  const m = Math.hypot(x, z);
  return m > 1e-6 ? [x / m, z / m, m] : [0, 0, 0];
}

function pickTarget(sim, f, b) {
  const A = sim.arena;
  let best = -1;
  let bestScore = Infinity;
  for (const o of sim.fighters) {
    if (o === f || o.state !== 'alive' || o.ghost > 0) continue;
    const d = Math.hypot(o.x - f.x, o.z - f.z);
    const edge = 1 - A.safetyAt(o.x, o.z) / Math.max(1, A.maxSafety); // 0 safe .. 1 at the edge
    let score = d - edge * 3 * b.skill;
    if (o.isPlayer) score -= 2.2 * b.aggression;
    if (o.mega > 0) score += 3; // avoid giants
    score += b.rng() * 1.5 * (1 - b.skill);
    if (score < bestScore) {
      bestScore = score;
      best = o.id;
    }
  }
  b.targetId = best;

  b.puId = -1;
  if (sim.powerups.length) {
    let nearest = null;
    let nd = Infinity;
    for (const p of sim.powerups) {
      const d = Math.hypot(p.x - f.x, p.z - f.z);
      if (d < nd) {
        nd = d;
        nearest = p;
      }
    }
    if (nearest && nd < 5 + 4 * b.skill && b.rng() < 0.35 + 0.5 * b.skill) b.puId = nearest.id;
  }
  b.careful = b.rng() < 0.45 + 0.55 * b.skill;
}

export function thinkBot(sim, f, dt) {
  const b = f.ai;
  const A = sim.arena;
  b.think -= dt;
  if (b.think <= 0) {
    b.think = (0.55 - 0.4 * b.skill) * (0.75 + b.rng() * 0.5);
    pickTarget(sim, f, b);
  }

  const cx = A.centerX;
  const cz = A.centerZ;
  let tx = cx;
  let tz = cz;
  let target = null;
  const pu = b.puId >= 0 ? sim.powerups.find((p) => p.id === b.puId && p.alive) : null;
  if (pu) {
    tx = pu.x;
    tz = pu.z;
  } else if (b.targetId >= 0) {
    target = sim.fighters[b.targetId];
    if (!target || target.state !== 'alive' || target.ghost > 0) {
      target = null;
      b.think = 0;
    } else {
      // approach from the centre side so the push sends the victim outward
      const [ox, oz] = norm(target.x - cx, target.z - cz);
      const dist = Math.hypot(target.x - f.x, target.z - f.z);
      const lead = 0.25 * b.skill;
      const px = target.x + target.vx * lead;
      const pz = target.z + target.vz * lead;
      if (dist > 3) {
        tx = px - ox * 1.6 * b.skill;
        tz = pz - oz * 1.6 * b.skill;
      } else {
        tx = px;
        tz = pz;
      }
    }
  }

  let [dx, dz] = norm(tx - f.x, tz - f.z);

  // clumsy bots wobble
  const wob = Math.sin(sim.time * b.wobbleSpeed + b.wobblePhase) * (1 - b.skill) * 0.7;
  const cw = Math.cos(wob);
  const sw = Math.sin(wob);
  [dx, dz] = [dx * cw - dz * sw, dx * sw + dz * cw];

  // edge awareness: probe where momentum + intent will take us
  let danger = false;
  if (b.careful) {
    const look = 0.25 + 0.35 * b.skill;
    const probes = [
      [f.x + f.vx * look + dx * 0.9, f.z + f.vz * look + dz * 0.9],
      [f.x + f.vx * look * 0.5, f.z + f.vz * look * 0.5],
    ];
    for (const [px, pz] of probes) {
      if (!A.supported(px, pz) || !A.supported(px + Math.sign(f.vx) * 0.6, pz) || !A.supported(px, pz + Math.sign(f.vz) * 0.6)) {
        danger = true;
        break;
      }
    }
  }
  // sweeper bar: careful bots step out of its path, toward the slow inner part
  const swp = sim.sweeper;
  if (swp && b.careful && !danger) {
    const ax = Math.cos(swp.angle);
    const az = Math.sin(swp.angle);
    const along = f.x * ax + f.z * az; // signed distance along the bar
    const perp = -f.x * az + f.z * ax; // signed distance from the bar's line
    // a point on the bar moves along (-az, ax) * speed * along
    const approaching = perp * swp.speed * along < 0;
    const gap = Math.abs(perp) - f.radius;
    if (approaching && gap < 1.4 + 1.6 * b.skill && Math.abs(along) > 1.2) {
      // run ahead of the bar and inward, where it sweeps slowest
      const side = Math.sign(perp) || 1;
      const inward = -Math.sign(along) * 0.6;
      [dx, dz] = norm(-az * side + ax * inward, ax * side + az * inward);
    }
  }

  let dash = false;
  if (danger) {
    const home = A.safestNear(f.x, f.z, 3);
    const [hx, hz] = home ? norm(home.x - f.x, home.z - f.z) : norm(cx - f.x, cz - f.z);
    dx = hx;
    dz = hz;
    // skilled bots use their dash to recover when they're sliding off
    const outward = f.vx * -hx + f.vz * -hz;
    if (b.skill > 0.45 && outward > 6 && f.dashCd <= 0 && b.rng() < dt * 6 * b.skill) dash = true;
  } else if (target && f.dashCd <= 0) {
    const [ax, az, dist] = norm(target.x - f.x, target.z - f.z);
    const aligned = ax * dx + az * dz > 0.86 - 0.1 * b.skill;
    if (dist < 3.4 && dist > 0.5 && aligned) {
      // where would the dash carry me? smarter bots check before committing
      const landX = f.x + ax * 3.2;
      const landZ = f.z + az * 3.2;
      const safeLanding = A.supported(landX, landZ) || b.skill < 0.3;
      // bots warm up for a moment after "PUSH!" and weak bots rarely dash
      const warm = sim.time > 1.6 - b.skill;
      if (warm && safeLanding && b.rng() < dt * (0.3 + 5 * b.skill) * (0.5 + b.aggression)) dash = true;
    }
  }

  return { x: dx, z: dz, dash };
}
