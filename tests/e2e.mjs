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
  await waitState(page, 'menu', 30000);
  let s = await snap(page);
  check(s.platform === 'local' || s.platform === 'none', `platform detected (${s.platform})`);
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

  // first play shows the tutorial, Enter continues
  await page.click('[data-action=play]', { force: true });
  check((await snap(page)).screen === 'howto', 'first play shows How to Play');
  await page.waitForTimeout(700); // menus ignore confirm keys for 0.6s after appearing
  await page.keyboard.press('Enter');
  await waitState(page, 'countdown');
  s = await snap(page);
  check(s.level === 1 && s.lives === 3, 'run starts at level 1 with 3 lives');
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
  const dashes = await playFor(page, 14);
  s = await snap(page);
  console.log(`      after 14s of play: state=${s.state} level=${s.level} score=${s.score} kos=${s.kos} lives=${s.lives} dashes=${dashes}`);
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
    await page.waitForTimeout(700);
    await page.screenshot({ path: path.join(outDir, 'desktop-clear.png') });
    const lvl = (await snap(page)).level;
    await page.keyboard.press('Enter');
    await waitState(page, 'countdown');
    check((await snap(page)).level === lvl + 1, `Next Level advances to level ${lvl + 1}`);
    await waitState(page, 'playing', 8000);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: path.join(outDir, 'desktop-level2.png') });
    // game over flow
    await page.evaluate(() => window.__pushit.forceResult('failed'));
  }
  await waitState(page, 'over', 8000);
  await page.waitForSelector('#screen-over.active', { timeout: 5000 });
  s = await snap(page);
  check(s.stats.gamesPlayed === 1, 'game over records the run');
  check(s.stats.bestScore === s.score, `best score saved (${s.stats.bestScore})`);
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
  check((await snap(page)).stats.gamesPlayed === 2, 'quitting a run still counts it');

  // persistence across reload
  await page.reload();
  await waitState(page, 'menu', 30000);
  s = await snap(page);
  check(s.settings.music === false && s.skin === 'ocean', 'settings and skin persist after reload');
  check(s.stats.gamesPlayed === 2, 'stats persist after reload');
  await page.click('[data-action=play]', { force: true });
  check((await snap(page)).state === 'countdown', 'tutorial only shown on the first play');

  check(errors.length === 0, `no errors in console (${errors.length})`);
  errors.forEach((e) => console.log(`      ${e}`));
  await ctx.close();
}

async function scenarioNoSdk(browser) {
  console.log('\n[2] SDK blocked (standalone hosting / adblock)');
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await ctx.route(/sdk\.crazygames\.com/, (r) => r.abort());
  const page = await ctx.newPage();
  const errors = watchErrors(page);
  await page.goto(`${BASE}?test=1`);
  await waitState(page, 'menu', 30000);
  check((await snap(page)).platform === 'none', 'runs standalone without the SDK');
  await page.click('[data-action=play]', { force: true });
  await page.waitForTimeout(700);
  await page.keyboard.press('Enter');
  await waitState(page, 'playing', 10000);
  await playFor(page, 4);
  check(['playing', 'clear', 'over'].includes((await snap(page)).state), 'gameplay works without the SDK');
  check(errors.length === 0, `no errors (${errors.length})`);
  errors.forEach((e) => console.log(`      ${e}`));
  await ctx.close();
}

async function scenarioMobile(browser) {
  console.log('\n[3] Mobile landscape 800x450 (touch)');
  const ctx = await browser.newContext({ viewport: { width: 800, height: 450 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = watchErrors(page);
  await page.goto(`${BASE}?test=1`);
  await waitState(page, 'menu', 30000);
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(outDir, 'mobile-menu.png') });
  await page.tap('[data-action=play]', { force: true });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(outDir, 'mobile-howto.png') });
  await page.tap('#howto-continue', { force: true });
  await waitState(page, 'countdown');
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
  check(errors.length === 0, `no errors (${errors.length})`);
  errors.forEach((e) => console.log(`      ${e}`));
  await ctx.close();

  console.log('\n[4] Portrait 450x800 and 1080p fullscreen layouts');
  for (const [name, vp] of [['portrait', { width: 450, height: 800 }], ['fullhd', { width: 1920, height: 1080 }]]) {
    const c = await browser.newContext({ viewport: vp, hasTouch: name === 'portrait', isMobile: name === 'portrait' });
    const p = await c.newPage();
    const errs = watchErrors(p);
    await p.goto(`${BASE}?test=1`);
    await waitState(p, 'menu', 30000);
    await p.waitForTimeout(600);
    await p.screenshot({ path: path.join(outDir, `${name}-menu.png`) });
    await p.click('[data-action=skins]');
    await p.waitForTimeout(500);
    await p.screenshot({ path: path.join(outDir, `${name}-skins.png`) });
    await p.click('#screen-skins [data-action=back]');
    await p.click('[data-action=play]', { force: true });
    await p.click('#howto-continue', { force: true });
    await waitState(p, 'playing', 10000);
    await p.waitForTimeout(1200);
    await p.screenshot({ path: path.join(outDir, `${name}-gameplay.png`) });
    check(errs.length === 0, `${name}: no errors (${errs.length})`);
    errs.forEach((e) => console.log(`      ${e}`));
    await c.close();
  }
}

async function scenarioMute(browser) {
  console.log('\n[5] CrazyGames muteAudio setting (?muteAudio=true in local mode)');
  const ctx = await browser.newContext({ viewport: { width: 1024, height: 576 } });
  const page = await ctx.newPage();
  await page.goto(`${BASE}?test=1&muteAudio=true`);
  await waitState(page, 'menu', 30000);
  const s = await snap(page);
  if (s.platform === 'local') check(s.muted === true, 'platform muteAudio mutes the game');
  else console.log('      (skipped: SDK not reachable from this machine)');
  await ctx.close();
}

const server = await preview({ root, preview: { port: PORT, strictPort: true }, logLevel: 'warn' });
const browser = await launch();
try {
  await scenarioDesktop(browser);
  await scenarioNoSdk(browser);
  await scenarioMobile(browser);
  await scenarioMute(browser);
} catch (err) {
  failures++;
  console.error('\nUnexpected failure:', err);
} finally {
  await browser.close();
  await server.close();
}
console.log(`\n${passes} passed, ${failures} failed. Screenshots: ${path.relative(root, outDir)}/`);
process.exit(failures ? 1 : 0);
