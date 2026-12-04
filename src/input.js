// Keyboard (physical key codes, so WASD is ZQSD on AZERTY automatically),
// touch (floating joysticks + dash buttons) and gamepads.
//
// Input is split into control "schemes" so up to four people can play on one
// device in Party mode:
//   kb1    WASD + Space / Left Shift / F
//   kb2    Arrow keys + Enter / Right Shift / Right Ctrl / Numpad 0
//   pad0   first connected gamepad
//   pad1   second connected gamepad
//   touch1 left joystick + DASH button (the only touch set in solo play)
//   touch2 right-hand joystick + DASH button (2-player touch party)
// Solo play listens to every scheme at once.

const MOVE_KEYS = {
  kb1: { KeyW: [0, -1], KeyS: [0, 1], KeyA: [-1, 0], KeyD: [1, 0] },
  kb2: { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] },
};
const DASH_KEYS = {
  kb1: new Set(['Space', 'ShiftLeft', 'KeyF', 'KeyJ', 'KeyK']),
  kb2: new Set(['Enter', 'NumpadEnter', 'ShiftRight', 'ControlRight', 'Numpad0', 'Slash']),
};
const PAUSE_KEYS = new Set(['KeyP']);
const CONFIRM_KEYS = new Set(['Enter', 'NumpadEnter', 'Space']);
const BLOCK_DEFAULT = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Slash']);

export const SCHEMES = ['kb1', 'kb2', 'pad0', 'pad1', 'touch1', 'touch2'];

export class Input {
  constructor(root) {
    this.root = root;
    this.down = new Set();
    this.dash = Object.fromEntries(SCHEMES.map((s) => [s, false]));
    this.pauseQueued = false;
    this.confirmQueued = false;
    this.enabled = true;
    this.joys = {};
    this.pads = [
      { x: 0, y: 0, prev: { dash: false, pause: false, confirm: false } },
      { x: 0, y: 0, prev: { dash: false, pause: false, confirm: false } },
    ];
    this.lastDevice = 'keyboard';

    window.addEventListener('keydown', (e) => this.onKey(e, true));
    window.addEventListener('keyup', (e) => this.onKey(e, false));
    window.addEventListener('blur', () => this.reset());
  }

  onKey(e, isDown) {
    // typing a name or room code is not playing
    if (isDown && e.target && e.target.closest && e.target.closest('input, textarea')) return;
    const code = e.code;
    // keep the page from scrolling inside the game iframe
    if (BLOCK_DEFAULT.has(code)) e.preventDefault();
    if (isDown) {
      this.lastDevice = 'keyboard';
      if (!e.repeat) {
        if (DASH_KEYS.kb1.has(code)) this.dash.kb1 = true;
        if (DASH_KEYS.kb2.has(code)) this.dash.kb2 = true;
        if (PAUSE_KEYS.has(code)) this.pauseQueued = true;
        if (CONFIRM_KEYS.has(code)) this.confirmQueued = true;
      }
      this.down.add(code);
    } else {
      this.down.delete(code);
    }
  }

  reset() {
    this.down.clear();
    this.clearDash();
    for (const j of Object.values(this.joys)) j.release();
  }

  clearDash() {
    for (const s of SCHEMES) this.dash[s] = false;
  }

