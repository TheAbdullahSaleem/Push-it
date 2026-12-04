// End-to-end test of the PRODUCTION build in a real browser (Microsoft Edge or
// Google Chrome via playwright-core). Run `npm run build` first.
//
//   npm run test:e2e
//
// It plays the game with real keyboard/touch input and checks every screen,
// the CrazyGames SDK integration (local mode), standalone mode with the SDK
// blocked, persistence, pause, level clear, game over and mobile layouts.
// Screenshots are written to test-results/.

import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'test-results');
mkdirSync(outDir, { recursive: true });
if (!existsSync(path.join(root, 'dist', 'index.html'))) {
  console.error('dist/ not found - run `npm run build` first');
  process.exit(1);
}

const PORT = 4321;
const BASE = `http://localhost:${PORT}/`;
let failures = 0;
let passes = 0;

function check(cond, msg) {
  if (cond) {
    passes++;
    console.log(`  ok  ${msg}`);
  } else {
    failures++;
    console.log(`  FAIL ${msg}`);
  }
}

async function launch() {
  const args = ['--autoplay-policy=no-user-gesture-required'];
  for (const channel of ['msedge', 'chrome']) {
    try {
      return await chromium.launch({ channel, headless: true, args });
    } catch (_) {
      /* try next */
    }
  }
  if (process.env.CHROME_PATH) return chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true, args });
  throw new Error('No Edge/Chrome found. Install one or set CHROME_PATH.');
}

function watchErrors(page) {
  const errors = [];
  page.on('crash', () => errors.push('page crashed'));
  page.on('close', () => console.log('      (page closed)'));
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const t = m.text();
    if (/sdk\.crazygames\.com|ERR_FAILED|ERR_BLOCKED|ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED/i.test(t)) return; // blocked-SDK scenario
    if (/GL Driver Message|GPU stall/i.test(t)) return; // headless GPU noise
    errors.push(`console: ${t}`);
  });
  return errors;
}

const snap = (page) => page.evaluate(() => window.__pushit.snapshot());

async function waitState(page, state, timeout = 15000) {
  await page.waitForFunction((s) => window.__pushit && window.__pushit.snapshot().state === s, state, { timeout });
}

// A fresh visit opens the daily reward first; "Later" goes to the menu.
async function arrive(page) {
  await page.waitForFunction(() => window.__pushit && ['menu', 'daily'].includes(window.__pushit.snapshot().state), null, { timeout: 30000 });
  if ((await snap(page)).state === 'daily') {
    await page.click('#daily-back', { force: true });
    await waitState(page, 'menu', 5000);
  }
}

// Drive the player toward the nearest rival with real key presses, dash when close.
async function playFor(page, seconds) {
  const held = new Set();
  const setKey = async (key, on) => {
    if (on && !held.has(key)) {
      held.add(key);
      await page.keyboard.down(key);
    } else if (!on && held.has(key)) {
      held.delete(key);
      await page.keyboard.up(key);
    }
  };
  const end = Date.now() + seconds * 1000;
  let dashes = 0;
  while (Date.now() < end) {
    const s = await snap(page);
    if (s.state !== 'playing' || !s.player || s.player.state !== 'alive') {
      for (const k of [...held]) await setKey(k, false);
      if (s.state === 'clear' || s.state === 'over') break;
      await page.waitForTimeout(100);
      continue;
    }
    const p = s.player;
    const alive = s.bots.filter((b) => b.state === 'alive');
    let tx = s.arena.cx;
    let tz = s.arena.cz;
    let close = false;
    const fromC = Math.hypot(p.x - s.arena.cx, p.z - s.arena.cz);
    if (alive.length && fromC < s.arena.r * 0.65) {
      alive.sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
      tx = alive[0].x;
      tz = alive[0].z;
      close = Math.hypot(tx - p.x, tz - p.z) < 2.6;
    }
    const dx = tx - p.x;
    const dz = tz - p.z;
    await setKey('KeyD', dx > 0.4);
    await setKey('KeyA', dx < -0.4);
    await setKey('KeyS', dz > 0.4);
    await setKey('KeyW', dz < -0.4);
    if (close && p.dashCd <= 0) {
      await page.keyboard.press('Space');
      dashes++;
    }
    await page.waitForTimeout(60);
  }
  for (const k of [...held]) await setKey(k, false);
  return dashes;
}

