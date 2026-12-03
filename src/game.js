import { Sim, PHYS, introDrop } from './sim/sim.js';
import { getLevel, THEMES, DIFFICULTY, CHECKPOINTS, checkpointName } from './sim/levels.js';
import { SKINS, getSkin, isUnlocked, newlyUnlocked } from './skins.js';
import { platform } from './platform.js';
import { CONFIG } from './config.js';

const STEP = 1 / 120; // fixed physics step: identical behaviour at any refresh rate
const MAX_STEPS = 12;
const COMBO_WINDOW = 4;
const COMBO_NAMES = ['', 'KO!', 'DOUBLE KO!', 'TRIPLE KO!', 'MEGA KO!', 'ULTRA KO!'];

export class Game {
  constructor({ renderer, audio, input, ui, save, flags = {} }) {
    this.r = renderer;
    this.audio = audio;
    this.input = input;
    this.ui = ui;
    this.save = save;
    this.flags = flags;
    this.state = 'boot';
    this.sim = null;
    this.attractSim = null;
    this.run = null;
    this.acc = 0;
    this.countdown = 0;
    this.lastCount = 0;
    this.returnTo = 'menu';
    this.previewSkin = save.data.skin;
    this.resetArmed = false;
    this.fpsSamples = [];
    this.autoQualityChecked = false;
    this.pendingTimers = [];

    this.bindUi();
  }

  // ======================= UI wiring =======================
  bindUi() {
    const ui = this.ui;
    ui.on('click', () => this.audio.play('click'));
    ui.on('hover', () => this.audio.play('hover'));
    ui.on('play', () => this.onPlay());
    ui.on('skins', () => this.openSkins());
    ui.on('howto', () => this.openScreen('howto'));
    ui.on('settings', () => this.openScreen('settings'));
    ui.on('back', () => this.back());
    ui.on('pause', () => this.pause());
    ui.on('resume', () => this.resume());
    ui.on('restart', () => this.restartRun());
    ui.on('quit', () => this.quitToMenu());
    ui.on('next', () => this.nextLevel());
    ui.on('again', () => this.playAgain());
    ui.on('menu', () => this.toMenu());
    ui.on('reset', (btn) => this.onReset(btn));
    ui.on('checkpoint', () => this.cycleCheckpoint());
    ui.bindSettings((key) => this.toggleSetting(key));
  }

  openScreen(name) {
    if (name === 'settings') {
      this.resetArmed = false;
      document.getElementById('reset-btn').textContent = 'Reset progress';
      this.ui.renderSettings(this.save.settings, platform.muteAudio);
    }
    this.returnTo = this.state === 'paused' ? 'pause' : 'menu';
    this.state = this.state === 'paused' ? 'paused' : name;
    this.ui.show(name);
    if (name === 'howto') {
      document.getElementById('howto-continue').textContent = this.howtoThenPlay ? "Let's go!" : 'Got it!';
    }
  }

  back() {
    this.r.hideShowcase();
    if (this.howtoThenPlay && this.ui.current === 'howto') {
      this.howtoThenPlay = false;
      this.save.data.seenHowTo = true;
      this.save.save();
      this.startRun();
      return;
    }
    if (this.returnTo === 'pause') {
      this.state = 'paused';
      this.ui.show('pause');
    } else {
      this.toMenu();
    }
  }

  // ======================= menu / attract =======================
  toMenu() {
    this.clearTimers();
    this.r.hideShowcase();
    this.state = 'menu';
    this.run = null;
    this.sim = null;
    platform.gameplayStop();
    this.ui.showHud(false);
    this.ui.setTouch(false);
    this.ui.clearBanner();
    this.ui.hideHint();
    this.ui.clearPopups();
    this.ui.updateMenuStats(this.save.stats);
    this.refreshCheckpoint();
    this.ui.show('menu');
    this.audio.duck(false);
    this.audio.playSong(5);
    this.startAttract();
  }

  startAttract() {
    const n = 1 + Math.floor(Math.random() * 10);
    const level = { ...getLevel(n), bots: 5 + Math.floor(Math.random() * 3) };
    this.attractSim = new Sim({ level, attract: true, seed: (Math.random() * 1e9) | 0 });
    this.attractSim.start();
    this.r.setSim(this.attractSim);
  }

  openSkins() {
    this.state = 'skins';
    this.returnTo = 'menu';
    this.previewSkin = this.save.data.skin;
    this.refreshSkins();
    this.ui.show('skins');
  }

