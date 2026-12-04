import { createRng } from './rng.js';

// Visual + physical identity of each world. Colors are hex ints (used by the renderer);
// friction/accelScale are used by the simulation.
export const THEMES = {
  meadow: {
    name: 'Sunny Meadow',
    skyTop: 0x4aa8ff, skyBottom: 0xd8f1ff, fog: 0xbfe3ff,
    tileA: 0x7fd65a, tileB: 0x6cc24a, side: 0x8b5a34, sideDark: 0x5e3b20,
    abyssA: 0x2a7fd4, abyssB: 0x56b4f0, abyssStyle: 'water',
    accent: 0xff6fae, deco: 'clouds', rock: 0x9c8f7a,
    sun: 0xfff3d6, ambient: 0xbfdcff, ground: 0x6b8a4a,
    friction: 3.2, accelScale: 1,
    music: 0,
  },
  glacier: {
    name: 'Frosty Glacier',
    skyTop: 0x6c8fd6, skyBottom: 0xe6f4ff, fog: 0xd2e6ff,
    tileA: 0xd9f2ff, tileB: 0xb4e1fb, side: 0x7fb7e0, sideDark: 0x4d86b8,
    abyssA: 0x1d4f8c, abyssB: 0x4f8ed0, abyssStyle: 'water',
    accent: 0x7ff0ff, deco: 'snow', rock: 0xe6f0fa,
    sun: 0xf2f8ff, ambient: 0xcfe2ff, ground: 0x7fa5c8,
    friction: 0.95, accelScale: 0.5,
    music: 1,
  },
  volcano: {
    name: 'Molten Peak',
    skyTop: 0x2b0f1e, skyBottom: 0x9c3a1c, fog: 0x5a1f16,
    tileA: 0x5c4a46, tileB: 0x4a3a37, side: 0x3a2a28, sideDark: 0x1e1413,
    abyssA: 0xff4a00, abyssB: 0xffc000, abyssStyle: 'lava',
    accent: 0xff7a1a, deco: 'embers', rock: 0x3a2a28,
    sun: 0xffb27a, ambient: 0x8a4a5a, ground: 0x3a1a10,
    friction: 3.4, accelScale: 1.05,
    music: 2,
  },
  neon: {
    name: 'Neon Grid',
    skyTop: 0x090018, skyBottom: 0x3a0a5c, fog: 0x1a0630,
    tileA: 0x3a3478, tileB: 0x2b2660, side: 0x3cf2ff, sideDark: 0x7a2cff,
    abyssA: 0x12002a, abyssB: 0xff2bd6, abyssStyle: 'grid',
    accent: 0x3cf2ff, deco: 'stars', rock: 0x3a2a6a,
    sun: 0xd9c8ff, ambient: 0x6a4aaa, ground: 0x2a0a4a,
    friction: 2.6, accelScale: 1.0,
    music: 3,
  },
  candy: {
    name: 'Candy Clouds',
    skyTop: 0xff8ac9, skyBottom: 0xffe6f3, fog: 0xffd0ea,
    tileA: 0xfff0f8, tileB: 0xffc7e4, side: 0xff7fb8, sideDark: 0xd94c8f,
    abyssA: 0xb98cff, abyssB: 0xffb3e0, abyssStyle: 'water',
    accent: 0x7ae8d4, deco: 'clouds', rock: 0xffe08a,
    sun: 0xfff0f8, ambient: 0xffd6ee, ground: 0xc08ad0,
    friction: 2.2, accelScale: 0.95,
    music: 4,
  },
  sunset: {
    name: 'Sunset Dunes',
    skyTop: 0x5a3a8c, skyBottom: 0xffb36b, fog: 0xf7a46e,
    tileA: 0xf4d39a, tileB: 0xe8bd7c, side: 0xc98a4b, sideDark: 0x9a6232,
    abyssA: 0x16607a, abyssB: 0x4fc6c0, abyssStyle: 'water',
    accent: 0xff7a59, deco: 'clouds', rock: 0xd9a066,
    sun: 0xffd2a0, ambient: 0xffc4a8, ground: 0x8a5a3a,
    friction: 3.0, accelScale: 1.0,
    music: 6,
  },
};

