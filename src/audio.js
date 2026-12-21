import { VEHICLE } from './config.js';

function noiseBuffer(ctx, seconds, brown) {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    if (brown) {
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.5;
    } else {
      data[i] = white;
    }
  }
  return buffer;
}

export class GameAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.paused = false;
    this.volume = 0.8;
  }

  get #gain() {
    return this.muted || this.paused ? 0 : this.volume;
  }

  #applyGain() {
    if (this.ctx) this.master.gain.setTargetAtTime(this.#gain, this.ctx.currentTime, 0.1);
  }

  setVolume(volume) {
    this.volume = volume;
    this.#applyGain();
  }

  setPaused(paused) {
    this.paused = paused;
    this.#applyGain();
  }

  start() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;

    this.master = ctx.createGain();
    this.master.gain.value = this.#gain;
    this.master.connect(ctx.destination);

    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 260;
    engineFilter.Q.value = 0.8;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0.0;
    engineFilter.connect(this.engineGain).connect(this.master);
    this.engineOscs = [
      { osc: ctx.createOscillator(), type: 'sawtooth', mul: 1, level: 0.5 },
      { osc: ctx.createOscillator(), type: 'sine', mul: 2, level: 0.6 },
      { osc: ctx.createOscillator(), type: 'triangle', mul: 0.5, level: 0.5 },
    ];
    for (const e of this.engineOscs) {
      e.osc.type = e.type;
      e.osc.frequency.value = 38 * e.mul;
      const g = ctx.createGain();
      g.gain.value = e.level;
      e.osc.connect(g).connect(engineFilter);
      e.osc.start();
    }

    const white = noiseBuffer(ctx, 3, false);
    const hiss = ctx.createBufferSource();
    hiss.buffer = white;
    hiss.loop = true;
    const hissFilter = ctx.createBiquadFilter();
    hissFilter.type = 'bandpass';
    hissFilter.frequency.value = 1800;
    hissFilter.Q.value = 0.6;
    const scrape = ctx.createBiquadFilter();
    scrape.type = 'lowpass';
    scrape.frequency.value = 500;
    this.hissGain = ctx.createGain();
    this.hissGain.gain.value = 0;
    hiss.connect(hissFilter).connect(this.hissGain);
    const scrapeGain = ctx.createGain();
    scrapeGain.gain.value = 0.8;
    hiss.connect(scrape).connect(scrapeGain).connect(this.hissGain);
    this.hissGain.connect(this.master);
    hiss.start();

    const room = ctx.createBufferSource();
    room.buffer = noiseBuffer(ctx, 4, true);
    room.loop = true;
    const roomFilter = ctx.createBiquadFilter();
    roomFilter.type = 'lowpass';
    roomFilter.frequency.value = 220;
    const roomGain = ctx.createGain();
    roomGain.gain.value = 0.05;
    room.connect(roomFilter).connect(roomGain).connect(this.master);
    room.start();
  }

  setMuted(muted) {
    this.muted = muted;
    this.#applyGain();
  }

  update(speed, resurfacing) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const n = Math.min(Math.abs(speed) / VEHICLE.maxForwardSpeed, 1);
    const base = 36 + n * 22;
    for (const e of this.engineOscs) e.osc.frequency.setTargetAtTime(base * e.mul, t, 0.25);
    this.engineGain.gain.setTargetAtTime(0.05 + n * 0.05, t, 0.3);
    this.hissGain.gain.setTargetAtTime(resurfacing ? 0.025 + n * 0.025 : 0, t, 0.25);
  }

  thump(strength) {
    if (!this.ctx || strength < 0.4) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(90, t);
    osc.frequency.exponentialRampToValueAtTime(45, t + 0.25);
    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.min(0.25, 0.06 * strength), t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.4);
  }
}