  refreshSkins() {
    const stats = this.save.stats;
    const preview = getSkin(this.previewSkin);
    this.ui.buildSkins(stats, this.save.data.skin, preview.id, (skin) => {
      this.audio.play('click');
      this.previewSkin = skin.id;
      if (isUnlocked(skin, stats)) {
        this.save.data.skin = skin.id;
        this.save.save();
      }
      this.refreshSkins();
    });
    this.r.setShowcase(preview, !isUnlocked(preview, stats));
  }

  // ======================= settings =======================
  toggleSetting(key) {
    const s = this.save.settings;
    if (key === 'quality') s.quality = { auto: 'high', high: 'low', low: 'auto' }[s.quality];
    else if (key === 'difficulty') s.difficulty = { easy: 'normal', normal: 'hard', hard: 'easy' }[s.difficulty] || 'normal';
    else if (key === 'touch') s.touch = { auto: 'on', on: 'off', off: 'auto' }[s.touch];
    else s[key] = !s[key];
    this.save.save();
    this.applySettings();
    this.ui.renderSettings(s, platform.muteAudio);
  }

  applySettings() {
    const s = this.save.settings;
    this.audio.setSfx(s.sfx);
    this.audio.setMusic(s.music);
    this.r.shakeEnabled = s.shake;
    const q = s.quality === 'auto' ? this.autoQuality || 'high' : s.quality;
    if (q !== this.r.quality) this.r.setQuality(q);
    this.touchMode = this.resolveTouch();
    if (this.state === 'playing' || this.state === 'countdown' || this.state === 'paused') this.ui.setTouch(this.touchMode);
  }

  resolveTouch() {
    const s = this.save.settings.touch;
    if (s === 'on') return true;
    if (s === 'off') return false;
    const dt = platform.deviceType; // CrazyGames system info when available
    if (dt) return dt === 'mobile' || dt === 'tablet';
    return window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  }

  onReset(btn) {
    if (!this.resetArmed) {
      this.resetArmed = true;
      btn.textContent = 'Click again to confirm';
      return;
    }
    this.resetArmed = false;
    this.save.reset();
    btn.textContent = 'Progress reset';
    this.ui.updateMenuStats(this.save.stats);
    this.ui.toast('Progress has been reset');
  }

  // ======================= run flow =======================
  onPlay() {
    if (!this.save.data.seenHowTo) {
      this.howtoThenPlay = true;
      this.openScreen('howto');
      return;
    }
    this.startRun();
  }

  get difficulty() {
    return DIFFICULTY[this.save.settings.difficulty] || DIFFICULTY.normal;
  }

  // checkpoints (first level of each world) the player has reached
  unlockedCheckpoints() {
    const best = Math.max(1, this.save.stats.bestLevel);
    return CHECKPOINTS.filter((c) => c <= best);
  }

  startLevelChoice() {
    const list = this.unlockedCheckpoints();
    const want = this.save.data.startLevel || 1;
    return list.includes(want) ? want : 1;
  }

  cycleCheckpoint() {
    const list = this.unlockedCheckpoints();
    const cur = this.startLevelChoice();
    const next = list[(list.indexOf(cur) + 1) % list.length];
    this.save.data.startLevel = next;
    this.save.save();
    this.refreshCheckpoint();
  }

  refreshCheckpoint() {
    const list = this.unlockedCheckpoints();
    const n = this.startLevelChoice();
    this.ui.setCheckpoint(list.length > 1 ? `Start: Level ${n} · ${checkpointName(n)}  ▶` : null);
  }

  startRun() {
    const startAt = this.startLevelChoice();
    this.run = {
      level: startAt,
      score: 0,
      lives: this.difficulty.lives,
      kos: 0,
      combo: 0,
      comboT: 0,
      statsBefore: { ...this.save.stats },
      flawlessStreak: 0,
    };
    this.startLevel(startAt);
  }

  restartRun() {
    this.commitRun(false);
    this.startRun();
  }

