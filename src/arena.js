import * as THREE from 'three';
import { RENDER, RINK } from './config.js';
import { roundedRectRingShape } from './rink.js';

export function createLighting(scene) {
  const hemi = new THREE.HemisphereLight(0xe0efff, 0x92b6d2, 0.84);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff6ea, 0.84);
  sun.position.set(6, 22, 5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(RENDER.shadowMapSize, RENDER.shadowMapSize);
  const e = RENDER.shadowExtent;
  Object.assign(sun.shadow.camera, { left: -e, right: e, top: e, bottom: -e, near: 2, far: 50 });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.02;
  sun.shadow.radius = 4;
  sun.shadow.camera.updateProjectionMatrix();
  scene.add(sun);
  scene.add(sun.target);

  for (const x of [-15, 15]) {
    for (const z of [-5, 5]) {
      const spot = new THREE.SpotLight(0xf4f8ff, 170, 0, 0.95, 0.7, 2);
      spot.position.set(x, 14, z);
      spot.target.position.set(x, 0, z);
      scene.add(spot);
      scene.add(spot.target);
    }
  }

  const follow = new THREE.Vector3();
  const offset = sun.position.clone();
  return {
    followTarget(position) {
      follow.set(position.x, 0, position.z);
      sun.target.position.copy(follow);
      sun.position.copy(follow).add(offset);
    },
  };
}

export function prepareArena(arena) {
  const lights = [];
  arena.traverse((o) => {
    if (o.isLight) lights.push(o);
    if (!o.isMesh) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      if (!m) continue;
      if (m.name?.startsWith('Glass')) {
        m.transparent = true;
        m.depthWrite = false;
        if (m.opacity >= 0.99) m.opacity = 0.16;
        m.side = THREE.DoubleSide;
        o.renderOrder = 2;
      }
      if (m.name?.startsWith('LightFixture') && m.emissive) {
        if (m.emissive.getHex() === 0) m.emissive.set(0xffffff);
        m.emissiveIntensity = Math.max(m.emissiveIntensity, 2.5);
      }
    }
  });
  lights.forEach((l) => l.removeFromParent());
  return arena;
}

export function buildFallbackArena() {
  const arena = new THREE.Group();
  arena.name = 'FallbackArena';
  const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.7, ...extra });
  const { halfLength: hx, halfWidth: hz, cornerRadius: r, boardHeight } = RINK;

  const upright = (shape, depth, material, y = 0) => {
    const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 24 });
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.y = y;
    arena.add(mesh);
    return mesh;
  };

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(160, 110), std(0x4a4f57, { roughness: 0.95 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.02;
  arena.add(floor);

  upright(roundedRectRingShape(hx, hz, r, 0.2), 0.25, std(0xe8d24a, { roughness: 0.6 }));
  upright(roundedRectRingShape(hx, hz, r, 0.2), boardHeight - 0.25, std(0xf4f6f8, { roughness: 0.45 }), 0.25);
  upright(roundedRectRingShape(hx, hz, r, 0.24), 0.06, std(0x2d5fae), boardHeight);
  const glass = std(0xcfe6f5, { roughness: 0.05, metalness: 0, transparent: true, opacity: 0.16 });
  glass.name = 'Glass';
  upright(roundedRectRingShape(hx + 0.08, hz + 0.08, r + 0.08, 0.03), 1.8, glass, boardHeight + 0.06);

  const seatColors = [0x2b4f8a, 0x2f5795, 0x29497f];
  const buildStand = (length, rows, rowDepth, rise) => {
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    for (let i = 0; i < rows; i++) {
      shape.lineTo(i * rowDepth, (i + 1) * rise + 1.2);
      shape.lineTo((i + 1) * rowDepth, (i + 1) * rise + 1.2);
    }
    shape.lineTo(rows * rowDepth, 0);
    shape.lineTo(0, 0);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: length, bevelEnabled: false });
    geo.translate(0, 0, -length / 2);
    return geo;
  };
  const standMat = std(seatColors[0], { roughness: 0.8 });
  const standDefs = [
    { length: 58, pos: [0, 0, hz + 2.5], rotY: -Math.PI / 2 },
    { length: 58, pos: [0, 0, -hz - 2.5], rotY: Math.PI / 2 },
    { length: 22, pos: [hx + 2.5, 0, 0], rotY: 0 },
    { length: 22, pos: [-hx - 2.5, 0, 0], rotY: Math.PI },
  ];
  for (const s of standDefs) {
    const mesh = new THREE.Mesh(buildStand(s.length, 14, 0.85, 0.45), standMat);
    mesh.position.set(...s.pos);
    mesh.rotation.y = s.rotY;
    arena.add(mesh);
  }

  const shell = new THREE.Mesh(new THREE.BoxGeometry(110, 24, 76), std(0x272d38, { side: THREE.BackSide, roughness: 0.95 }));
  shell.position.y = 11.9;
  arena.add(shell);

  const fixtureMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 3 });
  fixtureMat.name = 'LightFixture';
  const fixtureGeo = new THREE.BoxGeometry(3, 0.25, 0.8);
  for (let x = -24; x <= 24; x += 8) {
    for (const z of [-8, 0, 8]) {
      const f = new THREE.Mesh(fixtureGeo, fixtureMat);
      f.position.set(x, 15, z);
      arena.add(f);
    }
  }

  const scoreboard = new THREE.Mesh(new THREE.BoxGeometry(4, 2.6, 4), std(0x16191f, { emissive: 0x223355, emissiveIntensity: 0.6 }));
  scoreboard.position.set(0, 11, 0);
  arena.add(scoreboard);

  return arena;
}