async function scenarioDesktop(browser) {
  console.log('\n[1] Desktop 1216x684, CrazyGames SDK in local mode');
  const ctx = await browser.newContext({ viewport: { width: 1216, height: 684 } });
  const page = await ctx.newPage();
  const errors = watchErrors(page);
  await page.goto(`${BASE}?test=1`);
  await waitState(page, 'daily', 30000);
  let s = await snap(page);
  check(s.platform === 'local' || s.platform === 'none', `platform detected (${s.platform})`);
  check(await page.isVisible('#daily-claim'), 'the daily reward opens as soon as a new player arrives');
  check((await page.locator('.daily-tile').count()) === 7 && (await page.locator('.daily-tile.today').count()) === 1, 'daily calendar shows 7 days with today highlighted');
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(outDir, 'desktop-daily.png') });
  await page.click('#daily-back', { force: true });
  await waitState(page, 'menu');
  check(await page.isVisible('#menu-missions') && (await page.locator('#mm-list .mm-row').count()) === 3, 'home page shows today\'s 3 missions');
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(outDir, 'desktop-menu.png') });

  // settings
  await page.click('[data-action=settings]');
  check((await snap(page)).screen === 'settings', 'settings screen opens');
  await page.click('[data-setting=music]');
  await page.click('[data-setting=shake]');
  s = await snap(page);
  check(s.settings.music === false && s.settings.shake === false, 'settings toggles change values');
  await page.click('[data-setting=difficulty]');
  check((await snap(page)).settings.difficulty === 'hard', 'difficulty setting cycles (Normal -> Hard)');
  await page.click('[data-setting=difficulty]');
  await page.click('[data-setting=difficulty]');
  check((await snap(page)).settings.difficulty === 'normal', 'difficulty cycles back to Normal');
  await page.screenshot({ path: path.join(outDir, 'desktop-settings.png') });
  await page.click('#screen-settings [data-action=back]');
  check((await snap(page)).screen === 'menu', 'back to menu');

  // skins
  await page.click('[data-action=skins]');
  await page.waitForTimeout(300);
  const cardCount = await page.locator('.skin-card').count();
  check(cardCount >= 8, `skin grid shows ${cardCount} skins`);
  await page.locator('.skin-card').nth(5).click(); // locked skin -> shows requirement, not equipped
  const status = await page.textContent('#skin-status');
  check(/Reach|Knock|Score|Play/.test(status), `locked skin shows unlock requirement ("${status}")`);
  check((await snap(page)).skin === 'coral', 'locked skin is not equipped');
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(outDir, 'desktop-skins.png') });
  await page.locator('.skin-card').nth(1).click(); // Ocean (free)
  check((await snap(page)).skin === 'ocean', 'free skin can be equipped');
  await page.click('#screen-skins [data-action=back]');

  // first play goes straight into level 1 with a short coach
  await page.click('[data-action=play]', { force: true });
  await waitState(page, 'countdown');
  await page.waitForFunction(() => !document.getElementById('coach').hidden, null, { timeout: 2000 }).catch(() => {});
  check(await page.isVisible('#coach'), 'first play shows the quick coach, not a how-to page');
  s = await snap(page);
  check(s.level === 1 && s.lives === 3 && s.mode === 'campaign', 'first play starts map level 1 with 3 lives');
  check(s.inGameplay === true || s.platform === 'none', 'gameplayStart reported on level start');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(outDir, 'desktop-countdown.png') });
  await waitState(page, 'playing', 8000);

  // movement with real keys
  const before = (await snap(page)).player;
  await page.keyboard.down('KeyA');
  await page.waitForTimeout(500);
  await page.keyboard.up('KeyA');
  const after = (await snap(page)).player;
  check(after.x < before.x - 1, `keyboard moves the player (x ${before.x.toFixed(1)} -> ${after.x.toFixed(1)})`);
  await page.keyboard.press('Space');
  await page.waitForTimeout(50);
  check((await snap(page)).player.dashCd > 0, 'Space triggers a dash (cooldown running)');

  // pause / resume
  await page.keyboard.press('KeyP');
  await waitState(page, 'paused', 3000).catch(() => {});
  s = await snap(page);
  check(s.state === 'paused' && s.screen === 'pause', 'P pauses');
  check(s.inGameplay === false || s.platform === 'none', 'gameplayStop reported on pause');
  await page.screenshot({ path: path.join(outDir, 'desktop-pause.png') });
  const frozen = (await snap(page)).player;
  await page.waitForTimeout(500);
  check(JSON.stringify(frozen) === JSON.stringify((await snap(page)).player), 'simulation frozen while paused');
  await page.keyboard.press('KeyP');
  await waitState(page, 'playing', 3000).catch(() => {});
  check((await snap(page)).state === 'playing', 'P resumes');

  // actually play for a while
  const dashes = await playFor(page, 20);
  s = await snap(page);
  console.log(`      after 20s of play: state=${s.state} level=${s.level} score=${s.score} kos=${s.kos} lives=${s.lives} dashes=${dashes}`);
  check(dashes > 0, 'player engaged rivals with dashes');
  check(s.score > 0 || s.lives < 3 || s.state !== 'playing', 'real play changed the game (score/lives/result)');
  await page.screenshot({ path: path.join(outDir, 'desktop-gameplay.png') });

  // level clear flow
  if (s.state === 'playing' || s.state === 'countdown') {
    await waitState(page, 'playing', 6000).catch(() => {});
    await page.evaluate(() => window.__pushit.forceResult('cleared'));
  }
  if ((await snap(page)).state !== 'over') {
    await waitState(page, 'clear', 8000);
    await page.waitForSelector('#screen-clear.active', { timeout: 5000 });
    check(true, 'level clear screen shown');
    check((await snap(page)).inGameplay === false || s.platform === 'none', 'gameplayStop on level clear');
    await page.waitForTimeout(1200);
    await page.screenshot({ path: path.join(outDir, 'desktop-clear.png') });
    s = await snap(page);
    check(s.campaign.unlocked === 2 && s.campaign.stars[0] >= 1, `clearing level 1 opens level 2 (stars: ${s.campaign.stars[0]})`);
    check(s.coins >= 20 && (await page.textContent('#clear-coins')).includes(`+${s.runCoins}`), `clearing a level earns coins (${s.coins})`);
    check((await page.textContent('#clear-goal')).includes('coins'), 'clear screen shows the next skin to save for');
    check(await page.isVisible('#clear-stars') && (await page.locator('#clear-stars .star.on').count()) === s.campaign.stars[0], 'clear screen shows the stars won');
    const lvl = s.level;
    await page.keyboard.press('Enter');
    await waitState(page, 'countdown');
    check((await snap(page)).level === lvl + 1, `Next Level advances to level ${lvl + 1}`);
    await waitState(page, 'playing', 8000);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: path.join(outDir, 'desktop-level2.png') });
  }
  // running out of lives on a map level
  await page.evaluate(() => window.__pushit.forceResult('failed'));
  await waitState(page, 'fail', 8000);
  await page.waitForSelector('#screen-fail.active', { timeout: 5000 });
  check(true, 'out of lives shows the Try Again screen');
  await page.screenshot({ path: path.join(outDir, 'desktop-fail.png') });
  await page.click('#screen-fail [data-action=map]');
  await waitState(page, 'map', 5000);

  // the level map
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(outDir, 'desktop-map.png') });
  const nodes = await page.locator('.map-node').count();
  const locked = await page.locator('.map-node.locked').count();
  s = await snap(page);
  check(nodes === 60, `map shows all 60 levels (${nodes})`);
  check(locked === 60 - s.campaign.unlocked, `levels after ${s.campaign.unlocked} are locked (${locked})`);
  check((await page.textContent('#map-stars')).includes(`${s.campaign.total} / 180`), 'map header shows the star total');
  await page.locator('.map-node[data-level="5"]').click();
  check(await page.isVisible('#level-pop') && !(await page.isVisible('#pop-play')), 'a locked level cannot be played');
  await page.click('[data-action=pop-close]');
  await page.locator('.map-node[data-level="1"]').click();
  check(await page.isVisible('#pop-play'), 'an open level shows a Play button');
  await page.screenshot({ path: path.join(outDir, 'desktop-map-popup.png') });
  await page.click('[data-action=pop-close]');
  check((await page.textContent('#map-continue')).includes('Level 2'), 'map Play button picks the next unbeaten level');
  await page.click('#map-continue');
  await waitState(page, 'countdown');
  s = await snap(page);
  check(s.level === 2 && s.mode === 'campaign', 'map starts the chosen level');
  await page.keyboard.press('KeyP');
  await waitState(page, 'paused', 3000);
  check((await page.textContent('#pause-quit')) === 'Level Map', 'pause menu offers Level Map in map mode');
  await page.click('#screen-pause [data-action=quit]');
  await waitState(page, 'map');
  await page.click('#screen-map [data-action=back]');
  await waitState(page, 'menu');
  check(true, 'map back button returns to the menu');

  // endless mode keeps the old run flow
  const playedBefore = (await snap(page)).stats.gamesPlayed;
  await page.click('[data-action=endless]');
  await waitState(page, 'countdown');
  s = await snap(page);
  check(s.mode === 'endless' && s.level === 1 && s.lives === 3, 'Endless starts a run at level 1');
  await waitState(page, 'playing', 8000);
  await page.evaluate(() => window.__pushit.forceResult('cleared'));
  await page.waitForSelector('#screen-clear.active', { timeout: 8000 });
  check(!(await page.isVisible('#clear-stars')) && !(await page.isVisible('#clear-map')), 'Endless clear screen has no stars or map button');
  await page.waitForTimeout(700);
  await page.keyboard.press('Enter');
  await waitState(page, 'playing', 10000);
  check((await snap(page)).level === 2, 'Endless continues to level 2');
  await page.evaluate(() => window.__pushit.forceResult('failed'));
  await waitState(page, 'over', 8000);
  await page.waitForSelector('#screen-over.active', { timeout: 5000 });
  s = await snap(page);
  check(s.stats.gamesPlayed === playedBefore + 1, 'game over records the run');
  check(s.stats.bestScore >= s.score, `best score saved (${s.stats.bestScore})`);
  check(s.score === 0 || s.leaderboard.includes(s.score), `the run is on the leaderboard (${s.leaderboard.join(', ')})`);
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(outDir, 'desktop-gameover.png') });
  await page.click('[data-action=again]', { force: true });
  await waitState(page, 'countdown');
  s = await snap(page);
  check(s.level === 1 && s.score === 0 && s.lives === 3, 'Play Again starts a fresh run');

  // quit from pause
  await page.keyboard.press('KeyP');
  await page.click('#screen-pause [data-action=quit]');
  await waitState(page, 'menu');
  check(true, 'quit from pause returns to menu');
  check((await snap(page)).stats.gamesPlayed === playedBefore + 2, 'quitting a run still counts it');

  // leaderboard screen
  await page.click('[data-action=leaderboard]');
  s = await snap(page);
  check(s.screen === 'leaderboard', 'leaderboard opens from the menu');
  const lbRows = await page.locator('#lb-list .lb-row').count();
  check(lbRows === s.leaderboard.length && (await page.locator('#lb-records .stat').count()) === 5, `leaderboard shows ${lbRows} runs and 5 records`);
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(outDir, 'desktop-leaderboard.png') });
  await page.click('#screen-leaderboard [data-action=back]');
  await waitState(page, 'menu');

  // persistence across reload (a returning player may first see the daily reward)
  await page.reload();
  await page.waitForFunction(() => window.__pushit && ['menu', 'daily'].includes(window.__pushit.snapshot().state), null, { timeout: 30000 });
  s = await snap(page);
  check(s.settings.music === false && s.skin === 'ocean', 'settings and skin persist after reload');
  check(s.stats.gamesPlayed === playedBefore + 2, 'stats persist after reload');
  check(s.campaign.unlocked === 2, 'level map progress persists after reload');

  // returning player: the daily reward greets them; claiming starts the next level
  await waitState(page, 'daily', 5000).catch(() => {});
  s = await snap(page);
  check(s.state === 'daily' && (await page.isVisible('#daily-claim')), 'daily reward opens for a returning player');
  const coinsBefore = s.coins;
  await page.click('#daily-claim', { force: true });
  s = await snap(page);
  check(s.coins === coinsBefore + 50 && s.daily.streak === 1, `claiming day 1 gives 50 coins (${coinsBefore} -> ${s.coins})`);
  check(!(await page.isVisible('#daily-claim')) && (await page.isVisible('#daily-go')), 'after claiming, a bar counts down to the next level');
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(outDir, 'desktop-daily-claimed.png') });
  await waitState(page, 'countdown', 12000);
  s = await snap(page);
  check(s.mode === 'campaign' && s.level === 2, `claiming jumps straight into the next level (level ${s.level})`);
  await page.keyboard.press('KeyP');
  await page.click('#screen-pause [data-action=quit]', { force: true });
  await waitState(page, 'map');
  await page.click('#screen-map [data-action=back]');
  await waitState(page, 'menu');
  check(await page.isHidden('#daily-dot'), 'daily dot clears after claiming');
  await page.click('[data-action=daily]');
  check(!(await page.isVisible('#daily-claim')), 'daily reward can only be claimed once a day');
  await page.click('#daily-back', { force: true });
  await waitState(page, 'menu');

  // daily missions
  await page.click('[data-action=missions]');
  await waitState(page, 'missions');
  check((await page.locator('.mission').count()) === 3, 'three daily missions are listed');
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(outDir, 'desktop-missions.png') });
  await page.click('#screen-missions [data-action=back]');
  await waitState(page, 'menu');

  // buying a skin with coins
  await page.evaluate(() => window.__pushit.giveCoins(500));
  await page.click('[data-action=skins]');
  await page.waitForTimeout(300);
  await page.locator('.skin-card[aria-label^="Mint"]').click();
  check(await page.isVisible('#skin-buy'), 'a coin skin shows a Buy button');
  await page.click('#skin-buy');
  s = await snap(page);
  check(s.owned.includes('mint') && s.skin === 'mint' && s.coins === coinsBefore + 50 + 500 - 200, `buying Mint spends 200 coins and equips it (${s.coins})`);
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(outDir, 'desktop-skins-shop.png') });
  await page.click('#screen-skins [data-action=back]');

  // a 6-day streak: tomorrow's (day 7) reward is the Golden skin
  await page.evaluate(() => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    window.__pushit.setDaily(key, 6);
  });
  await page.reload();
  await waitState(page, 'daily', 30000);
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(outDir, 'desktop-daily-day7.png') });
  await page.click('#daily-claim', { force: true });
  s = await snap(page);
  check(s.owned.includes('golden') && s.daily.streak === 7, 'day 7 of a streak awards the Golden skin');
  await page.click('#daily-back', { force: true }); // "Stay in menu" cancels the auto-start
  await waitState(page, 'menu');
  await page.waitForTimeout(3500);
  check((await snap(page)).state === 'menu', '"Stay in menu" cancels the automatic level start');

  await page.click('[data-action=play]', { force: true });
  check((await snap(page)).state === 'map', 'PLAY opens the level map after the first time');
  check(await page.isVisible('#chest-bar'), 'map shows the star chest progress');

  check(errors.length === 0, `no errors in console (${errors.length})`);
  errors.forEach((e) => console.log(`      ${e}`));
  await ctx.close();
}

