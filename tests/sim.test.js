import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getLevel, THEMES } from '../src/sim/levels.js';
import { Arena, inShape } from '../src/sim/arena.js';
import { Sim, PHYS } from '../src/sim/sim.js';

const DT = 1 / 120;
const skin = { color: 0xff6b6b, acc: 'none' };

function run(sim, seconds, inputFn = () => ({ x: 0, z: 0, dash: false })) {
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) {
    sim.step(DT, inputFn(sim, i));
    if (sim.result) return i * DT;
  }
  return null;
}

test('levels 1..60 are valid and get harder', () => {
  let prevSkill = 0;
  for (let n = 1; n <= 60; n++) {
    const L = getLevel(n);
    assert.equal(L.number, n);
    assert.ok(THEMES[L.theme], `theme ${L.theme}`);
    assert.ok(L.bots >= 1 && L.bots <= 8);
    assert.ok(L.skill > 0 && L.skill <= 0.95);
    assert.ok(L.skill >= prevSkill - 1e-9 || n === 11, `skill monotone at ${n}`);
    prevSkill = L.skill;
    const A = new Arena(L);
    assert.ok(A.tiles.length > 40, `level ${n} has enough floor (${A.tiles.length})`);
  }
  // levels are deterministic
  assert.deepEqual(getLevel(23), getLevel(23));
});

test('shape predicates', () => {
  assert.ok(inShape('circle', 10, 0, 0));
  assert.ok(!inShape('circle', 10, 9, 9));
  assert.ok(!inShape('ring', 10, 0, 0), 'ring has a hole');
  assert.ok(inShape('ring', 10, 8, 0));
  assert.ok(inShape('plus', 10, 9, 0));
  assert.ok(!inShape('plus', 10, 9, 9));
});

test('every fighter spawns on solid floor, not overlapping', () => {
  for (let n = 1; n <= 30; n++) {
    const sim = new Sim({ level: getLevel(n), playerSkin: skin, seed: n });
    for (const f of sim.fighters) assert.ok(sim.arena.supported(f.x, f.z), `level ${n} fighter ${f.id}`);
    for (let i = 0; i < sim.fighters.length; i++) {
      for (let j = i + 1; j < sim.fighters.length; j++) {
        const a = sim.fighters[i];
        const b = sim.fighters[j];
        assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= a.radius + b.radius - 1e-6, `overlap at level ${n}`);
      }
    }
  }
});

test('sim is frozen until start()', () => {
  const sim = new Sim({ level: getLevel(1), playerSkin: skin, seed: 1 });
  const x0 = sim.player.x;
  run(sim, 1, () => ({ x: 1, z: 0, dash: true }));
  assert.equal(sim.player.x, x0);
  assert.equal(sim.time, 0);
});

test('walking off the edge makes the player fall, lose a life and respawn', () => {
  const L = { ...getLevel(1), bots: 1 };
  const sim = new Sim({ level: L, playerSkin: skin, seed: 3, lives: 3 });
  sim.fighters[1].ai = null; // freeze the bot
  sim.fighters[1].x = 0; sim.fighters[1].z = -5;
  sim.start();
  const events = [];
  for (let i = 0; i < 120 * 6; i++) {
    sim.step(DT, { x: 0, z: 1, dash: false });
    events.push(...sim.drainEvents());
    if (events.some((e) => e.type === 'respawn')) break;
  }
  assert.ok(events.some((e) => e.type === 'fall' && e.isPlayer), 'fall event');
  assert.equal(sim.lives, 2);
  assert.ok(events.some((e) => e.type === 'respawn'), 'respawn event');
  assert.equal(sim.player.state, 'alive');
  assert.ok(sim.player.ghost > 0, 'invulnerable after respawn');
  assert.ok(sim.arena.supported(sim.player.x, sim.player.z));
});

test('losing the last life ends the run', () => {
  const L = { ...getLevel(1), bots: 1 };
  const sim = new Sim({ level: L, playerSkin: skin, seed: 4, lives: 1 });
  sim.fighters[1].ai = null;
  sim.start();
  const t = run(sim, 10, () => ({ x: 1, z: 0, dash: false }));
  assert.notEqual(t, null);
  assert.equal(sim.result, 'failed');
});

test('a dash smash knocks the victim much harder than a bump', () => {
  function shove(withDash) {
    const sim = new Sim({ level: { ...getLevel(1), bots: 1, size: 14 }, playerSkin: skin, seed: 5 });
    const [p, b] = sim.fighters;
    b.ai = null;
    p.x = 0; p.z = 0; b.x = 2.2; b.z = 0; p.facing = Math.PI / 2;
    sim.start();
    for (let i = 0; i < 60; i++) sim.step(DT, { x: 1, z: 0, dash: withDash && i === 5 });
    return b.vx;
  }
  const plain = shove(false);
  const dashed = shove(true);
  assert.ok(dashed > plain * 1.5, `dash ${dashed.toFixed(2)} vs plain ${plain.toFixed(2)}`);
});

