// CrazyGames HTML5 SDK v3 integration, written so the game runs identically
// without it. Docs: https://docs.crazygames.com/sdk/intro/
//
// - The SDK script tag lives in index.html (<head>), as the docs require.
// - environment: 'crazygames' | 'local' (localhost) | 'disabled' (any other host).
//   In 'disabled' the SDK methods throw, so every call is guarded.
// - Basic Launch only needs gameplayStart; we also report gameplayStop,
//   loading events, happytime, honour muteAudio and use the data module.

import { CONFIG } from './config.js';

const INIT_TIMEOUT_MS = 5000;

class Platform {
  constructor() {
    this.sdk = null;
    this.environment = 'none';
    this.inGameplay = false;
    this.muteListeners = [];
  }

  get active() {
    return !!this.sdk && (this.environment === 'crazygames' || this.environment === 'local');
  }

  async init() {
    const S = window.CrazyGames && window.CrazyGames.SDK;
    if (!S) {
      this.environment = 'none';
      console.info('[platform] CrazyGames SDK not present - running standalone');
      return;
    }
    try {
      await Promise.race([
        S.init(),
        new Promise((_, rej) => setTimeout(() => rej(new Error('SDK init timeout')), INIT_TIMEOUT_MS)),
      ]);
      this.environment = S.environment || 'disabled';
    } catch (err) {
      console.warn('[platform] SDK init failed - running standalone', err);
      this.environment = 'disabled';
    }
    if (this.environment === 'crazygames' || this.environment === 'local') {
      this.sdk = S;
      try {
        S.game.addSettingsChangeListener((settings) => {
          if (settings && typeof settings.muteAudio === 'boolean') this.muteListeners.forEach((fn) => fn(settings.muteAudio));
        });
      } catch (err) {
        console.warn('[platform] settings listener unavailable', err);
      }
    }
    console.info(`[platform] environment: ${this.environment}`);
  }

  safe(fn, fallback) {
    if (!this.active) return fallback;
    try {
      return fn(this.sdk);
    } catch (err) {
      console.warn('[platform] SDK call failed', err);
      return fallback;
    }
  }

  loadingStart() {
    this.safe((S) => S.game.loadingStart());
  }

  loadingStop() {
    this.safe((S) => S.game.loadingStop());
  }

  gameplayStart() {
    if (this.inGameplay) return;
    this.inGameplay = true;
    this.safe((S) => S.game.gameplayStart());
  }

  gameplayStop() {
    if (!this.inGameplay) return;
    this.inGameplay = false;
    this.safe((S) => S.game.gameplayStop());
  }

  happytime() {
    this.safe((S) => S.game.happytime());
  }

  get muteAudio() {
    return this.safe((S) => !!(S.game.settings && S.game.settings.muteAudio), false);
  }

  onMuteChange(fn) {
    this.muteListeners.push(fn);
  }

  // 'desktop' | 'tablet' | 'mobile' | null (unknown / standalone).
  // Only trusted on CrazyGames: the 'local' SDK returns demo system info.
  get deviceType() {
    if (this.environment !== 'crazygames') return null;
    return this.safe((S) => (S.user && S.user.systemInfo && S.user.systemInfo.device && S.user.systemInfo.device.type) || null, null);
  }

  // ---------- persistent data ----------
  getItem(key) {
    if (this.active && this.sdk.data) {
      try {
        return this.sdk.data.getItem(key);
      } catch (err) {
        console.warn('[platform] data.getItem failed, using localStorage', err);
      }
    }
    try {
      return window.localStorage.getItem(key);
    } catch (_) {
      return null;
    }
  }

  setItem(key, value) {
    if (this.active && this.sdk.data) {
      try {
        this.sdk.data.setItem(key, value);
        return;
      } catch (err) {
        console.warn('[platform] data.setItem failed, using localStorage', err);
      }
    }
    try {
      window.localStorage.setItem(key, value);
    } catch (_) {
      /* storage unavailable (private mode) - progress lasts for this session only */
    }
  }

  // ---------- user (CrazyGames account) ----------
  // Resolves to the CrazyGames username, or null when not signed in / standalone.
  async getUsername() {
    if (!this.active || this.environment !== 'crazygames') return null;
    try {
      if (this.sdk.user && this.sdk.user.isUserAccountAvailable === false) return null;
      const u = await this.sdk.user.getUser();
      return (u && u.username) || null;
    } catch (err) {
      console.warn('[platform] getUser failed', err);
      return null;
    }
  }

