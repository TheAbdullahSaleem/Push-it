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

  renderDaily(rewards, status, { goldenOwned, note, reset }) {
    const grid = $('daily-grid');
    grid.innerHTML = '';
    rewards.forEach((r, i) => {
      const tile = document.createElement('div');
      tile.className = 'daily-tile';
      if (r.skin) tile.classList.add('big');
      const claimedToday = !status.canClaim && i === status.index;
      if (i < status.index || claimedToday) tile.classList.add('claimed');
      else if (i === status.index && status.canClaim) tile.classList.add('today');
      const skinPrize = r.skin && !goldenOwned;
      const prize = skinPrize
        ? '<span class="daily-skin"></span><b>Golden skin</b>'
        : `<i class="coin big"></i><b>${(r.skin ? r.altCoins : r.coins).toLocaleString('en-US')}</b>`;
      tile.innerHTML = `<span class="daily-day">Day ${i + 1}</span>${prize}${r.skin && skinPrize ? `<small>+${r.coins} coins</small>` : ''}<span class="daily-check">&#10003;</span>`;
      grid.appendChild(tile);
    });
    const claim = $('daily-claim');
    claim.hidden = !status.canClaim;
    claim.toggleAttribute('data-primary', status.canClaim);
    $('daily-back').toggleAttribute('data-primary', !status.canClaim);
    $('daily-back').classList.toggle('btn-primary', !status.canClaim);
    $('daily-note').textContent = note || (status.canClaim ? '' : `Next reward in ${reset}`);
    $('daily-sub').textContent = status.streak > 0 || !status.canClaim
      ? `Streak: ${status.canClaim ? status.streak : status.streak} day${status.streak === 1 ? '' : 's'}. Miss a day and it starts again!`
      : 'Come back every day. Day 7 gives the exclusive Golden skin!';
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
  buildMap(levels, campaign, fresh, onPick) {
    const path = $('map-path');
    path.innerHTML = '';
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
      band.style.background = `linear-gradient(to top, ${hex(t.skyBottom)}, ${hex(t.skyTop)})`;
      path.appendChild(band);
      // world name at the start of the band, on the side away from the path
      const label = document.createElement('div');
      label.className = 'map-band-label';
      label.textContent = t.name;
      label.style.bottom = `${bottom + 8}px`;
      label.style.left = posX(start) > 50 ? '15%' : '85%';
      path.appendChild(label);
      start = i;
    }

    // dotted trail between levels
    for (let i = 0; i < N - 1; i++) {
      for (const k of [0.25, 0.5, 0.75]) {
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
    $('pop-title').textContent = `Level ${n}`;
    $('pop-world').textContent = level.themeName;
    $('pop-world').style.background = hex(THEMES[level.theme].skyTop);
    $('pop-stars').innerHTML = starsHtml(open ? stars : 0, 'still');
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
