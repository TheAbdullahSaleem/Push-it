// World leaderboard: every player's best Endless runs, in the Firebase
// Realtime Database. Each player sends a run only when it beats their own
// previous best, so the list stays small. The database rules check the shape
// and limits of every entry (see firebase/database.rules.json).
//
// It uses plain web requests (the database's REST API), not the Firebase SDK:
// a request does not hold one of the database's simultaneous connections
// (100 on the free plan), so any number of players can view and send scores.

import { CONFIG } from './config.js';
import { firebaseEnabled } from './firebase.js';
import { cleanName } from './net.js';

const PATH = 'leaderboard';
export const WORLD_TOP = 50;

export function worldEnabled() {
  return firebaseEnabled();
}

function url(query = '') {
  return `${CONFIG.firebase.databaseURL.replace(/\/+$/, '')}/${PATH}.json${query}`;
}

// fetch with a time limit, so a slow network never blocks the game
async function request(href, options, ms, what) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(href, { ...options, signal: ctl.signal, cache: 'no-store' });
    if (!res.ok) throw new Error(`${what} failed (${res.status})`);
    return await res.json();
  } catch (err) {
    if (err && err.name === 'AbortError') throw new Error(`${what} timed out`);
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/** Sends a run. Resolves with its database key, or null when not sent. */
export async function submitWorld({ name, score, level, kos }) {
  if (!firebaseEnabled() || !(score > 0)) return null;
  const row = {
    name: cleanName(name, 'Player'),
    score: Math.min(500000, Math.round(score)),
    level: Math.max(1, Math.min(500, Math.round(level))),
    kos: Math.max(0, Math.min(5000, Math.round(kos))),
    t: { '.sv': 'timestamp' }, // the server's clock, as the rules require
  };
  // no Content-Type header: a "simple" request needs no CORS preflight
  const res = await request(url(), { method: 'POST', body: JSON.stringify(row) }, 10000, 'submit');
  return (res && res.name) || null;
}

/** The top runs, best first: [{id, name, score, level, kos}] */
export async function fetchWorld(n = WORLD_TOP) {
  const q = `?orderBy=${encodeURIComponent('"score"')}&limitToLast=${n | 0}`;
  const data = await request(url(q), { method: 'GET' }, 10000, 'leaderboard');
  const rows = [];
  for (const [id, v] of Object.entries(data || {})) {
    if (v && typeof v.score === 'number') {
      rows.push({ id, name: cleanName(v.name, 'Player'), score: v.score, level: v.level | 0, kos: v.kos | 0 });
    }
  }
  return rows.sort((a, b) => b.score - a.score);
}
