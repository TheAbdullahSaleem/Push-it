import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  dayKey, previousDay, buySkin, DAILY_REWARDS, dailyStatus, claimDaily,
  pickMissions, ensureMissions, trackMission, missionsClaimable, claimMission, claimMissionBonus, missionDef,
  MISSION_POOL, MISSION_BONUS, openChests, CHEST_EVERY, CHEST_COINS, recordRun, LEADERBOARD_SIZE,
} from '../src/progress.js';
import { SKINS, isUnlocked } from '../src/skins.js';

const fresh = () => ({
  coins: 0,
  owned: [],
  daily: { last: '', streak: 0 },
  missions: { day: '', list: [], bonusClaimed: false },
  chests: 0,
  leaderboard: [],
  stats: { bestScore: 0, bestLevel: 0, totalKOs: 0, gamesPlayed: 0 },
});

test('day keys and the previous day, across month and year ends', () => {
  assert.equal(dayKey(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
  assert.equal(previousDay('2026-03-01'), '2026-02-28');
  assert.equal(previousDay('2027-01-01'), '2026-12-31');
  assert.equal(previousDay('2028-03-01'), '2028-02-29');
});

test('daily reward: one claim per day, the streak grows on consecutive days', () => {
  const d = fresh();
  assert.deepEqual(dailyStatus(d, '2026-12-01'), { canClaim: true, index: 0, streak: 0 });
  const r1 = claimDaily(d, '2026-12-01');
  assert.equal(r1.coins, DAILY_REWARDS[0].coins);
  assert.equal(d.coins, DAILY_REWARDS[0].coins);
  assert.equal(claimDaily(d, '2026-12-01'), null, 'no second claim on the same day');
  assert.equal(dailyStatus(d, '2026-12-01').canClaim, false);
  const r2 = claimDaily(d, '2026-12-02');
  assert.equal(r2.day, 2);
  assert.equal(d.daily.streak, 2);
});

test('daily reward: missing a day restarts the streak', () => {
  const d = fresh();
  claimDaily(d, '2026-12-01');
  claimDaily(d, '2026-12-02');
  const st = dailyStatus(d, '2026-12-04');
  assert.equal(st.index, 0);
  const r = claimDaily(d, '2026-12-04');
  assert.equal(r.day, 1);
  assert.equal(d.daily.streak, 1);
});

test('daily reward: day 7 gives the Golden skin once, then coins, then the week repeats', () => {
  const d = fresh();
  const days = Array.from({ length: 15 }, (_, i) => `2026-11-${String(i + 1).padStart(2, '0')}`);
  const got = days.map((day) => claimDaily(d, day));
  assert.equal(got[6].skin, 'golden');
  assert.ok(d.owned.includes('golden'));
  assert.equal(got[7].day, 1, 'calendar starts again after day 7');
  assert.equal(got[13].skin, null);
  assert.equal(got[13].coins, DAILY_REWARDS[6].altCoins, 'coins instead of a skin you own');
  assert.ok(isUnlocked(SKINS.find((s) => s.id === 'golden'), d.stats, d.owned));
});

test('missions: 3 a day, stable per date, never two of the same kind', () => {
  for (const day of ['2026-12-01', '2026-12-02', '2027-06-15', '2028-02-29']) {
    const a = pickMissions(day);
    assert.equal(a.length, 3);
    assert.deepEqual(a, pickMissions(day));
    assert.equal(new Set(a.map((m) => m.stat)).size, 3);
  }
  const d = fresh();
  assert.ok(ensureMissions(d, '2026-12-01'));
  assert.ok(!ensureMissions(d, '2026-12-01'), 'same day keeps progress');
  d.missions.list[0].progress = 1;
  assert.ok(ensureMissions(d, '2026-12-02'), 'a new day resets');
  assert.equal(d.missions.list[0].progress, 0);
});

test('missions: progress, completion, claiming and the bonus', () => {
  const d = fresh();
  const day = '2026-12-01';
  ensureMissions(d, day);
  for (const m of d.missions.list) {
    const def = missionDef(m.id);
    const amount = def.max ? def.target : 1;
    let done = [];
    for (let i = 0; i < def.target && !done.length; i++) done = trackMission(d, def.stat, amount, day);
    assert.equal(done[0].id, def.id, `${def.id} completes`);
    assert.equal(trackMission(d, def.stat, amount, day).length, 0, 'completes only once');
  }
  assert.ok(missionsClaimable(d));
  assert.equal(claimMissionBonus(d), 0, 'bonus needs all three claimed');
  let total = 0;
  for (let i = 0; i < 3; i++) total += claimMission(d, i);
  assert.equal(claimMission(d, 0), 0, 'no double claim');
  assert.equal(claimMissionBonus(d), MISSION_BONUS);
  assert.equal(d.coins, total + MISSION_BONUS);
  assert.ok(!missionsClaimable(d));
  for (const m of MISSION_POOL) assert.ok(m.target > 0 && m.reward > 0 && m.text);
});

test('star chests open once per 15 stars', () => {
  const d = fresh();
  assert.equal(openChests(d, CHEST_EVERY - 1), 0);
  assert.equal(openChests(d, CHEST_EVERY), CHEST_COINS);
  assert.equal(openChests(d, CHEST_EVERY + 5), 0);
  assert.equal(openChests(d, CHEST_EVERY * 3), CHEST_COINS * 2);
  assert.equal(d.chests, 3);
});

test('skins: buying needs enough coins and unlocks the skin', () => {
  const d = fresh();
  const mint = SKINS.find((s) => s.id === 'mint');
  assert.ok(!isUnlocked(mint, d.stats, d.owned));
  assert.ok(!buySkin(d, 'mint'));
  d.coins = mint.price + 5;
  assert.ok(buySkin(d, 'mint'));
  assert.equal(d.coins, 5);
  assert.ok(isUnlocked(mint, d.stats, d.owned));
  d.coins = 9999;
  assert.ok(!buySkin(d, 'mint'), 'cannot buy twice');
  assert.ok(!buySkin(d, 'coral'), 'free skins have no price');
  for (const s of SKINS) if (s.unlock.type !== 'free') assert.ok(s.price > 0, `${s.id} has a price`);
});

test('leaderboard keeps the best runs in order', () => {
  const d = fresh();
  assert.equal(recordRun(d, { score: 0, level: 1, kos: 0 }), 0, 'empty runs are not listed');
  assert.equal(recordRun(d, { score: 500, level: 3, kos: 5, name: 'A', date: '2026-12-01' }), 1);
  assert.equal(recordRun(d, { score: 900, level: 5, kos: 9 }), 1);
  assert.equal(recordRun(d, { score: 700, level: 4, kos: 7 }), 2);
  assert.deepEqual(d.leaderboard.map((r) => r.score), [900, 700, 500]);
  for (let i = 0; i < 20; i++) recordRun(d, { score: 1000 + i, level: 6, kos: 1 });
  assert.equal(d.leaderboard.length, LEADERBOARD_SIZE);
  assert.equal(recordRun(d, { score: 10, level: 1, kos: 0 }), 0, 'too low for a full board');
  assert.equal(d.leaderboard[0].score, 1019);
});