async function scenarioParty(browser) {
  console.log('\n[2] Party mode (local multiplayer) 1280x720');
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  const errors = watchErrors(page);
  await page.goto(`${BASE}?test=1`);
  await arrive(page);
  await page.click('[data-action=party]');
  await waitState(page, 'party', 3000);
  await page.click('[data-party-key=players][data-party-value="4"]');
  check((await page.locator('.pc-row').count()) === 4, 'setup lists controls for 4 players');
  check((await page.locator('.pc-row.warn').count()) === 2, 'missing gamepads for P3/P4 are flagged');
  await page.click('[data-party-key=players][data-party-value="2"]');
  await page.click('[data-party-key=bots][data-party-value="0"]');
  await page.click('[data-action=party-arena]');
  await page.screenshot({ path: path.join(outDir, 'desktop-party-setup.png') });
  await page.evaluate(() => window.__pushit.calmParty(true));
  await page.click('[data-action=party-start]');
  await waitState(page, 'countdown');
  let s = await snap(page);
  check(s.mode === 'party' && s.party.players.length === 2 && s.party.round === 1, 'match starts round 1 with 2 players');
  await waitState(page, 'playing', 8000);
  await page.waitForTimeout(300);
  s = await snap(page);
  const [a0, b0] = s.party.players;
  await page.keyboard.down('KeyD');
  await page.keyboard.down('ArrowLeft');
  await page.waitForTimeout(250); // short, so nobody walks off the arena
  await page.keyboard.up('KeyD');
  await page.keyboard.up('ArrowLeft');
  s = await snap(page);
  const [a1, b1] = s.party.players;
  check(a1.x > a0.x + 0.4, `P1 moves with WASD (x ${a0.x.toFixed(1)} -> ${a1.x.toFixed(1)})`);
  check(b1.x < b0.x - 0.4, `P2 moves with the arrow keys (x ${b0.x.toFixed(1)} -> ${b1.x.toFixed(1)})`);
  // dash back toward the middle (P2 moved left, so face it right first)
  await page.keyboard.down('ArrowRight');
  await page.keyboard.press('Enter');
  await page.keyboard.up('ArrowRight');
  await page.waitForFunction(() => window.__pushit.snapshot().party.players[1].dashCd > 0, null, { timeout: 2000 }).catch(() => {});
  s = await snap(page);
  check(s.party.players[1].dashCd > 0 && s.party.players[0].dashCd === 0, 'Enter dashes for P2 only');
  await page.keyboard.down('KeyA');
  await page.keyboard.press('Space');
  await page.keyboard.up('KeyA');
  const p1Dashed = await page.waitForFunction(() => window.__pushit.snapshot().party.players[0].dashCd > 0, null, { timeout: 2000 }).then(() => true, () => false);
  check(p1Dashed, 'Space dashes for P1');
  check((await page.locator('.plabel').count()) === 2, 'P1/P2 name tags float over the players');
  await page.screenshot({ path: path.join(outDir, 'desktop-party-play.png') });
  // P1 wins every remaining round (a real fall above may already have decided round 1)
  for (let r = 1; r <= 6 && (await snap(page)).state !== 'match'; r++) {
    await page.waitForFunction(() => ['playing', 'match'].includes(window.__pushit.snapshot().state), null, { timeout: 12000 });
    if ((await snap(page)).state === 'match') break;
    await page.evaluate(() => window.__pushit.partyWin(0));
    await waitState(page, 'roundEnd', 5000);
    if (r === 1) {
      await page.waitForTimeout(400);
      await page.screenshot({ path: path.join(outDir, 'desktop-party-round.png') });
    }
    await page.waitForFunction(() => ['countdown', 'playing', 'match'].includes(window.__pushit.snapshot().state), null, { timeout: 8000 });
  }
  await waitState(page, 'match', 8000);
  s = await snap(page);
  check(s.party.wins[0] === 3 && s.party.wins[1] < 3, `first to 3 round wins takes the match (${s.party.wins.join('-')})`);
  check((await page.textContent('#match-title')) === 'Player 1 wins!', 'match result names the winner');
  check(s.inGameplay === false || s.platform === 'none', 'gameplayStop at match end');
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(outDir, 'desktop-party-match.png') });
  await page.click('[data-action=rematch]');
  await waitState(page, 'countdown');
  s = await snap(page);
  check(s.party.round === 1 && s.party.wins.every((w) => w === 0), 'Rematch resets the score');
  await page.keyboard.press('KeyP');
  await waitState(page, 'paused', 3000);
  await page.click('#screen-pause [data-action=quit]');
  await waitState(page, 'menu');
  check(true, 'quitting a match returns to the menu');
  check(errors.length === 0, `no errors (${errors.length})`);
  errors.forEach((e) => console.log(`      ${e}`));
  await ctx.close();
}

