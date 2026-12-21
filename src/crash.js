import * as THREE from 'three';
import { DecalGeometry } from 'three/addons/geometries/DecalGeometry.js';
import { roundedRectSignedDistance } from './rink.js';

function texture(size, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  draw(canvas.getContext('2d'));
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

// Broken rings tie adjacent fracture lines together on the safety glass.
function fracture(glass) {
  return texture(512, (ctx) => {
    ctx.translate(256, 256);
    const bruise = ctx.createRadialGradient(0, 0, 0, 0, 0, 135);
    bruise.addColorStop(0, glass ? '#ffffffee' : '#0c1932ee');
    bruise.addColorStop(1, glass ? '#ddfaff00' : '#33405600');
    ctx.fillStyle = bruise;
    ctx.fillRect(-135, -135, 270, 270);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const rays = glass ? 19 : 11;
    const rings = Array.from({ length: 8 }, () => []);
    for (let i = 0; i < rays; i++) {
      const a = (i + Math.random() * 0.55) * 2 * Math.PI / rays;
      const length = 150 + Math.random() * 95;
      let prev = [0, 0];
      for (let j = 0; j < rings.length; j++) {
        const r = length * ((j + 1) / rings.length) ** 1.4;
        const angle = a + (Math.random() - 0.5) * 0.21;
        const point = [r * Math.cos(angle), r * Math.sin(angle)];
        rings[j].push(point);
        ctx.beginPath();
        ctx.moveTo(...prev);
        ctx.lineTo(...point);
        if (j > 2 && Math.random() < 0.28) {
          ctx.lineTo(point[0] + 27 * Math.cos(a + 0.7), point[1] + 27 * Math.sin(a + 0.7));
        }
        ctx.strokeStyle = glass ? '#e9fcff' : '#132033';
        ctx.lineWidth = (glass ? 4 : 9) * (1 - j * 0.11);
        ctx.stroke();
        prev = point;
      }
    }
    if (!glass) return;
    ctx.lineWidth = 1.6;
    for (const ring of rings.slice(0, 6)) {
      ring.forEach((point, i) => {
        if (Math.random() < 0.35) return;
        ctx.beginPath();
        ctx.moveTo(...point);
        ctx.lineTo(...ring[(i + 1) % rays]);
        ctx.stroke();
      });
    }
  });
}

function smokeTexture() {
  return texture(128, (ctx) => {
    for (let i = 0; i < 55; i++) {
      const angle = i * 2.4;
      const dist = 37 * Math.random();
      const x = 64 + dist * Math.cos(angle);
      const y = 64 + dist * Math.sin(angle);
      const puff = ctx.createRadialGradient(x, y, 0, x, y, 16 + Math.random() * 11);
      puff.addColorStop(0, y < 58 ? '#abb5c1ad' : '#475161ad');
      puff.addColorStop(1, '#60697800');
      ctx.fillStyle = puff;
      ctx.fillRect(x - 28, y - 28, 56, 56);
    }
  });
}

export class BoardCrash {
  constructor(scene, vehicle) {
    this.scene = scene;
    this.vehicle = vehicle;
    this.camera = new THREE.PerspectiveCamera(43, 1, 0.08, 200);
    this.effects = new THREE.Group();
    this.effects.name = 'BoardCrash';
    this.effects.visible = false;
    scene.add(this.effects);
    this.active = false;
  }

  resize(w, h, portrait) {
    this.camera.zoom = portrait ? Math.min(w / h * 0.71, 0.445) : Math.min(w / h * 0.46, 0.91);
    this.offsetX = portrait ? 0 : -w * (w < 900 ? 0.23 : 0.18);
    this.offsetY = portrait ? h * 0.22 : 0;
    this.camera.setViewOffset(w, h, this.offsetX, this.offsetY, w, h);
  }

  start(hit, time) {
    this.active = true;
    this.started = time;
    const { x, z, nx, nz } = hit;
    const vehicle = this.vehicle;
    vehicle.vx = vehicle.vz = vehicle.speed = vehicle.longAccel = vehicle.latAccel = 0;
    vehicle.prev = { x: vehicle.x, z: vehicle.z, heading: vehicle.heading };
    this.folds = [];
    vehicle.body.traverse((part) => {
      const index = part.morphTargetDictionary?.Crumple;
      if (index !== undefined) this.folds.push({ part, index });
    });

    // Local +Z points back onto the ice and +X runs along the boards.
    this.effects.position.set(x, 0, z);
    this.effects.rotation.y = Math.atan2(-nx, -nz);
    this.effects.updateMatrixWorld();
    this.effects.visible = true;
    this.normal = new THREE.Vector3(nx, 0, nz);
    const forward = vehicle.forward();
    const along = nx * forward.z - nz * forward.x;
    const side = along < -0.05 ? -1 : 1;
    this.eye = new THREE.Vector3(side * 5.9, 3.55, 2.95);
    this.target = new THREE.Vector3(-along * 0.8, 1.33, 2.5);
    this.effects.localToWorld(this.eye);
    this.effects.localToWorld(this.target);

    // Keep the mark flush with curved boards, including the transition to a straight.
    const panel = new THREE.PlaneGeometry(2.45, 0.8, 24, 1);
    const vertices = panel.attributes.position;
    for (let i = 0; i < vertices.count; i++) {
      const u = vertices.getX(i);
      vertices.setZ(i, 0.025 + roundedRectSignedDistance(x - nz * u, z + nx * u));
    }
    panel.translate(0, 0.6, 0);
    this.mark(panel, false);
    // Project only onto real panes so cracks stop at the open space over the gate.
    const glass = this.scene.getObjectByName('Glass');
    if (glass?.isMesh) {
      const center = new THREE.Vector3(x, 1.64, z);
      const decal = new DecalGeometry(glass, center, this.effects.rotation, new THREE.Vector3(2.4, 2.05, 0.4));
      decal.applyMatrix4(this.effects.matrixWorld.clone().invert());
      this.mark(decal, true);
    }

    this.smokeMap = smokeTexture();
    this.smoke = Array.from({ length: 12 }, () => {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.smokeMap, depthWrite: false }));
      sprite.renderOrder = 4;
      vehicle.root.add(sprite);
      return sprite;
    });

    this.burst();
  }

  burst() {
    const shard = new THREE.OctahedronGeometry();
    const vertices = shard.attributes.position;
    for (let i = 0; i < vertices.count; i++) {
      if (vertices.getZ(i) === 1) vertices.setXYZ(i, -0.6, 0, 0.5);
    }
    shard.computeVertexNormals();
    this.chips = new THREE.InstancedMesh(shard, new THREE.MeshStandardMaterial(), 46);
    this.chips.frustumCulled = false;
    this.chips.castShadow = true;
    this.effects.add(this.chips);
    const paint = [0xe1faff, 0x163566, 0xffb422, 0xe7f9ff, 0x3384a2];
    this.fragments = Array.from({ length: this.chips.count }, (_, i) => {
      this.chips.setColorAt(i, new THREE.Color(paint[i % paint.length]));
      const vy = Math.random() * 4;
      return {
        vx: (Math.random() - 0.5) * 7, vy, vz: 1.1 + Math.random() * 2.4,
        size: 0.035 + 0.075 * Math.random(),
        land: (vy + Math.sqrt(vy * vy + 19.6)) / 9.8,
      };
    });
  }

  mark(geometry, glass) {
    const mark = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
      map: fracture(glass), transparent: true, depthWrite: false, side: THREE.DoubleSide,
    }));
    mark.renderOrder = 3;
    this.effects.add(mark);
  }

  update(time, reducedMotion) {
    const t = reducedMotion ? 2.5 : time - this.started;
    const crush = Math.min(1, t * 7);
    for (const { part, index } of this.folds) part.morphTargetInfluences[index] = crush;
    const recoil = 1 - Math.max(0, 1 - t / 0.75) ** 3;
    this.vehicle.root.position.addScaledVector(this.normal, 0.34 - 1.0 * recoil);
    this.vehicle.body.rotateX(-0.12 * Math.sin(t * 19) * Math.exp(-5 * t));
    this.camera.position.lerpVectors(this.target, this.eye, 0.8 + 0.2 * recoil);
    this.camera.position.y += 0.11 * Math.sin(48 * t) * Math.exp(-6 * t);
    this.camera.lookAt(this.target);
    // Start centered on the impact, then make room for the score card.
    const pan = THREE.MathUtils.smoothstep(t, 0.16, 0.95);
    const view = this.camera.view;
    if (pan < 1 || view.offsetX !== this.offsetX || view.offsetY !== this.offsetY) {
      view.offsetX = this.offsetX * pan;
      view.offsetY = this.offsetY * pan;
      this.camera.updateProjectionMatrix();
    }

    this.smoke.forEach((sprite, i) => {
      const age = (t - i * 0.18) % 2.16;
      sprite.visible = age > 0;
      if (!sprite.visible) return;
      const progress = age / 2.16;
      sprite.position.set(0.18 * Math.sin(age * 3 + i), 1.77 + 1.05 * age, -0.85 + 0.19 * age * age);
      sprite.scale.setScalar(0.4 + age * 0.8);
      sprite.material.rotation = i + age * 0.55;
      sprite.material.opacity = 0.85 * Math.min(age * 6, 1) * (1 - progress ** 2);
    });

    if (this.fragments.length) this.updateChips(t);
  }

  updateChips(t) {
    const chip = new THREE.Object3D();
    let settled = true;
    this.fragments.forEach(({ vx, vy, vz, size, land }, i) => {
      // Free fall from the rail, one low bounce, then a short slide on the ice.
      const flight = Math.min(t, land);
      const slide = Math.min(0.6, t - flight);
      if (slide < 0.6) settled = false;
      const bounce = Math.max(0, slide * (1.4 - 4.9 * slide));
      const travel = flight + slide * (0.6 - slide * 0.5);
      chip.position.set(vx * travel, 1.015 + vy * flight - 4.9 * flight ** 2 + bounce, vz * travel + 0.04);
      chip.rotation.set(12 * flight * (1 - flight / land), i + 8 * travel, 5 * bounce);
      chip.scale.set(size, 0.015, 0.52 * size);
      chip.updateMatrix();
      this.chips.setMatrixAt(i, chip.matrix);
    });
    this.chips.instanceMatrix.needsUpdate = true;
    if (settled) this.fragments.length = 0;
  }

  clear() {
    if (!this.active) return;
    this.active = this.effects.visible = false;
    for (const { part, index } of this.folds) part.morphTargetInfluences[index] = 0;
    for (const sprite of this.smoke) {
      sprite.removeFromParent();
      sprite.material.dispose();
    }
    this.smokeMap.dispose();
    for (const mesh of this.effects.children) {
      mesh.geometry.dispose();
      mesh.material.map?.dispose();
      mesh.material.dispose();
    }
    this.chips.dispose();
    this.effects.clear();
  }
}
