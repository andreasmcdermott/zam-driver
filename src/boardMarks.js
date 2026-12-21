import * as THREE from 'three';
import { BOARD_MARKS } from './config.js';

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

export class BoardMarks {
  constructor(scene) {
    const plane = new THREE.PlaneGeometry(1, 1);
    this.scrapes = new THREE.InstancedMesh(
      plane,
      new THREE.MeshStandardMaterial({ roughness: 0.9, transparent: true, opacity: 0.8, depthWrite: false }),
      BOARD_MARKS.maxScrapes,
    );
    this.dents = new THREE.InstancedMesh(
      plane,
      new THREE.MeshStandardMaterial({ map: dentTexture(), roughness: 0.9, transparent: true, depthWrite: false }),
      BOARD_MARKS.maxDents,
    );
    for (const mesh of [this.scrapes, this.dents]) {
      mesh.frustumCulled = false;
      mesh.renderOrder = 1;
      scene.add(mesh);
    }
    this.clear();
  }

  clear() {
    this.scrapes.count = 0;
    this.dents.count = 0;
    this.nextScrape = 0;
    this.nextDent = 0;
    this.lastScrape = null;
  }

  addScrape(x, z, nx, nz) {
    const last = this.lastScrape;
    const moved = last ? Math.hypot(x - last.x, z - last.z) : Infinity;
    if (moved < BOARD_MARKS.scrapeSpacing) return;
    this.lastScrape = { x, z };
    const length = Math.min(moved, BOARD_MARKS.scrapeSpacing * 2) + 0.06;
    for (const streak of BOARD_MARKS.streaks) {
      const jitter = (Math.random() - 0.5) * streak.jitter;
      this.#place(this.scrapes, this.nextScrape, x, streak.height + jitter, z, nx, nz, length, streak.thickness);
      this.scrapes.setColorAt(this.nextScrape % BOARD_MARKS.maxScrapes, _color.set(streak.color));
      this.nextScrape++;
    }
    this.scrapes.count = Math.min(this.nextScrape, BOARD_MARKS.maxScrapes);
    this.scrapes.instanceColor.needsUpdate = true;
  }

  addDent(x, z, nx, nz, size) {
    this.#place(this.dents, this.nextDent, x, BOARD_MARKS.dentHeight, z, nx, nz, size * 1.5, size);
    this.nextDent++;
    this.dents.count = Math.min(this.nextDent, BOARD_MARKS.maxDents);
  }

  #place(mesh, index, x, y, z, nx, nz, width, height) {
    const off = BOARD_MARKS.surfaceOffset;
    _dummy.position.set(x - nx * off, y, z - nz * off);
    _dummy.lookAt(x - nx, y, z - nz);
    _dummy.scale.set(width, height, 1);
    _dummy.updateMatrix();
    mesh.setMatrixAt(index % mesh.instanceMatrix.count, _dummy.matrix);
    mesh.instanceMatrix.needsUpdate = true;
  }
}

function dentTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const smudge = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  smudge.addColorStop(0, 'rgba(25, 30, 40, 0.85)');
  smudge.addColorStop(0.45, 'rgba(35, 60, 120, 0.45)');
  smudge.addColorStop(1, 'rgba(35, 60, 120, 0)');
  ctx.fillStyle = smudge;
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = 'rgba(15, 18, 24, 0.9)';
  ctx.lineCap = 'round';
  for (let i = 0; i < 11; i++) {
    let angle = (i / 11) * Math.PI * 2 + Math.sin(i * 7.3) * 0.3;
    let x = size / 2;
    let y = size / 2;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let step = 0; step < 5; step++) {
      angle += Math.sin(i * 3.1 + step * 2.7) * 0.5;
      x += Math.cos(angle) * (14 + 6 * Math.sin(i + step));
      y += Math.sin(angle) * (14 + 6 * Math.sin(i + step));
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