async function scenarioNoSdk(browser) {
  console.log('\n[3] SDK blocked (standalone hosting / adblock)');
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await ctx.route(/sdk\.crazygames\.com/, (r) => r.abort());
  const page = await ctx.newPage();
  const errors = watchErrors(page);
  await page.goto(`${BASE}?test=1`);
  await arrive(page);
  check((await snap(page)).platform === 'none', 'runs standalone without the SDK');
  await page.click('[data-action=play]', { force: true });
  await waitState(page, 'playing', 10000);
  await playFor(page, 4);
  check(['playing', 'clear', 'over'].includes((await snap(page)).state), 'gameplay works without the SDK');
  check(errors.length === 0, `no errors (${errors.length})`);
  errors.forEach((e) => console.log(`      ${e}`));
  await ctx.close();
}

async function scenarioMobile(browser) {
  console.log('\n[4] Mobile landscape 800x450 (touch)');
  const ctx = await browser.newContext({ viewport: { width: 800, height: 450 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = watchErrors(page);
  await page.goto(`${BASE}?test=1`);
  await waitState(page, 'daily', 30000);
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(outDir, 'mobile-daily.png') });
  await page.tap('#daily-back', { force: true });
  await waitState(page, 'menu');
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(outDir, 'mobile-menu.png') });
  await page.tap('[data-action=play]', { force: true });
  await waitState(page, 'countdown');
  await page.waitForTimeout(2000);
  await page.screenshot({ path: path.join(outDir, 'mobile-coach.png') });
  check((await snap(page)).touchVisible, 'touch controls shown on a touch device');
  await waitState(page, 'playing', 8000);
  // drag the joystick to the right
  const before = (await snap(page)).player;
  const cdp = await ctx.newCDPSession(page);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
  await touch('touchStart', 150, 330);
  for (let i = 1; i <= 6; i++) {
    await touch('touchMove', 150 + i * 10, 330);
    await page.waitForTimeout(16);
  }
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(outDir, 'mobile-gameplay.png') });
  await touch('touchEnd', 0, 0);
  const after = (await snap(page)).player;
  check(after.x > before.x + 1, `touch joystick moves the player (x ${before.x.toFixed(1)} -> ${after.x.toFixed(1)})`);
  // the dash only works while standing on the arena (a rival may have shoved us off)
  await page.waitForFunction(() => {
    const s = window.__pushit.snapshot();
    return s.player && s.player.state === 'alive' && s.player.dashCd <= 0;
  }, null, { timeout: 6000 }).catch(() => {});
  await page.tap('#dash-btn');
  const dashed = await page.waitForFunction(() => window.__pushit.snapshot().player.dashCd > 0, null, { timeout: 2000 }).then(() => true, () => false);
  check(dashed, 'DASH button dashes');
  await page.tap('[data-action=pause]');
  check((await snap(page)).state === 'paused', 'on-screen pause button works');
  await page.screenshot({ path: path.join(outDir, 'mobile-pause.png') });

  // level map and 2-player touch party on a phone
  await page.tap('#screen-pause [data-action=quit]');
  await waitState(page, 'map');
  await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(outDir, 'mobile-map.png') });
  await page.tap('#screen-map [data-action=back]');
  await waitState(page, 'menu');
  await page.tap('[data-action=party]');
  await waitState(page, 'party');
  check(await page.locator('[data-party-key=players][data-party-value="3"]').isDisabled(), 'touch party is limited to 2 players');
  await page.tap('[data-party-key=bots][data-party-value="0"]'); // no bots to shove P2 around
  await page.evaluate(() => window.__pushit.calmParty(true));
  await page.screenshot({ path: path.join(outDir, 'mobile-party-setup.png') });
  await page.tap('[data-action=party-start]');
  await waitState(page, 'playing', 10000);
  check(await page.isVisible('#dash-btn-2'), 'second set of touch controls shown');
  const p2before = (await snap(page)).party.players[1];
  await touch('touchStart', 700, 300);
  for (let i = 1; i <= 6; i++) {
    await touch('touchMove', 700 - i * 10, 300);
    await page.waitForTimeout(16);
  }
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(outDir, 'mobile-party-play.png') });
  await touch('touchEnd', 0, 0);
  const p2after = (await snap(page)).party.players[1];
  check(p2after.x < p2before.x - 1, `right-side joystick moves P2 (x ${p2before.x.toFixed(1)} -> ${p2after.x.toFixed(1)})`);
  check(errors.length === 0, `no errors (${errors.length})`);
  errors.forEach((e) => console.log(`      ${e}`));
  await ctx.close();

  console.log('\n[5] Portrait 450x800 and 1080p fullscreen layouts');
  for (const [name, vp] of [['portrait', { width: 450, height: 800 }], ['fullhd', { width: 1920, height: 1080 }]]) {
    const c = await browser.newContext({ viewport: vp, hasTouch: name === 'portrait', isMobile: name === 'portrait' });
    const p = await c.newPage();
    const errs = watchErrors(p);
    await p.goto(`${BASE}?test=1`);
    await arrive(p);
    await p.waitForTimeout(600);
    await p.screenshot({ path: path.join(outDir, `${name}-menu.png`) });
    await p.click('[data-action=skins]');
    await p.waitForTimeout(500);
    await p.screenshot({ path: path.join(outDir, `${name}-skins.png`) });
    await p.click('#screen-skins [data-action=back]');
    await p.click('[data-action=play]', { force: true });
    await p.waitForFunction(() => ['playing', 'clear', 'fail'].includes(window.__pushit.snapshot().state), null, { timeout: 15000 });
    await p.waitForTimeout(1200);
    await p.screenshot({ path: path.join(outDir, `${name}-gameplay.png`) });
    await p.click('[data-action=pause]');
    await p.click('#screen-pause [data-action=quit]');
    await waitState(p, 'map');
    await p.waitForTimeout(900);
    await p.screenshot({ path: path.join(outDir, `${name}-map.png`) });
    await p.click('#screen-map [data-action=back]');
    await p.click('[data-action=party]');
    await p.waitForTimeout(500);
    await p.screenshot({ path: path.join(outDir, `${name}-party.png`) });
    check(errs.length === 0, `${name}: no errors (${errs.length})`);
    errs.forEach((e) => console.log(`      ${e}`));
    await c.close();
  }
}

