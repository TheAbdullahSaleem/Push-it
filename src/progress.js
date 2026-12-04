// Retention systems: coins, the 7-day daily reward, daily missions and star
// chests. Everything works on the plain save-data object, so it is unit-tested
// without a browser. Days use the player's local calendar date.

import { getSkin } from './skins.js';

// ---------------- dates ----------------
export function dayKey(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function keyToDate(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12); // midday avoids daylight-saving edge cases
}

export function previousDay(key) {
  const d = keyToDate(key);
  d.setDate(d.getDate() - 1);
  return dayKey(d);
}

// "5h 12m" until local midnight, when the daily reward and missions reset
export function timeToReset(now = new Date()) {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const mins = Math.max(1, Math.ceil((next - now) / 60000));
  const h = Math.floor(mins / 60);
  return h > 0 ? `${h}h ${mins % 60}m` : `${mins}m`;
}

// ---------------- coins ----------------
export function addCoins(data, n) {
  const add = Math.max(0, Math.round(n));
  data.coins += add;
  return add;
}

export function canAfford(data, price) {
  return data.coins >= price;
}

/** Buy a skin with coins. Returns true when the purchase happened. */
export function buySkin(data, skinId) {
  const skin = getSkin(skinId);
  if (!skin.price || data.owned.includes(skin.id) || data.coins < skin.price) return false;
  data.coins -= skin.price;
  data.owned.push(skin.id);
  return true;
}

// ---------------- daily reward ----------------
// Day 7 gives the exclusive Golden skin (or coins if it is already owned),
// then the calendar starts again from day 1.
export const DAILY_REWARDS = [
  { coins: 50 },
  { coins: 75 },
  { coins: 100 },
  { coins: 125 },
  { coins: 150 },
  { coins: 200 },
  { coins: 100, skin: 'golden', altCoins: 400 },
];

/**
 * @returns {{canClaim:boolean, index:number, streak:number}}
 *   index: the calendar slot (0-6) to claim today, or the one claimed today
 */
export function dailyStatus(data, today = dayKey()) {
  const { last, streak } = data.daily;
  if (last === today) return { canClaim: false, index: (Math.max(1, streak) - 1) % 7, streak };
  const next = last && last === previousDay(today) ? streak + 1 : 1;
  return { canClaim: true, index: (next - 1) % 7, streak: next - 1 };
}

/** Claims today's reward. Returns {coins, skin} given, or null if already claimed. */
export function claimDaily(data, today = dayKey()) {
  const st = dailyStatus(data, today);
  if (!st.canClaim) return null;
  const r = DAILY_REWARDS[st.index];
  let coins = r.coins;
  let skin = null;
  if (r.skin) {
    if (data.owned.includes(r.skin)) coins = r.altCoins;
    else {
      data.owned.push(r.skin);
      skin = r.skin;
    }
  }
  addCoins(data, coins);
  data.daily.last = today;
  data.daily.streak = st.streak + 1;
  return { coins, skin, day: st.index + 1 };
}

// ---------------- daily missions ----------------
// stat: what is counted. 'max' missions track the best value reached today.
export const MISSION_POOL = [
  { id: 'ko10', stat: 'kos', target: 10, reward: 50, text: 'Knock out 10 rivals' },
  { id: 'ko25', stat: 'kos', target: 25, reward: 90, text: 'Knock out 25 rivals' },
  { id: 'clear3', stat: 'levels', target: 3, reward: 60, text: 'Clear 3 levels' },
  { id: 'clear6', stat: 'levels', target: 6, reward: 100, text: 'Clear 6 levels' },
  { id: 'stars6', stat: 'stars', target: 6, reward: 70, text: 'Earn 6 stars on the level map' },
  { id: 'flawless2', stat: 'flawless', target: 2, reward: 80, text: 'Clear 2 levels without losing a life' },
  { id: 'power4', stat: 'powerups', target: 4, reward: 50, text: 'Grab 4 power-ups' },
  { id: 'combo', stat: 'combo', target: 1, reward: 60, text: 'Get a DOUBLE KO combo' },
  { id: 'endless5', stat: 'endlessLevel', target: 5, reward: 80, text: 'Reach level 5 in Endless', max: true },
  { id: 'dash40', stat: 'dashes', target: 40, reward: 40, text: 'Dash 40 times' },
  { id: 'ringout', stat: 'ringouts', target: 3, reward: 50, text: 'Watch 3 rivals fall off on their own' },
];
export const MISSION_BONUS = 100;