  // ---------- rooms (online multiplayer) ----------
  // CrazyGames shows the room to friends and builds invite links; elsewhere the
  // game falls back to a ?room=CODE link on the current page.
  get instantMultiplayer() {
    return this.safe((S) => !!S.game.isInstantMultiplayer, false);
  }

  inviteRoom() {
    const fromSdk = this.safe((S) => (S.game.getInviteParam ? S.game.getInviteParam('room') : null), null);
    if (fromSdk) return fromSdk;
    try {
      return new URLSearchParams(window.location.search).get('room');
    } catch (_) {
      return null;
    }
  }

  inviteLink(room) {
    const link = this.safe((S) => S.game.inviteLink({ room }), null);
    if (link) return link;
    const url = new URL(window.location.href);
    url.search = '';
    url.hash = '';
    url.searchParams.set('room', room);
    return url.toString();
  }

  updateRoom(room, joinable) {
    this.safe((S) => S.game.updateRoom && S.game.updateRoom({ roomId: room, isJoinable: joinable, inviteParams: { room } }));
    // CrazyGames' own Invite button next to the game, while friends can still join
    if (joinable) this.safe((S) => S.game.showInviteButton && S.game.showInviteButton({ room }));
    else this.hideInviteButton();
  }

  hideInviteButton() {
    this.safe((S) => S.game.hideInviteButton && S.game.hideInviteButton());
  }

  leftRoom() {
    this.hideInviteButton();
    this.safe((S) => S.game.leftRoom && S.game.leftRoom());
  }

  onJoinRoom(fn) {
    this.safe((S) => S.game.addJoinRoomListener && S.game.addJoinRoomListener((params) => params && params.room && fn(params.room)));
  }

  // ---------- leaderboard (CrazyGames, invited games only) ----------
  // Needs the Encryption Key from the CrazyGames Developer Portal in CONFIG.
  // Scores are shown by CrazyGames on the game page; the SDK has no read API.
  async submitScore(score) {
    const key = CONFIG.crazyLeaderboardKey;
    if (!key || !this.active || this.environment !== 'crazygames' || !(score > 0)) return false;
    try {
      if (!this.sdk.user || !this.sdk.user.submitScore) return false;
      const encryptedScore = await encryptScore(score, key);
      await this.sdk.user.submitScore({ encryptedScore, score });
      return true;
    } catch (err) {
      console.warn('[platform] submitScore failed', err);
      return false;
    }
  }

  // ---------- ads (optional, off for Basic Launch) ----------
  // Resolves when the ad flow is over (finished, errored, unavailable or timed out),
  // so gameplay can never get stuck waiting for an ad.
  requestMidgameAd({ onStart } = {}) {
    if (!CONFIG.midgameAds || !this.active) return Promise.resolve(false);
    return new Promise((resolve) => {
      let done = false;
      const finish = (shown) => {
        if (done) return;
        done = true;
        resolve(shown);
      };
      const timeout = setTimeout(() => finish(false), 60000);
      try {
        this.sdk.ad.requestAd('midgame', {
          adStarted: () => onStart && onStart(),
          adFinished: () => {
            clearTimeout(timeout);
            finish(true);
          },
          adError: (error) => {
            console.info('[platform] midgame ad not shown:', error && error.code);
            clearTimeout(timeout);
            finish(false);
          },
        });
      } catch (err) {
        clearTimeout(timeout);
        finish(false);
      }
    });
  }
}

// AES-GCM encryption of a score, as the CrazyGames leaderboard docs describe:
// base64(iv + ciphertext) with a 12-byte random IV and the 32-byte base64 key.
async function encryptScore(score, keyB64) {
  const raw = Uint8Array.from(atob(keyB64), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new TextEncoder().encode(String(score));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data));
  const out = new Uint8Array(iv.length + ct.length);
  out.set(iv);
  out.set(ct, iv.length);
  let s = '';
  out.forEach((b) => {
    s += String.fromCharCode(b);
  });
  return btoa(s);
}

export const platform = new Platform();
