import { SKINS, isUnlocked, unlockText, unlockProgress } from './skins.js';

const $ = (id) => document.getElementById(id);
const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;

const HEART_SVG =
  '<svg class="heart" viewBox="0 0 24 24"><path fill="#ff4d6d" stroke="#3b0a1a" stroke-width="1.5" d="M12 21s-7.5-4.6-9.6-9.1C.9 8.6 2.9 4.5 6.8 4.5c2.2 0 3.7 1.3 5.2 3.1 1.5-1.8 3-3.1 5.2-3.1 3.9 0 5.9 4.1 4.4 7.4C19.5 16.4 12 21 12 21z"/></svg>';

const LOCK_SVG =
  '<svg viewBox="0 0 24 24" width="40%" height="40%"><rect x="5" y="10" width="14" height="10" rx="2" fill="currentColor"/><path d="M8 10V7a4 4 0 0 1 8 0v3" stroke="currentColor" stroke-width="2.4" fill="none"/></svg>';

export class UI {
  constructor() {
    this.screens = {
      loading: $('screen-loading'),
      menu: $('screen-menu'),
      skins: $('screen-skins'),
      howto: $('screen-howto'),
      settings: $('screen-settings'),
      pause: $('screen-pause'),
      clear: $('screen-clear'),
      over: $('screen-over'),
    };
    this.current = 'loading';
    this.handlers = {};
    this.hud = $('hud');
    this.banner = $('banner');
    this.hint = $('hint');
    this.popups = $('popups');
    this.toastEl = $('toast');
    this.touchEl = $('touch');
    this.hudCache = {};

    document.addEventListener('click', (e) => {
      const el = e.target.closest('[data-action]');
      if (!el) return;
      this.emit('click');
      this.emit(el.dataset.action, el);
    });
    document.addEventListener('mouseover', (e) => {
      if (e.target.closest('.btn, .toggle, .cycle, .skin-card')) this.emit('hover');
    });
  }

  on(action, fn) {
    (this.handlers[action] = this.handlers[action] || []).push(fn);
  }

  emit(action, arg) {
    (this.handlers[action] || []).forEach((fn) => fn(arg));
  }

  show(name) {
    for (const [k, el] of Object.entries(this.screens)) el.classList.toggle('active', k === name);
    this.current = name;
    this.shownAt = performance.now();
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  }

  // Enter / Space / gamepad A activates the screen's primary button
  pressPrimary() {
    const scr = this.screens[this.current];
    if (!scr) return false;
    // ignore key mashing (e.g. dash spam) right as a screen appears
    if (performance.now() - (this.shownAt || 0) < 600) return false;
    const focused = document.activeElement;
    if (focused && scr.contains(focused) && focused.matches('button')) {
      focused.click();
      return true;
    }
    const btn = scr.querySelector('[data-primary]');
    if (btn) {
      btn.click();
      return true;
    }
    return false;
  }

  setLoading(p, text) {
    $('load-fill').style.width = `${Math.round(p * 100)}%`;
    if (text) $('load-text').textContent = text;
  }

  // ---------------- menu ----------------
  updateMenuStats(stats) {
    $('menu-best').textContent = stats.bestScore.toLocaleString('en-US');
    $('menu-level').textContent = stats.bestLevel > 0 ? String(stats.bestLevel) : '-';
    $('menu-kos').textContent = stats.totalKOs.toLocaleString('en-US');
  }