function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Today's 3 missions: the same for a given date, never two counting the same thing. */
export function pickMissions(today) {
  let seed = hashString(`pushit-${today}`);
  const rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const pool = [...MISSION_POOL];
  const out = [];
  while (out.length < 3 && pool.length) {
    const m = pool.splice(Math.floor(rnd() * pool.length), 1)[0];
    if (out.some((o) => o.stat === m.stat)) continue;
    out.push(m);
  }
  return out;
}

/** Resets the mission list when the day changes. Returns true if it was reset. */
export function ensureMissions(data, today = dayKey()) {
  if (data.missions.day === today && data.missions.list.length === 3) return false;
  data.missions.day = today;
  data.missions.bonusClaimed = false;
  data.missions.list = pickMissions(today).map((m) => ({ id: m.id, progress: 0, claimed: false }));
  return true;
}

export function missionDef(id) {
  return MISSION_POOL.find((m) => m.id === id);
}

/** Counts progress. Returns the missions completed by this call (for a toast). */
export function trackMission(data, stat, amount = 1, today = dayKey()) {
  ensureMissions(data, today);
  const done = [];
  for (const m of data.missions.list) {
    const def = missionDef(m.id);
    if (!def || def.stat !== stat || m.progress >= def.target) continue;
    m.progress = def.max ? Math.max(m.progress, amount) : m.progress + amount;
    m.progress = Math.min(def.target, m.progress);
    if (m.progress >= def.target) done.push(def);
  }
  return done;
}

export function missionsClaimable(data) {
  const list = data.missions.list;
  const one = list.some((m) => !m.claimed && m.progress >= (missionDef(m.id)?.target ?? Infinity));
  const bonus = !data.missions.bonusClaimed && list.length > 0 && list.every((m) => m.claimed);
  return one || bonus;
}

export function claimMission(data, index) {
  const m = data.missions.list[index];
  const def = m && missionDef(m.id);
  if (!def || m.claimed || m.progress < def.target) return 0;
  m.claimed = true;
  return addCoins(data, def.reward);
}

export function claimMissionBonus(data) {
  const list = data.missions.list;
  if (data.missions.bonusClaimed || !list.length || !list.every((m) => m.claimed)) return 0;
  data.missions.bonusClaimed = true;
  return addCoins(data, MISSION_BONUS);
}

// ---------------- leaderboard ----------------
// The player's own top Endless runs, best first.
export const LEADERBOARD_SIZE = 10;

/** Adds a finished run. Returns its rank (1 = best) or 0 if it did not make the list. */
export function recordRun(data, entry) {
  if (!(entry.score > 0)) return 0;
  const list = data.leaderboard;
  const row = { score: entry.score, level: entry.level, kos: entry.kos, name: entry.name, date: entry.date };
  list.push(row);
  list.sort((a, b) => b.score - a.score || b.level - a.level);
  if (list.length > LEADERBOARD_SIZE) list.length = LEADERBOARD_SIZE;
  return list.indexOf(row) + 1;
}

// ---------------- star chests ----------------
// A chest of coins for every 15 stars collected on the level map.
export const CHEST_EVERY = 15;
export const CHEST_COINS = 120;

export function chestProgress(totalStars, opened) {
  const next = (opened + 1) * CHEST_EVERY;
  return { have: totalStars, next, ready: Math.floor(totalStars / CHEST_EVERY) - opened };
}

/** Opens every chest the stars have earned. Returns the coins given. */
export function openChests(data, totalStars) {
  const ready = Math.floor(totalStars / CHEST_EVERY) - data.chests;
  if (ready <= 0) return 0;
  data.chests += ready;
  return addCoins(data, ready * CHEST_COINS);
}
