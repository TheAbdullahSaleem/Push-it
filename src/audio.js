// Fully synthesized audio (no files): SFX from oscillators/noise and a small
// step-sequencer for per-world music. The AudioContext is only created/resumed
// from a user gesture, which keeps browsers (and iOS Safari) happy.

const NOTE = (semi) => 440 * Math.pow(2, (semi - 9) / 12); // semi 0 = C4

// chord progressions (root semitone offsets) and scale flavour per world
const SONGS = [
  { tempo: 116, root: -12, prog: [0, 5, 7, 5], minor: false, lead: 'triangle' }, // meadow
  { tempo: 104, root: -10, prog: [0, -4, -2, 3], minor: true, lead: 'sine' }, // glacier
  { tempo: 128, root: -15, prog: [0, 0, -2, -4], minor: true, lead: 'sawtooth' }, // volcano
  { tempo: 124, root: -13, prog: [0, 3, 5, 7], minor: true, lead: 'square' }, // neon
  { tempo: 120, root: -8, prog: [0, 4, 5, 7], minor: false, lead: 'triangle' }, // candy
  { tempo: 96, root: -12, prog: [0, -3, 5, 7], minor: false, lead: 'sine' }, // menu
  { tempo: 110, root: -14, prog: [0, 3, -2, 5], minor: true, lead: 'triangle' }, // sunset
];

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.sfxOn = true;
    this.musicOn = true;
    this.platformMuted = false;
    this.ducked = false;
    this.song = null;
    this.songIndex = -1;
    this.step = 0;
    this.nextTime = 0;
    this.timer = null;
    this.lastPlay = {};
    this.hidden = false;
  }

  get ready() {
    return !!this.ctx;
  }

  // must be called from a user gesture handler
  unlock() {
    try {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        const ctx = this.ctx;
        this.master = ctx.createGain();
        this.comp = ctx.createDynamicsCompressor();
        this.comp.threshold.value = -14;
        this.comp.ratio.value = 4;
        this.master.connect(this.comp);
        this.comp.connect(ctx.destination);
        this.sfx = ctx.createGain();
        this.music = ctx.createGain();
        this.sfx.connect(this.master);
        this.music.connect(this.master);
        const len = ctx.sampleRate;
        this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
        const d = this.noiseBuf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        this.applyVolumes();
        if (this.pendingSong !== undefined) this.playSong(this.pendingSong);
      }
      if (this.ctx.state === 'suspended' && !this.hidden) this.ctx.resume();
    } catch (err) {
      console.warn('[audio] unavailable', err);
      this.ctx = null;
    }
  }

  setHidden(hidden) {
    this.hidden = hidden;
    if (!this.ctx) return;
    try {
      if (hidden) this.ctx.suspend();
      else this.ctx.resume();
    } catch (_) {
      /* ignore */
    }
  }

  applyVolumes() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const masterV = this.platformMuted ? 0 : 1;
    this.master.gain.setTargetAtTime(masterV, t, 0.02);
    this.sfx.gain.setTargetAtTime(this.sfxOn ? 0.7 : 0, t, 0.02);
    this.music.gain.setTargetAtTime(this.musicOn ? (this.ducked ? 0.08 : 0.22) : 0, t, 0.08);
  }

  setSfx(on) {
    this.sfxOn = on;
    this.applyVolumes();
  }

  setMusic(on) {
    this.musicOn = on;
    this.applyVolumes();
  }

  setPlatformMuted(m) {
    this.platformMuted = m;
    this.applyVolumes();
  }

  duck(d) {
    this.ducked = d;
    this.applyVolumes();
  }

  // ---------- primitives ----------
  tone(freq, dur, { type = 'sine', vol = 0.3, slide = null, delay = 0, attack = 0.005, dest = null } = {}) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const gn = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, slide), t + dur);
    gn.gain.setValueAtTime(0.0001, t);
    gn.gain.exponentialRampToValueAtTime(vol, t + attack);
    gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(gn);
    gn.connect(dest || this.sfx);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  noise(dur, { vol = 0.3, freq = 1200, q = 0.8, type = 'bandpass', delay = 0, slide = null, dest = null } = {}) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (slide) f.frequency.exponentialRampToValueAtTime(slide, t + dur);
    f.Q.value = q;
    const gn = ctx.createGain();
    gn.gain.setValueAtTime(vol, t);
    gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(gn);
    gn.connect(dest || this.sfx);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.05);
  }

  throttle(name, ms) {
    const now = performance.now();
    if (this.lastPlay[name] && now - this.lastPlay[name] < ms) return false;
    this.lastPlay[name] = now;
    return true;
  }

  // ---------- SFX ----------
  play(name, intensity = 1) {
    if (!this.ctx || !this.sfxOn || this.platformMuted) return;
    const k = Math.max(0.2, Math.min(1, intensity));
    switch (name) {
      case 'click':
        this.tone(880, 0.07, { type: 'square', vol: 0.08 });
        break;
      case 'hover':
        if (this.throttle('hover', 60)) this.tone(1200, 0.04, { type: 'sine', vol: 0.04 });
        break;
      case 'bump':
        if (!this.throttle('bump', 45)) return;
        this.tone(170 + 90 * k, 0.16, { type: 'sine', vol: 0.35 * k, slide: 70 });
        this.noise(0.08, { vol: 0.15 * k, freq: 900 });
        break;
      case 'smash':
        this.tone(140, 0.28, { type: 'square', vol: 0.18, slide: 45 });
        this.tone(90, 0.3, { type: 'sine', vol: 0.45, slide: 35 });
        this.noise(0.22, { vol: 0.32, freq: 2200, slide: 300 });
        break;
      case 'dash':
        if (!this.throttle('dash', 50)) return;
        this.noise(0.22, { vol: 0.16, freq: 600, slide: 3000, q: 1.5 });
        this.tone(300, 0.15, { type: 'triangle', vol: 0.08, slide: 600 });
        break;
      case 'bumper':
        if (!this.throttle('bumper', 60)) return;
        this.tone(520, 0.18, { type: 'square', vol: 0.12, slide: 1040 });
        this.tone(780, 0.12, { type: 'sine', vol: 0.12, delay: 0.03 });
        break;
      case 'sweep':
        if (!this.throttle('sweep', 120)) return;
        this.tone(220, 0.2, { type: 'sawtooth', vol: 0.1, slide: 110 });
        this.noise(0.14, { vol: 0.2, freq: 500 });
        break;
      case 'fall':
        this.tone(620, 0.75, { type: 'triangle', vol: 0.18, slide: 120 });
        break;
      case 'playerFall':
        this.tone(500, 0.9, { type: 'sawtooth', vol: 0.12, slide: 80 });
        this.tone(250, 0.9, { type: 'sine', vol: 0.2, slide: 50 });
        break;
      case 'splash':
        if (!this.throttle('splash', 80)) return;
        this.noise(0.5, { vol: 0.28, freq: 1400, slide: 200, q: 0.6 });
        this.tone(160, 0.3, { type: 'sine', vol: 0.2, slide: 60 });
        break;
      case 'ko':
        [0, 4, 7, 12].forEach((s, i) => this.tone(NOTE(s + 12), 0.14, { type: 'square', vol: 0.09, delay: i * 0.06 }));
        break;
      case 'combo':
        [0, 4, 7, 12, 16].forEach((s, i) => this.tone(NOTE(s + 7 + 12), 0.12, { type: 'square', vol: 0.08, delay: i * 0.045 }));
        break;
      case 'powerup':
        [0, 7, 12, 19].forEach((s, i) => this.tone(NOTE(s + 12), 0.16, { type: 'triangle', vol: 0.16, delay: i * 0.05 }));
        break;
      case 'shock':
        this.tone(80, 0.6, { type: 'sine', vol: 0.5, slide: 30 });
        this.noise(0.5, { vol: 0.35, freq: 3000, slide: 150, q: 0.5 });
        break;
      case 'powerEnd':
        this.tone(660, 0.18, { type: 'triangle', vol: 0.1, slide: 330 });
        break;
      case 'warn':
        if (!this.throttle('warn', 700)) return;
        this.tone(988, 0.08, { type: 'square', vol: 0.06 });
        this.tone(988, 0.08, { type: 'square', vol: 0.06, delay: 0.14 });
        break;
      case 'crumble':
        if (!this.throttle('crumble', 250)) return;
        this.noise(0.35, { vol: 0.18, freq: 300, type: 'lowpass', q: 0.5 });
        break;
      case 'count':
        this.tone(660, 0.14, { type: 'square', vol: 0.1 });
        break;
      case 'go':
        this.tone(990, 0.35, { type: 'square', vol: 0.12 });
        this.tone(1320, 0.35, { type: 'triangle', vol: 0.1, delay: 0.02 });
        break;
      case 'land':
        this.tone(150 * (0.8 + k * 0.4), 0.14, { type: 'sine', vol: 0.3 * k, slide: 70 });
        this.noise(0.08, { vol: 0.1 * k, freq: 700 });
        break;
      case 'respawn':
        [0, 5, 9, 12].forEach((s, i) => this.tone(NOTE(s), 0.12, { type: 'sine', vol: 0.14, delay: i * 0.05 }));
        break;
      case 'levelClear':
        [0, 4, 7, 12, 7, 12, 16, 19].forEach((s, i) => this.tone(NOTE(s + 12), 0.2, { type: i < 4 ? 'square' : 'triangle', vol: 0.09, delay: i * 0.09 }));
        break;
      case 'gameOver':
        [7, 6, 5, 4, 0].forEach((s, i) => this.tone(NOTE(s), 0.32, { type: 'triangle', vol: 0.16, delay: i * 0.18 }));
        break;
      case 'unlock':
        [0, 4, 7, 11, 12, 16].forEach((s, i) => this.tone(NOTE(s + 12), 0.25, { type: 'sine', vol: 0.12, delay: i * 0.07 }));
        break;
      case 'life':
        [12, 16, 19, 24].forEach((s, i) => this.tone(NOTE(s), 0.15, { type: 'triangle', vol: 0.12, delay: i * 0.06 }));
        break;
      default:
        break;
    }
  }

  // ---------- music ----------
  playSong(index) {
    if (!this.ctx) {
      this.pendingSong = index;
      return;
    }
    if (this.songIndex === index && this.timer) return;
    this.stopSong();
    this.songIndex = index;
    this.song = SONGS[index % SONGS.length];
    this.step = 0;
    this.nextTime = this.ctx.currentTime + 0.1;
    this.timer = setInterval(() => this.schedule(), 25);
  }

  stopSong() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.songIndex = -1;
  }

  schedule() {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const song = this.song;
    const stepDur = 60 / song.tempo / 4;
    // if the tab was throttled, skip ahead instead of bursting notes
    if (this.nextTime < ctx.currentTime - 0.2) this.nextTime = ctx.currentTime + 0.05;
    while (this.nextTime < ctx.currentTime + 0.12) {
      this.playStep(this.step, this.nextTime, song, stepDur);
      this.nextTime += stepDur;
      this.step = (this.step + 1) % 64;
    }
  }

  playStep(step, t, song, stepDur) {
    if (!this.musicOn || this.platformMuted) return;
    const bar = Math.floor(step / 16) % song.prog.length;
    const s = step % 16;
    const root = song.root + song.prog[bar];
    const third = song.minor ? 3 : 4;
    const chord = [0, third, 7, 12];
    const dest = this.music;
    const ctx = this.ctx;
    const at = (fn) => fn(t - ctx.currentTime);

    // bass on 8ths
    if (s % 2 === 0) {
      const note = root + (s % 8 === 6 ? 7 : 0) - 12;
      at((delay) => this.tone(NOTE(note), stepDur * 1.8, { type: 'triangle', vol: 0.32, delay, dest }));
    }
    // kick + hat
    if (s % 4 === 0) at((delay) => this.tone(120, 0.18, { type: 'sine', vol: 0.5, slide: 40, delay, dest }));
    if (s % 4 === 2) at((delay) => this.noise(0.05, { vol: 0.08, freq: 8000, type: 'highpass', delay, dest }));
    if (s === 4 || s === 12) at((delay) => this.noise(0.12, { vol: 0.12, freq: 1800, q: 0.7, delay, dest }));
    // arpeggio
    const arp = [0, 1, 2, 3, 2, 1, 2, 3];
    const n = root + 12 + chord[arp[s % 8]];
    at((delay) => this.tone(NOTE(n), stepDur * 0.9, { type: song.lead, vol: song.lead === 'sawtooth' || song.lead === 'square' ? 0.045 : 0.09, delay, dest }));
    // little melody hook every other bar
    if (Math.floor(step / 16) % 2 === 1 && (s === 0 || s === 3 || s === 6 || s === 10)) {
      const mel = root + 24 + chord[(s / 3) % 4 | 0];
      at((delay) => this.tone(NOTE(mel), stepDur * 2.5, { type: 'sine', vol: 0.07, delay, dest }));
    }
  }
}