  // ---------------- skins ----------------
  buildSkins(stats, selectedId, previewId, onPick) {
    const grid = $('skin-grid');
    grid.innerHTML = '';
    for (const skin of SKINS) {
      const unlocked = isUnlocked(skin, stats);
      const card = document.createElement('button');
      card.className = 'skin-card';
      card.setAttribute('aria-label', `${skin.name}${unlocked ? '' : ' (locked)'}`);
      if (!unlocked) card.classList.add('locked');
      if (skin.id === selectedId) card.classList.add('selected');
      if (skin.id === previewId) card.classList.add('previewing');
      const sw = document.createElement('div');
      sw.className = 'skin-swatch';
      sw.style.background = hex(skin.color);
      card.appendChild(sw);
      if (!unlocked) {
        const lock = document.createElement('div');
        lock.className = 'skin-lock';
        lock.innerHTML = LOCK_SVG;
        card.appendChild(lock);
      }
      card.addEventListener('click', () => onPick(skin));
      grid.appendChild(card);
    }
    const prev = SKINS.find((s) => s.id === previewId) || SKINS[0];
    const unlocked = isUnlocked(prev, stats);
    $('skin-name').textContent = prev.name;
    $('skin-status').textContent = unlocked ? (prev.id === selectedId ? 'Equipped' : 'Unlocked') : unlockText(prev);
    $('skin-progress-wrap').style.visibility = unlocked ? 'hidden' : 'visible';
    $('skin-progress').style.width = `${Math.round(unlockProgress(prev, stats) * 100)}%`;
  }

  setCheckpoint(text) {
    const btn = $('checkpoint-btn');
    btn.hidden = !text;
    if (text) btn.textContent = text;
  }

  setDanger(on) {
    if (this.hudCache.danger === on) return;
    this.hudCache.danger = on;
    $('danger').classList.toggle('on', on);
  }

  // ---------------- settings ----------------
  renderSettings(settings, platformMuted) {
    const labels = {
      difficulty: { easy: 'Easy', normal: 'Normal', hard: 'Hard' },
      quality: { auto: 'Auto', high: 'High', low: 'Low' },
      touch: { auto: 'Auto', on: 'On', off: 'Off' },
    };
    document.querySelectorAll('[data-setting]').forEach((el) => {
      const key = el.dataset.setting;
      const v = settings[key];
      if (el.classList.contains('toggle')) {
        el.classList.toggle('on', !!v);
        el.textContent = v ? 'On' : 'Off';
        el.setAttribute('aria-pressed', String(!!v));
      } else {
        el.textContent = labels[key][v];
      }
    });
    $('mute-note').hidden = !platformMuted;
  }

  bindSettings(onToggle) {
    document.querySelectorAll('[data-setting]').forEach((el) => {
      el.addEventListener('click', () => {
        this.emit('click');
        onToggle(el.dataset.setting);
      });
    });
  }

  // ---------------- HUD ----------------
  showHud(on) {
    this.hud.classList.toggle('active', on);
  }

  setTouch(on) {
    this.touchEl.classList.toggle('active', on);
  }

  setText(id, text) {
    if (this.hudCache[id] === text) return;
    this.hudCache[id] = text;
    $(id).textContent = text;
  }

  hudLevel(level) {
    this.setText('hud-level', `LEVEL ${level.number}`);
    this.setText('hud-world', level.themeName);
  }

  hudScore(score, bump) {
    this.setText('hud-score', score.toLocaleString('en-US'));
    if (bump) {
      const el = $('hud-score');
      el.classList.remove('bump');
      void el.offsetWidth;
      el.classList.add('bump');
    }
  }

  hudLives(lives, max) {
    const key = `${lives}/${max}`;
    if (this.hudCache.lives === key) return;
    this.hudCache.lives = key;
    const total = Math.max(lives, 3);
    let html = '';
    for (let i = 0; i < total; i++) html += HEART_SVG.replace('class="heart"', `class="heart${i < lives ? '' : ' lost'}"`);
    $('hud-lives').innerHTML = html;
  }

  hudRivals(fighters) {
    const bots = fighters.filter((f) => !f.isPlayer);
    const key = bots.map((b) => (b.state === 'out' || b.state === 'falling' ? 0 : 1)).join('');
    if (this.hudCache.rivals !== key) {
      this.hudCache.rivals = key;
      const el = $('hud-rivals');
      if (el.children.length !== bots.length) {
        el.innerHTML = '';
        for (const b of bots) {
          const d = document.createElement('div');
          d.className = 'rival-dot';
          d.style.background = hex(b.skin.color);
          el.appendChild(d);
        }
      }
      bots.forEach((b, i) => el.children[i].classList.toggle('out', b.state === 'out' || b.state === 'falling'));
      const left = bots.filter((b) => b.state === 'alive').length;
      this.setText('hud-rivals-label', left === 1 ? '1 rival left' : `${left} rivals left`);
    }
  }