  startLevel(n) {
    this.clearTimers();
    this.r.hideShowcase();
    const run = this.run;
    run.level = n;
    run.levelKOs = 0;
    run.combo = 0;
    run.comboT = 0;
    const level = getLevel(n);
    const skin = getSkin(this.save.data.skin);
    this.sim = new Sim({
      level,
      playerSkin: skin,
      lives: run.lives,
      difficulty: this.difficulty,
      seed: (Math.random() * 1e9) | 0,
    });
    this.landed = new Set();
    this.attractSim = null;
    this.r.setSim(this.sim);

    if (n > this.save.stats.bestLevel) {
      const before = { ...this.save.stats };
      this.save.stats.bestLevel = n;
      this.save.save();
      this.announceUnlocks(before);
    }

    this.ui.resetHudCache();
    this.ui.clearPopups();
    this.ui.show(null);
    this.ui.showHud(true);
    this.ui.setTouch(this.touchMode);
    this.ui.hudLevel(level);
    this.ui.hudScore(run.score);
    this.ui.hudLives(run.lives, CONFIG.maxLives);
    this.ui.hudRivals(this.sim.fighters);

    this.state = 'countdown';
    this.countdown = 3;
    this.lastCount = 4;
    this.acc = 0;
    this.audio.duck(false);
    this.audio.playSong(THEMES[level.theme].music);
    this.ui.showBanner(`LEVEL ${n}`, { sub: level.themeName });
    platform.gameplayStart();

    const hint = this.hintFor(level);
    if (hint) this.later(() => this.ui.showHint(hint, 5500), 700);
    if (n === 1) {
      this.later(() => {
        if (this.state === 'playing' && this.run && this.run.level === 1) this.ui.showHint('Dash into your rival to knock it off the edge!', 5000);
      }, 9500);
    }
  }

  // explain each mechanic the first time it appears
  hintFor(level) {
    const n = level.number;
    if (n === this.startLevelChoice() && n === 1) {
      return this.touchMode ? 'Drag on the left to move  -  tap DASH to smash' : 'Move: WASD / Arrows  -  Dash: Space';
    }
    const before = [];
    for (let k = 1; k < n && k <= 20; k++) before.push(getLevel(k));
    const first = (pred) => pred(level) && !before.some(pred);
    if (first((l) => l.theme === 'glacier')) return 'Ice is slippery - steer early!';
    if (first((l) => l.bumpers > 0)) return 'Bumpers bounce you hard - use them!';
    if (first((l) => l.shape === 'twin')) return 'Two islands! Watch your step on the bridge.';
    if (first((l) => l.sweeper)) return 'Watch out for the spinning sweeper!';
    if (first((l) => !!l.shrink)) return 'This arena shrinks - stay near the middle!';
    if (first((l) => l.theme === 'volcano')) return 'Hot lava below - do not fall in!';
    return null;
  }

  nextLevel() {
    if (this.state !== 'clear') return;
    this.startLevel(this.run.level + 1);
  }

  async playAgain() {
    if (this.state !== 'over') return;
    this.state = 'transition';
    await platform.requestMidgameAd({
      onStart: () => {
        this.audio.setPlatformMuted(true);
      },
    });
    this.audio.setPlatformMuted(platform.muteAudio);
    this.startRun();
  }

  quitToMenu() {
    this.commitRun(false);
    this.toMenu();
  }

  pause(fromVisibility = false) {
    if (this.state !== 'playing' && this.state !== 'countdown') return;
    this.pausedFrom = this.state;
    this.state = 'paused';
    this.returnTo = 'pause';
    this.input.reset();
    this.ui.show('pause');
    this.ui.setTouch(false);
    this.audio.duck(true);
    // CrazyGames handles tab switches itself, so only report real pauses
    if (!fromVisibility) platform.gameplayStop();
  }

  resume() {
    if (this.state !== 'paused') return;
    this.state = this.pausedFrom || 'playing';
    this.ui.show(null);
    this.ui.setTouch(this.touchMode);
    this.audio.duck(false);
    this.input.reset();
    this.acc = 0;
    platform.gameplayStart();
  }

