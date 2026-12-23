import * as THREE from 'three';
import { GATE, OBSTACLE, RINK } from './config.js';

export function roundedRectSignedDistance(x, z, hx = RINK.halfLength, hz = RINK.halfWidth, r = RINK.cornerRadius) {
  const qx = Math.abs(x) - (hx - r);
  const qz = Math.abs(z) - (hz - r);
  const ox = Math.max(qx, 0);
  const oz = Math.max(qz, 0);
  return Math.hypot(ox, oz) + Math.min(Math.max(qx, qz), 0) - r;
}

export function roundedRectNormal(x, z, hx = RINK.halfLength, hz = RINK.halfWidth, r = RINK.cornerRadius) {
  const sx = x < 0 ? -1 : 1;
  const sz = z < 0 ? -1 : 1;
  const qx = Math.abs(x) - (hx - r);
  const qz = Math.abs(z) - (hz - r);
  if (qx > 0 && qz > 0) {
    const len = Math.hypot(qx, qz);
    return { x: (sx * qx) / len, z: (sz * qz) / len };
  }
  return qx > qz ? { x: sx, z: 0 } : { x: 0, z: sz };
}

export function isInsideRink(x, z) {
  return roundedRectSignedDistance(x, z) <= 0;
}

export function roundedRectPath(target, hx, hz, r) {
  target.moveTo(-hx + r, -hz);
  target.lineTo(hx - r, -hz);
  target.absarc(hx - r, -hz + r, r, -Math.PI / 2, 0, false);
  target.lineTo(hx, hz - r);
  target.absarc(hx - r, hz - r, r, 0, Math.PI / 2, false);
  target.lineTo(-hx + r, hz);
  target.absarc(-hx + r, hz - r, r, Math.PI / 2, Math.PI, false);
  target.lineTo(-hx, -hz + r);
  target.absarc(-hx + r, -hz + r, r, Math.PI, Math.PI * 1.5, false);
  return target;
}

export function roundedRectShape(hx, hz, r) {
  return roundedRectPath(new THREE.Shape(), hx, hz, r);
}

export function roundedRectRingShape(innerHx, innerHz, innerR, thickness) {
  const shape = roundedRectShape(innerHx + thickness, innerHz + thickness, innerR + thickness);
  const hole = roundedRectPath(new THREE.Path(), innerHx, innerHz, innerR);
  shape.holes.push(hole);
  return shape;
}

export function canvasRoundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arc(x + w - r, y + r, r, -Math.PI / 2, 0);
  ctx.lineTo(x + w, y + h - r);
  ctx.arc(x + w - r, y + h - r, r, 0, Math.PI / 2);
  ctx.lineTo(x + r, y + h);
  ctx.arc(x + r, y + h - r, r, Math.PI / 2, Math.PI);
  ctx.lineTo(x, y + r);
  ctx.arc(x + r, y + r, r, Math.PI, Math.PI * 1.5);
  ctx.closePath();
}

let obstacles = [];

export function setObstacles(list) {
  obstacles = list;
}

export function capsuleDistance(o, x, z) {
  const dx = o.bx - o.ax;
  const dz = o.bz - o.az;
  const span = dx * dx + dz * dz;
  const t = span ? Math.min(1, Math.max(0, ((x - o.ax) * dx + (z - o.az) * dz) / span)) : 0;
  return Math.hypot(o.ax + dx * t - x, o.az + dz * t - z) - o.r;
}

// Union of two solids that rounds the concave corner where they meet.
function filletUnion(a, b, r) {
  return Math.max(r, Math.min(a, b)) - Math.hypot(Math.max(r - a, 0), Math.max(r - b, 0));
}

// Negative inside boards or obstacles, with filleted joints between them.
export function solidDistance(x, z, list = obstacles) {
  let d = -roundedRectSignedDistance(x, z);
  for (const o of list) d = filletUnion(d, capsuleDistance(o, x, z), OBSTACLE.filletRadius);
  return d;
}

// Negative inside the playable ice, positive inside boards or obstacles.
export function playAreaDistance(x, z, list = obstacles) {
  return list.length ? -solidDistance(x, z, list) : roundedRectSignedDistance(x, z);
}

export function playAreaContact(x, z, gateOpen) {
  const rink = roundedRectSignedDistance(x, z);
  if (gateOpen) {
    const mid = (GATE.corridorBackX + GATE.corridorFrontX) / 2;
    const qx = Math.abs(x - mid) - (GATE.corridorFrontX - GATE.corridorBackX) / 2;
    const qz = Math.abs(z) - GATE.corridorHalfWidth;
    const corridor = Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0);
    if (corridor < rink) {
      return qx > qz
        ? { distance: corridor, x: x < mid ? -1 : 1, z: 0, boards: false }
        : { distance: corridor, x: 0, z: z < 0 ? -1 : 1, boards: false };
    }
  }
  const n = roundedRectNormal(x, z);
  const boards = { distance: rink, x: n.x, z: n.z, boards: true };
  if (!obstacles.length) return boards;
  const distance = playAreaDistance(x, z);
  if (distance <= rink + 1e-4) return boards;
  const e = 0.02;
  const gx = playAreaDistance(x + e, z) - playAreaDistance(x - e, z);
  const gz = playAreaDistance(x, z + e) - playAreaDistance(x, z - e);
  const len = Math.hypot(gx, gz) || 1;
  return { distance, x: gx / len, z: gz / len, boards: true };
}
