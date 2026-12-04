// Lazy Firebase Realtime Database access. The SDK is downloaded only when the
// leaderboard is opened, a score is sent, or an online room needs the relay.

import { CONFIG } from './config.js';

let dbPromise = null;

export function firebaseEnabled() {
  return !!(CONFIG.firebase && CONFIG.firebase.databaseURL);
}

/** Resolves with { db, api } where api holds the database functions. */
export function getDb() {
  if (!firebaseEnabled()) return Promise.reject(new Error('Firebase is not configured'));
  if (!dbPromise) {
    dbPromise = (async () => {
      const [{ initializeApp }, api] = await Promise.all([import('firebase/app'), import('firebase/database')]);
      const app = initializeApp(CONFIG.firebase, 'pushit3d');
      const db = api.getDatabase(app, CONFIG.firebase.databaseURL);
      return { db, api };
    })();
    dbPromise.catch(() => {
      dbPromise = null; // try again next time
    });
  }
  return dbPromise;
}

/** Rejects after ms, so a slow network never blocks the game. */
export function timeout(promise, ms, what = 'request') {
  return Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error(`${what} timed out`)), ms))]);
}
