import './styles.css';
import './theme.css';
import './glass.css';
import './toy.css';
import { GameRenderer } from './render/renderer.js';
import { AudioEngine } from './audio.js';
import { Input } from './input.js';
import { UI } from './ui.js';
import { SaveData } from './storage.js';
import { Game } from './game.js';
import { platform } from './platform.js';
import { Sim } from './sim/sim.js';
import { getLevel } from './sim/levels.js';
import { getSkin } from './skins.js';

const params = new URLSearchParams(window.location.search);
const flags = {
  clean: params.has('clean'), // hide all UI (for capturing gameplay video)
  cover: params.get('cover'), // staged scene for cover art
};

function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch (_) {
    return false;
  }
}

async function boot() {
  const ui = new UI();
  ui.setLoading(0.15, 'Starting...');

  await platform.init();
  platform.loadingStart();
  ui.setLoading(0.4, 'Loading save...');

  const save = new SaveData();
  save.load();

  if (!webglAvailable()) {
    ui.fatal('Push It! 3D needs WebGL. Please enable hardware acceleration or try another browser.');
    platform.loadingStop();
    return;
  }

  ui.setLoading(0.6, 'Building worlds...');
  const device = platform.deviceType;
  const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  const autoQuality = device === 'mobile' || (!device && coarse && (navigator.hardwareConcurrency || 8) <= 4) ? 'low' : 'high';
  const startQuality = save.settings.quality === 'auto' ? autoQuality : save.settings.quality;

  const canvas = document.getElementById('game');
  let renderer;
  try {
    renderer = new GameRenderer(canvas, { quality: startQuality });
  } catch (err) {
    console.error(err);
    ui.fatal('Your browser could not start 3D graphics. Please refresh or try another browser.');
    platform.loadingStop();
    return;
  }

  const audio = new AudioEngine();
  audio.setPlatformMuted(platform.muteAudio);
  platform.onMuteChange((muted) => {
    audio.setPlatformMuted(muted);
    if (ui.current === 'settings') ui.renderSettings(save.settings, muted);
  });

  const input = new Input(document.getElementById('app'));
  input.bindTouch(
    document.getElementById('touch-zone'),
    document.getElementById('stick-base'),
    document.getElementById('stick-knob'),
    document.getElementById('dash-btn'),
    'touch1',
  );
  input.bindTouch(
    document.getElementById('touch-zone-2'),
    document.getElementById('stick-base-2'),
    document.getElementById('stick-knob-2'),
    document.getElementById('dash-btn-2'),
    'touch2',
  );

  const game = new Game({ renderer, audio, input, ui, save, flags });
  game.autoQuality = autoQuality;
  ui.thumbFor = (skin) => renderer.skinThumb(skin); // 3D portraits in the skins grid
  game.applySettings();

  // Audio may only start after a user gesture.
  const unlockAudio = () => audio.unlock();
  ['pointerdown', 'touchend', 'keydown', 'click'].forEach((ev) => window.addEventListener(ev, unlockAudio, { passive: true }));

  window.addEventListener('resize', () => renderer.resize());
  window.addEventListener('orientationchange', () => setTimeout(() => renderer.resize(), 200));
  document.addEventListener('visibilitychange', () => {
    audio.setHidden(document.hidden);
    if (document.hidden) game.pause(true);
  });
  // stop the browser context menu (long-press on touch screens)
  window.addEventListener('contextmenu', (e) => e.preventDefault());

  ui.setLoading(1, 'Ready!');
  platform.loadingStop();

  game.toMenu();

  // online invites: a ?room=CODE link (any website) or a CrazyGames invite
  const invite = platform.inviteRoom();
  if (invite && !flags.clean && !flags.cover) {
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('room');
      window.history.replaceState(null, '', url.toString());
    } catch (_) {
      /* ignore */
    }
    game.online.openAndJoin(invite);
  } else if (platform.instantMultiplayer) {
    game.online.openAndHost();
  }
  platform.onJoinRoom((room) => game.online.openAndJoin(room));

  if (flags.clean) document.body.classList.add('clean');
  if (flags.cover) stageCover(game, renderer);

  let last = performance.now();
  // Browsers stop drawing hidden tabs. An online match must keep running there
  // (the host's tab runs it for everyone), so a worker timer steps the game.
  let ticker = null;
  try {
    const src = 'let t=0;onmessage=(e)=>{clearInterval(t);if(e.data)t=setInterval(()=>postMessage(0),1000/60)}';
    ticker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
  } catch (_) {
    ticker = null;
  }
  const backgroundStep = () => {
    if (!document.hidden || !game.online.active) return;
    const now = performance.now();
    if (now - last < 10) return;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    try {
      game.update(dt);
    } catch (err) {
      console.error('[frame]', err);
    }
  };
  let fallbackTimer = 0;
  if (ticker) ticker.onmessage = backgroundStep;
  document.addEventListener('visibilitychange', () => {
    if (ticker) ticker.postMessage(document.hidden ? 1 : 0);
    else {
      clearInterval(fallbackTimer);
      if (document.hidden) fallbackTimer = setInterval(backgroundStep, 1000 / 60);
    }
  });
  const frame = (now) => {
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    try {
      if (flags.cover) {
        renderer.update(dt);
        renderer.render(dt);
      } else {
        game.update(dt);
      }
    } catch (err) {
      console.error('[frame]', err);
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  // read-only hook used by the automated browser tests
  window.__pushit = {
    snapshot: () => game.snapshot(),
  };
  if (params.has('test')) {
    // test-only helpers (never used by the game itself)
    // automated runs must not fill the real World leaderboard
    game.testNoWorld = true;
    window.__pushit.game = game; // screenshots and debugging
    // endless run starting at level n
    window.__pushit.jumpToLevel = (n) => {
      game.save.data.seenHowTo = true;
      game.commitRun(false);
      game.match = null;
      game.run = game.newRun('endless', n);
      game.startLevel(n);
    };
    // level map: open levels up to n (with 1 star each) and play level n
    window.__pushit.playLevel = (n) => {
      game.save.data.seenHowTo = true;
      const c = game.save.data.campaign;
      c.unlocked = Math.max(c.unlocked, n);
      while (c.stars.length < n - 1) c.stars.push(1);
      game.startCampaignLevel(n);
    };
    // party rounds without sweepers or bumpers
    window.__pushit.calmParty = (on = true) => {
      game.testCalm = on;
    };
    window.__pushit.giveCoins = (n) => {
      game.save.data.coins += n;
      game.save.save();
      game.ui.setCoins(game.save.data.coins);
    };
    // pretend the last daily reward was claimed on the given day ('YYYY-MM-DD')
    window.__pushit.setDaily = (last, streak) => {
      game.save.data.daily = { last, streak };
      game.save.save();
    };
    // party: knock every player except winnerIndex out of the arena
    window.__pushit.partyWin = (winnerIndex) => {
      if (!game.sim || !game.sim.party) return;
      for (const f of game.sim.humans) if (f.playerIndex !== winnerIndex) f.state = 'out';
    };
    window.__pushit.invulnerable = () => {
      if (game.sim && game.sim.player) game.sim.player.ghost = 1e9;
    };
    window.__pushit.forceResult = (result) => {
      if (!game.sim) return;
      if (result === 'cleared') {
        for (const f of game.sim.fighters) if (!f.isPlayer) f.state = 'out';
      } else if (result === 'failed') {
        game.sim.lives = 0;
        game.sim.player.state = 'out';
      }
    };
  }
}

// A posed, frozen scene used to render cover art (?cover=landscape|portrait|square).
function stageCover(game, renderer) {
  document.body.classList.add('clean', 'cover');
  document.getElementById('cover-title').hidden = false;
  game.state = 'cover';
  const level = { ...getLevel(2), bots: 5, size: 9 };
  const botSkins = [null,
    { color: 0x4fc3f7, acc: 'antenna' },
    { color: 0x9b59d0, acc: 'horns' },
    { color: 0x8bd450, acc: 'leaf' },
    { color: 0xff8fd0, acc: 'bow' },
    { color: 0xffb74d, acc: 'cap' }];
  const sim = new Sim({ level, playerSkin: getSkin('royal'), botSkins, seed: 3 });
  // [x, z, facing, y, squash] - facing 0 looks at the camera
  const poses = [
    [0.6, 1.6, -0.9, 0, 0.3], // hero, dashing left
    [-2.6, 0.7, 0.9, 0, 0.9], // victim taking the hit
    [4.2, -2.4, -0.5, 0, 0],
    [-3.6, -3.8, 0.4, 0, 0.2],
    [5.0, 2.8, -0.7, 0, 0],
    [-6.2, 4.6, 0.6, -2.2, 0.4], // tipping over the edge
  ];
  sim.fighters.forEach((f, i) => {
    const [x, z, face, y, sq] = poses[i];
    f.x = x;
    f.z = z;
    f.facing = face;
    f.y = y;
    f.squash = sq;
    if (y < 0) f.state = 'falling';
  });
  sim.fighters[0].dashT = 0.2;
  sim.fighters[0].vx = -9;
  sim.powerups.push({ id: 1, kind: 'shock', x: 3.2, z: 3.2, age: 2, alive: true }, { id: 2, kind: 'mega', x: -4.8, z: 1.6, age: 2, alive: true });
  renderer.introEnabled = false;
  renderer.setSim(sim);
  const portrait = flags.cover === 'portrait';
  renderer.focusOffsetZ = portrait ? -2.6 : -3.2;
  renderer.zoom = portrait ? 0.9 : 0.82;
  const burst = () => {
    renderer.handleEvent({ type: 'smash', att: 0, vic: 1, x: -1.4, z: 1.1, power: 12 }, sim);
    renderer.handleEvent({ type: 'hit', a: 0, b: 1, x: -1.4, z: 1.1, power: 14 }, sim);
  };
  setTimeout(burst, 600);
  setInterval(burst, 700);
  setTimeout(() => {
    window.__mediaReady = true;
  }, 800);
}

boot().catch((err) => {
  console.error(err);
  const el = document.getElementById('fatal');
  if (el) {
    el.textContent = 'Something went wrong while starting the game. Please refresh the page.';
    el.hidden = false;
  }
});