export const THEME_ORDER = ['meadow', 'glacier', 'candy', 'volcano', 'sunset', 'neon'];
export const SHAPES = ['circle', 'square', 'octagon', 'ring', 'plus', 'diamond', 'twin'];

// Player-facing difficulty setting. Multiplies bot skill and how hard the
// player gets knocked, and widens the "ledge grace" before the player falls.
export const DIFFICULTY = {
  easy: { name: 'Easy', skillMul: 0.6, playerKnock: 0.6, edgeGrace: 0.6, lives: 4 },
  normal: { name: 'Normal', skillMul: 0.85, playerKnock: 0.78, edgeGrace: 0.45, lives: 3 },
  hard: { name: 'Hard', skillMul: 1.1, playerKnock: 1.0, edgeGrace: 0.2, lives: 3 },
};

// Twenty hand-made levels form a gentle learning curve through six worlds.
// After level 20 the game generates an endless sequence that keeps getting harder.
const SLOW = { start: 22, speed: 0.22 };
const MED = { start: 18, speed: 0.26 };
const HANDMADE = [
  // Sunny Meadow: learn to move, dash and push
  { theme: 'meadow', shape: 'circle', size: 10.5, bots: 1, skill: 0.04, powerups: false },
  { theme: 'meadow', shape: 'circle', size: 10.5, bots: 1, skill: 0.1 },
  { theme: 'meadow', shape: 'square', size: 10, bots: 2, skill: 0.12 },
  { theme: 'meadow', shape: 'octagon', size: 10.5, bots: 2, skill: 0.16, bumpers: 2 },
  // Frosty Glacier: slippery ice
  { theme: 'glacier', shape: 'circle', size: 11, bots: 2, skill: 0.18 },
  { theme: 'glacier', shape: 'diamond', size: 11, bots: 2, skill: 0.22 },
  { theme: 'glacier', shape: 'octagon', size: 11, bots: 3, skill: 0.25, shrink: SLOW },
  // Candy Clouds: bumpers and twin islands
  { theme: 'candy', shape: 'circle', size: 11, bots: 3, skill: 0.28, bumpers: 3 },
  { theme: 'candy', shape: 'twin', size: 11.5, bots: 3, skill: 0.3 },
  { theme: 'candy', shape: 'plus', size: 11.5, bots: 3, skill: 0.33, bumpers: 2 },
  // Molten Peak: sweepers and lava rings
  { theme: 'volcano', shape: 'ring', size: 11.5, bots: 3, skill: 0.35, sweeper: 0.6 },
  { theme: 'volcano', shape: 'octagon', size: 11.5, bots: 4, skill: 0.38, shrink: MED },
  { theme: 'volcano', shape: 'twin', size: 12, bots: 4, skill: 0.41, bumpers: 2 },
  // Sunset Dunes
  { theme: 'sunset', shape: 'circle', size: 11.5, bots: 4, skill: 0.44, sweeper: 0.7 },
  { theme: 'sunset', shape: 'diamond', size: 12, bots: 4, skill: 0.47, shrink: MED },
  { theme: 'sunset', shape: 'plus', size: 12, bots: 5, skill: 0.5, bumpers: 4 },
  // Neon Grid: everything at once
  { theme: 'neon', shape: 'circle', size: 12, bots: 5, skill: 0.53, sweeper: 0.85, shrink: SLOW },
  { theme: 'neon', shape: 'ring', size: 12.5, bots: 5, skill: 0.56, sweeper: 0.95 },
  { theme: 'neon', shape: 'twin', size: 12.5, bots: 5, skill: 0.59, bumpers: 2, shrink: MED },
  { theme: 'neon', shape: 'octagon', size: 12.5, bots: 6, skill: 0.62, sweeper: 1.05, shrink: MED },
];

export const HANDMADE_COUNT = HANDMADE.length;

// First level of each world: the menu lets you start a run from any world you have reached.
// The level map: 20 hand-made levels followed by generated ones. Each opens when
// the previous one is won. Endless mode keeps going past the end of the map.
export const CAMPAIGN_LEVELS = 60;

