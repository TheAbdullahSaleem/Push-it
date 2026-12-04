// Lazy Firebase Realtime Database access for the online relay. The SDK is
// downloaded only when an online room needs it. The free plan allows 100
// simultaneous connections, so the connection is opened only while a room
// uses it and closed as soon as no room does (the leaderboard uses plain web
// requests instead, see leaderboard.js).

import { CONFIG } from './config.js';

let dbPromise = null;
let users = 0;

export function firebaseEnabled() {
  return !!(CONFIG.firebase && CONFIG.firebase.databaseURL);
}

function getDb() {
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

/**
 * Takes the connection for a room: resolves with { db, api } and keeps the
 * connection open until releaseDb() is called once for this call.
 */
export function useDb() {
  users++;
  return getDb().then(
    (d) => {
      if (users > 0) d.api.goOnline(d.db);
      return d;
    },
    (err) => {
      users = Math.max(0, users - 1);
      throw err;
    },
  );
}

/** Gives the connection back; it closes when no room needs it any more. */
export function releaseDb(delayMs = 1500) {
  users = Math.max(0, users - 1);
  if (users > 0 || !dbPromise) return;
  // a short wait lets the last writes (leaving the room) reach the server
  setTimeout(() => {
    if (users > 0 || !dbPromise) return;
    dbPromise.then(({ db, api }) => users === 0 && api.goOffline(db)).catch(() => {});
  }, delayMs);
}

/** Rejects after ms, so a slow network never blocks the game. */
export function timeout(promise, ms, what = 'request') {
  return Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error(`${what} timed out`)), ms))]);
}