  // ======================= results =======================
  onLevelCleared() {
    const run = this.run;
    const sim = this.sim;
    this.state = 'clear';
    platform.gameplayStop();
    this.audio.play('levelClear');
    this.r.confetti(sim.player.x, sim.player.z);
    this.ui.setTouch(false);
    this.ui.hideHint();

    const rows = [];
    const levelBonus = 150 + 50 * run.level;
    rows.push([`Level ${run.level} cleared`, levelBonus]);
    const timeBonus = Math.max(0, Math.round(300 - sim.time * 5));
    if (timeBonus > 0) rows.push([`Speed bonus (${Math.round(sim.time)}s)`, timeBonus]);
    let flawless = 0;
    if (sim.livesLostThisLevel === 0) {
      flawless = 250;
      rows.push(['Flawless', flawless]);
    }
    run.score += levelBonus + timeBonus + flawless;
    run.lives = sim.lives;
    let note = '';
    if (run.level % CONFIG.extraLifeEvery === 0 && run.lives < CONFIG.maxLives) {
      run.lives++;
      note = '+1 extra life!';
      this.later(() => this.audio.play('life'), 900);
    }
    this.save.save();
    this.ui.hudScore(run.score, true);
    this.ui.hudLives(run.lives, CONFIG.maxLives);
    this.later(() => {
      this.ui.showClear(rows, run.score, note);
      this.audio.duck(true);
    }, 1300);
  }

  onGameOver() {
    const run = this.run;
    this.state = 'over';
    platform.gameplayStop();
    this.audio.play('gameOver');
    this.audio.duck(true);
    this.ui.setTouch(false);
    this.ui.hideHint();
    const { isBest, unlocks } = this.commitRun(true);
    if (isBest && run.score > 0) platform.happytime();
    this.later(() => {
      this.ui.showOver({
        score: run.score,
        best: this.save.stats.bestScore,
        isBest: isBest && run.score > 0,
        level: run.level,
        kos: run.kos,
        unlocks,
      });
      if (unlocks.length) this.audio.play('unlock');
    }, 1200);
  }

  // save best score / runs; returns what changed
  commitRun(finished) {
    const run = this.run;
    if (!run || run.committed) return { isBest: false, unlocks: [] };
    run.committed = true;
    const stats = this.save.stats;
    const before = run.statsBefore;
    const isBest = run.score > stats.bestScore;
    if (isBest) stats.bestScore = run.score;
    stats.gamesPlayed += 1;
    this.save.save();
    const unlocks = newlyUnlocked(before, stats);
    if (!finished && unlocks.length) this.ui.toast(`New skin unlocked: ${unlocks[0].name}!`);
    return { isBest, unlocks };
  }

  announceUnlocks(before) {
    // toast during a run as soon as something unlocks (game-over screen lists them again)
    const fresh = newlyUnlocked(before, this.save.stats);
    if (!fresh.length) return;
    this.ui.toast(`New skin unlocked: ${fresh[0].name}!`);
    this.audio.play('unlock');
    if (!this.happyUsed) {
      this.happyUsed = true;
      platform.happytime();
    }
  }

  // ======================= frame =======================
  update(dt) {
    if (this.input.consumePause()) {
      if (this.state === 'playing' || this.state === 'countdown') this.pause();
      else if (this.state === 'paused' && this.ui.current === 'pause') this.resume();
    }
    if (this.input.consumeConfirm()) {
      if (['menu', 'skins', 'howto', 'settings', 'paused', 'clear', 'over'].includes(this.state) || this.ui.current === 'howto') {
        this.ui.pressPrimary();
      }
    }

    if (this.state !== 'playing') this.ui.setDanger(false);

    switch (this.state) {
      case 'menu':
      case 'skins':
      case 'howto':
      case 'settings':
        this.stepAttract(dt);
        break;
      case 'countdown':
        this.stepCountdown(dt);
        break;
      case 'playing':
        this.stepPlaying(dt);
        break;
      case 'clear':
      case 'over':
        // let the world keep moving behind the result screens (bots celebrate)
        this.stepSim(this.sim, dt, { x: 0, z: 0, dash: false }, false);
        break;
      default:
        break;
    }
    if (this.r.sim) this.r.update(dt);
    this.r.render(dt);
    this.trackPerformance(dt);
  }

  stepAttract(dt) {
    const sim = this.attractSim;
    if (!sim) return;
    this.stepSim(sim, dt, null, false);
    if (sim.result) this.startAttract();
  }

  stepCountdown(dt) {
    this.input.consumeDash();
    for (const f of this.sim.fighters) {
      if (!this.landed.has(f.id) && introDrop(this.sim.introTime, f.id).landed) {
        this.landed.add(f.id);
        this.audio.play('land', f.isPlayer ? 1 : 0.6);
      }
    }
    this.countdown -= dt;
    const c = Math.ceil(this.countdown);
    if (c !== this.lastCount && this.countdown < 2.4) {
      this.lastCount = c;
      if (c > 0) {
        this.ui.showBanner(String(c));
        this.audio.play('count');
      }
    }
    if (this.countdown <= 0) {
      this.ui.showBanner('PUSH!');
      this.audio.play('go');
      this.sim.start();
      this.state = 'playing';
      this.acc = 0;
    }
    this.stepSim(this.sim, dt, { x: 0, z: 0, dash: false }, true);
  }