// Online: three tabs of one browser talk through the 'local' test transport
// (?net=local). Players use the real PeerJS transport.
async function scenarioOnline(browser) {
  console.log('\n[7] Online rooms: host, join by code and by invite link, play, leave');
  const ctx = await browser.newContext({ viewport: { width: 1024, height: 576 } });
  const host = await ctx.newPage();
  const errs = watchErrors(host);
  await host.goto(`${BASE}?test=1&net=local`);
  await arrive(host);
  await host.click('[data-action=online]');
  check((await snap(host)).screen === 'online', 'Online screen opens');
  await host.fill('#online-name', 'Hosty');
  await host.keyboard.press('KeyP'); // typing must not pause or move anything
  check((await host.inputValue('#online-name')) === 'Hostyp' && (await snap(host)).state === 'online', 'typing in the name field works');
  await host.fill('#online-name', 'Hosty');
  await host.click('#online-host');
  await waitState(host, 'lobby', 10000);
  let h = await snap(host);
  const code = h.online.code;
  check(h.online.role === 'host' && /^[A-Z0-9]{5}$/.test(code), `hosting room ${code}`);
  const link = await host.inputValue('#lobby-link');
  check(link.includes(code), `invite link contains the room code (${link})`);
  check(await host.isDisabled('#lobby-start'), 'Start waits for a second player');

  // join with the code
  const guest = await ctx.newPage();
  const gErrs = watchErrors(guest);
  await guest.goto(`${BASE}?test=1&net=local`);
  await arrive(guest);
  await guest.click('[data-action=online]');
  await guest.fill('#online-name', 'Guesty');
  await guest.fill('#online-code', code.toLowerCase());
  await guest.keyboard.press('Enter');
  await waitState(guest, 'lobby', 10000);
  await host.waitForFunction(() => window.__pushit.snapshot().online.players.length === 2, null, { timeout: 5000 });
  h = await snap(host);
  let g = await snap(guest);
  check(h.online.players.join() === 'Hosty,Guesty', `host sees both players (${h.online.players})`);
  await guest.waitForFunction(() => window.__pushit.snapshot().online.players.length === 2, null, { timeout: 5000 }).catch(() => {});
  g = await snap(guest);
  check(g.online.role === 'client' && g.online.me === 1 && g.online.players.join() === 'Hosty,Guesty', 'guest sees the lobby as player 2');
  check(!(await guest.isVisible('#lobby-start')) && !(await guest.isVisible('#lobby-settings')), 'only the host has Start and settings');

  // a third player joins from the invite link, then leaves
  const third = await ctx.newPage();
  await third.goto(`${BASE}?test=1&net=local&room=${code}`);
  await waitState(third, 'lobby', 30000);
  await host.waitForFunction(() => window.__pushit.snapshot().online.players.length === 3, null, { timeout: 5000 }).catch(() => {});
  check((await snap(host)).online.players.length === 3, 'invite link joins the room');
  await host.screenshot({ path: path.join(outDir, 'online-lobby.png') });
  await third.click('#screen-lobby [data-action=online-leave]');
  await host.waitForFunction(() => window.__pushit.snapshot().online.players.length === 2, null, { timeout: 5000 }).catch(() => {});
  check((await snap(host)).online.players.length === 2 && (await snap(third)).state === 'menu', 'leaving the lobby frees the slot');
  await third.close();

  // play: no bots, no hazards so the input checks are clean
  await host.evaluate(() => window.__pushit.calmParty(true));
  await host.click('[data-action=lobby-set][data-key=bots][data-value="0"]');
  await host.click('[data-action=lobby-set][data-key=rounds][data-value="3"]');
  await host.click('#lobby-start');
  await waitState(host, 'countdown', 5000);
  await waitState(guest, 'countdown', 5000);
  g = await snap(guest);
  check(g.mode === 'party' && g.party.players.length === 2, 'guest is in the match');
  await waitState(host, 'playing', 8000);
  await waitState(guest, 'playing', 8000);
  const startX = (await snap(host)).party.players[1].x;
  // player 2 starts on the right: walk toward the middle
  await guest.keyboard.down('KeyA');
  await host.waitForFunction((x) => Math.abs(window.__pushit.snapshot().party.players[1].x - x) > 0.5, startX, { timeout: 3000 }).catch(() => {});
  await guest.keyboard.up('KeyA');
  await host.waitForTimeout(300);
  h = await snap(host);
  g = await snap(guest);
  check(Math.abs(h.party.players[1].x - startX) > 0.5, `guest input moves their blob on the host (x ${startX.toFixed(1)} -> ${h.party.players[1].x.toFixed(1)})`);
  check(Math.abs(g.party.players[1].x - h.party.players[1].x) < 1, 'guest sees the same position as the host');
  await guest.keyboard.down('KeyD'); // dash back the way it came, never off the edge
  await guest.keyboard.press('Space');
  await guest.keyboard.up('KeyD');
  const dashed = await host.waitForFunction(() => window.__pushit.snapshot().party.players[1].dashCd > 0, null, { timeout: 2000 }).then(() => true, () => false);
  check(dashed, 'guest dash reaches the host');

  // the host's pause menu does not stop an online match
  await host.keyboard.press('KeyP');
  await waitState(host, 'paused', 3000).catch(() => {});
  const t0 = await host.evaluate(() => window.__pushit.snapshot().party.players[0].x);
  check((await snap(host)).screen === 'pause' && !(await host.isVisible('#pause-restart')), 'online pause menu has no Restart');
  const xBefore = (await snap(host)).party.players[1].x;
  await guest.keyboard.down('KeyA');
  await host.waitForFunction((x) => Math.abs(window.__pushit.snapshot().party.players[1].x - x) > 0.3, xBefore, { timeout: 3000 }).catch(() => {});
  await guest.keyboard.up('KeyA');
  const h2 = await snap(host);
  check(h2.state === 'paused' && Math.abs(h2.party.players[1].x - xBefore) > 0.3, 'the match keeps running behind the pause menu');
  check(typeof t0 === 'number', 'host blob still readable');
  await host.keyboard.press('KeyP');
  await waitState(host, 'playing', 3000);

  // the host wins three rounds
  for (let i = 0; i < 100 && (await snap(host)).state !== 'match'; i++) {
    const st = (await snap(host)).state;
    if (st === 'playing') await host.evaluate(() => window.__pushit.partyWin(0));
    await host.waitForTimeout(400);
  }
  check((await snap(host)).state === 'match', 'online match finishes on the host');
  await waitState(guest, 'match', 8000).catch(() => {});
  g = await snap(guest);
  check(g.state === 'match' && g.party.wins.join() === '3,0', `guest sees the final score (${g.party.wins})`);
  check((await guest.textContent('#match-title')) === 'Hosty wins!' && (await guest.isDisabled('#match-rematch')), 'guest result names the winner and waits for the host');
  check((await host.textContent('#match-title')) === 'You win the match!', 'host sees their own win');
  await guest.screenshot({ path: path.join(outDir, 'online-match.png') });

  // play again, then the host leaves
  await host.waitForTimeout(1600);
  await host.click('#match-rematch');
  await waitState(guest, 'countdown', 5000).catch(() => {});
  g = await snap(guest);
  check(g.state === 'countdown' && g.party.round === 1 && g.party.wins.join() === '0,0', 'Play Again starts a new match for everyone');
  await waitState(host, 'playing', 8000);
  await host.keyboard.press('KeyP');
  await host.click('#pause-quit');
  await waitState(guest, 'menu', 8000).catch(() => {});
  check((await snap(guest)).state === 'menu', 'guest returns to the menu when the host leaves');
  check(errs.length === 0 && gErrs.length === 0, `online: no errors (${errs.length + gErrs.length})`);
  [...errs, ...gErrs].forEach((e) => console.log(`      ${e}`));
  await ctx.close();
}

