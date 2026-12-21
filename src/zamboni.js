import * as THREE from 'three';
import { ICE, VEHICLE } from './config.js';
import { playAreaContact } from './rink.js';

const AXES = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _e = new THREE.Euler();
const _v = new THREE.Vector3();

function approach(value, target, delta) {
  return value < target ? Math.min(value + delta, target) : Math.max(value - delta, target);
}

function lerpAngle(a, b, t) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

function findNode(root, name) {
  const exact = root.getObjectByName(name);
  if (exact) return exact;
  const lower = name.toLowerCase();
  let found = null;
  root.traverse((o) => {
    if (!found && o.name && o.name.toLowerCase().startsWith(lower)) found = o;
  });
  return found;
}

// The overhead lights cast a broad, soft shadow. Add the tighter contact
// under the tires and conditioner in a single transparent draw call.
function contactShadow() {
  const size = 128;
  const rgba = new Uint8Array(size * size * 4).fill(255);
  for (let i = 0; i < size * size; i++) {
    const x = Math.abs((((i % size) + 0.5) / size - 0.5) * 4);
    const z = (0.5 - (Math.floor(i / size) + 0.5) / size) * 6;
    const chassis = Math.max(0, 1 - Math.hypot(x / 1.64, z / 2.84));
    const tire = Math.max(0, 1 - Math.hypot((x - 0.88) / 0.43, (Math.abs(z) - 1.05) / 0.58));
    const towel = Math.max(0, 1 - Math.hypot(x / 1.4, (z - 2.1) / 0.46));
    rgba[i * 4 + 3] = 255 * Math.min(0.9, 0.54 * chassis + 0.68 * tire + 0.58 * towel);
  }
  const map = new THREE.DataTexture(rgba, size, size);
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(4, 6),
    new THREE.MeshBasicMaterial({ color: 0x07172e, map, transparent: true, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.003;
  return shadow;
}

export class Zamboni {
  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'ZamboniRoot';
    this.root.add(contactShadow());

    this.x = 0;
    this.z = 0;
    this.heading = 0;
    this.vx = 0;
    this.vz = 0;
    this.speed = 0;
    this.steer = 0;
    this.yawRate = 0;
    this.prev = { x: 0, z: 0, heading: 0 };
    this.longAccel = 0;
    this.latAccel = 0;
    this.lastImpact = 0;
    this.contact = false;
    this.distance = 0;

    this.tiltPitch = 0;
    this.tiltRoll = 0;
    this.wheelAngle = 0;

    this.wheelbase = VEHICLE.defaultWheelbase;
    this.wheelRadius = VEHICLE.defaultWheelRadius;
    this.conditionerLocal = new THREE.Vector3(...VEHICLE.defaultConditioner);
    this.brushParts = [];
    this.levers = [];
    this.gauges = [];
    this.wallHit = null;
    this.readings = { speed: 0, water: 1, snow: 0 };
    this.slip = 0;
    this.conditionerDown = false;
    this.gateOpen = false;
    this.brushAngle = 0;
    this.brushReach = 0;
    this.brushLocal = { x: VEHICLE.defaultBrush[0], z: VEHICLE.defaultBrush[1] };
    this.eyeAnchor = new THREE.Object3D();
    this.model = null;
  }

  setModel(model) {
    if (this.model) this.root.remove(this.model);
    this.eyeAnchor.removeFromParent();
    this.model = model;

    const lights = [];
    model.traverse((o) => {
      if (o.isLight) lights.push(o);
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    lights.forEach((l) => l.removeFromParent());

    this.root.position.set(0, 0, 0);
    this.root.rotation.set(0, 0, 0);
    this.root.add(model);
    this.root.updateMatrixWorld(true);
    const rootQuat = new THREE.Quaternion();

    const toRootLocal = (node) => this.root.worldToLocal(node.getWorldPosition(new THREE.Vector3()));

    this.body = findNode(model, 'Body') || model;
    this.bodyRest = { position: this.body.position.clone(), quaternion: this.body.quaternion.clone() };

    this.wheels = [];
    const front = [];
    const rear = [];
    for (const name of ['Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR']) {
      const node = findNode(model, name);
      if (!node) continue;
      const isFront = name.includes('_F');
      const local = toRootLocal(node);
      (isFront ? front : rear).push(local.z);
      if (this.wheels.length === 0) {
        const size = new THREE.Box3().setFromObject(node).getSize(_v);
        const r = Math.max(size.y, 0.1) / 2;
        if (r > 0.1 && r < 1.2) this.wheelRadius = r;
      }
      let pivot = null;
      if (isFront && node.parent) {
        pivot = new THREE.Group();
        pivot.name = `${name}_Pivot`;
        node.parent.add(pivot);
        pivot.position.copy(node.position);
        node.position.set(0, 0, 0);
        pivot.add(node);
      }
      this.wheels.push({ node, pivot, rest: node.quaternion.clone() });
    }
    if (front.length && rear.length) {
      const avg = (a) => a.reduce((s, v) => s + v, 0) / a.length;
      const wb = Math.abs(avg(rear) - avg(front));
      if (wb > 0.8 && wb < 5) this.wheelbase = wb;
    }

    this.steeringWheel = findNode(model, 'SteeringWheel');
    this.steeringRest = this.steeringWheel?.quaternion.clone();

    this.beacon = findNode(model, 'Beacon');
    this.beaconRest = this.beacon?.quaternion.clone();
    this.beaconMaterials = [];
    this.beacon?.traverse((o) => {
      if (o.isMesh && o.material?.emissive) {
        o.material = o.material.clone();
        this.beaconMaterials.push({ mat: o.material, base: o.material.emissiveIntensity || 1 });
      }
    });
    this.beaconLight?.removeFromParent();
    this.beaconLight = new THREE.PointLight(0xffa340, 0, 14, 2);
    const beaconPos = this.beacon ? toRootLocal(this.beacon) : new THREE.Vector3(0, 2.6, 0.8);
    this.beaconLight.position.copy(beaconPos).add(new THREE.Vector3(0, 0.25, 0));
    this.root.add(this.beaconLight);

    this.brushParts = ['BoardBrush', 'BoardBrushArm']
      .map((name) => findNode(model, name))
      .filter(Boolean)
      .map((node) => ({ node, restX: node.position.x, spins: node.name === 'BoardBrush' }));
    const brush = this.brushParts.find((p) => p.spins);
    if (brush) this.brushLocal = { x: brush.restX, z: brush.node.position.z };

    this.levers = [
      { node: findNode(model, 'Lever_Conditioner'), engaged: () => this.conditionerDown },
      { node: findNode(model, 'Lever_Brush'), engaged: () => this.brushOut },
    ].filter((lever) => lever.node);
    for (const lever of this.levers) lever.node.rotation.x = VEHICLE.leverThrow;
    this.gauges = Object.entries({ Gauge_Speed: 'speed', Gauge_Water: 'water', Gauge_Snow: 'snow' })
      .map(([name, reading]) => ({ node: findNode(model, name), reading, shown: 0 }))
      .filter((gauge) => gauge.node)
      .map((gauge) => ({ ...gauge, rest: gauge.node.quaternion.clone() }));

    const mount = findNode(model, 'CameraMount');
    if (mount && mount.parent) {
      mount.parent.add(this.eyeAnchor);
      this.eyeAnchor.position.copy(mount.position);
      const parentQuat = mount.parent.getWorldQuaternion(new THREE.Quaternion());
      this.eyeAnchor.quaternion.copy(parentQuat.invert().multiply(rootQuat));
    } else {
      this.root.add(this.eyeAnchor);
      this.eyeAnchor.position.set(...VEHICLE.defaultCameraMount);
    }

    const cond = findNode(model, 'Conditioner');
    if (cond) this.conditionerLocal.copy(toRootLocal(cond));
    else this.conditionerLocal.set(...VEHICLE.defaultConditioner);

    this.applyPose(1);
  }

  reset(x, z, heading) {
    this.brushOut = false;
    this.brushExtension = 0;
    this.brushReach = 0;
    this.x = x;
    this.z = z;
    this.heading = heading;
    this.vx = 0;
    this.vz = 0;
    this.speed = 0;
    this.steer = 0;
    this.yawRate = 0;
    this.longAccel = 0;
    this.latAccel = 0;
    this.tiltPitch = 0;
    this.tiltRoll = 0;
    this.distance = 0;
    this.prev = { x, z, heading };
    this.applyPose(1);
  }

  teleport(x, z, heading) {
    const distance = this.distance;
    this.reset(x, z, heading);
    this.distance = distance;
  }

  conditionerWorld(x = this.x, z = this.z, heading = this.heading) {
    const c = Math.cos(heading);
    const s = Math.sin(heading);
    const lx = this.conditionerLocal.x;
    const lz = this.conditionerLocal.z;
    return { x: x + lx * c + lz * s, z: z - lx * s + lz * c };
  }

  forward(heading = this.heading) {
    return { x: -Math.sin(heading), z: -Math.cos(heading) };
  }

  step(dt, keys) {
    const V = VEHICLE;
    this.prev.x = this.x;
    this.prev.z = this.z;
    this.prev.heading = this.heading;

    const fx = -Math.sin(this.heading);
    const fz = -Math.cos(this.heading);
    const rx = -fz;
    const rz = fx;
    let s = this.vx * fx + this.vz * fz;
    let l = this.vx * rx + this.vz * rz;
    const before = s;

    this.brushExtension = approach(this.brushExtension, this.brushOut ? 1 : 0, V.brushExtendRate * dt);

    const fwd = keys.forward && !keys.back;
    const back = keys.back && !keys.forward;
    if (keys.brake) {
      s = approach(s, 0, V.handbrakeDeceleration * dt);
    } else if (fwd) {
      if (s < 0) s = approach(s, 0, V.reverseInputBrakeDeceleration * dt);
      else s += V.acceleration * (1 - 0.6 * (s / V.maxForwardSpeed) ** 2) * dt;
    } else if (back) {
      if (s > 0) s = approach(s, 0, V.reverseInputBrakeDeceleration * dt);
      else s -= V.reverseAcceleration * dt;
    } else {
      s = approach(s, 0, V.coastDeceleration * dt);
    }
    s = Math.min(Math.max(s, -V.maxReverseSpeed), V.maxForwardSpeed);

    const steerInput = (keys.left ? 1 : 0) - (keys.right ? 1 : 0);
    const maxSteer = V.maxSteerAngle * (1 - (V.steerSpeedReduction * Math.abs(s)) / V.maxForwardSpeed);
    this.steer = approach(this.steer, steerInput * maxSteer, (steerInput ? V.steerRate : V.steerReturnRate) * dt);

    const grip = keys.brake ? V.handbrakeGripAccel : V.gripAccel;
    l = approach(l, 0, Math.min(V.lateralGrip * Math.abs(l), grip) * dt);
    this.slip = Math.abs(l);
    this.yawRate = ((s * Math.tan(this.steer)) / this.wheelbase) * (keys.brake ? V.handbrakeYawBoost : 1);
    this.heading += this.yawRate * dt;

    this.vx = s * fx + l * rx;
    this.vz = s * fz + l * rz;
    this.x += this.vx * dt;
    this.z += this.vz * dt;

    this.lastImpact = 0;
    this.#collide(dt);

    const nfx = -Math.sin(this.heading);
    const nfz = -Math.cos(this.heading);
    this.speed = this.vx * nfx + this.vz * nfz;
    this.longAccel = (this.speed - before) / dt;
    this.latAccel = this.speed * this.yawRate;
    this.distance += Math.hypot(this.x - this.prev.x, this.z - this.prev.z);
  }

  #collide(dt) {
    const V = VEHICLE;
    const R = V.collisionRadius;
    this.contact = false;
    this.wallHit = null;
    for (let iter = 0; iter < 2; iter++) {
      const sh = Math.sin(this.heading);
      const ch = Math.cos(this.heading);
      for (const o of V.collisionOffsets) {
        const cx = this.x + o * sh;
        const cz = this.z + o * ch;
        const hit = playAreaContact(cx, cz, this.gateOpen);
        if (hit.distance > -R) {
          const touch = { x: cx - hit.x * hit.distance, z: cz - hit.z * hit.distance, nx: hit.x, nz: hit.z, boards: hit.boards };
          const speedInto = this.#resolve(hit.x, hit.z, hit.distance + R);
          if (!this.wallHit || speedInto > this.wallHit.speed) this.wallHit = { ...touch, speed: speedInto };
        }
      }
    }
    if (this.contact) {
      const bleed = Math.max(0, 1 - V.wallSpeedBleed * dt);
      this.vx *= bleed;
      this.vz *= bleed;
    }
    this.#springBrush(dt);
  }

  #springBrush(dt) {
    const V = VEHICLE;
    const c = Math.cos(this.heading);
    const s = Math.sin(this.heading);
    const { x: lx, z: lz } = this.brushLocal;
    const px = this.x + lx * c + lz * s;
    const pz = this.z - lx * s + lz * c;

    let room = V.brushReach * this.brushExtension;
    for (let i = 0; i < 3 && room > 0; i++) {
      const hit = playAreaContact(px - c * room, pz + s * room, this.gateOpen);
      const overlap = hit.distance + V.brushDiscRadius;
      if (overlap <= 0) break;
      const outward = Math.max(0.3, -c * hit.x + s * hit.z);
      room = Math.max(0, room - overlap / outward);
    }
    this.brushReach = room < this.brushReach ? room : approach(this.brushReach, room, V.brushSpringRate * dt);
  }

  get brushCleanReach() {
    if (this.brushReach < 0.02) return 0;
    return Math.max(0, -this.brushLocal.x + this.brushReach + VEHICLE.brushDiscRadius - ICE.stripeWidth / 2);
  }

  #resolve(nx, nz, depth) {
    this.contact = true;
    this.x -= nx * depth;
    this.z -= nz * depth;
    const vn = this.vx * nx + this.vz * nz;
    if (vn > 0) {
      this.vx -= nx * vn * (1 + VEHICLE.wallRestitution);
      this.vz -= nz * vn * (1 + VEHICLE.wallRestitution);
      this.lastImpact = Math.max(this.lastImpact, vn);
    }
    return Math.max(vn, 0);
  }

  applyPose(alpha) {
    this.root.position.set(
      this.prev.x + (this.x - this.prev.x) * alpha,
      0,
      this.prev.z + (this.z - this.prev.z) * alpha,
    );
    this.root.rotation.set(0, lerpAngle(this.prev.heading, this.heading, alpha), 0);
  }

  updateVisuals(alpha, frameDt, time) {
    const V = VEHICLE;
    this.applyPose(alpha);

    const k = 1 - Math.exp(-V.tiltSmoothing * frameDt);
    const clamp = (v) => Math.min(Math.max(v, -V.maxTilt), V.maxTilt);
    this.tiltPitch += (clamp(V.pitchPerAccel * this.longAccel) - this.tiltPitch) * k;
    this.tiltRoll += (clamp(-V.rollPerLateralAccel * this.latAccel) - this.tiltRoll) * k;

    if (this.body) {
      const speedFactor = 0.5 + Math.abs(this.speed) / V.maxForwardSpeed;
      const vib = V.vibrationAmplitude * speedFactor * (Math.sin(time * 47) + 0.5 * Math.sin(time * 73 + 1.3));
      this.body.position.copy(this.bodyRest.position);
      this.body.position.y += vib;
      _e.set(this.tiltPitch, 0, this.tiltRoll);
      this.body.quaternion.setFromEuler(_e).multiply(this.bodyRest.quaternion);
    }

    this.wheelAngle += (this.speed / this.wheelRadius) * frameDt;
    for (const w of this.wheels) {
      _q.setFromAxisAngle(AXES.x, -this.wheelAngle * V.wheelSpinSign);
      w.node.quaternion.copy(w.rest).multiply(_q);
      if (w.pivot) w.pivot.rotation.y = this.steer;
    }

    if (this.steeringWheel) {
      _q2.setFromAxisAngle(AXES[V.steeringWheelAxis] || AXES.y, this.steer * V.steeringWheelRatio * V.steeringWheelSign);
      this.steeringWheel.quaternion.copy(this.steeringRest).multiply(_q2);
    }

    if (this.brushReach > 0) this.brushAngle += V.brushSpinRate * this.brushExtension * frameDt;
    for (const part of this.brushParts) {
      part.node.position.x = part.restX - this.brushReach;
      if (part.spins) part.node.rotation.y = this.brushAngle;
    }

    for (const lever of this.levers) {
      const target = lever.engaged() ? -V.leverThrow : V.leverThrow;
      lever.node.rotation.x = approach(lever.node.rotation.x, target, V.leverRate * frameDt);
    }

    this.readings.speed = Math.abs(this.speed) / V.maxForwardSpeed;
    for (const gauge of this.gauges) {
      const value = Math.min(Math.max(this.readings[gauge.reading], 0), 1);
      gauge.shown += (value - gauge.shown) * (1 - Math.exp(-V.gaugeSmoothing * frameDt));
      _q.setFromAxisAngle(AXES.y, V.gaugeSweep * (0.5 - gauge.shown));
      gauge.node.quaternion.copy(gauge.rest).multiply(_q);
    }

    const pulse = 0.5 + 0.5 * Math.sin(time * 3.2);
    this.beaconLight.intensity = 1.5 + 4 * pulse;
    for (const b of this.beaconMaterials) b.mat.emissiveIntensity = b.base * (0.5 + pulse);
    if (this.beacon) {
      _q.setFromAxisAngle(AXES.y, time * 1.6);
      this.beacon.quaternion.copy(this.beaconRest).multiply(_q);
    }
  }
}

