// World leaderboard: every player's best Endless runs, in the Firebase
// Realtime Database. Each player sends a run only when it beats their own
// previous best, so the list stays small. The database rules check the shape
// and limits of every entry (see firebase/database.rules.json).

import { getDb, firebaseEnabled, timeout } from './firebase.js';
import { cleanName } from './net.js';

const PATH = 'leaderboard';
export const WORLD_TOP = 50;

export function worldEnabled() {
  return firebaseEnabled();
}

/** Sends a run. Resolves with its database key, or null when not sent. */
export async function submitWorld({ name, score, level, kos }) {
  if (!firebaseEnabled() || !(score > 0)) return null;
  const { db, api } = await timeout(getDb(), 10000, 'database');
  const row = {
    name: cleanName(name, 'Player'),
    score: Math.min(500000, Math.round(score)),
    level: Math.max(1, Math.min(500, Math.round(level))),
    kos: Math.max(0, Math.min(5000, Math.round(kos))),
    t: api.serverTimestamp(),
  };
  const ref = api.push(api.ref(db, PATH));
  await timeout(api.set(ref, row), 10000, 'submit');
  return ref.key;
}

/** The top runs, best first: [{id, name, score, level, kos}] */
export async function fetchWorld(n = WORLD_TOP) {
  const { db, api } = await timeout(getDb(), 10000, 'database');
  const q = api.query(api.ref(db, PATH), api.orderByChild('score'), api.limitToLast(n));
  const snap = await timeout(api.get(q), 10000, 'leaderboard');
  const rows = [];
  snap.forEach((c) => {
    const v = c.val() || {};
    if (typeof v.score === 'number') {
      rows.push({ id: c.key, name: cleanName(v.name, 'Player'), score: v.score, level: v.level | 0, kos: v.kos | 0 });
    }
  });
  return rows.sort((a, b) => b.score - a.score);
}
