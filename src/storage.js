import { platform } from './platform.js';
import { CONFIG } from './config.js';
import { CAMPAIGN_LEVELS } from './sim/levels.js';

const DEFAULTS = {
  version: 1,
  stats: {
    bestScore: 0,
    bestLevel: 0,
    totalKOs: 0,
    gamesPlayed: 0,
  },
  skin: 'coral',
  // level map: highest level that is open, and stars (0-3) won per level (index 0 = level 1)
  campaign: { unlocked: 1, stars: [] },
  // coins, skins bought (or won), daily reward streak, daily missions, star chests opened
  coins: 0,
  owned: [],
  daily: { last: '', streak: 0 },
  missions: { day: '', list: [], bonusClaimed: false },
  chests: 0,
  // last Party mode setup
  party: { players: 2, bots: 2, botSkill: 'normal', rounds: 3, arena: 'random' },
  // online play: the player's name, the host's last room setup, and online results
  name: '',
  online: { bots: 1, botSkill: 'normal', rounds: 3, arena: 'random', wins: 0, matches: 0 },
  // personal leaderboard: best Endless runs {score, level, kos, name, date}
  leaderboard: [],
  // world leaderboard: the best score sent so far, and the keys of our entries
  worldBest: 0,
  worldIds: [],
  settings: {
    difficulty: 'normal', // easy | normal | hard
    sfx: true,
    music: true,
    shake: true,
    quality: 'auto', // auto | high | low
    touch: 'auto', // auto | on | off
  },
  seenHowTo: false,
};

// Fills in missing keys from the defaults and drops values of the wrong type.
// Always returns fresh objects, so the defaults are never mutated.
function merge(base, extra) {
  const out = {};
  const has = extra && typeof extra === 'object' && !Array.isArray(extra);
  for (const k of Object.keys(base)) {
    const b = base[k];
    const e = has ? extra[k] : undefined;
    if (Array.isArray(b)) out[k] = Array.isArray(e) ? [...e] : [...b];
    else if (b && typeof b === 'object') out[k] = merge(b, e);
    else out[k] = has && k in extra && typeof e === typeof b ? e : b;
  }
  return out;
}

export class SaveData {
  constructor() {
    this.data = merge(DEFAULTS, null);
  }

  load() {
    try {
      const raw = platform.getItem(CONFIG.saveKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        this.data = merge(DEFAULTS, parsed);
        // saves from before the level map: open every level the player had reached
        if (!parsed.campaign && this.data.stats.bestLevel > 1) {
          const reached = Math.min(CAMPAIGN_LEVELS, this.data.stats.bestLevel);
          this.data.campaign.unlocked = reached;
          this.data.campaign.stars = Array.from({ length: reached - 1 }, () => 1);
        }
      }
    } catch (err) {
      console.warn('[save] could not read save, starting fresh', err);
      this.data = merge(DEFAULTS, null);
    }
    return this.data;
  }

  save() {
    try {
      platform.setItem(CONFIG.saveKey, JSON.stringify(this.data));
    } catch (err) {
      console.warn('[save] could not write save', err);
    }
  }

  reset() {
    const settings = this.data.settings;
    this.data = merge(DEFAULTS, null);
    this.data.settings = settings; // keep preferences, wipe progress
    this.save();
  }

  get stats() {
    return this.data.stats;
  }

  get settings() {
    return this.data.settings;
  }
}