test('collisions conserve the push direction and separate bodies', () => {
  const sim = new Sim({ level: { ...getLevel(1), bots: 1, size: 14 }, playerSkin: skin, seed: 6 });
  const [a, b] = sim.fighters;
  b.ai = null;
  a.x = -1; a.z = 0; b.x = 0.5; b.z = 0;
  a.vx = 8; b.vx = 0;
  sim.start();
  sim.step(DT, { x: 0, z: 0, dash: false });
  assert.ok(b.vx > 0, 'victim pushed forward');
  assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= a.radius + b.radius - 1e-6, 'separated');
});

test('mega power-up makes you heavier and bigger', () => {
  const sim = new Sim({ level: getLevel(2), playerSkin: skin, seed: 7 });
  sim.start();
  sim.applyPowerup(sim.player, 'mega');
  run(sim, 1);
  assert.ok(sim.player.mass > 2);
  assert.ok(sim.player.radius > PHYS.baseRadius * 1.3);
});

test('shrinking arena keeps a core and eventually drops outer tiles', () => {
  const sim = new Sim({ level: getLevel(7), playerSkin: skin, seed: 8 });
  for (const f of sim.fighters) if (!f.isPlayer) f.ai = null; // keep bots idle
  sim.start();
  const before = sim.arena.solidCount;
  run(sim, 60, (s) => {
    // keep the player parked in the centre
    const p = s.player;
    return { x: -p.x * 0.5, z: -p.z * 0.5, dash: false };
  });
  const gone = sim.arena.tiles.filter((t) => t.state !== 'solid' && t.state !== 'warn').length;
  assert.ok(gone > 0, 'some tiles fell');
  assert.ok(sim.arena.supported(sim.arena.centerX, sim.arena.centerZ), 'core remains');
  assert.ok(sim.arena.solidCount < before);
});

test('attract mode (bots only) always finishes', () => {
  for (let seed = 1; seed <= 6; seed++) {
    const sim = new Sim({ level: getLevel(1 + seed), attract: true, seed });
    sim.start();
    const t = run(sim, 240);
    assert.notEqual(t, null, `seed ${seed} never finished`);
    assert.equal(sim.result, 'attractDone');
  }
});

test('a passive player eventually gets knocked out on every early level (bots are active)', () => {
  for (let n = 1; n <= 10; n++) {
    const sim = new Sim({ level: getLevel(n), playerSkin: skin, seed: 100 + n, lives: 1 });
    sim.start();
    const t = run(sim, 300);
    assert.notEqual(t, null, `level ${n} stalled`);
  }
});

test('a simple scripted player can clear level 1', () => {
  let cleared = 0;
  for (let seed = 1; seed <= 8; seed++) {
    const sim = new Sim({ level: getLevel(1), playerSkin: skin, seed, lives: 3 });
    sim.start();
    run(sim, 180, (s) => {
      const p = s.player;
      const bot = s.fighters.find((f) => !f.isPlayer && f.state === 'alive');
      if (!bot || p.state !== 'alive') return { x: 0, z: 0, dash: false };
      // stand between centre and bot, push outward
      const dx = bot.x - p.x;
      const dz = bot.z - p.z;
      const d = Math.hypot(dx, dz);
      const toC = Math.hypot(p.x, p.z);
      if (toC > s.level.size * 0.6) return { x: -p.x, z: -p.z, dash: false };
      return { x: dx / d, z: dz / d, dash: d < 2.6 };
    });
    if (sim.result === 'cleared') cleared++;
  }
  assert.ok(cleared >= 4, `scripted player cleared level 1 only ${cleared}/8 times`);
});

test('deterministic with the same seed', () => {
  const a = new Sim({ level: getLevel(8), playerSkin: skin, seed: 42 });
  const b = new Sim({ level: getLevel(8), playerSkin: skin, seed: 42 });
  a.start(); b.start();
  run(a, 20, () => ({ x: 0.3, z: -0.5, dash: false }));
  run(b, 20, () => ({ x: 0.3, z: -0.5, dash: false }));
  assert.deepEqual(a.fighters.map((f) => [f.x, f.z, f.state]), b.fighters.map((f) => [f.x, f.z, f.state]));
});

test('bots never share a colour with the player', async () => {
  const { colorDistance } = await import('../src/sim/sim.js');
  for (const color of [0x3fa9f5, 0xff6b6b, 0x8bd450, 0x9b59d0, 0xffc93c]) {
    for (let n = 1; n <= 20; n++) {
      const sim = new Sim({ level: getLevel(n), playerSkin: { color, acc: 'none' }, seed: n });
      for (const f of sim.fighters) {
        if (!f.isPlayer) assert.ok(colorDistance(f.skin.color, color) > 110, `level ${n}: bot colour too close to player`);
      }
    }
  }
});

test('new shapes: diamond and twin islands with a bridge', () => {
  assert.ok(inShape('diamond', 10, 0, 0));
  assert.ok(!inShape('diamond', 10, 7, 7));
  assert.ok(inShape('twin', 12, 6, 0), 'island centre');
  assert.ok(inShape('twin', 12, 0, 0), 'bridge');
  assert.ok(!inShape('twin', 12, 0, 4), 'gap beside the bridge');
});