// Relay fallback over the internet (public MQTT brokers). Not in the default
// run because it depends on outside servers: E2E_ONLY=relay npm run test:e2e
async function scenarioRelay(browser) {
  console.log('\n[8] Online through the internet relay (?net=relay)');
  const ctx = await browser.newContext({ viewport: { width: 1024, height: 576 } });
  const host = await ctx.newPage();
  const guest = await ctx.newPage();
  const errs = [...[host, guest].map(watchErrors)];
  await host.goto(`${BASE}?test=1&net=relay`);
  await arrive(host);
  await host.click('[data-action=online]');
  await host.click('#online-host');
  await waitState(host, 'lobby', 20000);
  const code = (await snap(host)).online.code;
  check(!!code, `relay room ${code} open`);
  await guest.goto(`${BASE}?test=1&net=relay&room=${code}`);
  await waitState(guest, 'lobby', 30000).catch(() => {});
  const g = await snap(guest);
  check(g.state === 'lobby' && g.online.via === 'relay', `guest joined through the relay (${g.state}, ${g.online.via})`);
  await host.evaluate(() => window.__pushit.calmParty(true));
  await host.click('[data-action=lobby-set][data-key=bots][data-value="0"]');
  await host.click('#lobby-start');
  await waitState(guest, 'playing', 15000);
  const x0 = (await snap(host)).party.players[1].x;
  await guest.keyboard.down('KeyA');
  await host.waitForFunction((x) => Math.abs(window.__pushit.snapshot().party.players[1].x - x) > 0.5, x0, { timeout: 4000 }).catch(() => {});
  await guest.keyboard.up('KeyA');
  check(Math.abs((await snap(host)).party.players[1].x - x0) > 0.5, 'guest input reaches the host through the relay');
  await host.evaluate(() => window.__pushit.partyWin(0));
  const got = await guest.waitForFunction(() => window.__pushit.snapshot().party.wins[0] === 1, null, { timeout: 10000 }).then(() => true, () => false);
  check(got, 'round result reaches the guest through the relay');
  const all = errs.flat();
  check(all.length === 0, `relay: no errors (${all.length})`);
  all.forEach((e) => console.log(`      ${e}`));
  await ctx.close();
}

