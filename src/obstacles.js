import * as THREE from 'three';
import { RINK } from './config.js';

const KICK = 0.25;
const RAIL = 0.06;

function stadium(o, grow = 0) {
  const r = o.r + grow;
  const angle = Math.atan2(-(o.bz - o.az), o.bx - o.ax);
  const shape = new THREE.Shape();
  shape.absarc(o.bx, -o.bz, r, angle - Math.PI / 2, angle + Math.PI / 2, false);
  shape.absarc(o.ax, -o.az, r, angle + Math.PI / 2, angle + Math.PI * 1.5, false);
  shape.closePath();
  return shape;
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
    for (const o of list) {
      this.#add(stadium(o, 0.03), KICK, 0, this.materials.kick);
      this.#add(stadium(o), RINK.boardHeight - KICK, KICK, this.materials.board);
      this.#add(stadium(o, 0.04), RAIL, RINK.boardHeight, this.materials.rail);
    }
  }

  #add(shape, height, y, material) {
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false, curveSegments: 16 });
    geometry.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.y = y;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }
}
