import * as THREE from 'three';
import { OBSTACLE, RINK } from './config.js';
import { capsuleDistance, roundedRectSignedDistance, solidDistance } from './rink.js';

// Marching-squares segments per corner case, as [from edge, to edge] with the solid on the left.
// Corner bits: 1 low x/low z, 2 high x/low z, 4 high x/high z, 8 low x/high z. Edges: 0 low z, 1 high x, 2 high z, 3 low x.
const SEGMENTS = [
  [], [[0, 3]], [[1, 0]], [[1, 3]], [[2, 1]], [[2, 1], [0, 3]], [[2, 0]], [[2, 3]],
  [[3, 2]], [[0, 2]], [[1, 0], [3, 2]], [[1, 2]], [[3, 1]], [[0, 1]], [[3, 0]], [],
];

function sampleField(list) {
  const cell = OBSTACLE.meshCell;
  const margin = 1;
  const cols = Math.ceil((2 * (RINK.halfLength + margin)) / cell) + 1;
  const rows = Math.ceil((2 * (RINK.halfWidth + margin)) / cell) + 1;
  const x0 = -RINK.halfLength - margin;
  const z0 = -RINK.halfWidth - margin;
  const reach = OBSTACLE.filletRadius * 2.5;
  const values = new Float32Array(cols * rows);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const x = x0 + i * cell;
      const z = z0 + j * cell;
      let nearest = Infinity;
      for (const o of list) nearest = Math.min(nearest, capsuleDistance(o, x, z));
      values[j * cols + i] =
        nearest > reach
          ? 1
          : Math.max(solidDistance(x, z, list), roundedRectSignedDistance(x, z) - OBSTACLE.boardSink, nearest - reach);
    }
  }
  return { values, cols, rows, x0, z0, cell };
}

function outlines({ values, cols, rows, x0, z0, cell }, iso) {
  const next = new Map();
  const points = new Map();
  const crossing = (i, j, edge) => {
    const [ai, aj, bi, bj] = [
      [i, j, i + 1, j],
      [i + 1, j, i + 1, j + 1],
      [i, j + 1, i + 1, j + 1],
      [i, j, i, j + 1],
    ][edge];
    const key = (aj * cols + ai) * 2 + (edge % 2);
    if (!points.has(key)) {
      const a = values[aj * cols + ai] - iso;
      const b = values[bj * cols + bi] - iso;
      const t = a / (a - b);
      points.set(key, new THREE.Vector2(x0 + (ai + (bi - ai) * t) * cell, -(z0 + (aj + (bj - aj) * t) * cell)));
    }
    return key;
  };
  for (let j = 0; j < rows - 1; j++) {
    for (let i = 0; i < cols - 1; i++) {
      const k = j * cols + i;
      const index =
        (values[k] <= iso ? 1 : 0) |
        (values[k + 1] <= iso ? 2 : 0) |
        (values[k + cols + 1] <= iso ? 4 : 0) |
        (values[k + cols] <= iso ? 8 : 0);
      for (const [from, to] of SEGMENTS[index]) next.set(crossing(i, j, from), crossing(i, j, to));
    }
  }

  const loops = [];
  while (next.size) {
    const start = next.keys().next().value;
    const loop = [];
    for (let key = start; next.has(key); ) {
      loop.push(points.get(key));
      const to = next.get(key);
      next.delete(key);
      key = to;
    }
    if (loop.length >= 3) loops.push(new THREE.Shape(loop));
  }
  return loops;
}

export class Obstacles {
  constructor(scene) {
    this.group = new THREE.Group();
    scene.add(this.group);
    const std = (color, roughness) => new THREE.MeshStandardMaterial({ color, roughness });
    this.materials = { kick: std(0xe8d24a, 0.6), board: std(0xf4f6f8, 0.45), rail: std(0x2d5fae, 0.7) };
  }

  set(list) {
    for (const mesh of this.group.children) mesh.geometry.dispose();
    this.group.clear();
    if (!list.length) return;
    const field = sampleField(list);
    const { height, kickHeight, railHeight } = OBSTACLE;
    this.#add(outlines(field, 0.03), kickHeight, 0, this.materials.kick);
    this.#add(outlines(field, 0), height - kickHeight, kickHeight, this.materials.board);
    this.#add(outlines(field, 0.04), railHeight, height, this.materials.rail);
  }

  #add(shapes, height, y, material) {
    const geometry = new THREE.ExtrudeGeometry(shapes, { depth: height, bevelEnabled: false });
    geometry.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.y = y;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }
}