  stepPlaying(dt) {
    const run = this.run;
    const sim = this.sim;
    const mv = this.input.getMove();
    let dashReq = this.input.consumeDash();
    run.comboT = Math.max(0, run.comboT - dt);
    if (run.comboT === 0) run.combo = 0;

    // run fixed steps; dash request goes into the first one
    this.acc += Math.min(dt, 0.1);
    let steps = 0;
    while (this.acc >= STEP && steps < MAX_STEPS) {
      sim.step(STEP, { x: mv.x, z: mv.z, dash: dashReq });
      dashReq = false;
      this.acc -= STEP;
      steps++;
    }
    if (steps === MAX_STEPS) this.acc = 0;
    this.processEvents(sim, true);

    const p = sim.player;
    const onEdge = p.state === 'alive' && p.ghost <= 0 && sim.arena.safetyAt(p.x, p.z) <= 1;
    this.ui.setDanger(onEdge);
    this.ui.hudLives(sim.lives, CONFIG.maxLives);
    this.ui.hudRivals(sim.fighters);
    const cd = p.turbo > 0 ? PHYS.dashCooldown * 0.45 : PHYS.dashCooldown;
    this.ui.hudDash(1 - Math.min(1, p.dashCd / cd), p.dashCd <= 0);
    if (p.mega > 0) this.ui.hudPower('mega', p.mega / PHYS.megaTime);
    else if (p.turbo > 0) this.ui.hudPower('turbo', p.turbo / PHYS.turboTime);
    else this.ui.hudPower(null);

    if (sim.result === 'cleared') this.onLevelCleared();
    else if (sim.result === 'failed') this.onGameOver();
  }

  stepSim(sim, dt, input, live) {
    if (!sim) return;
    this.acc += Math.min(dt, 0.1);
    let steps = 0;
    while (this.acc >= STEP && steps < MAX_STEPS) {
      sim.step(STEP, input || { x: 0, z: 0, dash: false });
      this.acc -= STEP;
      steps++;
    }
    if (steps === MAX_STEPS) this.acc = 0;
    this.processEvents(sim, live);
  }

  processEvents(sim, live) {
    const events = sim.drainEvents();
    if (!events.length) return;
    const pid = sim.player ? sim.player.id : -1;
    const audible = live || this.state === 'clear' || this.state === 'over';
    const menuAudio = !live && !audible; // menu background: keep it quiet
    for (const e of events) {
      this.r.handleEvent(e, sim);
      if (menuAudio) continue;
      switch (e.type) {
        case 'hit': {
          const involved = e.a === pid || e.b === pid;
          this.audio.play('bump', Math.min(1, e.power / 12) * (involved ? 1 : 0.6));
          if (involved) this.r.addShake(Math.min(0.5, e.power / 30));
          break;
        }
        case 'smash':
          this.audio.play('smash');
          if (e.att === pid || e.vic === pid) this.r.addShake(0.6);
          break;
        case 'dash':
          if (e.id === pid) this.audio.play('dash');
          break;
        case 'bump':
          this.audio.play('bumper');
          break;
        case 'sweep':
          this.audio.play('sweep');
          if (e.id === pid) this.r.addShake(0.4);
          break;
        case 'powerup':
          if (e.kind === 'shock') {
            this.audio.play('shock');
            this.r.addShake(0.8);
          } else this.audio.play('powerup');
          if (e.id === pid && live) {
            const names = { mega: 'MEGA!', turbo: 'TURBO!', shock: 'SHOCKWAVE!' };
            this.ui.showBanner(names[e.kind], { small: true });
          }
          break;
        case 'powerEnd':
          if (e.id === pid) this.audio.play('powerEnd');
          break;
        case 'fall':
          if (live) this.onFall(e, sim);
          else this.audio.play('fall');
          break;
        case 'out':
          this.audio.play('splash');
          break;
        case 'respawn':
          if (e.id === pid) {
            this.audio.play('respawn');
            this.ui.showBanner('BACK IN!', { small: true });
          }
          break;
        case 'tileWarn':
          this.audio.play('warn');
          break;
        case 'tileDrop':
          this.audio.play('crumble');
          break;
        case 'shrinkStart':
          if (live) {
            this.ui.showBanner(e.sudden ? 'SUDDEN DEATH!' : 'ARENA SHRINKING!', { small: true, sub: 'Stay away from the red tiles' });
          }
          break;
        default:
          break;
      }
    }
  }

