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

test('a joiner moves its own fighter at once and stays in step with the host over a slow link', () => {
  const level = getPartyLevel({ arena: 'random', fighters: 2, bots: 0, botSkill: 'normal', seed: 5 });
  level.sweeper = 0;
  level.bumpers = 0;
  const humans = [{ skin: skin(0xff6b6b), name: 'Ann' }, { skin: skin(0x3d8bfd), name: 'Bob' }];
  const host = new Sim({ level, party: { humans }, seed: 5, suddenDeathAfter: 999 });
  const joiner = new Sim({ level, party: { humans }, seed: 5, suddenDeathAfter: 999, mirror: true, predict: 1 });
  host.start();
  joiner.applySnapshot(JSON.parse(JSON.stringify(encodeSnapshot(host, []))));
  const LAG = 100; // ms each way
  let clock = 0; // ms
  const toHost = [];
  const toJoiner = [];
  let remote = { x: 0, z: 0 };
  let ack = null;
  let sinceSnap = 0;
  let lastSent = '';
  let lastSentAt = -1e9;
  const own = () => joiner.fighters.find((f) => f.human && f.playerIndex === 1);
  const real = () => host.fighters.find((f) => f.human && f.playerIndex === 1);
  let firstMove = null;
  let worst = 0;
  const past = []; // the joiner's own positions, newest last
  for (let i = 0; i < 120 * 4; i++) {
    clock += DT * 1000;
    // joiner: left for 0.6 s, then up for 0.6 s, then stop (stays on the arena)
    const t = i * DT;
    const inp = t < 0.6 ? { x: -1, z: 0 } : t < 1.2 ? { x: 0, z: 1 } : { x: 0, z: 0 };
    const key = `${inp.x},${inp.z}`;
    if (key !== lastSent || clock - lastSentAt > 250) {
      toHost.push({ at: clock + LAG, x: inp.x, z: inp.z, c: Math.round(joiner.predClock) });
      lastSent = key;
      lastSentAt = clock;
    }
    const arr = [];
    arr[1] = { ...inp, dash: false };
    joiner.step(DT, arr);
    if (firstMove === null && own().vx < 0) firstMove = i;
    // host
    while (toHost.length && toHost[0].at <= clock) {
      const m = toHost.shift();
      remote = { x: m.x, z: m.z };
      ack = { c: m.c, at: clock };
    }
    host.step(DT, [{ x: 0, z: 0, dash: false }, { ...remote, dash: false }]);
    sinceSnap += DT;
    if (sinceSnap >= 1 / 20) {
      sinceSnap = 0;
      const acks = [0, ack ? [ack.c, Math.round(clock - ack.at)] : 0];
      toJoiner.push({ at: clock + LAG, s: JSON.parse(JSON.stringify(encodeSnapshot(host, host.drainEvents(), acks))) });
    }
    while (toJoiner.length && toJoiner[0].at <= clock) joiner.applySnapshot(toJoiner.shift().s);
    // the host gets each input LAG later: it should be where the joiner was LAG ago
    past.push({ x: own().x, z: own().z });
    const back = past[past.length - 1 - Math.round(LAG / (DT * 1000))];
    if (back && t > 0.5) worst = Math.max(worst, Math.hypot(back.x - real().x, back.z - real().z));
  }
  assert.equal(firstMove, 0, 'the joiner sees its own fighter move on the first frame');
  const d = Math.hypot(own().x - real().x, own().z - real().z);
  assert.ok(d < 0.25, `after stopping, joiner and host agree (${d.toFixed(2)} apart)`);
  assert.ok(worst < 0.5, `while moving, the host follows the joiner's path one delay later (off by ${worst.toFixed(2)})`);
});
