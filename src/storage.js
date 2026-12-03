import { platform } from './platform.js';
import { CONFIG } from './config.js';

const DEFAULTS = {
  version: 1,
  stats: {
    bestScore: 0,
    bestLevel: 0,
    totalKOs: 0,
    gamesPlayed: 0,
  },
  skin: 'coral',
  startLevel: 1,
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

function merge(base, extra) {
  const out = Array.isArray(base) ? [...base] : { ...base };
  if (!extra || typeof extra !== 'object') return out;
  for (const k of Object.keys(base)) {
    if (!(k in extra)) continue;
    const b = base[k];
    const e = extra[k];
    if (b && typeof b === 'object' && !Array.isArray(b)) out[k] = merge(b, e);
    else if (typeof e === typeof b) out[k] = e;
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
      if (raw) this.data = merge(DEFAULTS, JSON.parse(raw));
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
