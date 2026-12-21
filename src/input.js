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
  KeyV: 'recenter',
  KeyH: 'hud',
  KeyM: 'mute',
  KeyR: 'restart',
  KeyK: 'continue',
  KeyP: 'pause',
  Escape: 'pause',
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
    this.standButtons = new Set();
    this.handlers = new Set();
    this.gestureHandlers = new Set();

    window.addEventListener('keydown', (e) => this.#onKey(e, true));
    window.addEventListener('keyup', (e) => this.#onKey(e, false));
    window.addEventListener('blur', () => {
      this.keyboard = EMPTY();
      this.standButtons.clear();
    });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.element;
      if (this.locked) this.lockBlocked = false;
    });
    document.addEventListener('pointerlockerror', () => this.#lockFailed());
    element.addEventListener('mousedown', (e) => {
      if (e.button === 0) this.dragging = true;
    });
    document.addEventListener('mousedown', (e) => {
      if (e.button === 2 || (e.button === 0 && this.locked)) this.standButtons.add(e.button);
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.dragging = false;
      this.standButtons.delete(e.button);
    });
    element.addEventListener('contextmenu', (e) => e.preventDefault());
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

  get standing() {
    return this.standButtons.size > 0;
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
    // Leave native keyboard activation and slider controls to the menus.
    if (down && e.target?.tagName === 'INPUT' && e.code !== 'Escape') return;
    if (down && e.target?.tagName === 'BUTTON' && e.code === 'Space') return;
    const drive = DRIVE_KEYS[e.code];
    if (drive) {
      this.keyboard[drive] = down;
      if (down) {
        e.preventDefault();
        this.#gesture();
      }
      return;
    }
    const action = ACTION_KEYS[e.code];
    if (action && down && !e.repeat) {
      this.#gesture();
      for (const h of this.handlers) h(action);
    }
  }
}
