const DRIVE_KEYS = {
  KeyW: 'forward',
  ArrowUp: 'forward',
  KeyS: 'back',
  ArrowDown: 'back',
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  Space: 'brake',
};

const ACTION_KEYS = {
  KeyE: 'conditioner',
  KeyQ: 'brush',
  KeyC: 'camera',
  KeyV: 'recenter',
  KeyH: 'hud',
  KeyM: 'mute',
  KeyR: 'restart',
};

const EMPTY = () => ({ forward: false, back: false, left: false, right: false, brake: false });

export class Input {
  constructor(element) {
    this.element = element;
    this.keyboard = EMPTY();
    this.virtual = EMPTY();
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.locked = false;
    this.lockBlocked = false;
    this.dragging = false;
    this.handlers = new Set();
    this.gestureHandlers = new Set();

    window.addEventListener('keydown', (e) => this.#onKey(e, true));
    window.addEventListener('keyup', (e) => this.#onKey(e, false));
    window.addEventListener('blur', () => {
      this.keyboard = EMPTY();
    });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.element;
      if (this.locked) this.lockBlocked = false;
    });
    document.addEventListener('pointerlockerror', () => this.#lockFailed());
    element.addEventListener('mousedown', () => {
      this.dragging = true;
    });
    window.addEventListener('mouseup', () => {
      this.dragging = false;
    });
    document.addEventListener('mousemove', (e) => {
      if (!this.locked && !(this.lockBlocked && this.dragging)) return;
      this.mouseDX += e.movementX || 0;
      this.mouseDY += e.movementY || 0;
    });
    element.addEventListener('click', () => {
      this.#gesture();
      this.requestLock();
    });
  }

  requestLock() {
    if (this.locked || !this.element.requestPointerLock) return;
    try {
      const result = this.element.requestPointerLock();
      if (result && typeof result.catch === 'function') result.catch(() => this.#lockFailed());
    } catch {
      this.#lockFailed();
    }
  }

  #lockFailed() {
    this.locked = false;
    this.lockBlocked = true;
  }

  onAction(handler) {
    this.handlers.add(handler);
  }

  onGesture(handler) {
    this.gestureHandlers.add(handler);
  }

  setVirtual(keys = {}) {
    for (const k of Object.keys(this.virtual)) {
      if (k in keys) this.virtual[k] = !!keys[k];
    }
  }

  get keys() {
    const k = this.keyboard;
    const v = this.virtual;
    return {
      forward: k.forward || v.forward,
      back: k.back || v.back,
      left: k.left || v.left,
      right: k.right || v.right,
      brake: k.brake || v.brake,
    };
  }

  consumeMouse() {
    const d = { x: this.mouseDX, y: this.mouseDY };
    this.mouseDX = 0;
    this.mouseDY = 0;
    return d;
  }

  #gesture() {
    for (const h of this.gestureHandlers) h();
  }

  #onKey(e, down) {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    const drive = DRIVE_KEYS[e.code];
    if (drive) {
      this.keyboard[drive] = down;
      e.preventDefault();
      if (down) this.#gesture();
      return;
    }
    const action = ACTION_KEYS[e.code];
    if (action && down && !e.repeat) {
      this.#gesture();
      for (const h of this.handlers) h(action);
    }
  }
}
