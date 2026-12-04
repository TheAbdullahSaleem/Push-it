import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeRoomCode, cleanRoomCode, isRoomCode, cleanName, randomName, encodeSnapshot, decodeFighter } from '../src/net.js';
import { getPartyLevel } from '../src/sim/levels.js';
import { Sim, PHYS } from '../src/sim/sim.js';

const DT = 1 / 120;
const skin = (color) => ({ color, acc: 'none' });

function partySim(seed, mirror = false) {
  const level = getPartyLevel({ arena: 'random', fighters: 4, bots: 2, botSkill: 'normal', seed });
  return new Sim({
    level,
    party: { humans: [{ skin: skin(0xff6b6b), name: 'Ann' }, { skin: skin(0x3d8bfd), name: 'Bob' }] },
    seed,
    suddenDeathAfter: 45,
    mirror,
  });
}

test('room codes: 5 easy-to-read characters, cleaned from user input', () => {
  for (let i = 0; i < 50; i++) {
    const c = makeRoomCode();
    assert.ok(isRoomCode(c), c);
    assert.ok(!/[01OIL]/.test(c), `no look-alike characters in ${c}`);
  }
  assert.equal(cleanRoomCode(' ab-c d9xyz '), 'ABCD9');
  assert.ok(!isRoomCode('ABC'));
});

test('player names are cleaned and rude ones replaced', () => {
  assert.equal(cleanName('  Super   Blob!!<script>  ', 'X'), 'Super Blobscri');
  assert.equal(cleanName('a', 'Fallback'), 'Fallback');
  assert.equal(cleanName('sh1t_face', 'Fallback'), 'sh1t_face'.replace(/[^A-Za-z0-9 ._-]/g, ''));
  assert.equal(cleanName('ShitFace', 'Fallback'), 'Fallback');
  for (let i = 0; i < 500; i++) {
    const n = randomName();
    assert.equal(cleanName(n, 'X'), n);
  }
});

test('snapshots round-trip and drop events the joiner makes itself', () => {
  const sim = partySim(1234);
  sim.start();
  for (let i = 0; i < 240; i++) sim.step(DT, [{ x: 1, z: 0, dash: i === 10 }, { x: -1, z: 0.5, dash: false }]);
  const events = [{ type: 'hit', a: 0, b: 1, power: 5 }, { type: 'tileDrop', count: 2 }, { type: 'result', result: 'x' }];
  const s = JSON.parse(JSON.stringify(encodeSnapshot(sim, events)));
  assert.equal(s.t, 's');
  assert.equal(s.f.length, sim.fighters.length);
  assert.deepEqual(s.e.map((e) => e.type), ['hit']);
  sim.fighters.forEach((f, i) => {
    const d = decodeFighter(s.f[i]);
    assert.ok(Math.abs(d.x - f.x) < 0.01 && Math.abs(d.z - f.z) < 0.01);
    assert.equal(d.state, f.state);
  });
  assert.ok(JSON.stringify(s).length < 1500, 'small enough for 20 per second');
});

test('a joiner mirror follows the host world', () => {
  const host = partySim(99);
  const mirror = partySim(99, true);
  assert.equal(mirror.fighters.length, host.fighters.length, 'same seed builds the same arena and fighters');
  host.start();
  let t = 0;
  for (let i = 0; i < 120 * 4; i++) {
    host.step(DT, [{ x: 0.7, z: 0.2, dash: i % 200 === 5 }, { x: -0.4, z: -0.6, dash: false }]);
    mirror.step(DT, null);
    t += DT;
    if (t >= 1 / 20) {
      t = 0;
      mirror.applySnapshot(JSON.parse(JSON.stringify(encodeSnapshot(host, host.drainEvents()))));
    }
  }
  assert.ok(!mirror.frozen, 'unfrozen once the host started');
  assert.ok(Math.abs(mirror.time - host.time) < 0.3, 'clocks agree');
  host.fighters.forEach((f, i) => {
    const m = mirror.fighters[i];
    assert.equal(m.state, f.state);
    if (f.state === 'alive') assert.ok(Math.hypot(m.x - f.x, m.z - f.z) < 1.0, `fighter ${i} close: ${m.x},${m.z} vs ${f.x},${f.z}`);
  });
  assert.equal(mirror.result, null, 'only the host decides results');
  assert.ok(PHYS);
});