  onFall(e, sim) {
    const run = this.run;
    const f = sim.fighters[e.id];
    const scr = this.r.worldToScreen(e.x, 2, e.z);
    if (f.isPlayer) {
      this.audio.play('playerFall');
      this.r.addShake(0.6);
      run.combo = 0;
      if (sim.lives > 0) this.ui.showBanner('OOPS!', { small: true, sub: `${sim.lives} ${sim.lives === 1 ? 'life' : 'lives'} left` });
      return;
    }
    this.audio.play('fall');
    if (e.by === sim.player.id) {
      run.combo = run.comboT > 0 ? run.combo + 1 : 1;
      run.comboT = COMBO_WINDOW;
      const pts = 100 * run.combo;
      run.score += pts;
      run.kos++;
      run.levelKOs++;
      this.save.stats.totalKOs++;
      this.ui.hudScore(run.score, true);
      const label = COMBO_NAMES[Math.min(run.combo, COMBO_NAMES.length - 1)];
      this.ui.popup(scr.x, scr.y, `${label} +${pts}`);
      this.audio.play(run.combo > 1 ? 'combo' : 'ko');
      if (run.combo >= 2) this.ui.showBanner(label, { small: true });
      this.r.addShake(0.3);
      // lifetime KO milestones unlock skins mid-run
      const kosNow = this.save.stats.totalKOs;
      if (SKINS.some((s) => s.unlock.type === 'kos' && s.unlock.value === kosNow)) {
        this.announceUnlocks({ ...this.save.stats, totalKOs: kosNow - 1 });
        this.save.save();
      }
    } else {
      run.score += 25;
      this.ui.hudScore(run.score, true);
      this.ui.popup(scr.x, scr.y, 'RING OUT +25', 'minor');
    }
  }

  // ======================= helpers =======================
  later(fn, ms) {
    const id = setTimeout(() => {
      this.pendingTimers = this.pendingTimers.filter((t) => t !== id);
      fn();
    }, ms);
    this.pendingTimers.push(id);
  }

  clearTimers() {
    this.pendingTimers.forEach(clearTimeout);
    this.pendingTimers = [];
  }

  // auto graphics: drop to "low" if the device can't hold ~40fps on "high"
  trackPerformance(dt) {
    if (this.save.settings.quality !== 'auto' || this.autoQualityChecked) return;
    if (this.state !== 'playing' && this.state !== 'menu') return;
    if (document.hidden) return;
    this.fpsSamples.push(dt);
    if (this.fpsSamples.length >= 240) {
      const sorted = [...this.fpsSamples].sort((a, b) => a - b);
      const median = sorted[Math.floor(sorted.length / 2)];
      this.autoQualityChecked = true;
      if (median > 1 / 40 && this.r.quality === 'high') {
        this.autoQuality = 'low';
        this.r.setQuality('low');
        console.info('[game] auto graphics: switched to low');
      }
    }
  }

  // read-only snapshot for automated tests
  snapshot() {
    const sim = this.sim;
    return {
      state: this.state,
      screen: this.ui.current,
      level: this.run ? this.run.level : 0,
      score: this.run ? this.run.score : 0,
      lives: sim ? sim.lives : 0,
      kos: this.run ? this.run.kos : 0,
      player: sim && sim.player ? { x: sim.player.x, z: sim.player.z, state: sim.player.state, dashCd: sim.player.dashCd } : null,
      botsLeft: sim ? sim.botsRemaining() : 0,
      bots: sim ? sim.fighters.filter((f) => !f.isPlayer).map((f) => ({ x: f.x, z: f.z, state: f.state })) : [],
      arena: sim ? { cx: sim.arena.centerX, cz: sim.arena.centerZ, r: sim.arena.radius } : null,
      muted: this.audio.platformMuted,
      touchVisible: document.getElementById('touch').classList.contains('active'),
      skin: this.save.data.skin,
      settings: { ...this.save.settings },
      stats: { ...this.save.stats },
      quality: this.r.quality,
      platform: platform.environment,
      inGameplay: platform.inGameplay,
    };
  }
}
