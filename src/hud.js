import { HUD, RINK } from './config.js';
import { canvasRoundedRect } from './rink.js';

const $ = (id) => document.getElementById(id);

export function formatTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

export class Hud {
  constructor(ice) {
    this.ice = ice;
    this.root = $('hud');
    this.el = {
      coverage: $('hud-coverage'),
      goal: $('hud-goal'),
      coverageBar: $('hud-coverage-bar'),
      time: $('hud-time'),
      efficiency: $('hud-efficiency'),
      water: $('hud-water'),
      minimapPanel: $('hud-minimap-panel'),
      speed: $('hud-speed'),
      conditioner: $('hud-conditioner'),
      brush: $('hud-brush'),
      toast: $('hud-toast'),
    };
    this.visible = true;
    this.lastText = -Infinity;
    this.lastMap = -Infinity;
    this.lastMapClean = -1;
    this.toastTimer = 0;
    this.#initMinimap();
  }

  #initMinimap() {
    this.map = $('hud-minimap');
    const scale = HUD.minimapScale;
    this.mapW = Math.round(2 * RINK.halfLength * scale);
    this.mapH = Math.round(2 * RINK.halfWidth * scale);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.map.width = this.mapW * dpr;
    this.map.height = this.mapH * dpr;
    this.map.style.width = `${this.mapW}px`;
    this.map.style.height = `${this.mapH}px`;
    this.mapCtx = this.map.getContext('2d');
    this.mapCtx.scale(dpr, dpr);

    this.off = document.createElement('canvas');
    this.off.width = this.ice.cols;
    this.off.height = this.ice.rows;
    this.offCtx = this.off.getContext('2d');
    this.offImage = this.offCtx.createImageData(this.ice.cols, this.ice.rows);
    this.offPixels = new Uint32Array(this.offImage.data.buffer);
  }

  setStarted() {
    this.root.classList.remove('hidden-until-start');
  }

  toggleVisible() {
    this.visible = !this.visible;
    this.root.classList.toggle('hidden', !this.visible);
  }

  toast(text) {
    this.el.toast.textContent = text;
    this.el.toast.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.el.toast.classList.remove('show'), 1400);
  }

  update(state, zamboni, now, force = false) {
    if (force || now - this.lastText > 0.1) {
      this.lastText = now;
      const cov = state.coverage * 100;
      this.el.coverage.textContent = (Math.floor(cov * 10 + 1e-6) / 10).toFixed(1);
      this.el.goal.textContent = state.goalLabel;
      this.el.coverageBar.style.width = `${Math.min(cov, 100)}%`;
      this.el.time.textContent = formatTime(state.time);
      this.el.efficiency.textContent = `${Math.round(state.efficiency * 100)}%`;
      this.el.water.textContent = `${Math.ceil(state.water * 100)}%`;
      this.el.water.classList.toggle('warn', state.waterLow);
      this.el.minimapPanel.classList.toggle('hidden', !state.minimap);
      this.el.speed.textContent = Math.round(Math.abs(state.speed) * 3.6);
      const down = state.conditionerDown;
      this.el.conditioner.textContent = down ? 'Conditioner down' : 'Conditioner up';
      this.el.conditioner.classList.toggle('down', down);
      this.el.conditioner.classList.toggle('up', !down);
      this.el.brush.textContent = state.brushOut ? 'Board brush out' : 'Board brush in';
      this.el.brush.classList.toggle('down', state.brushOut);
      this.el.brush.classList.toggle('idle', !state.brushOut);
    }
    if (state.minimap && (force || now - this.lastMap > 1 / HUD.minimapHz)) {
      this.lastMap = now;
      this.#drawMinimap(zamboni, force, state.patchLeft ? this.ice.patchAt : null, now, state.gateOpen);
    }
  }

  #drawMinimap(zamboni, force, patch, now, gateOpen) {
    const ice = this.ice;
    if (force || ice.cleanCount !== this.lastMapClean) {
      this.lastMapClean = ice.cleanCount;
      const px = this.offPixels;
      const littleEndian = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
      const rgba = (r, g, b, a) => (littleEndian ? (a << 24) | (b << 16) | (g << 8) | r : (r << 24) | (g << 16) | (b << 8) | a) >>> 0;
      const used = rgba(53, 81, 112, 255);
      const clean = rgba(83, 225, 234, 255);
      const idle = rgba(26, 42, 62, 255);
      for (let k = 0; k < px.length; k++) {
        px[k] = ice.inside[k] ? (ice.clean[k] ? clean : ice.goal[k] ? used : idle) : 0;
      }
      this.offCtx.putImageData(this.offImage, 0, 0);
    }

    const ctx = this.mapCtx;
    const W = this.mapW;
    const H = this.mapH;
    ctx.clearRect(0, 0, W, H);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.off, 0, 0, W, H);

    const s = HUD.minimapScale;
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = 1.5;
    canvasRoundedRect(ctx, 0.75, 0.75, W - 1.5, H - 1.5, RINK.cornerRadius * s);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,134,142,0.88)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(W / 2, 0);
    ctx.lineTo(W / 2, H);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(138,191,255,0.8)';
    for (const x of [-RINK.blueLineX, RINK.blueLineX]) {
      ctx.beginPath();
      ctx.moveTo((x + RINK.halfLength) * s, 0);
      ctx.lineTo((x + RINK.halfLength) * s, H);
      ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(230,247,255,0.38)';
    const circle = (x, z) => {
      ctx.beginPath();
      ctx.arc(W / 2 + x * s, H / 2 + z * s, RINK.faceoffRadius * s, 0, Math.PI * 2);
      ctx.stroke();
    };
    circle(0, 0);
    for (const x of [-RINK.endFaceoffX, RINK.endFaceoffX]) {
      circle(x, RINK.faceoffZ);
      circle(x, -RINK.faceoffZ);
    }
    if (gateOpen) {
      ctx.fillStyle = '#ffca79';
      ctx.fillRect(0, H / 2 - 1.5 * s, 4, 3 * s);
    }

    if (patch) {
      ctx.strokeStyle = '#ffb347';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(patch.u * W, patch.v * H, 7 + 2 * Math.sin(now * 5), 0, Math.PI * 2);
      ctx.stroke();
    }

    const zx = (zamboni.root.position.x + RINK.halfLength) * s;
    const zz = (zamboni.root.position.z + RINK.halfWidth) * s;
    const h = zamboni.root.rotation.y;
    ctx.save();
    ctx.translate(zx, zz);
    ctx.rotate(-h);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#061326';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -2.2 * s);
    ctx.lineTo(1.5 * s, 1.8 * s);
    ctx.lineTo(0, 1.15 * s);
    ctx.lineTo(-1.5 * s, 1.8 * s);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}

export function renderStars(container, stars) {
  container.innerHTML = '';
  for (let i = 0; i < 5; i++) {
    const span = document.createElement('span');
    span.textContent = '★';
    if (i >= stars) span.className = 'off';
    container.appendChild(span);
  }
}
