// Difficulty report: simulates many runs per level with a simple scripted
// player (approach the nearest rival, dash when close, retreat from edges),
// plus a passive player who never moves.
//
//   npm run balance            (Normal difficulty, levels 1-25)
//   npm run balance -- easy    (or hard)
//
// "win" = how often the scripted player clears the level with 3 lives.
// "idle" = median seconds a player who does nothing survives with 1 life.

import { getLevel, DIFFICULTY } from '../src/sim/levels.js';
import { Sim } from '../src/sim/sim.js';

const diffName = process.argv[2] || 'normal';
const difficulty = DIFFICULTY[diffName];
if (!difficulty) {
  console.error(`unknown difficulty "${diffName}" (easy | normal | hard)`);
  process.exit(1);
}
const DT = 1 / 120;
const RUNS = 30;

function scripted(s) {
  const p = s.player;
  const A = s.arena;
  if (p.state !== 'alive') return { x: 0, z: 0, dash: false };
  let bot = null;
  let bd = Infinity;
  for (const f of s.fighters) {
    if (f.isPlayer || f.state !== 'alive') continue;
    const d = Math.hypot(f.x - p.x, f.z - p.z);
    if (d < bd) {
      bd = d;
      bot = f;
    }
  }
  const look = [p.x + p.vx * 0.35, p.z + p.vz * 0.35];
  if (!A.supported(look[0], look[1]) || A.safetyAt(p.x, p.z) <= 1) {
    const home = A.safestNear(p.x, p.z, 3) || { x: A.centerX, z: A.centerZ };
    return { x: home.x - p.x, z: home.z - p.z, dash: false };
  }
  if (!bot) return { x: 0, z: 0, dash: false };
  const dx = (bot.x - p.x) / bd;
  const dz = (bot.z - p.z) / bd;
  return { x: dx, z: dz, dash: bd < 3 && A.supported(p.x + dx * 3, p.z + dz * 3) };
}

// A first-time player: slow reactions, sloppy aim, often forgets about edges.
function makeNovice(seed) {
  let t = 0;
  let cmd = { x: 0, z: 0, dash: false };
  let r = seed * 9301 + 49297;
  const rnd = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
  return (s) => {
    t -= DT;
    if (t > 0) return { ...cmd, dash: false };
    t = 0.35;
    const base = scripted(s);
    const careful = rnd() < 0.5;
    const p = s.player;
    let { x, z } = base;
    if (!careful && p.state === 'alive') {
      // ignore the edge, just chase the nearest rival
      const bot = s.fighters.find((f) => !f.isPlayer && f.state === 'alive');
      if (bot) {
        x = bot.x - p.x;
        z = bot.z - p.z;
      }
    }
    const a = (rnd() - 0.5) * 1.0;
    cmd = { x: x * Math.cos(a) - z * Math.sin(a), z: x * Math.sin(a) + z * Math.cos(a), dash: base.dash || (rnd() < 0.15) };
    return cmd;
  };
}

console.log(`Difficulty: ${difficulty.name}  (${RUNS} runs per level)\n`);
console.log('level  world            bots  skill   win%  avg time  lives left   novice win%   idle survival');
for (let n = 1; n <= 25; n++) {
  const L = getLevel(n);
  let wins = 0;
  let time = 0;
  let lives = 0;
  for (let r = 0; r < RUNS; r++) {
    const sim = new Sim({ level: L, playerSkin: { color: 0xff6b6b }, seed: r * 31 + n, lives: 3, difficulty });
    sim.start();
    let i = 0;
    for (; i < 120 * 240 && !sim.result; i++) sim.step(DT, scripted(sim));
    if (sim.result === 'cleared') {
      wins++;
      time += i * DT;
      lives += sim.lives;
    }
  }
  let novWins = 0;
  for (let r = 0; r < RUNS; r++) {
    const sim = new Sim({ level: L, playerSkin: { color: 0xff6b6b }, seed: r * 17 + n + 900, lives: 3, difficulty });
    const nov = makeNovice(r + 1);
    sim.start();
    for (let i = 0; i < 120 * 240 && !sim.result; i++) sim.step(DT, nov(sim));
    if (sim.result === 'cleared') novWins++;
  }
  const idle = [];
  for (let r = 0; r < 9; r++) {
    const sim = new Sim({ level: L, playerSkin: { color: 0xff6b6b }, seed: r + 500, lives: 1, difficulty });
    sim.start();
    let i = 0;
    for (; i < 120 * 120 && !sim.result; i++) sim.step(DT, { x: 0, z: 0, dash: false });
    idle.push(sim.result === 'failed' ? i * DT : 120);
  }
  idle.sort((a, b) => a - b);
  console.log(
    `${String(n).padStart(5)}  ${L.themeName.padEnd(15)}  ${String(L.bots).padStart(4)}  ${L.skill.toFixed(2)}  ${String(Math.round((wins / RUNS) * 100)).padStart(5)}  ${(time / Math.max(1, wins)).toFixed(1).padStart(7)}s  ${(lives / Math.max(1, wins)).toFixed(2).padStart(10)}   ${String(Math.round((novWins / RUNS) * 100)).padStart(10)}%   ${idle[4] >= 120 ? '120+' : idle[4].toFixed(0)}s`,
  );
}