test('the level map: 20 hand-made levels, 60 in total, all valid with descriptions', async () => {
  const { HANDMADE_COUNT, CAMPAIGN_LEVELS, levelFeatures } = await import('../src/sim/levels.js');
  assert.equal(HANDMADE_COUNT, 20);
  assert.equal(CAMPAIGN_LEVELS, 60);
  for (let n = 1; n <= CAMPAIGN_LEVELS; n++) {
    const L = getLevel(n);
    assert.equal(L.number, n);
    assert.ok(THEMES[L.theme], `level ${n} theme`);
    const f = levelFeatures(L);
    assert.ok(f.length >= 1 && f[0].includes('rival'), `level ${n} features`);
  }
});

function partySim(players, bots, seed = 7, arena = 'meadow') {
  return import('../src/sim/levels.js').then(({ getPartyLevel }) => {
    const level = getPartyLevel({ arena, fighters: players + bots, bots, botSkill: 'normal', seed });
    const colors = [0xff6b6b, 0x3fa9f5, 0xff8fd0, 0x8bd450];
    const humans = Array.from({ length: players }, (_, i) => ({ skin: { color: colors[i], acc: 'none' }, name: `P${i + 1}` }));
    return new Sim({ level, party: { humans }, seed, suddenDeathAfter: 45 });
  });
}

test('party: humans spawn spread out, with their own input each', async () => {
  for (const [players, bots] of [[2, 0], [2, 3], [3, 2], [4, 4]]) {
    const sim = await partySim(players, bots);
    assert.equal(sim.mode, 'party');
    assert.equal(sim.player, null);
    assert.equal(sim.humans.length, players);
    assert.equal(sim.fighters.length, players + bots);
    assert.deepEqual(sim.humans.map((h) => h.playerIndex), [...Array(players).keys()]);
    for (const h of sim.humans) {
      assert.ok(sim.arena.supported(h.x, h.z), 'spawned on the floor');
      assert.equal(h.baseMass, PHYS.playerMass);
    }
    for (let i = 0; i < players; i++) {
      for (let j = i + 1; j < players; j++) {
        const a = sim.humans[i];
        const b = sim.humans[j];
        assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 3, 'players start apart');
      }
    }
  }
  // each player is driven only by its own entry in the input array
  const sim = await partySim(2, 0);
  sim.start();
  const [a, b] = sim.humans;
  const ax = a.x;
  const bx = b.x;
  for (let i = 0; i < 30; i++) sim.step(DT, [{ x: 1, z: 0, dash: false }, { x: 0, z: 0, dash: false }]);
  assert.ok(a.x > ax + 0.2, 'P1 moved');
  assert.ok(Math.abs(b.x - bx) < 0.01, 'P2 stayed');
});

test('party: last player standing wins the round, no respawns', async () => {
  const sim = await partySim(3, 2);
  sim.start();
  const [p1, p2, p3] = sim.humans;
  for (const f of sim.fighters) if (!f.human) f.ai = null; // bots stand still
  // push P1 off the arena
  p1.x = 40;
  run(sim, 2.5);
  assert.equal(p1.state, 'out', 'humans have no lives in party mode');
  assert.equal(sim.result, null, 'two players still in');
  p2.x = 40;
  const t = run(sim, 4);
  assert.ok(t !== undefined && t >= 0);
  assert.equal(sim.result, 'roundOver');
  assert.equal(sim.winner, 2, 'P3 wins');
  assert.equal(p3.state, 'alive');
});

test('party: everyone falling together is a draw', async () => {
  const sim = await partySim(2, 0);
  sim.start();
  for (const h of sim.humans) h.x = 40;
  run(sim, 4);
  assert.equal(sim.result, 'roundOver');
  assert.equal(sim.winner, 'draw');
});

test('party: bot-filled rounds always finish when players just stand', async () => {
  for (let seed = 1; seed <= 4; seed++) {
    const sim = await partySim(2, 4, seed, 'random');
    sim.start();
    run(sim, 140);
    assert.equal(sim.result, 'roundOver', `seed ${seed} finished`);
  }
});

test('Easy difficulty: softer hits and a wider ledge grace than Hard', async () => {
  const { DIFFICULTY } = await import('../src/sim/levels.js');
  function shoved(diff) {
    const sim = new Sim({ level: { ...getLevel(1), bots: 1, size: 14 }, playerSkin: skin, seed: 5, difficulty: DIFFICULTY[diff] });
    const [p, b] = sim.fighters;
    b.ai = null;
    b.x = 0; b.z = 0; p.x = 2.2; p.z = 0;
    sim.start();
    b.dashT = 0.25; b.vx = 10; // bot dashes into the player
    for (let i = 0; i < 20; i++) sim.step(DT, { x: 0, z: 0, dash: false });
    return p.vx;
  }
  assert.ok(shoved('easy') < shoved('hard') * 0.9, 'easy hits are softer');
  assert.ok(DIFFICULTY.easy.edgeGrace > DIFFICULTY.hard.edgeGrace);
  assert.ok(DIFFICULTY.easy.lives >= DIFFICULTY.normal.lives);
});
