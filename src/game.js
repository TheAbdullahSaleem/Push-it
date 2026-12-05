import { Sim, PHYS, introDrop, colorDistance } from './sim/sim.js';
import { getLevel, getPartyLevel, levelFeatures, THEMES, THEME_ORDER, DIFFICULTY, CAMPAIGN_LEVELS } from './sim/levels.js';
import { SKINS, getSkin, isUnlocked, newlyUnlocked } from './skins.js';
import { platform } from './platform.js';
import { CONFIG, PLAYER_COLORS } from './config.js';
import {
  dayKey, timeToReset, addCoins, buySkin, DAILY_REWARDS, dailyStatus, claimDaily,
  ensureMissions, trackMission, missionsClaimable, claimMission, claimMissionBonus, missionDef, MISSION_BONUS,
  chestProgress, openChests, recordRun,
} from './progress.js';
import { Online } from './online.js';
import { worldEnabled, submitWorld, fetchWorld } from './leaderboard.js';

const STEP = 1 / 120; // fixed physics step: identical behaviour at any refresh rate
const MAX_STEPS = 12;
const COMBO_WINDOW = 4;
const COMBO_NAMES = ['', 'KO!', 'DOUBLE KO!', 'TRIPLE KO!', 'MEGA KO!', 'ULTRA KO!'];
const PARTY_SUDDEN_DEATH = 45;
// colours for party players 2-4 (player 1 wears their equipped skin)
const PARTY_SKINS = ['ocean', 'bubblegum', 'sprout', 'coral', 'imp', 'royal'];
const FAIL_TIPS = [
  'Tip: get between a rival and the middle, then dash.',
  'Tip: stay near the middle - the edges are dangerous.',
  'Tip: dash has a cooldown. Wait for the meter before you strike.',
  'Tip: power-ups can turn a fight. Mega makes you hard to push.',
  'Tip: on ice, start turning early.',
  'Tip: Easy difficulty gives you an extra life. Find it in Settings.',
];
// states in which the menu background match keeps playing
const MENU_STATES = ['menu', 'map', 'party', 'skins', 'howto', 'settings', 'daily', 'missions', 'online', 'lobby', 'leaderboard'];
// states whose screen has a primary button for Enter / Space / gamepad A
const CONFIRM_STATES = ['menu', 'map', 'party', 'skins', 'howto', 'settings', 'daily', 'missions', 'lobby', 'leaderboard', 'paused', 'clear', 'fail', 'over', 'match'];
const KO_COINS = 2;
const PARTY_COINS = 30;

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
    this.run = null; // solo play: campaign level or endless run
    this.match = null; // party play
    this.acc = 0;
    this.countdown = 0;
    this.lastCount = 0;
    this.returnTo = 'menu';
    this.previewSkin = save.data.skin;
    this.resetArmed = false;
    this.fpsSamples = [];
    this.autoQualityChecked = false;
    this.pendingTimers = [];
    this.freshUnlock = 0;
    this.mapLevels = Array.from({ length: CAMPAIGN_LEVELS }, (_, i) => getLevel(i + 1));

    this.bindUi();
    this.online = new Online(this);
    const padChange = () => {
      if (this.state === 'party') this.renderPartySetup();
    };
    window.addEventListener('gamepadconnected', padChange);
    window.addEventListener('gamepaddisconnected', padChange);
  }

  // ======================= UI wiring =======================
  bindUi() {
    const ui = this.ui;
    ui.on('click', () => this.audio.play('click'));
    ui.on('hover', () => this.audio.play('hover'));
    ui.on('play', () => this.onPlay());
    ui.on('endless', () => this.startEndless());
    ui.on('party', () => this.openParty());
    ui.on('skins', () => this.openSkins());
    ui.on('howto', () => this.openScreen('howto'));
    ui.on('settings', () => this.openScreen('settings'));
    ui.on('back', () => this.back());
    ui.on('pause', () => this.pause());
    ui.on('resume', () => this.resume());
    ui.on('restart', () => this.restart());
    ui.on('quit', () => this.quit());
    ui.on('next', () => this.nextLevel());
    ui.on('again', () => this.playAgain());
    ui.on('retry', () => this.retryLevel());
    ui.on('map', () => this.openMap());
    ui.on('menu', () => this.toMenu());
    ui.on('reset', (btn) => this.onReset(btn));
    ui.on('map-continue', (btn) => this.playFromMap(Number(btn.dataset.level)));
    ui.on('pop-play', (btn) => this.playFromMap(Number(btn.dataset.level)));
    ui.on('pop-close', () => this.ui.hideLevelPop());
    ui.on('party-set', (btn) => this.setPartyOption(btn.dataset.partyKey, btn.dataset.partyValue));
    ui.on('party-arena', () => this.cyclePartyArena());
    ui.on('party-start', () => this.startParty());
    ui.on('rematch', () => (this.match && this.match.online ? this.online.startMatch() : this.startParty()));
    ui.on('match-setup', () => (this.match && this.match.online ? this.online.showLobby() : this.openParty()));
    ui.on('leaderboard', () => this.openLeaderboard());
    ui.on('lb-tab', (btn) => this.leaderboardTab(btn.dataset.tab));
    ui.on('daily', () => this.openDaily());
    ui.on('daily-claim', () => this.claimDailyReward());
    ui.on('missions', () => this.openMissions());
    ui.on('mission-claim', (btn) => this.claimMissionAt(Number(btn.dataset.index)));
    ui.on('mission-bonus', () => this.claimBonus());
    ui.on('skin-buy', (btn) => this.buySkinAction(btn.dataset.skin));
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
      this.startCampaignLevel(1);
      return;
    }
    if (this.ui.current === 'map' && this.ui.levelPopOpen) {
      this.ui.hideLevelPop();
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
  // Leave gameplay and show a menu-type screen with the bot match behind it.
  enterMenuWorld(keepOnline = false) {
    if (!keepOnline && this.online.active) this.online.leave();
    this.clearTimers();
    this.r.hideShowcase();
    this.run = null;
    this.match = null;
    this.sim = null;
    platform.gameplayStop();
    this.ui.showHud(false);
    this.ui.setHudMode('solo');
    this.ui.setTouch(false);
    this.ui.setDanger(false);
    this.ui.partyLabels(null);
    this.ui.clearBanner();
    this.ui.hideHint();
    this.ui.hideCoach();
    this.ui.clearPopups();
    this.audio.duck(false);
    if (!this.attractSim || this.r.sim !== this.attractSim) {
      this.audio.playSong(5);
      this.startAttract();
    }
  }

  toMenu() {
    this.enterMenuWorld();
    this.state = 'menu';
    this.returnTo = 'menu';
    this.ui.updateMenuStats(this.save.stats, this.totalStars());
    this.ui.show('menu');
    this.refreshMeta();
    // once per session, every player is greeted by their daily reward
    if (!this.dailyShown) {
      this.dailyShown = true;
      if (dailyStatus(this.save.data, dayKey()).canClaim) this.openDaily();
    }
  }

  // coins, notification dots and the PLAY button's level hint
  refreshMeta() {
    const data = this.save.data;
    if (ensureMissions(data, dayKey())) this.save.save();
    this.ui.setCoins(data.coins);
    this.ui.setBadges(dailyStatus(data, dayKey()).canClaim, missionsClaimable(data));
    this.ui.setPlaySub(`Level ${this.nextMapLevel()}`);
    const { rows, bonus } = this.missionView();
    this.ui.renderMenuMissions(rows, bonus, timeToReset());
  }

  missionView() {
    const ms = this.save.data.missions;
    const rows = ms.list.map((m) => {
      const def = missionDef(m.id);
      return { text: def.text, target: def.target, reward: def.reward, progress: m.progress, claimed: m.claimed, done: m.progress >= def.target };
    });
    const all = ms.list.length > 0 && ms.list.every((m) => m.claimed);
    return { rows, bonus: { claimed: ms.bonusClaimed, ready: all && !ms.bonusClaimed, coins: MISSION_BONUS } };
  }

  // ======================= leaderboard =======================
  openLeaderboard() {
    const data = this.save.data;
    const stats = this.save.stats;
    this.state = 'leaderboard';
    this.returnTo = 'menu';
    const records = [
      ['Best score (all modes)', stats.bestScore.toLocaleString('en-US')],
      ['Best Endless level', stats.bestLevel || '-'],
      ['Stars', `${this.totalStars()} / ${CAMPAIGN_LEVELS * 3}`],
      ['Total KOs', stats.totalKOs.toLocaleString('en-US')],
      ['Online wins', `${data.online.wins} / ${data.online.matches}`],
    ];
    const note = worldEnabled()
      ? 'Your best Endless run goes on the World board. Play Endless to climb it!'
      : 'Your top 10 Endless runs on this device. Play Endless to get on the board!';
    this.ui.renderLeaderboard(records, data.leaderboard, note);
    this.ui.show('leaderboard');
    this.leaderboardTab(worldEnabled() ? 'world' : 'mine');
  }

  async leaderboardTab(tab) {
    this.ui.setLeaderboardTab(tab);
    if (tab !== 'world') return;
    if (!worldEnabled()) {
      this.ui.renderWorld({ state: 'off' });
      return;
    }
    this.ui.renderWorld({ state: 'loading' });
    try {
      const rows = await fetchWorld();
      if (this.state === 'leaderboard') this.ui.renderWorld({ state: 'ok', rows, mine: new Set(this.save.data.worldIds) });
    } catch (err) {
      console.warn('[leaderboard]', err && err.message);
      if (this.state === 'leaderboard') this.ui.renderWorld({ state: 'error' });
    }
  }

  // send a new personal best to the world leaderboard (never blocks the game)
  async sendWorldScore(run) {
    const data = this.save.data;
    if (this.testNoWorld || !worldEnabled() || !(run.score > data.worldBest)) return;
    try {
      const name = (await platform.getUsername()) || data.name || 'Player';
      const key = await submitWorld({ name, score: run.score, level: run.level, kos: run.kos });
      if (!key) return;
      data.worldBest = run.score;
      data.worldIds = [...data.worldIds, key].slice(-10);
      this.save.save();
    } catch (err) {
      console.warn('[leaderboard] could not send the score', err && err.message);
    }
  }

  // ======================= daily reward / missions / coins =======================
  openDaily() {
    this.state = 'daily';
    this.returnTo = 'menu';
    this.renderDaily();
    this.ui.show('daily');
  }

  renderDaily(note = '', justWonSkin = false) {
    const data = this.save.data;
    this.ui.renderDaily(DAILY_REWARDS, dailyStatus(data, dayKey()), {
      goldenOwned: data.owned.includes('golden') && !justWonSkin,
      note,
      reset: timeToReset(),
      playLabel: `Claim & Play Level ${this.nextMapLevel()}!`,
    });
  }

  claimDailyReward() {
    if (this.state !== 'daily') return;
    const r = claimDaily(this.save.data, dayKey());
    if (!r) return;
    this.save.save();
    this.audio.play('unlock');
    this.ui.setCoins(this.save.data.coins, true);
    const note = r.skin
      ? `Day ${r.day}: you won the Golden skin and ${r.coins} coins! Equip it in Skins.`
      : `Day ${r.day}: +${r.coins} coins! Come back tomorrow for more.`;
    this.renderDaily(note, !!r.skin);
    this.ui.dailyCelebrate();
    this.refreshMeta();
    // straight into the next level once the coins land
    const n = this.nextMapLevel();
    const wait = r.skin ? 3200 : 1900;
    this.ui.dailyGo(`Starting Level ${n}...`, wait);
    this.later(() => {
      if (this.state === 'daily') this.playFromMap(n);
    }, wait);
    if (r.skin && !this.happyUsed) {
      this.happyUsed = true;
      platform.happytime();
    }
  }

  openMissions() {
    ensureMissions(this.save.data, dayKey());
    this.state = 'missions';
    this.returnTo = 'menu';
    this.renderMissions();
    this.ui.show('missions');
  }

  renderMissions() {
    const { rows, bonus } = this.missionView();
    this.ui.renderMissions(rows, bonus, timeToReset());
  }

  claimMissionAt(i) {
    const coins = claimMission(this.save.data, i);
    if (coins) this.afterReward(coins);
  }

  claimBonus() {
    const coins = claimMissionBonus(this.save.data);
    if (coins) this.afterReward(coins);
  }

  afterReward(coins) {
    this.save.save();
    this.audio.play('unlock');
    this.ui.setCoins(this.save.data.coins, true);
    this.ui.toast(`+${coins} coins!`);
    this.renderMissions();
    this.refreshMeta();
  }

  // count progress for today's missions; completing one shows a toast
  track(stat, amount = 1) {
    const done = trackMission(this.save.data, stat, amount, dayKey());
    if (done.length) {
      this.save.save();
      this.ui.toast(`Mission complete: ${done[0].text}! Claim it in Missions.`);
      this.audio.play('life');
    }
  }

  // give coins during play (counted for the result screen)
  earn(n) {
    const got = addCoins(this.save.data, n);
    if (this.run) {
      this.run.coins += got;
      this.run.levelCoins += got;
    }
    return got;
  }

  // "next thing to save up for", shown on result screens
  nextGoalText() {
    const data = this.save.data;
    const locked = SKINS.filter((s) => s.price && !isUnlocked(s, this.save.stats, data.owned)).sort((a, b) => a.price - b.price);
    if (!locked.length) return '';
    const s = locked[0];
    if (data.coins >= s.price) return `You have enough coins for ${s.name}! Buy it in Skins.`;
    return `${data.coins.toLocaleString('en-US')} / ${s.price} coins to buy the ${s.name} skin`;
  }

  buySkinAction(id) {
    const data = this.save.data;
    const skin = getSkin(id);
    if (buySkin(data, id)) {
      data.skin = id;
      this.save.save();
      this.audio.play('unlock');
      this.ui.toast(`${skin.name} unlocked and equipped!`);
      this.ui.setCoins(data.coins, true);
      this.refreshSkins();
    } else if (skin.price && data.coins < skin.price) {
      this.ui.toast(`You need ${skin.price - data.coins} more coins. Win levels and finish missions!`);
    }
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
    const owned = this.save.data.owned;
    const preview = getSkin(this.previewSkin);
    this.ui.setCoins(this.save.data.coins);
    this.ui.buildSkins(stats, this.save.data.skin, preview.id, (skin) => {
      this.audio.play('click');
      this.previewSkin = skin.id;
      if (isUnlocked(skin, stats, owned)) {
        this.save.data.skin = skin.id;
        this.save.save();
      }
      this.refreshSkins();
    }, owned, this.save.data.coins);
    this.r.setShowcase(preview, !isUnlocked(preview, stats, owned));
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
    if (this.state === 'playing' || this.state === 'countdown') this.ui.setTouch(this.touchMode, !!this.match);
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
    this.ui.updateMenuStats(this.save.stats, this.totalStars());
    this.refreshMeta();
    this.ui.toast('Progress has been reset');
  }

  get difficulty() {
    return DIFFICULTY[this.save.settings.difficulty] || DIFFICULTY.normal;
  }

  // ======================= level map =======================
  get campaign() {
    return this.save.data.campaign;
  }

  totalStars() {
    return this.campaign.stars.reduce((a, b) => a + (b || 0), 0);
  }

  onPlay() {
    // a brand-new player goes straight into level 1 (a 4-second coach explains it)
    if (!this.save.data.seenHowTo) {
      this.startCampaignLevel(1);
      return;
    }
    this.openMap();
  }

  openMap() {
    this.commitRun(false);
    this.enterMenuWorld();
    this.state = 'map';
    this.returnTo = 'menu';
    const c = this.campaign;
    const fresh = this.freshUnlock;
    this.freshUnlock = 0;
    this.ui.buildMap(this.mapLevels, c, fresh, (n) => this.pickMapLevel(n), getSkin(this.save.data.skin).color);
    this.ui.setMapHeader(this.totalStars(), CAMPAIGN_LEVELS * 3, this.nextMapLevel());
    this.ui.setChest(chestProgress(this.totalStars(), this.save.data.chests));
    this.ui.setCoins(this.save.data.coins);
    this.ui.hideLevelPop();
    this.ui.show('map');
    this.ui.scrollMapTo(fresh || this.nextMapLevel());
  }

  // the level the big "Play" button on the map starts: the first one without stars
  nextMapLevel() {
    const c = this.campaign;
    for (let n = 1; n <= c.unlocked; n++) if (!c.stars[n - 1]) return n;
    return Math.min(c.unlocked, CAMPAIGN_LEVELS);
  }

  pickMapLevel(n) {
    this.audio.play('click');
    const level = this.mapLevels[n - 1];
    this.ui.showLevelPop({
      n,
      level,
      open: n <= this.campaign.unlocked,
      stars: this.campaign.stars[n - 1] || 0,
      features: levelFeatures(level),
    });
  }

  playFromMap(n) {
    if (!(n >= 1) || n > this.campaign.unlocked) return;
    this.ui.hideLevelPop();
    this.startCampaignLevel(n);
  }

  newRun(mode, startLevel) {
    return {
      mode,
      level: startLevel,
      startLevel,
      score: 0,
      lives: this.difficulty.lives,
      kos: 0,
      combo: 0,
      comboT: 0,
      statsBefore: { ...this.save.stats },
      coins: 0,
      levelCoins: 0,
    };
  }

  startCampaignLevel(n) {
    this.commitRun(false);
    this.match = null;
    this.run = this.newRun('campaign', n);
    this.startLevel(n);
  }

  startEndless() {
    if (!this.save.data.seenHowTo) {
      this.save.data.seenHowTo = true;
      this.save.save();
    }
    this.commitRun(false);
    this.match = null;
    this.run = this.newRun('endless', 1);
    this.startLevel(1);
  }

  restart() {
    if (this.match) {
      this.startParty();
    } else if (this.run && this.run.mode === 'campaign') {
      this.startCampaignLevel(this.run.level);
    } else {
      this.commitRun(false);
      this.startEndless();
    }
  }

  quit() {
    if (this.run && this.run.mode === 'campaign') this.openMap();
    else {
      this.commitRun(false);
      this.toMenu();
    }
  }

  retryLevel() {
    if (this.state !== 'fail' || !this.run) return;
    this.startCampaignLevel(this.run.level);
  }

  startLevel(n) {
    this.clearTimers();
    this.r.hideShowcase();
    const run = this.run;
    run.level = n;
    run.levelKOs = 0;
    run.levelCoins = 0;
    if (run.mode === 'endless') this.track('endlessLevel', n);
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
    this.ui.partyLabels(null);
    this.ui.show(null);
    this.ui.setHudMode('solo');
    this.ui.showHud(true);
    this.ui.setTouch(this.touchMode);
    this.ui.hudLevel(level);
    this.ui.hudScore(run.score);
    this.ui.hudLives(run.lives, CONFIG.maxLives);
    this.ui.hudRivals(this.sim.fighters);
    this.input.clearDash();

    this.state = 'countdown';
    this.countdown = 3;
    this.lastCount = 4;
    this.acc = 0;
    this.audio.duck(false);
    this.audio.playSong(THEMES[level.theme].music);
    const rivals = level.bots === 1 ? '1 rival' : `${level.bots} rivals`;
    this.ui.showBanner(`LEVEL ${n}`, { sub: `${level.themeName}  ·  Knock out ${rivals}`, intro: `#${THEMES[level.theme].accent.toString(16).padStart(6, '0')}` });
    platform.gameplayStart();

    this.ui.hideCoach();
    if (!this.save.data.seenHowTo) {
      // first ever level: a 4.5-second coach instead of a how-to page
      this.save.data.seenHowTo = true;
      this.save.save();
      this.later(() => this.ui.showCoach(this.coachSteps(), 1500), 400);
      return;
    }
    const hint = this.hintFor(level);
    if (hint) this.later(() => this.ui.showHint(hint, 5500), 700);
  }

  coachSteps() {
    const touch = this.touchMode;
    const k = (s, cls = '') => `<kbd class="kc ${cls}">${s}</kbd>`;
    return [
      {
        icon: touch ? '<span class="coach-stick"><i></i></span>' : `<span class="kc-grid"><span></span>${k('W')}<span></span>${k('A')}${k('S')}${k('D')}</span>`,
        title: 'MOVE',
        text: touch ? 'Drag on the left side of the screen' : 'WASD or the arrow keys',
      },
      {
        icon: touch ? '<span class="coach-dash">DASH</span>' : k('SPACE', 'wide'),
        title: 'DASH-SMASH',
        text: touch ? 'Tap DASH to slam into rivals' : 'Press Space to slam into rivals',
      },
      {
        icon: '<span class="coach-goal">&#10140;</span>',
        title: 'PUSH THEM OFF!',
        text: 'Knock every rival off the edge to win',
      },
    ];
  }

  // explain each mechanic the first time it appears
  hintFor(level) {
    const n = level.number;
    if (n === 1) {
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
    if (this.state !== 'clear' || !this.run) return;
    const n = this.run.level + 1;
    if (this.run.mode === 'campaign') {
      if (n > CAMPAIGN_LEVELS) {
        this.openMap();
        return;
      }
      this.startCampaignLevel(n);
    } else {
      this.startLevel(n);
    }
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
    this.startEndless();
  }

  pause(fromVisibility = false) {
    if (this.state !== 'playing' && this.state !== 'countdown') return;
    // an online match cannot stop for one player: the menu opens over the live game
    const online = !!(this.match && this.match.online);
    if (online && (fromVisibility || this.state !== 'playing')) return;
    this.ui.setPauseOnline(online);
    this.pausedFrom = this.state;
    this.state = 'paused';
    this.returnTo = 'pause';
    this.input.reset();
    if (online) this.ui.setPauseLabels('Restart Match', 'Leave Match');
    else if (this.match) this.ui.setPauseLabels('Restart Match', 'Quit Match');
    else if (this.run && this.run.mode === 'campaign') this.ui.setPauseLabels('Restart Level', 'Level Map');
    else this.ui.setPauseLabels('Restart Run', 'Main Menu');
    this.ui.show('pause');
    this.ui.hideCoach();
    this.ui.setTouch(false);
    this.audio.duck(true);
    // CrazyGames handles tab switches itself, so only report real pauses
    if (!fromVisibility) platform.gameplayStop();
  }

  resume() {
    if (this.state !== 'paused') return;
    this.state = this.pausedFrom || 'playing';
    this.ui.show(null);
    this.ui.setTouch(this.touchMode, this.twoTouch());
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
    const campaign = run.mode === 'campaign';
    let stars = 0;
    let last = false;
    if (campaign) {
      // 3 stars without losing a life, 2 after losing one, otherwise 1
      stars = Math.max(1, 3 - sim.livesLostThisLevel);
      const c = this.campaign;
      const prev = c.stars[run.level - 1] || 0;
      while (c.stars.length < run.level) c.stars.push(0);
      if (stars > prev) c.stars[run.level - 1] = stars;
      last = run.level >= CAMPAIGN_LEVELS;
      if (!last && c.unlocked <= run.level) {
        c.unlocked = run.level + 1;
        this.freshUnlock = c.unlocked;
        note = `Level ${c.unlocked} unlocked!`;
      } else if (prev > 0 && stars > prev) {
        note = `New best: ${stars} stars!`;
      } else if (stars < 3) {
        note = 'Lose no lives for 3 stars.';
      }
      if (last) note = 'You beat every level! Try Endless mode next.';
      // coins: a base reward, more per star, and a bonus for stars never won before
      this.earn(10 + 10 * stars + 20 * Math.max(0, stars - prev));
      this.track('stars', stars);
      const chest = openChests(this.save.data, this.totalStars());
      if (chest) {
        this.earn(chest);
        note = `${note ? `${note} ` : ''}Star chest opened: +${chest} coins!`;
        this.later(() => this.audio.play('unlock'), 1900);
      }
      this.commitRun(false);
    } else {
      this.earn(10 + 2 * run.level);
      if (run.level % CONFIG.extraLifeEvery === 0 && run.lives < CONFIG.maxLives) {
        run.lives++;
        note = '+1 extra life!';
        this.later(() => this.audio.play('life'), 900);
      }
    }
    this.track('levels');
    if (sim.livesLostThisLevel === 0) this.track('flawless');
    this.save.save();
    this.ui.setCoinGain('clear-coins', run.levelCoins);
    this.ui.setGoal('clear-goal', this.nextGoalText());
    this.ui.hudScore(run.score, true);
    this.ui.hudLives(run.lives, CONFIG.maxLives);
    this.later(() => {
      this.ui.showClear(rows, run.score, note, { stars, campaign, last });
      this.audio.duck(true);
      if (campaign) for (let i = 0; i < stars; i++) this.later(() => this.audio.play('ko'), 250 + i * 220);
    }, 1300);
  }

  onGameOver() {
    const run = this.run;
    platform.gameplayStop();
    this.audio.play('gameOver');
    this.audio.duck(true);
    this.ui.setTouch(false);
    this.ui.hideHint();
    if (run.mode === 'campaign') {
      this.state = 'fail';
      this.commitRun(false);
      const tip = FAIL_TIPS[Math.floor(Math.random() * FAIL_TIPS.length)];
      this.ui.setCoinGain('fail-coins', run.levelCoins);
      this.ui.setGoal('fail-goal', this.nextGoalText());
      this.later(() => this.ui.showFail(run.level, tip), 1200);
      return;
    }
    this.state = 'over';
    const { isBest, unlocks } = this.commitRun(true);
    const rank = recordRun(this.save.data, {
      score: run.score, level: run.level, kos: run.kos, name: this.save.data.name || 'You', date: dayKey(),
    });
    this.save.save();
    platform.submitScore(run.score);
    this.sendWorldScore(run);
    this.ui.setText('over-rank', rank ? `#${rank} on your leaderboard!` : '');
    if (isBest && run.score > 0) platform.happytime();
    this.ui.setCoinGain('over-coins', run.coins);
    this.ui.setGoal('over-goal', this.nextGoalText());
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

  // ======================= party (local multiplayer) =======================
  get partyCfg() {
    return this.save.data.party;
  }

  openParty() {
    this.commitRun(false);
    this.enterMenuWorld();
    this.state = 'party';
    this.returnTo = 'menu';
    this.renderPartySetup();
    this.ui.show('party');
  }

  // Which control schemes each player uses. Touch screens fit two players.
  partySchemes(players, touch) {
    if (touch) return [['touch1'], ['touch2']];
    const s = [['kb1'], ['kb2'], ['pad0'], ['pad1']].slice(0, players);
    // spare gamepads also drive the keyboard players
    if (players === 2) {
      s[0].push('pad0');
      s[1].push('pad1');
    } else if (players === 3) {
      s[1].push('pad1');
    }
    return s;
  }

  renderPartySetup() {
    const cfg = this.partyCfg;
    const touch = this.touchMode;
    if (touch) cfg.players = 2;
    const pads = navigator.getGamepads ? [...navigator.getGamepads()].filter((p) => p && p.connected).length : 0;
    const describe = (schemes) => {
      const main = schemes[0];
      const extra = schemes.slice(1).map((s) => `Gamepad ${s === 'pad0' ? 1 : 2}`);
      const texts = {
        kb1: 'WASD to move, Space or F to dash',
        kb2: 'Arrow keys to move, Enter or Right Shift to dash',
        pad0: 'Gamepad 1: left stick, A to dash',
        pad1: 'Gamepad 2: left stick, A to dash',
        touch1: 'Left side: drag to move, tap DASH',
        touch2: 'Right side: drag to move, tap DASH',
      };
      const padIndex = main === 'pad0' ? 0 : main === 'pad1' ? 1 : -1;
      const missing = padIndex >= 0 && pads <= padIndex;
      let text = texts[main];
      if (extra.length) text += ` (or ${extra.join(', ')})`;
      if (missing) text += ' - not connected';
      return { text, warn: missing };
    };
    const controls = this.partySchemes(cfg.players, touch).map(describe);
    let note = '';
    if (touch) note = 'Touch screens fit 2 players: hold the device between you. Use a keyboard or gamepads for 3-4.';
    else if (controls.some((c) => c.warn)) note = 'Connect a gamepad and press any button on it to wake it up.';
    const opts = {
      players: [[2, '2'], [3, '3', touch], [4, '4', touch]],
      bots: [0, 1, 2, 3, 4].map((n) => [n, String(n)]),
      botSkill: [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']],
      rounds: [[3, '3 wins'], [5, '5 wins'], [7, '7 wins']],
      arenaLabel: cfg.arena === 'random' ? 'Random' : THEMES[cfg.arena].name,
    };
    this.ui.renderParty(cfg, opts, controls, note);
  }

  setPartyOption(key, value) {
    const cfg = this.partyCfg;
    if (!(key in cfg)) return;
    cfg[key] = typeof cfg[key] === 'number' ? Number(value) : value;
    this.save.save();
    this.renderPartySetup();
  }

  cyclePartyArena() {
    const list = ['random', ...THEME_ORDER];
    const cfg = this.partyCfg;
    cfg.arena = list[(list.indexOf(cfg.arena) + 1) % list.length];
    this.save.save();
    this.renderPartySetup();
  }

  // two-player touch layout: local Party only
  twoTouch() {
    return !!(this.match && !this.match.online);
  }

  // a party player's display name: P1..P4 locally, chosen names online
  pname(i) {
    const m = this.match;
    return m && m.names ? m.names[i] : `P${i + 1}`;
  }

  // does this fighter belong to someone playing on this device?
  isMine(f) {
    if (!f || !f.human) return false;
    const m = this.match;
    return !(m && m.online) || f.playerIndex === m.online.me;
  }

  /** Sets up an online match (both host and joiners). */
  startOnlineMatch({ cfg, names, skins, me }) {
    const n = names.length;
    this.run = null;
    this.match = {
      cfg: { bots: cfg.bots | 0, botSkill: cfg.botSkill || 'normal', rounds: cfg.rounds || 3, arena: cfg.arena || 'random', players: n },
      round: 0,
      wins: Array(n).fill(0),
      kos: Array(n).fill(0),
      schemes: null,
      skins: skins.map((id) => getSkin(id)),
      names,
      online: { role: this.online.role, me },
    };
    this.save.stats.gamesPlayed += 1;
    this.save.data.online.matches += 1;
    this.save.save();
  }

  // Player 1 wears their equipped skin; the others get clearly different colours.
  partySkins(n) {
    const out = [getSkin(this.save.data.skin)];
    for (const id of PARTY_SKINS) {
      if (out.length >= n) break;
      const s = getSkin(id);
      if (out.some((o) => o.id === s.id || colorDistance(o.color, s.color) < 110)) continue;
      out.push(s);
    }
    return out;
  }

  startParty() {
    if (!['party', 'match', 'paused', 'playing', 'countdown'].includes(this.state)) return;
    const cfg = { ...this.partyCfg };
    if (this.touchMode) cfg.players = 2;
    cfg.players = Math.max(2, Math.min(4, cfg.players));
    cfg.bots = Math.max(0, Math.min(4, cfg.bots));
    this.run = null;
    this.match = {
      cfg,
      round: 0,
      wins: Array(cfg.players).fill(0),
      kos: Array(cfg.players).fill(0),
      schemes: this.partySchemes(cfg.players, this.touchMode),
      skins: this.partySkins(cfg.players),
    };
    this.save.stats.gamesPlayed += 1;
    this.save.save();
    this.startRound();
  }

  // spec: the round number and seed sent by an online host
  startRound(spec = null) {
    this.clearTimers();
    this.r.hideShowcase();
    const m = this.match;
    const on = m.online;
    m.round = spec ? spec.round : m.round + 1;
    const seed = spec ? spec.seed : (Math.random() * 1e9) | 0;
    const level = getPartyLevel({
      arena: m.cfg.arena,
      fighters: m.cfg.players + m.cfg.bots,
      bots: m.cfg.bots,
      botSkill: m.cfg.botSkill,
      seed,
    });
    if (this.testCalm) {
      // test hook: no hazards, so input checks are not disturbed
      level.sweeper = 0;
      level.bumpers = 0;
    }
    const humans = m.skins.map((skin, i) => ({ skin, name: this.pname(i) }));
    this.sim = new Sim({
      level,
      party: { humans },
      mirror: !!(on && on.role === 'client'),
      predict: on && on.role === 'client' ? on.me : null,
      difficulty: DIFFICULTY.normal,
      seed,
      suddenDeathAfter: PARTY_SUDDEN_DEATH,
    });
    if (on) {
      // each online player sees the arena from their own side: they start at the bottom
      const own = this.sim.fighters.find((f) => f.human && f.playerIndex === on.me);
      const A = this.sim.arena;
      if (own) this.sim.viewYaw = Math.atan2(own.x - A.centerX, own.z - A.centerZ);
    }
    this.landed = new Set();
    this.attractSim = null;
    this.r.setSim(this.sim);

    this.ui.resetHudCache();
    this.ui.clearPopups();
    this.ui.hideHint();
    this.ui.show(null);
    this.ui.setHudMode('party');
    this.ui.showHud(true);
    this.ui.setTouch(this.touchMode, this.twoTouch());
    this.ui.setText('hud-level', `ROUND ${m.round}`);
    this.ui.setText('hud-world', `First to ${m.cfg.rounds} wins`);
    this.updatePartyHud();
    this.ui.hudDash(1, true); // party has no dash meter: keep the touch buttons lit
    this.input.clearDash();

    this.state = 'countdown';
    this.countdown = 3;
    this.lastCount = 4;
    this.acc = 0;
    this.audio.duck(false);
    this.audio.playSong(THEMES[level.theme].music);
    this.ui.showBanner(`ROUND ${m.round}`, { sub: level.themeName });
    platform.gameplayStart();
    if (m.round === 1) this.later(() => this.ui.showHint('Last blob standing wins the round!', 4500), 700);
    if (on && on.role === 'host') this.online.roundStarted(seed);
  }

  updatePartyHud() {
    const m = this.match;
    this.ui.hudParty(m.wins.map((_, i) => this.pname(i)), m.wins, 0, false);
  }

  // remote: the result sent by an online host
  onRoundOver(remote = null) {
    const m = this.match;
    const sim = this.sim;
    const on = m.online;
    this.state = 'roundEnd';
    const w = remote ? remote.winner : sim.winner;
    if (remote) {
      m.wins = [...remote.wins];
      m.kos = [...remote.kos];
    } else if (typeof w === 'number') m.wins[w]++;
    if (typeof w === 'number' && sim.humans[w]) {
      const f = sim.humans[w];
      this.r.confetti(f.x, f.z);
      this.audio.play('levelClear');
      const who = on && w === on.me ? 'YOU WIN' : `${this.pname(w).toUpperCase()} WINS`;
      this.ui.showBanner(`${who} THE ROUND!`, { sub: `${m.wins[w]} / ${m.cfg.rounds}` });
    } else {
      this.audio.play('gameOver');
      this.ui.showBanner('DRAW!', { sub: 'Nobody scores' });
    }
    this.updatePartyHud();
    if (on && on.role === 'client') return; // the host decides what comes next
    if (on) this.online.roundOver(w);
    const best = Math.max(...m.wins);
    this.later(() => {
      if (best >= m.cfg.rounds) this.onMatchOver();
      else this.startRound();
    }, 2600);
  }

  onMatchOver(remote = null) {
    const m = this.match;
    const on = m.online;
    if (remote) {
      m.wins = [...remote.wins];
      m.kos = [...remote.kos];
    }
    if (on && on.role === 'host') this.online.matchOver();
    this.clearTimers();
    this.state = 'match';
    platform.gameplayStop();
    this.ui.setTouch(false);
    this.ui.partyLabels(null);
    this.ui.hideHint();
    this.audio.duck(true);
    this.audio.play('unlock');
    const winner = m.wins.indexOf(Math.max(...m.wins));
    const rows = m.wins
      .map((wins, i) => ({ label: this.pname(i), color: `#${PLAYER_COLORS[i].toString(16).padStart(6, '0')}`, wins, kos: m.kos[i], winner: i === winner }))
      .sort((a, b) => b.wins - a.wins || b.kos - a.kos);
    const coins = addCoins(this.save.data, PARTY_COINS);
    this.save.save();
    this.ui.setCoinGain('match-coins', coins, 'Party reward');
    this.ui.setCoins(this.save.data.coins);
    if (on) {
      if (winner === on.me) this.save.data.online.wins += 1;
      this.save.save();
      this.ui.setMatchButtons({ rematch: on.role === 'host' ? 'Play Again' : 'Waiting for host...', canRematch: on.role === 'host', setup: 'Back to Lobby', menu: 'Leave Room' });
      this.ui.showMatch(winner === on.me ? 'You win the match!' : `${this.pname(winner)} wins!`, rows);
    } else {
      this.ui.setMatchButtons({ rematch: 'Rematch', canRematch: true, setup: 'Party Setup', menu: 'Main Menu' });
      this.ui.showMatch(`Player ${winner + 1} wins!`, rows);
    }
  }

  // ======================= frame =======================
  update(dt) {
    this.input.poll();
    if (this.input.consumePause()) {
      if (this.state === 'playing' || this.state === 'countdown') this.pause();
      else if (this.state === 'paused' && this.ui.current === 'pause') this.resume();
    }
    if (this.input.consumeConfirm()) {
      if (CONFIRM_STATES.includes(this.state) || this.ui.current === 'howto') this.ui.pressPrimary();
    }

    if (this.state !== 'playing') this.ui.setDanger(false);

    if (this.state === 'paused' && this.match && this.match.online) {
      this.stepPlaying(dt); // online: the match goes on behind the menu
    } else if (MENU_STATES.includes(this.state)) {
      this.stepAttract(dt);
    } else if (this.state === 'countdown') {
      this.stepCountdown(dt);
    } else if (this.state === 'playing') {
      this.stepPlaying(dt);
    } else if (['clear', 'over', 'fail', 'roundEnd', 'match'].includes(this.state)) {
      // let the world keep moving behind the result screens (bots celebrate)
      this.stepSim(this.sim, dt, null, false);
    }
    this.online.tick(dt);
    if (document.hidden) return; // stepping in the background: nothing to draw
    if (this.r.sim) this.r.update(dt);
    this.updatePartyLabels();
    this.r.render(dt);
    this.trackPerformance(dt);
  }

  updatePartyLabels() {
    const sim = this.sim;
    if (!sim || !sim.party || !['countdown', 'playing', 'roundEnd', 'paused'].includes(this.state)) {
      this.ui.partyLabels(null);
      return;
    }
    this.ui.partyLabels(
      sim.humans.map((f) => {
        const p = this.r.worldToScreen(f.x, f.y + f.radius * 2 + 0.9, f.z);
        const landed = !sim.frozen || introDrop(sim.introTime, f.id).landed;
        // online: your own label says YOU while the round starts, so you find yourself at once
        const on = this.match && this.match.online;
        const you = !!on && f.playerIndex === on.me && (this.state === 'countdown' || sim.time < 2.5);
        return { text: you ? 'YOU' : this.pname(f.playerIndex), you, color: PLAYER_COLORS[f.playerIndex], x: p.x, y: p.y, visible: f.state === 'alive' && landed };
      }),
    );
  }

  stepAttract(dt) {
    const sim = this.attractSim;
    if (!sim) return;
    this.stepSim(sim, dt, null, false);
    if (sim.result) this.startAttract();
  }

  stepCountdown(dt) {
    this.input.clearDash();
    for (const f of this.sim.fighters) {
      if (!this.landed.has(f.id) && introDrop(this.sim.introTime, f.id).landed) {
        this.landed.add(f.id);
        this.audio.play('land', f.human ? 1 : 0.6);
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
    this.stepSim(this.sim, dt, null, true);
  }

  readInput() {
    if (this.match && this.match.online) return this.online.readInput();
    if (this.match) {
      return this.match.schemes.map((s) => ({ ...this.input.getMoveFor(s), dash: this.input.consumeDashFor(s) }));
    }
    const mv = this.input.getMove();
    return { x: mv.x, z: mv.z, dash: this.input.consumeDash() };
  }

  stepPlaying(dt) {
    const sim = this.sim;
    let input = this.readInput();
    const run = this.run;
    if (run) {
      run.comboT = Math.max(0, run.comboT - dt);
      if (run.comboT === 0) run.combo = 0;
    }

    // run fixed steps; dash requests go into the first one
    this.acc += Math.min(dt, 0.1);
    let steps = 0;
    while (this.acc >= STEP && steps < MAX_STEPS) {
      sim.step(STEP, input);
      if (steps === 0) input = Array.isArray(input) ? input.map((i) => ({ ...i, dash: false })) : { ...input, dash: false };
      this.acc -= STEP;
      steps++;
    }
    if (steps === MAX_STEPS) this.acc = 0;
    this.processEvents(sim, true);

    if (sim.party) {
      if (sim.result === 'roundOver') this.onRoundOver();
      return;
    }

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
    if (sim === this.sim && this.match && this.match.online) this.online.collect(events);
    const isHuman = (id) => !!(sim.fighters[id] && sim.fighters[id].human);
    const audible = live || ['clear', 'over', 'fail', 'roundEnd', 'match'].includes(this.state);
    const menuAudio = !live && !audible; // menu background: keep it quiet
    for (const e of events) {
      this.r.handleEvent(e, sim);
      if (menuAudio) continue;
      switch (e.type) {
        case 'hit': {
          const involved = isHuman(e.a) || isHuman(e.b);
          this.audio.play('bump', Math.min(1, e.power / 12) * (involved ? 1 : 0.6));
          if (involved) this.r.addShake(Math.min(0.5, e.power / 30));
          break;
        }
        case 'smash':
          this.audio.play('smash');
          if (isHuman(e.att) || isHuman(e.vic)) this.r.addShake(sim.party ? 0.35 : 0.6);
          break;
        case 'dash':
          if (isHuman(e.id)) {
            this.audio.play('dash');
            if (live && this.isMine(sim.fighters[e.id])) this.track('dashes');
          }
          break;
        case 'bump':
          this.audio.play('bumper');
          break;
        case 'sweep':
          this.audio.play('sweep');
          if (isHuman(e.id)) this.r.addShake(0.4);
          break;
        case 'powerup':
          if (e.kind === 'shock') {
            this.audio.play('shock');
            this.r.addShake(0.8);
          } else this.audio.play('powerup');
          if (live && this.isMine(sim.fighters[e.id])) this.track('powerups');
          if (isHuman(e.id) && live) {
            const names = { mega: 'MEGA!', turbo: 'TURBO!', shock: 'SHOCKWAVE!' };
            if (sim.party) {
              const scr = this.r.worldToScreen(e.x, 2.5, e.z);
              this.ui.popup(scr.x, scr.y, `${this.pname(sim.fighters[e.id].playerIndex)} ${names[e.kind]}`);
            } else this.ui.showBanner(names[e.kind], { small: true });
          }
          break;
        case 'powerEnd':
          if (isHuman(e.id)) this.audio.play('powerEnd');
          break;
        case 'fall':
          if (live && sim.party) this.onPartyFall(e, sim);
          else if (live) this.onFall(e, sim);
          else this.audio.play('fall');
          break;
        case 'out':
          this.audio.play('splash');
          break;
        case 'respawn':
          if (isHuman(e.id)) {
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
      this.earn(KO_COINS);
      this.track('kos');
      if (run.combo === 2) this.track('combo');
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
      this.track('ringouts');
    }
  }

  onPartyFall(e, sim) {
    const m = this.match;
    const f = sim.fighters[e.id];
    const scr = this.r.worldToScreen(e.x, 2, e.z);
    const by = e.by >= 0 ? sim.fighters[e.by] : null;
    if (by && by.human) {
      m.kos[by.playerIndex]++;
      if (this.isMine(by)) this.track('kos');
      this.audio.play('ko');
      this.ui.popup(scr.x, scr.y, `${this.pname(by.playerIndex)} KO!`);
    }
    if (f.human) {
      this.audio.play('playerFall');
      this.r.addShake(0.4);
      const mine = m.online && f.playerIndex === m.online.me;
      this.ui.showBanner(mine ? 'YOU ARE OUT!' : `${this.pname(f.playerIndex).toUpperCase()} IS OUT!`, { small: true });
    } else {
      this.audio.play('fall');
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
    const m = this.match;
    return {
      state: this.state,
      screen: this.ui.current,
      mode: m ? 'party' : this.run ? this.run.mode : null,
      level: this.run ? this.run.level : 0,
      score: this.run ? this.run.score : 0,
      lives: sim ? sim.lives : 0,
      kos: this.run ? this.run.kos : 0,
      player: sim && sim.player ? { x: sim.player.x, z: sim.player.z, state: sim.player.state, dashCd: sim.player.dashCd } : null,
      botsLeft: sim ? sim.botsRemaining() : 0,
      bots: sim ? sim.fighters.filter((f) => !f.human).map((f) => ({ x: f.x, z: f.z, state: f.state })) : [],
      arena: sim ? { cx: sim.arena.centerX, cz: sim.arena.centerZ, r: sim.arena.radius } : null,
      campaign: { unlocked: this.campaign.unlocked, stars: [...this.campaign.stars], total: this.totalStars() },
      coins: this.save.data.coins,
      owned: [...this.save.data.owned],
      daily: { ...this.save.data.daily },
      missions: this.save.data.missions.list.map((m) => ({ ...m })),
      chests: this.save.data.chests,
      runCoins: this.run ? this.run.coins : 0,
      party: m
        ? {
          round: m.round,
          wins: [...m.wins],
          kos: [...m.kos],
          target: m.cfg.rounds,
          players: sim ? sim.humans.map((f) => ({ x: f.x, z: f.z, state: f.state, dashCd: f.dashCd })) : [],
          winner: sim ? sim.winner : null,
        }
        : null,
      muted: this.audio.platformMuted,
      touchVisible: document.getElementById('touch').classList.contains('active'),
      skin: this.save.data.skin,
      settings: { ...this.save.settings },
      stats: { ...this.save.stats },
      quality: this.r.quality,
      online: this.online.snapshot(),
      leaderboard: this.save.data.leaderboard.map((r) => r.score),
      platform: platform.environment,
      inGameplay: platform.inGameplay,
    };
  }
}