  hudDash(fraction, ready) {
    const pct = Math.round(fraction * 100);
    if (this.hudCache.dash !== pct) {
      this.hudCache.dash = pct;
      $('dash-fill').style.width = `${pct}%`;
      $('dash-meter').classList.toggle('ready', ready);
      $('dash-btn').classList.toggle('cooldown', !ready);
    }
  }

  hudPower(kind, fraction) {
    const chip = $('power-chip');
    if (!kind) {
      if (!chip.hidden) chip.hidden = true;
      return;
    }
    chip.hidden = false;
    const names = { mega: 'MEGA', turbo: 'TURBO' };
    const colors = { mega: '#ff6b6b', turbo: '#ffd23f' };
    this.setText('power-name', names[kind]);
    chip.style.color = colors[kind];
    $('power-fill').style.width = `${Math.round(fraction * 100)}%`;
  }

  resetHudCache() {
    this.hudCache = {};
  }

  // ---------------- transient text ----------------
  showBanner(text, { small = false, sub = '' } = {}) {
    const b = this.banner;
    b.classList.remove('show');
    b.classList.toggle('small', small);
    b.innerHTML = '';
    b.appendChild(document.createTextNode(text));
    if (sub) {
      const s = document.createElement('span');
      s.className = 'sub';
      s.textContent = sub;
      b.appendChild(s);
    }
    void b.offsetWidth;
    b.classList.add('show');
  }

  clearBanner() {
    this.banner.classList.remove('show');
  }

  showHint(text, ms = 4000) {
    this.hint.textContent = text;
    this.hint.classList.add('show');
    clearTimeout(this.hintTimer);
    this.hintTimer = setTimeout(() => this.hint.classList.remove('show'), ms);
  }

  hideHint() {
    clearTimeout(this.hintTimer);
    this.hint.classList.remove('show');
  }

  popup(x, y, text, cls = '') {
    const el = document.createElement('div');
    el.className = `popup ${cls}`;
    el.textContent = text;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    this.popups.appendChild(el);
    setTimeout(() => el.remove(), 1150);
  }

  clearPopups() {
    this.popups.innerHTML = '';
  }

  toast(text, ms = 2600) {
    this.toastEl.textContent = text;
    this.toastEl.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.toastEl.classList.remove('show'), ms);
  }

  // ---------------- result screens ----------------
  showClear(rows, score, note) {
    const tally = $('clear-tally');
    tally.innerHTML = '';
    rows.forEach(([label, value], i) => {
      const r = document.createElement('div');
      r.className = 'tally-row';
      r.style.animationDelay = `${0.12 * i}s`;
      const a = document.createElement('span');
      a.textContent = label;
      const b = document.createElement('b');
      b.textContent = `+${value.toLocaleString('en-US')}`;
      r.append(a, b);
      tally.appendChild(r);
    });
    $('clear-score').textContent = score.toLocaleString('en-US');
    $('clear-note').textContent = note || '';
    this.show('clear');
  }

  showOver({ score, best, isBest, level, kos, unlocks }) {
    $('over-score').textContent = score.toLocaleString('en-US');
    $('over-best').hidden = !isBest;
    $('over-level').textContent = String(level);
    $('over-kos').textContent = String(kos);
    $('over-record').textContent = best.toLocaleString('en-US');
    $('over-unlocks').textContent = unlocks.length ? `New skin unlocked: ${unlocks.map((s) => s.name).join(', ')}!` : '';
    this.show('over');
  }

  fatal(msg) {
    const el = $('fatal');
    el.textContent = msg;
    el.hidden = false;
  }
}