export const SUDDEN_DEATH_AFTER = 75; // seconds: levels without shrink start shrinking after this

function finalize(def, n) {
  const theme = THEMES[def.theme];
  const level = {
    number: n,
    theme: def.theme,
    themeName: theme.name,
    shape: def.shape,
    size: def.size,
    bots: def.bots,
    skill: def.skill,
    powerups: def.powerups !== false,
    bumpers: def.bumpers || 0,
    sweeper: def.sweeper || 0,
    shrink: def.shrink ? { ...def.shrink } : null,
    friction: theme.friction,
    accelScale: theme.accelScale,
  };
  // the core that never falls: big enough for a final showdown
  const inner = level.shape === 'ring' ? level.size * 0.36 : 0;
  const minR = Math.max(3.6, inner + 2.6);
  if (level.shrink) level.shrink.minR = minR;
  level.minR = minR;
  return level;
}

export function getLevel(n) {
  const num = Math.max(1, Math.floor(n));
  if (num <= HANDMADE.length) return finalize(HANDMADE[num - 1], num);
  const rng = createRng(num * 7919 + 13);
  const k = num - HANDMADE.length; // 1, 2, 3 ...
  const def = {
    theme: THEME_ORDER[Math.floor((num - 1) / 3) % THEME_ORDER.length],
    shape: rng.pick(SHAPES),
    size: Math.min(13.5, 11.5 + rng() * 1.5),
    bots: Math.min(8, 5 + Math.floor(k / 4)),
    skill: Math.min(0.92, 0.64 + 0.015 * k),
    powerups: true,
    bumpers: rng() < 0.45 ? rng.int(2, 4) : 0,
    sweeper: rng() < 0.45 ? Math.min(1.7, 0.9 + 0.04 * k) * (rng() < 0.5 ? -1 : 1) : 0,
    shrink: rng() < 0.7 ? { start: Math.max(10, 18 - k * 0.4), speed: Math.min(0.42, 0.26 + 0.01 * k) } : null,
  };
  return finalize(def, num);
}

// Short descriptions of what makes a level special, for the level map popup.
export function levelFeatures(level) {
  const out = [];
  out.push(level.bots === 1 ? '1 rival' : `${level.bots} rivals`);
  if (level.shape === 'ring') out.push('Hole in the middle');
  else if (level.shape === 'twin') out.push('Twin islands');
  if (level.friction < 1.5) out.push('Slippery ice');
  if (level.theme === 'volcano') out.push('Lava below');
  if (level.bumpers) out.push('Bumpers');
  if (level.sweeper) out.push('Spinning sweeper');
  if (level.shrink) out.push('Crumbling floor');
  if (!level.powerups) out.push('No power-ups');
  return out;
}

// Party mode bot skill levels.
export const PARTY_BOT_SKILL = { easy: 0.22, normal: 0.5, hard: 0.85 };

/**
 * A random arena for a local multiplayer round.
 * @param {object} o
 * @param {string} o.arena  'random' or a theme key
 * @param {number} o.fighters total blobs (humans + bots)
 * @param {number} o.bots
 * @param {string} o.botSkill easy | normal | hard
 * @param {number} o.seed
 */
export function getPartyLevel(o) {
  const rng = createRng(o.seed >>> 0);
  const theme = THEMES[o.arena] ? o.arena : rng.pick(THEME_ORDER);
  const shapes = o.fighters > 5 ? ['circle', 'square', 'octagon', 'plus', 'diamond', 'ring'] : SHAPES;
  const def = {
    theme,
    shape: rng.pick(shapes),
    size: Math.min(13, 9.5 + o.fighters * 0.5),
    bots: o.bots,
    skill: PARTY_BOT_SKILL[o.botSkill] ?? PARTY_BOT_SKILL.normal,
    powerups: true,
    bumpers: rng() < 0.4 ? rng.int(2, 4) : 0,
    sweeper: rng() < 0.3 ? 1.0 * (rng() < 0.5 ? -1 : 1) : 0,
    shrink: rng() < 0.5 ? { start: 18, speed: 0.32 } : null,
  };
  const level = finalize(def, 100 + (o.seed % 50));
  level.party = true;
  return level;
}
