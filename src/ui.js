import { SKINS, isUnlocked, unlockText, unlockProgress } from './skins.js';
import { THEMES } from './sim/levels.js';
import { PLAYER_COLORS } from './config.js';

const $ = (id) => document.getElementById(id);
const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;

const HEART_SVG =
  '<svg class="heart" viewBox="0 0 24 24"><path fill="#ff4d6d" stroke="#3b0a1a" stroke-width="1.5" d="M12 21s-7.5-4.6-9.6-9.1C.9 8.6 2.9 4.5 6.8 4.5c2.2 0 3.7 1.3 5.2 3.1 1.5-1.8 3-3.1 5.2-3.1 3.9 0 5.9 4.1 4.4 7.4C19.5 16.4 12 21 12 21z"/></svg>';


export function starsHtml(n, cls = '') {
  let h = '';
  for (let i = 0; i < 3; i++) h += `<span class="star${i < n ? ' on' : ''} ${cls}" style="animation-delay:${0.25 + i * 0.22}s">&#9733;</span>`;
  return h;
}

const GOLD_BLOB_SVG =
  '<svg class="gold-blob" viewBox="0 0 100 100" aria-hidden="true"><defs><radialGradient id="gbg" cx=".38" cy=".3" r=".78"><stop offset="0" stop-color="#ffeaa8"/><stop offset=".38" stop-color="#ffbf2f"/><stop offset=".8" stop-color="#f08c0a"/><stop offset="1" stop-color="#c8640a"/></radialGradient><linearGradient id="gcr" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd65c"/><stop offset="1" stop-color="#f29a12"/></linearGradient></defs><ellipse cx="50" cy="69" rx="35" ry="26" fill="url(#gbg)" stroke="#170f33" stroke-width="4"/><ellipse cx="37" cy="56" rx="10" ry="4.5" fill="#fff" opacity=".6" transform="rotate(-22 37 56)"/><path d="M28 30l8 14 14-20 14 20 8-14-4 19H32z" fill="url(#gcr)" stroke="#170f33" stroke-width="4" stroke-linejoin="round"/><circle cx="50" cy="23" r="4.5" fill="#ff4d8d" stroke="#170f33" stroke-width="2.5"/><circle cx="28" cy="29" r="3.2" fill="#41d9ff" stroke="#170f33" stroke-width="2.2"/><circle cx="72" cy="29" r="3.2" fill="#41d9ff" stroke="#170f33" stroke-width="2.2"/><ellipse cx="41" cy="67" rx="4.2" ry="5.8" fill="#170f33"/><ellipse cx="59" cy="67" rx="4.2" ry="5.8" fill="#170f33"/><circle cx="42.5" cy="64.8" r="1.7" fill="#fff"/><circle cx="60.5" cy="64.8" r="1.7" fill="#fff"/><ellipse cx="31.5" cy="75" rx="4.5" ry="2.6" fill="#ff6f91" opacity=".55"/><ellipse cx="68.5" cy="75" rx="4.5" ry="2.6" fill="#ff6f91" opacity=".55"/><path d="M44 77q6 5.5 12 0" stroke="#170f33" stroke-width="3.5" fill="none" stroke-linecap="round"/><path d="M86 36l2 5.5 5.5 2-5.5 2-2 5.5-2-5.5-5.5-2 5.5-2z" fill="#fff" stroke="#170f33" stroke-width="1.6" stroke-linejoin="round"/><path d="M13 52l1.5 4 4 1.5-4 1.5-1.5 4-1.5-4-4-1.5 4-1.5z" fill="#fff" stroke="#170f33" stroke-width="1.4" stroke-linejoin="round"/></svg>';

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
      map: $('screen-map'),
      daily: $('screen-daily'),
      missions: $('screen-missions'),
      party: $('screen-party'),
      online: $('screen-online'),
      lobby: $('screen-lobby'),
      leaderboard: $('screen-leaderboard'),
      fail: $('screen-fail'),
      match: $('screen-match'),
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
    // (longer on the match result, where players may still be mashing their dash keys)
    const guard = this.current === 'match' ? 1500 : 600;
    if (performance.now() - (this.shownAt || 0) < guard) return false;
    // an open level popup on the map takes Enter for its Play button
    const pop = scr.querySelector('.level-pop:not([hidden]) [data-action=pop-play]');
    if (pop) {
      pop.click();
      return true;
    }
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
  updateMenuStats(stats, stars) {
    $('menu-best').textContent = stats.bestScore.toLocaleString('en-US');
    $('menu-stars').textContent = String(stars);
    $('menu-kos').textContent = stats.totalKOs.toLocaleString('en-US');
  }

  // ---------------- coins, daily reward, missions ----------------
  setCoins(n, bump = false) {
    document.querySelectorAll('[data-coins]').forEach((el) => {
      el.textContent = n.toLocaleString('en-US');
      if (bump) {
        const pill = el.closest('.coin-pill');
        pill.classList.remove('bump');
        void pill.offsetWidth;
        pill.classList.add('bump');
      }
    });
  }

  setBadges(daily, missions) {
    $('daily-dot').hidden = !daily;
    $('missions-dot').hidden = !missions;
  }

  setPlaySub(text) {
    $('play-sub').textContent = text;
  }

  // coins earned shown on a result screen (id of a .coin-gain element)
  setCoinGain(id, n, label = 'Coins earned') {
    const el = $(id);
    el.hidden = !(n > 0);
    el.innerHTML = n > 0 ? `${label} <i class="coin"></i> <b>+${n.toLocaleString('en-US')}</b>` : '';
  }

  setGoal(id, text) {
    $(id).textContent = text || '';
  }

  setChest({ have, next }) {
    const from = next - 15;
    $('chest-fill').style.width = `${Math.round(Math.max(0, Math.min(1, (have - from) / 15)) * 100)}%`;
    $('chest-text').innerHTML = `Star chest: ${have} / ${next} &#9733;`;
  }

  renderDaily(rewards, status, { goldenOwned, note, reset, playLabel = 'Claim & Play!' }) {
    const grid = $('daily-grid');
    grid.innerHTML = '';
    rewards.forEach((r, i) => {
      const tile = document.createElement('div');
      tile.className = 'daily-tile';
      tile.style.animationDelay = `${i * 0.05}s`;
      const claimedToday = !status.canClaim && i === status.index;
      if (i < status.index || claimedToday) tile.classList.add('claimed');
      else if (i === status.index && status.canClaim) tile.classList.add('today');
      if (claimedToday) tile.classList.add('just');
      const skinPrize = r.skin && !goldenOwned;
      let body;
      if (r.skin) {
        tile.classList.add('day7');
        body = skinPrize
          ? `${GOLD_BLOB_SVG}<b class="daily-amt">Golden Skin</b><small>+${r.coins} coins</small>`
          : `<div class="coin-pile p3"><i></i><i></i><i></i><i></i></div><b class="daily-amt">+${r.altCoins}</b>`;
      } else {
        const pile = i < 2 ? 1 : i < 4 ? 2 : 3;
        body = `<div class="coin-pile p${pile}">${'<i></i>'.repeat(pile)}</div><b class="daily-amt">+${r.coins}</b>`;
      }
      tile.innerHTML = `<span class="daily-day">${r.skin ? 'Day 7 &middot; Jackpot' : `Day ${i + 1}`}</span>${body}<span class="daily-check" aria-label="claimed">&#10003;</span><span class="today-tag">Today</span>`;
      grid.appendChild(tile);
    });
    const claim = $('daily-claim');
    claim.hidden = !status.canClaim;
    claim.textContent = playLabel;
    claim.toggleAttribute('data-primary', status.canClaim);
    const back = $('daily-back');
    back.toggleAttribute('data-primary', !status.canClaim);
    back.classList.toggle('btn-primary', !status.canClaim);
    back.textContent = status.canClaim ? 'Later' : 'Back';
    $('daily-go').hidden = true;
    const streak = status.canClaim ? status.streak : status.streak;
    $('daily-streak-n').textContent = String(streak);
    $('daily-streak').title = `${streak}-day streak`;
    $('daily-note').textContent = note || (status.canClaim ? '' : `Next reward in ${reset}`);
    $('daily-sub').textContent = streak > 0
      ? `${streak}-day streak! Come back tomorrow to keep it going.`
      : 'Come back every day. Day 7 gives the exclusive Golden skin!';
  }

  // coins fly from today's tile into the coin counter
  dailyCelebrate() {
    const tile = document.querySelector('.daily-tile.just') || document.querySelector('.daily-tile.today');
    const pill = $('daily-coins');
    if (!tile || !pill) return;
    tile.classList.add('burst');
    const a = tile.getBoundingClientRect();
    const b = pill.getBoundingClientRect();
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const n = reduce ? 0 : 10;
    for (let i = 0; i < n; i++) {
      const c = document.createElement('i');
      c.className = 'coin fly-coin';
      const x0 = a.left + a.width / 2;
      const y0 = a.top + a.height / 2;
      c.style.left = `${x0}px`;
      c.style.top = `${y0}px`;
      document.body.appendChild(c);
      const dx = b.left + 14 - x0;
      const dy = b.top + b.height / 2 - y0;
      const sx = (Math.random() - 0.5) * 140;
      const sy = -40 - Math.random() * 70;
      c.animate([
        { transform: 'translate(-50%, -50%) scale(0.4)', opacity: 0 },
        { transform: `translate(calc(-50% + ${sx}px), calc(-50% + ${sy}px)) scale(1.3)`, opacity: 1, offset: 0.35 },
        { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(0.8)`, opacity: 1 },
      ], { duration: 750 + i * 45, easing: 'cubic-bezier(0.5, 0, 0.6, 1)', delay: i * 35 }).onfinish = () => c.remove();
    }
    setTimeout(() => {
      pill.classList.remove('bump');
      void pill.offsetWidth;
      pill.classList.add('bump');
    }, 800);
  }

  // "Starting Level N..." bar after claiming
  dailyGo(text, ms) {
    $('daily-claim').hidden = true;
    $('daily-back').textContent = 'Stay in menu';
    $('daily-back').classList.remove('btn-primary');
    $('daily-go-text').textContent = text;
    const fill = $('daily-go-fill');
    fill.style.transition = 'none';
    fill.style.width = '0%';
    $('daily-go').hidden = false;
    void fill.offsetWidth;
    fill.style.transition = `width ${ms}ms linear`;
    fill.style.width = '100%';
  }

  // ---------------- home page missions card ----------------
  renderMenuMissions(rows, bonus, reset) {
    const list = $('mm-list');
    list.innerHTML = '';
    rows.forEach((r, i) => {
      const row = document.createElement('div');
      row.className = `mm-row${r.claimed ? ' claimed' : r.done ? ' done' : ''}`;
      const text = document.createElement('div');
      text.className = 'mm-text';
      text.textContent = r.text;
      const bar = document.createElement('div');
      bar.className = 'progress mm-bar';
      bar.innerHTML = `<div class="progress-fill" style="width:${Math.round((r.progress / r.target) * 100)}%"></div>`;
      const right = document.createElement('div');
      right.className = 'mm-right';
      if (r.claimed) right.innerHTML = '<span class="mm-check">&#10003;</span>';
      else if (r.done) right.innerHTML = `<button class="btn btn-primary btn-small mm-claim" data-action="mission-claim" data-index="${i}"><i class="coin"></i>${r.reward}</button>`;
      else right.innerHTML = `<span class="mm-count">${r.progress}/${r.target}</span><span class="mm-reward"><i class="coin"></i>${r.reward}</span>`;
      row.append(text, right, bar);
      list.appendChild(row);
    });
    const b = $('mm-bonus');
    if (bonus.claimed) b.innerHTML = '<span>All done today! &#10003;</span>';
    else if (bonus.ready) b.innerHTML = `<button class="btn btn-primary btn-small" data-action="mission-bonus">Claim bonus <i class="coin"></i>${bonus.coins}</button>`;
    else b.innerHTML = `<span>Finish all 3: bonus <i class="coin"></i>${bonus.coins}</span>`;
    $('mm-reset').textContent = `New in ${reset}`;
  }

  // ---------------- quick tutorial ----------------
  // steps: [{icon (html), title, text}], shown one after another
  showCoach(steps, stepMs = 1500) {
    const el = $('coach');
    const dots = $('coach-dots');
    dots.innerHTML = steps.map(() => '<i></i>').join('');
    let i = 0;
    const show = () => {
      if (i >= steps.length) {
        this.hideCoach();
        return;
      }
      const s = steps[i];
      $('coach-icon').innerHTML = s.icon;
      $('coach-title').textContent = s.title;
      $('coach-text').textContent = s.text;
      [...dots.children].forEach((d, k) => d.classList.toggle('on', k <= i));
      const card = $('coach-card');
      card.classList.remove('in');
      void card.offsetWidth;
      card.classList.add('in');
      i++;
      this.coachTimer = setTimeout(show, stepMs);
    };
    clearTimeout(this.coachTimer);
    el.hidden = false;
    show();
  }

  hideCoach() {
    clearTimeout(this.coachTimer);
    $('coach').hidden = true;
  }

  renderMissions(rows, bonus, reset) {
    const list = $('mission-list');
    list.innerHTML = '';
    rows.forEach((r, i) => {
      const row = document.createElement('div');
      row.className = `mission${r.claimed ? ' claimed' : r.done ? ' done' : ''}`;
      const pct = Math.round((r.progress / r.target) * 100);
      let action;
      if (r.claimed) action = '<span class="mission-state">&#10003;</span>';
      else if (r.done) action = `<button class="btn btn-primary btn-small" data-action="mission-claim" data-index="${i}">Claim <i class="coin"></i>${r.reward}</button>`;
      else action = `<span class="mission-reward"><i class="coin"></i>${r.reward}</span>`;
      row.innerHTML = `<div class="mission-main"><div class="mission-text"></div><div class="progress"><div class="progress-fill" style="width:${pct}%"></div></div><div class="mission-count">${r.progress} / ${r.target}</div></div>${action}`;
      row.querySelector('.mission-text').textContent = r.text;
      list.appendChild(row);
    });
    const b = $('mission-bonus');
    if (bonus.claimed) b.innerHTML = '<span>All missions done today!</span><span class="mission-state">&#10003;</span>';
    else if (bonus.ready) b.innerHTML = `<span>Bonus for finishing all 3</span><button class="btn btn-primary btn-small" data-action="mission-bonus">Claim <i class="coin"></i>${bonus.coins}</button>`;
    else b.innerHTML = `<span>Finish all 3 for a bonus</span><span class="mission-reward"><i class="coin"></i>${bonus.coins}</span>`;
    $('missions-reset').textContent = `New missions in ${reset}`;
  }

  // ---------------- level map ----------------
  /**
   * Builds the winding level path, level 1 at the bottom.
   * @param {object[]} levels   getLevel() results, one per map level
   * @param {{unlocked:number, stars:number[]}} campaign
   * @param {number} fresh      a level that just opened (animated), or 0
   * @param {(n:number)=>void} onPick
   */
  buildMap(levels, campaign, fresh, onPick, meColor = 0xff6b6b) {
    const path = $('map-path');
    path.innerHTML = '';
    this.worldNo = 0;
    const N = levels.length;
    const gap = 92;
    const pad = 80;
    const height = pad * 2 + (N - 1) * gap;
    path.style.height = `${height}px`;
    const posX = (i) => 50 + 26 * Math.sin(i * 0.8);
    const posY = (i) => pad + i * gap; // from the bottom

    // one coloured band per world
    let start = 0;
    for (let i = 1; i <= N; i++) {
      if (i < N && levels[i].theme === levels[start].theme) continue;
      const t = THEMES[levels[start].theme];
      const band = document.createElement('div');
      band.className = 'map-band';
      const bottom = start === 0 ? 0 : posY(start) - gap / 2;
      const top = i === N ? height : posY(i) - gap / 2;
      band.style.bottom = `${bottom}px`;
      band.style.height = `${top - bottom}px`;
      band.style.setProperty('--bot', hex(t.skyBottom));
      band.style.setProperty('--top', hex(t.skyTop));
      if (start === 0) band.classList.add('first');
      path.appendChild(band);
      // world name at the start of the band, on the side away from the path
      const label = document.createElement('div');
      label.className = 'map-band-label';
      label.style.setProperty('--acc', hex(t.accent));
      label.innerHTML = `<small>World ${this.worldNo = (this.worldNo || 0) + 1}</small>`;
      label.appendChild(document.createTextNode(t.name));
      label.style.bottom = `${bottom + 8}px`;
      label.style.left = posX(start) > 50 ? '15%' : '85%';
      path.appendChild(label);
      start = i;
    }

    // dotted trail between levels
    for (let i = 0; i < N - 1; i++) {
      for (const k of [0.2, 0.4, 0.6, 0.8]) {
        const d = document.createElement('div');
        d.className = `map-dot${i + 1 < campaign.unlocked ? ' done' : ''}`;
        d.style.left = `${posX(i) + (posX(i + 1) - posX(i)) * k}%`;
        d.style.bottom = `${posY(i) + gap * k}px`;
        path.appendChild(d);
      }
    }

    for (let i = 0; i < N; i++) {
      const n = i + 1;
      const lv = levels[i];
      const open = n <= campaign.unlocked;
      const stars = campaign.stars[i] || 0;
      const node = document.createElement('button');
      node.className = 'map-node';
      node.dataset.level = String(n);
      if (!open) node.classList.add('locked');
      else if (stars > 0) node.classList.add('done');
      if (n === campaign.unlocked && open && !stars) node.classList.add('current');
      if (n === fresh) node.classList.add('fresh');
      node.style.left = `${posX(i)}%`;
      node.style.bottom = `${posY(i)}px`;
      node.style.setProperty('--node', hex(THEMES[lv.theme].accent));
      node.style.rotate = `${i % 2 ? 3 : -3}deg`; // a little hand-placed wobble
      node.setAttribute('aria-label', open ? `Level ${n}, ${stars} stars` : `Level ${n}, locked`);
      node.innerHTML = open ? `<span class="map-num">${n}</span>` : `<span class="map-lock">${LOCK_SVG}</span>`;
      if (open && stars > 0) {
        const s = document.createElement('div');
        s.className = 'stars mini';
        s.innerHTML = starsHtml(stars, 'still');
        node.appendChild(s);
      }
      node.addEventListener('click', () => onPick(n));
      path.appendChild(node);
    }

    // you are here: a little blob in your skin colour bouncing over the next level
    const next = Math.min(N, Math.max(1, levels.findIndex((_, i) => i + 1 <= campaign.unlocked && !campaign.stars[i]) + 1 || campaign.unlocked));
    const me = document.createElement('div');
    me.className = 'map-me';
    me.style.left = `${posX(next - 1)}%`;
    me.style.bottom = `${posY(next - 1) + 34}px`;
    me.style.setProperty('--me', hex(meColor));
    me.innerHTML = '<span class="map-me-blob"><i></i><i></i></span><span class="map-me-tag">YOU</span>';
    path.appendChild(me);
    this.mapGeom = { height, posY };
  }

  scrollMapTo(n) {
    const scroll = $('map-scroll');
    if (!this.mapGeom) return;
    const y = this.mapGeom.height - this.mapGeom.posY(n - 1);
    scroll.scrollTop = Math.max(0, y - scroll.clientHeight * 0.6);
  }

  setMapHeader(total, max, nextLevel) {
    $('map-stars').innerHTML = `&#9733; ${total} / ${max}`;
    const btn = $('map-continue');
    btn.textContent = `Play Level ${nextLevel}`;
    btn.dataset.level = String(nextLevel);
  }

  showLevelPop({ n, level, open, stars, features }) {
    const t = THEMES[level.theme];
    $('pop-title').textContent = `Level ${n}`;
    $('pop-world').textContent = level.themeName;
    $('pop-head').style.background = `linear-gradient(160deg, ${hex(t.skyTop)}, ${hex(t.skyBottom)})`;
    $('pop-head').style.setProperty('--acc', hex(t.accent));
    $('pop-stars').innerHTML = starsHtml(open ? stars : 0, 'still');
    const goals = $('pop-goals');
    goals.innerHTML = '';
    goals.hidden = !open;
    [['Clear the level', 1], ['Lose at most 1 life', 2], ['Lose no lives', 3]].forEach(([text, k]) => {
      const li = document.createElement('li');
      li.className = stars >= k ? 'got' : '';
      li.innerHTML = `<span class="pg-stars">${'&#9733;'.repeat(k)}</span>`;
      li.appendChild(document.createTextNode(text));
      goals.appendChild(li);
    });
    const ul = $('pop-features');
    ul.innerHTML = '';
    const items = open ? features : [`Beat level ${n - 1} to open this level`];
    for (const f of items) {
      const li = document.createElement('li');
      li.textContent = f;
      ul.appendChild(li);
    }
    const play = $('pop-play');
    play.hidden = !open;
    play.textContent = stars > 0 ? (stars < 3 ? 'Play for 3 stars' : 'Play again') : 'Play';
    play.dataset.level = String(n);
    $('level-pop').hidden = false;
  }

  hideLevelPop() {
    $('level-pop').hidden = true;
  }

  get levelPopOpen() {
    return !$('level-pop').hidden;
  }

  // ---------------- party setup ----------------
  renderParty(cfg, opts, controls, note) {
    for (const seg of document.querySelectorAll('[data-party]')) {
      const key = seg.dataset.party;
      seg.innerHTML = '';
      for (const [value, label, disabled] of opts[key]) {
        const b = document.createElement('button');
        b.className = 'seg-btn';
        b.textContent = label;
        b.disabled = !!disabled;
        b.dataset.action = 'party-set';
        b.dataset.partyKey = key;
        b.dataset.partyValue = String(value);
        b.classList.toggle('on', String(cfg[key]) === String(value));
        b.setAttribute('aria-pressed', String(String(cfg[key]) === String(value)));
        seg.appendChild(b);
      }
    }
    $('party-arena').textContent = opts.arenaLabel;
    const box = $('party-controls');
    box.innerHTML = '';
    controls.forEach((c, i) => {
      const row = document.createElement('div');
      row.className = `pc-row${c.warn ? ' warn' : ''}`;
      const tag = document.createElement('span');
      tag.className = 'ptag';
      tag.style.background = hex(PLAYER_COLORS[i]);
      tag.textContent = `P${i + 1}`;
      const txt = document.createElement('span');
      txt.textContent = c.text;
      row.append(tag, txt);
      box.appendChild(row);
    });
    $('party-note').textContent = note || '';
  }

  // ---------------- HUD modes ----------------
  setHudMode(mode) {
    this.hud.classList.toggle('party', mode === 'party');
  }

  hudParty(names, wins, cpuWins, showCpu) {
    const key = `${wins.join(',')}|${cpuWins}|${showCpu}|${names.length}`;
    if (this.hudCache.party === key) return;
    this.hudCache.party = key;
    const el = $('hud-party');
    el.innerHTML = '';
    const add = (label, color, n) => {
      const c = document.createElement('div');
      c.className = 'score-chip';
      c.style.setProperty('--pc', color);
      const b = document.createElement('b');
      b.textContent = label;
      const s = document.createElement('span');
      s.textContent = String(n);
      c.append(b, s);
      el.appendChild(c);
    };
    names.forEach((nm, i) => add(nm, hex(PLAYER_COLORS[i]), wins[i]));
    if (showCpu) add('CPU', '#c7cbe0', cpuWins);
  }

  // floating "P1".."P4" tags above the players
  partyLabels(list) {
    const el = $('plabels');
    if (!list) {
      if (el.childElementCount) el.innerHTML = '';
      return;
    }
    while (el.childElementCount < list.length) {
      const d = document.createElement('div');
      d.className = 'plabel';
      el.appendChild(d);
    }
    while (el.childElementCount > list.length) el.lastChild.remove();
    list.forEach((p, i) => {
      const d = el.children[i];
      if (d.textContent !== p.text) d.textContent = p.text;
      d.classList.toggle('you', !!p.you);
      d.style.background = hex(p.color);
      d.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -100%)`;
      d.style.display = p.visible ? '' : 'none';
    });
  }

  // online: the match cannot be restarted from the pause menu
  setPauseOnline(on) {
    $('pause-restart').hidden = on;
    $('pause-online-note').hidden = !on;
  }

  setMatchButtons({ rematch, canRematch, setup, menu }) {
    const r = $('match-rematch');
    r.textContent = rematch;
    r.disabled = !canRematch;
    $('match-setup').textContent = setup;
    $('match-menu').textContent = menu;
  }

  // ---------------- online lobby ----------------
  renderLobby(v) {
    $('lobby-code').textContent = v.code || '-----';
    $('lobby-link').value = v.link || '';
    const list = $('lobby-players');
    list.innerHTML = '';
    for (let i = 0; i < v.max; i++) {
      const p = v.players[i];
      const row = document.createElement('div');
      row.className = `lobby-slot${p ? '' : ' empty'}${p && p.you ? ' you' : ''}`;
      const tag = document.createElement('span');
      tag.className = 'ptag';
      tag.style.background = hex(PLAYER_COLORS[i]);
      tag.textContent = `P${i + 1}`;
      const dot = document.createElement('i');
      dot.className = 'skin-dot';
      if (p) dot.style.background = hex(p.color);
      const name = document.createElement('span');
      name.className = 'lobby-name';
      name.textContent = p ? p.name : 'Waiting for a player...';
      row.append(tag, dot, name);
      if (p && (p.host || p.you)) {
        const badge = document.createElement('small');
        badge.className = 'lobby-badge';
        badge.textContent = [p.host ? 'Host' : '', p.you ? 'You' : ''].filter(Boolean).join(' · ');
        row.appendChild(badge);
      }
      list.appendChild(row);
    }
    $('lobby-settings').hidden = !v.host;
    $('lobby-summary').hidden = v.host;
    $('lobby-summary').textContent = v.summary;
    if (v.host) {
      for (const seg of document.querySelectorAll('[data-online]')) {
        const key = seg.dataset.online;
        seg.innerHTML = '';
        for (const [value, label] of v.opts[key]) {
          const b = document.createElement('button');
          b.className = 'seg-btn';
          b.textContent = label;
          b.dataset.action = 'lobby-set';
          b.dataset.key = key;
          b.dataset.value = String(value);
          const on = String(v.cfg[key]) === String(value);
          b.classList.toggle('on', on);
          b.setAttribute('aria-pressed', String(on));
          seg.appendChild(b);
        }
      }
      $('lobby-arena').textContent = v.arena;
    }
    $('lobby-note').textContent = v.note;
    const start = $('lobby-start');
    start.hidden = !v.host;
    start.disabled = !v.canStart;
  }

  // ---------------- leaderboard ----------------
  renderLeaderboard(records, rows, note) {
    const rec = $('lb-records');
    rec.innerHTML = '';
    for (const [label, value] of records) {
      const d = document.createElement('div');
      d.className = 'stat';
      const l = document.createElement('span');
      l.className = 'stat-label';
      l.textContent = label;
      const v = document.createElement('span');
      v.className = 'stat-value';
      v.textContent = String(value);
      d.append(l, v);
      rec.appendChild(d);
    }
    const list = $('lb-list');
    list.innerHTML = '';
    if (!rows.length) {
      const li = document.createElement('li');
      li.className = 'lb-empty';
      li.textContent = 'No runs yet.';
      list.appendChild(li);
    }
    rows.forEach((r, i) => {
      const li = document.createElement('li');
      li.className = `lb-row${i === 0 ? ' top' : ''}`;
      const cells = [
        ['lb-rank', `#${i + 1}`],
        ['lb-score', r.score.toLocaleString('en-US')],
        ['lb-meta', `Level ${r.level} · ${r.kos} KOs`],
        ['lb-date', r.date || ''],
      ];
      for (const [cls, text] of cells) {
        const s = document.createElement('span');
        s.className = cls;
        s.textContent = text;
        li.appendChild(s);
      }
      list.appendChild(li);
    });
    $('lb-note').textContent = note;
  }

  // tab: 'world' | 'mine'. world: {state:'loading'|'error'|'ok'|'off', rows, mine:Set}
  setLeaderboardTab(tab) {
    $('lb-tab-world').classList.toggle('on', tab === 'world');
    $('lb-tab-mine').classList.toggle('on', tab === 'mine');
    $('lb-world').hidden = tab !== 'world';
    $('lb-list').hidden = tab !== 'mine';
  }

  renderWorld({ state, rows = [], mine = new Set() }) {
    const list = $('lb-world');
    list.innerHTML = '';
    const msg = (text) => {
      const li = document.createElement('li');
      li.className = 'lb-empty';
      li.textContent = text;
      list.appendChild(li);
    };
    if (state === 'loading') return msg('Loading the world leaderboard...');
    if (state === 'error') return msg('Could not load the world leaderboard. Check your connection.');
    if (state === 'off') return msg('The world leaderboard is not set up yet.');
    if (!rows.length) return msg('No scores yet. Be the first!');
    rows.forEach((r, i) => {
      const li = document.createElement('li');
      li.className = `lb-row world${i < 3 ? ` medal m${i + 1}` : ''}${mine.has(r.id) ? ' me' : ''}`;
      for (const [cls, text] of [['lb-rank', `#${i + 1}`], ['lb-name', r.name], ['lb-score', r.score.toLocaleString('en-US')], ['lb-meta', `Lv ${r.level}`]]) {
        const s = document.createElement('span');
        s.className = cls;
        s.textContent = text;
        li.appendChild(s);
      }
      list.appendChild(li);
    });
    return undefined;
  }

  setPauseLabels(restart, quit) {
    $('pause-restart').textContent = restart;
    $('pause-quit').textContent = quit;
  }

  // ---------------- skins ----------------
  buildSkins(stats, selectedId, previewId, onPick, owned = [], coins = 0) {
    const grid = $('skin-grid');
    grid.innerHTML = '';
    for (const skin of SKINS) {
      const unlocked = isUnlocked(skin, stats, owned);
      const card = document.createElement('button');
      card.className = 'skin-card';
      card.setAttribute('aria-label', `${skin.name}${unlocked ? '' : ' (locked)'}`);
      if (!unlocked) card.classList.add('locked');
      if (skin.id === selectedId) card.classList.add('selected');
      if (skin.id === previewId) card.classList.add('previewing');
      const sw = document.createElement('div');
      sw.className = 'skin-swatch';
      const thumb = this.thumbFor ? this.thumbFor(skin) : null;
      if (thumb) {
        sw.classList.add('thumb');
        sw.style.background = `url(${thumb}) center / contain no-repeat, radial-gradient(circle at 50% 60%, ${hex(skin.color)}55, transparent 70%)`;
      } else {
        sw.style.background = hex(skin.color);
      }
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
    const unlocked = isUnlocked(prev, stats, owned);
    const rule = prev.unlock.type;
    $('skin-name').textContent = prev.name;
    let status = unlocked ? (prev.id === selectedId ? 'Equipped' : 'Unlocked') : unlockText(prev);
    if (!unlocked && prev.price && rule !== 'shop') status += ', or buy it';
    $('skin-status').textContent = status;
    const showBar = !unlocked && rule !== 'shop' && rule !== 'daily';
    $('skin-progress-wrap').style.visibility = showBar ? 'visible' : 'hidden';
    $('skin-progress').style.width = `${Math.round(unlockProgress(prev, stats) * 100)}%`;
    const buy = $('skin-buy');
    buy.hidden = unlocked || !prev.price;
    buy.classList.toggle('poor', coins < (prev.price || 0));
    buy.dataset.skin = prev.id;
    $('skin-price').textContent = String(prev.price || 0);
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

  setTouch(on, party = false) {
    this.touchEl.classList.toggle('active', on);
    this.touchEl.classList.toggle('party', on && party);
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
  showBanner(text, { small = false, sub = '', intro = null } = {}) {
    const b = this.banner;
    b.classList.remove('show');
    b.classList.toggle('small', small);
    b.classList.toggle('intro', !!intro);
    if (intro) b.style.setProperty('--acc', intro);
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
  showClear(rows, score, note, { stars = 0, campaign = false, last = false } = {}) {
    $('clear-stars').hidden = !campaign;
    $('clear-stars').innerHTML = starsHtml(stars);
    $('clear-map').hidden = !campaign;
    $('clear-next').hidden = last;
    // without a Next button, Enter goes back to the map
    $('clear-next').toggleAttribute('data-primary', !last);
    $('clear-map').toggleAttribute('data-primary', last);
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

  showFail(n, tip) {
    $('fail-level').textContent = `Level ${n}`;
    $('fail-tip').textContent = tip;
    this.show('fail');
  }

  showMatch(title, rows) {
    $('match-title').textContent = title;
    const t = $('match-table');
    t.innerHTML = '';
    for (const r of rows) {
      const row = document.createElement('div');
      row.className = `match-row${r.winner ? ' winner' : ''}`;
      const tag = document.createElement('span');
      tag.className = 'ptag';
      tag.style.background = r.color;
      tag.textContent = r.label;
      const wins = document.createElement('span');
      wins.className = 'match-wins';
      wins.textContent = r.wins === 1 ? '1 round' : `${r.wins} rounds`;
      const kos = document.createElement('span');
      kos.className = 'muted';
      kos.textContent = r.kos == null ? '' : `${r.kos} KOs`;
      row.append(tag, wins, kos);
      t.appendChild(row);
    }
    this.show('match');
  }

  fatal(msg) {
    const el = $('fatal');
    el.textContent = msg;
    el.hidden = false;
  }
}
