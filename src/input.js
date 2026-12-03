// Keyboard (physical key codes, so WASD is ZQSD on AZERTY automatically),
// touch (floating joystick + dash button) and gamepad.

const MOVE_KEYS = {
  KeyW: [0, -1], ArrowUp: [0, -1],
  KeyS: [0, 1], ArrowDown: [0, 1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0],
  KeyD: [1, 0], ArrowRight: [1, 0],
};
const DASH_KEYS = new Set(['Space', 'ShiftLeft', 'ShiftRight', 'KeyJ', 'KeyK']);
const PAUSE_KEYS = new Set(['KeyP']);
const BLOCK_DEFAULT = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

export class Input {
  constructor(root) {
    this.root = root;
    this.down = new Set();
    this.dashQueued = false;
    this.pauseQueued = false;
    this.confirmQueued = false;
    this.enabled = true;
    this.joy = { id: null, ox: 0, oy: 0, x: 0, y: 0 };
    this.touchDash = false;
    this.gpPrev = { dash: false, pause: false, confirm: false };
    this.lastDevice = 'keyboard';

    window.addEventListener('keydown', (e) => this.onKey(e, true));
    window.addEventListener('keyup', (e) => this.onKey(e, false));
    window.addEventListener('blur', () => this.reset());
  }

  onKey(e, isDown) {
    const code = e.code;
    // keep the page from scrolling inside the game iframe
    if (BLOCK_DEFAULT.has(code)) e.preventDefault();
    if (isDown) {
      this.lastDevice = 'keyboard';
      if (!e.repeat) {
        if (DASH_KEYS.has(code)) this.dashQueued = true;
        if (PAUSE_KEYS.has(code)) this.pauseQueued = true;
        if (code === 'Enter' || code === 'NumpadEnter' || code === 'Space') this.confirmQueued = true;
      }
      this.down.add(code);
    } else {
      this.down.delete(code);
    }
  }

  reset() {
    this.down.clear();
    this.dashQueued = false;
    this.joy.id = null;
    this.joy.x = this.joy.y = 0;
    this.touchDash = false;
  }

  // ----- touch controls -----
  bindTouch(zone, stickBase, stickKnob, dashBtn) {
    this.stickBase = stickBase;
    this.stickKnob = stickKnob;
    const maxR = 56;
    const start = (e) => {
      for (const t of e.changedTouches) {
        if (this.joy.id !== null) break;
        this.joy.id = t.identifier;
        this.joy.ox = t.clientX;
        this.joy.oy = t.clientY;
        this.joy.x = this.joy.y = 0;
        stickBase.style.left = `${t.clientX}px`;
        stickBase.style.top = `${t.clientY}px`;
        stickBase.classList.add('active');
        stickKnob.style.transform = 'translate(-50%, -50%)';
      }
      this.lastDevice = 'touch';
      e.preventDefault();
    };
    const move = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier !== this.joy.id) continue;
        let dx = t.clientX - this.joy.ox;
        let dy = t.clientY - this.joy.oy;
        const d = Math.hypot(dx, dy);
        if (d > maxR) {
          dx *= maxR / d;
          dy *= maxR / d;
        }
        this.joy.x = dx / maxR;
        this.joy.y = dy / maxR;
        stickKnob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
      }
      e.preventDefault();
    };
    const end = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier !== this.joy.id) continue;
        this.joy.id = null;
        this.joy.x = this.joy.y = 0;
        stickBase.classList.remove('active');
      }
    };
    zone.addEventListener('touchstart', start, { passive: false });
    zone.addEventListener('touchmove', move, { passive: false });
    zone.addEventListener('touchend', end);
    zone.addEventListener('touchcancel', end);

    const dashDown = (e) => {
      e.preventDefault();
      this.dashQueued = true;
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

  // ----- gamepad -----
  pollGamepad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let pad = null;
    for (const p of pads) {
      if (p && p.connected) {
        pad = p;
        break;
      }
    }
    if (!pad) return [0, 0];
    const b = (i) => !!(pad.buttons[i] && pad.buttons[i].pressed);
    const dash = b(0) || b(1) || b(2) || b(5) || b(7);
    const pause = b(9);
    const confirm = b(0);
    if (dash && !this.gpPrev.dash) this.dashQueued = true;
    if (pause && !this.gpPrev.pause) this.pauseQueued = true;
    if (confirm && !this.gpPrev.confirm) this.confirmQueued = true;
    this.gpPrev = { dash, pause, confirm };
    let x = pad.axes[0] || 0;
    let y = pad.axes[1] || 0;
    if (b(14)) x = -1;
    if (b(15)) x = 1;
    if (b(12)) y = -1;
    if (b(13)) y = 1;
    if (Math.hypot(x, y) < 0.18) return [0, 0];
    this.lastDevice = 'gamepad';
    return [x, y];
  }

  // movement in world space: screen-up = -z, screen-right = +x
  getMove() {
    let x = 0;
    let z = 0;
    for (const code of this.down) {
      const v = MOVE_KEYS[code];
      if (v) {
        x += v[0];
        z += v[1];
      }
    }
    const [gx, gy] = this.pollGamepad();
    x += gx + this.joy.x;
    z += gy + this.joy.y;
    const m = Math.hypot(x, z);
    if (m > 1) {
      x /= m;
      z /= m;
    }
    return { x, z };
  }

  consumeDash() {
    const d = this.dashQueued;
    this.dashQueued = false;
    return d;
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
