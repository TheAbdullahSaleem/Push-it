// Player skins. Each is fully procedural: an animal (in a glass ball) + colour,
// material and an accessory.
// Unlock types: free | level (best level reached) | kos (lifetime KOs)
//               | score (best score) | games (runs played)
//               | shop (coins only) | daily (day-7 daily reward)
// Every skin with a price can also be bought with coins.

export const SKINS = [
  { id: 'coral', animal: 'cat', name: 'Coral', color: 0xff6b6b, acc: 'none', unlock: { type: 'free' } },
  { id: 'ocean', animal: 'penguin', name: 'Ocean', color: 0x3fa9f5, acc: 'cap', unlock: { type: 'free' } },
  { id: 'sprout', animal: 'frog', name: 'Sprout', color: 0x8bd450, acc: 'leaf', price: 120, unlock: { type: 'level', value: 3 } },
  { id: 'bubblegum', animal: 'bunny', name: 'Bubblegum', color: 0xff8fd0, acc: 'bow', price: 150, unlock: { type: 'games', value: 3 } },
  { id: 'mint', animal: 'bear', name: 'Mint', color: 0x5ee6c1, acc: 'cap', price: 200, unlock: { type: 'shop' } },
  { id: 'imp', animal: 'cat', name: 'Grape Imp', color: 0x9b59d0, acc: 'horns', price: 250, unlock: { type: 'kos', value: 20 } },
  { id: 'tangerine', animal: 'fox', name: 'Tangerine', color: 0xff9a1f, acc: 'antenna', price: 300, unlock: { type: 'shop' } },
  { id: 'royal', animal: 'bear', name: 'Royal', color: 0xffc93c, acc: 'crown', metal: 0.35, price: 350, unlock: { type: 'level', value: 6 } },
  { id: 'cherry', animal: 'pig', name: 'Cherry', color: 0xd81b60, acc: 'leaf', price: 400, unlock: { type: 'shop' } },
  { id: 'shadow', animal: 'panda', name: 'Shadow', color: 0x3a3d52, acc: 'band', price: 450, unlock: { type: 'kos', value: 60 } },
  { id: 'angel', animal: 'chick', name: 'Cloud Angel', color: 0xf4f6ff, acc: 'halo', price: 500, unlock: { type: 'score', value: 6000 } },
  { id: 'frost', animal: 'penguin', name: 'Frost', color: 0xbfeaff, acc: 'band', metal: 0.3, rough: 0.25, price: 550, unlock: { type: 'shop' } },
  { id: 'robo', animal: 'robot', name: 'Robo Chrome', color: 0xb8c4d6, acc: 'antenna', metal: 0.85, rough: 0.2, price: 650, unlock: { type: 'level', value: 10 } },
  { id: 'magma', animal: 'fox', name: 'Magma', color: 0xff5a1f, emissive: 0x7a1a00, acc: 'horns', price: 750, unlock: { type: 'level', value: 15 } },
  { id: 'golden', animal: 'bear', name: 'Golden', color: 0xffb21f, acc: 'crown', metal: 0.9, rough: 0.16, emissive: 0x4a2400, price: 1200, unlock: { type: 'daily' } },
];

export function getSkin(id) {
  return SKINS.find((s) => s.id === id) || SKINS[0];
}

export function isUnlocked(skin, stats, owned = []) {
  if (owned.includes(skin.id)) return true;
  const u = skin.unlock;
  switch (u.type) {
    case 'free':
      return true;
    case 'level':
      return (stats.bestLevel || 0) >= u.value;
    case 'kos':
      return (stats.totalKOs || 0) >= u.value;
    case 'score':
      return (stats.bestScore || 0) >= u.value;
    case 'games':
      return (stats.gamesPlayed || 0) >= u.value;
    default:
      return false;
  }
}

export function unlockText(skin) {
  const u = skin.unlock;
  switch (u.type) {
    case 'free':
      return 'Unlocked';
    case 'level':
      return `Reach level ${u.value}`;
    case 'kos':
      return `Knock out ${u.value} rivals`;
    case 'score':
      return `Score ${u.value.toLocaleString('en-US')} in one run`;
    case 'games':
      return `Play ${u.value} runs`;
    case 'shop':
      return 'Buy it with coins';
    case 'daily':
      return 'Day 7 daily reward';
    default:
      return '';
  }
}

export function unlockProgress(skin, stats) {
  const u = skin.unlock;
  const map = { level: stats.bestLevel, kos: stats.totalKOs, score: stats.bestScore, games: stats.gamesPlayed };
  if (u.type === 'free') return 1;
  if (!(u.type in map)) return 0;
  return Math.max(0, Math.min(1, (map[u.type] || 0) / u.value));
}

// list skins that are unlocked now but were not before (for "new skin" toasts)
export function newlyUnlocked(before, after) {
  return SKINS.filter((s) => !isUnlocked(s, before) && isUnlocked(s, after));
}