async function scenarioMute(browser) {
  console.log('\n[6] CrazyGames muteAudio setting (?muteAudio=true in local mode)');
  const ctx = await browser.newContext({ viewport: { width: 1024, height: 576 } });
  const page = await ctx.newPage();
  await page.goto(`${BASE}?test=1&muteAudio=true`);
  await arrive(page);
  const s = await snap(page);
  if (s.platform === 'local') check(s.muted === true, 'platform muteAudio mutes the game');
  else console.log('      (skipped: SDK not reachable from this machine)');
  await ctx.close();
}

const server = await preview({ root, preview: { port: PORT, strictPort: true }, logLevel: 'warn' });
const browser = await launch();
// E2E_ONLY=online (or desktop, party, nosdk, mobile, mute) runs one scenario
const only = process.env.E2E_ONLY;
const scenarios = { desktop: scenarioDesktop, party: scenarioParty, nosdk: scenarioNoSdk, mobile: scenarioMobile, mute: scenarioMute, online: scenarioOnline };
try {
  for (const [name, fn] of Object.entries(scenarios)) if (!only || only === name) await fn(browser);
  if (only === 'relay') await scenarioRelay(browser);
} catch (err) {
  failures++;
  console.error('\nUnexpected failure:', err);
} finally {
  await browser.close();
  await server.close();
}
console.log(`\n${passes} passed, ${failures} failed. Screenshots: ${path.relative(root, outDir)}/`);
process.exit(failures ? 1 : 0);