  // ----- touch controls -----
  bindTouch(zone, stickBase, stickKnob, dashBtn, scheme = 'touch1') {
    const joy = { id: null, ox: 0, oy: 0, x: 0, y: 0 };
    const maxR = 56;
    joy.release = () => {
      joy.id = null;
      joy.x = joy.y = 0;
      stickBase.classList.remove('active');
      stickKnob.style.transform = 'translate(-50%, -50%)';
    };
    this.joys[scheme] = joy;
    const start = (e) => {
      for (const t of e.changedTouches) {
        if (joy.id !== null) break;
        joy.id = t.identifier;
        joy.ox = t.clientX;
        joy.oy = t.clientY;
        joy.x = joy.y = 0;
        // the stick is positioned inside the touch layer, which fills the game area
        const box = stickBase.offsetParent ? stickBase.offsetParent.getBoundingClientRect() : { left: 0, top: 0 };
        stickBase.style.left = `${t.clientX - box.left}px`;
        stickBase.style.top = `${t.clientY - box.top}px`;
        stickBase.classList.add('active');
        stickKnob.style.transform = 'translate(-50%, -50%)';
      }
      this.lastDevice = 'touch';
      e.preventDefault();
    };
    const move = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier !== joy.id) continue;
        let dx = t.clientX - joy.ox;
        let dy = t.clientY - joy.oy;
        const d = Math.hypot(dx, dy);
        if (d > maxR) {
          dx *= maxR / d;
          dy *= maxR / d;
        }
        joy.x = dx / maxR;
        joy.y = dy / maxR;
        stickKnob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
      }
      e.preventDefault();
    };
    const end = (e) => {
      for (const t of e.changedTouches) if (t.identifier === joy.id) joy.release();
    };
    zone.addEventListener('touchstart', start, { passive: false });
    zone.addEventListener('touchmove', move, { passive: false });
    zone.addEventListener('touchend', end);
    zone.addEventListener('touchcancel', end);

    const dashDown = (e) => {
      e.preventDefault();
      this.dash[scheme] = true;
      dashBtn.classList.add('pressed');
      this.lastDevice = 'touch';
    };
    const dashUp = () => dashBtn.classList.remove('pressed');
    dashBtn.addEventListener('touchstart', dashDown, { passive: false });
    dashBtn.addEventListener('touchend', dashUp);
    dashBtn.addEventListener('touchcancel', dashUp);
    // mouse fallback so the on-screen button also works with a pointer
    dashBtn.addEventListener('mousedown', (e) => {
      dashDown(e);
      setTimeout(dashUp, 120);
    });
  }

  // ----- gamepads: call once per frame -----
  poll() {
    const all = navigator.getGamepads ? navigator.getGamepads() : [];
    const connected = [];
    for (const p of all) if (p && p.connected) connected.push(p);
    this.padCount = connected.length;
    for (let i = 0; i < this.pads.length; i++) {
      const st = this.pads[i];
      const pad = connected[i];
      if (!pad) {
        st.x = st.y = 0;
        st.prev = { dash: false, pause: false, confirm: false };
        continue;
      }
      const b = (k) => !!(pad.buttons[k] && pad.buttons[k].pressed);
      const dash = b(0) || b(1) || b(2) || b(5) || b(7);
      const pause = b(9);
      const confirm = b(0);
      if (dash && !st.prev.dash) this.dash[`pad${i}`] = true;
      if (pause && !st.prev.pause) this.pauseQueued = true;
      if (confirm && !st.prev.confirm) this.confirmQueued = true;
      st.prev = { dash, pause, confirm };
      let x = pad.axes[0] || 0;
      let y = pad.axes[1] || 0;
      if (b(14)) x = -1;
      if (b(15)) x = 1;
      if (b(12)) y = -1;
      if (b(13)) y = 1;
      if (Math.hypot(x, y) < 0.18) x = y = 0;
      else this.lastDevice = 'gamepad';
      st.x = x;
      st.y = y;
    }
  }

  rawMove(scheme) {
    let x = 0;
    let z = 0;
    const keys = MOVE_KEYS[scheme];
    if (keys) {
      for (const code of this.down) {
        const v = keys[code];
        if (v) {
          x += v[0];
          z += v[1];
        }
      }
    } else if (scheme === 'pad0' || scheme === 'pad1') {
      const st = this.pads[scheme === 'pad0' ? 0 : 1];
      x = st.x;
      z = st.y;
    } else if (this.joys[scheme]) {
      x = this.joys[scheme].x;
      z = this.joys[scheme].y;
    }
    return [x, z];
  }

  /** Movement in world space (screen-up = -z, screen-right = +x) for a list of schemes. */
  getMoveFor(schemes) {
    let x = 0;
    let z = 0;
    for (const s of schemes) {
      const [a, b] = this.rawMove(s);
      x += a;
      z += b;
    }
    const m = Math.hypot(x, z);
    if (m > 1) {
      x /= m;
      z /= m;
    }
    return { x, z };
  }

  consumeDashFor(schemes) {
    let d = false;
    for (const s of schemes) {
      if (this.dash[s]) d = true;
      this.dash[s] = false;
    }
    return d;
  }

  // solo play: every control scheme drives the one player
  getMove() {
    return this.getMoveFor(SCHEMES);
  }

  consumeDash() {
    return this.consumeDashFor(SCHEMES);
  }

  consumePause() {
    const p = this.pauseQueued;
    this.pauseQueued = false;
    return p;
  }

  consumeConfirm() {
    const c = this.confirmQueued;
    this.confirmQueued = false;
    return c;
  }
}
