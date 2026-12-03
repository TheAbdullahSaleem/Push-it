// Player skins. Each is fully procedural (color + material + accessory mesh).
// Unlock types: free | level (best level reached) | kos (lifetime KOs)
//               | score (best score) | games (runs played)

export const SKINS = [
  { id: 'coral', name: 'Coral', color: 0xff6b6b, acc: 'none', unlock: { type: 'free' } },
  { id: 'ocean', name: 'Ocean', color: 0x3fa9f5, acc: 'cap', unlock: { type: 'free' } },
  { id: 'sprout', name: 'Sprout', color: 0x8bd450, acc: 'leaf', unlock: { type: 'level', value: 3 } },
  { id: 'bubblegum', name: 'Bubblegum', color: 0xff8fd0, acc: 'bow', unlock: { type: 'games', value: 3 } },
  { id: 'imp', name: 'Grape Imp', color: 0x9b59d0, acc: 'horns', unlock: { type: 'kos', value: 20 } },
  { id: 'royal', name: 'Royal', color: 0xffc93c, acc: 'crown', metal: 0.35, unlock: { type: 'level', value: 6 } },
  { id: 'shadow', name: 'Shadow', color: 0x3a3d52, acc: 'band', unlock: { type: 'kos', value: 60 } },
  { id: 'angel', name: 'Cloud Angel', color: 0xf4f6ff, acc: 'halo', unlock: { type: 'score', value: 6000 } },
  { id: 'robo', name: 'Robo Chrome', color: 0xb8c4d6, acc: 'antenna', metal: 0.85, rough: 0.2, unlock: { type: 'level', value: 10 } },
  { id: 'magma', name: 'Magma', color: 0xff5a1f, emissive: 0x7a1a00, acc: 'horns', unlock: { type: 'level', value: 15 } },
];

export function getSkin(id) {
  return SKINS.find((s) => s.id === id) || SKINS[0];
}

export function isUnlocked(skin, stats) {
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
    default:
      return '';
  }
}

export function unlockProgress(skin, stats) {
  const u = skin.unlock;
  const map = { level: stats.bestLevel, kos: stats.totalKOs, score: stats.bestScore, games: stats.gamesPlayed };
  if (u.type === 'free') return 1;
  return Math.max(0, Math.min(1, (map[u.type] || 0) / u.value));
}

// list skins that are unlocked now but were not before (for "new skin" toasts)
export function newlyUnlocked(before, after) {
  return SKINS.filter((s) => !isUnlocked(s, before) && isUnlocked(s, after));
}