export function buildFallbackZamboni() {
  const group = new THREE.Group();
  group.name = 'FallbackZamboni';
  const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.1, ...extra });
  const box = (w, h, d, material, x, y, z, parent) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };

  const body = new THREE.Group();
  body.name = 'Body';
  group.add(body);
  const white = mat(0xf2f4f6);
  const blue = mat(0x2a63b8);
  const dark = mat(0x30343a, { roughness: 0.8 });
  box(2.1, 0.7, 3.8, blue, 0, 0.75, 0, body);
  box(2.0, 0.9, 1.7, white, 0, 1.55, 0.9, body);
  box(1.9, 0.35, 1.3, dark, 0, 1.25, -0.9, body);
  box(0.9, 0.5, 0.15, dark, -0.3, 1.45, -1.35, body);
  box(2.2, 0.25, 0.5, dark, 0, 0.25, 1.95, body);
  box(1.6, 0.12, 0.3, white, 0, 2.0, -0.3, body);
  for (const sx of [-1, 1]) box(0.08, 1.0, 0.08, dark, sx * 0.95, 2.0, -1.1, body);
  box(2.0, 0.08, 1.6, white, 0, 2.5, -0.4, body);

  const wheelGeo = new THREE.CylinderGeometry(0.4, 0.4, 0.3, 20);
  wheelGeo.rotateZ(Math.PI / 2);
  const tire = mat(0x1b1d20, { roughness: 0.9 });
  for (const [name, x, z] of [
    ['Wheel_FL', -0.95, -1.2],
    ['Wheel_FR', 0.95, -1.2],
    ['Wheel_RL', -0.95, 1.2],
    ['Wheel_RR', 0.95, 1.2],
  ]) {
    const wheel = new THREE.Mesh(wheelGeo, tire);
    wheel.name = name;
    wheel.position.set(x, 0.4, z);
    const hub = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.5, 0.08), mat(0x9aa3ad));
    wheel.add(hub);
    group.add(wheel);
  }

  const steeringWheel = new THREE.Group();
  steeringWheel.name = 'SteeringWheel';
  steeringWheel.position.set(-0.3, 1.65, -1.05);
  steeringWheel.rotation.x = Math.PI - 0.9;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.025, 8, 24), dark);
  rim.rotation.x = Math.PI / 2;
  steeringWheel.add(rim);
  const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.02, 0.03), dark);
  steeringWheel.add(spoke);
  body.add(steeringWheel);

  const beacon = new THREE.Mesh(
    new THREE.CylinderGeometry(0.1, 0.12, 0.2, 12),
    new THREE.MeshStandardMaterial({ color: 0xffa020, emissive: 0xff8a00, emissiveIntensity: 1.5 }),
  );
  beacon.name = 'Beacon';
  beacon.position.set(0, 2.65, 0.2);
  body.add(beacon);

  const mount = new THREE.Object3D();
  mount.name = 'CameraMount';
  mount.position.set(...VEHICLE.defaultCameraMount);
  body.add(mount);

  const conditioner = new THREE.Object3D();
  conditioner.name = 'Conditioner';
  conditioner.position.set(...VEHICLE.defaultConditioner);
  group.add(conditioner);

  return group;
}
