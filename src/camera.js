import * as THREE from 'three';
import { CAMERA } from './config.js';

const _target = new THREE.Vector3();
const _desired = new THREE.Vector3();

export class CameraRig {
  constructor(scene, zamboni) {
    this.scene = scene;
    this.zamboni = zamboni;
    this.camera = new THREE.PerspectiveCamera(CAMERA.fov, window.innerWidth / window.innerHeight, CAMERA.near, CAMERA.far);
    this.mode = 'first';
    this.yaw = 0;
    this.pitch = 0;
    this.chasePos = new THREE.Vector3();
    this.chaseInit = false;
    this.recentering = false;
    this.#attachFirstPerson();
  }

  toggle() {
    this.mode = this.mode === 'first' ? 'chase' : 'first';
    if (this.mode === 'first') this.#attachFirstPerson();
    else {
      this.scene.add(this.camera);
      this.chaseInit = false;
    }
    return this.mode;
  }

  reattach() {
    if (this.mode === 'first') this.#attachFirstPerson();
  }

  #attachFirstPerson() {
    this.zamboni.eyeAnchor.add(this.camera);
    this.camera.position.set(0, 0, 0);
  }

  setAspect(aspect) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  recenter() {
    this.recentering = true;
  }

  update(dt, mouse) {
    if (mouse.x || mouse.y) {
      this.recentering = false;
      this.yaw -= mouse.x * CAMERA.mouseSensitivity;
      this.pitch -= mouse.y * CAMERA.mouseSensitivity;
      this.yaw = THREE.MathUtils.clamp(this.yaw, -CAMERA.maxYaw, CAMERA.maxYaw);
      this.pitch = THREE.MathUtils.clamp(this.pitch, -CAMERA.maxPitch, CAMERA.maxPitch);
    } else if (this.recentering) {
      const k = Math.exp(-CAMERA.recenterRate * dt);
      this.yaw *= k;
      this.pitch *= k;
      if (Math.abs(this.yaw) + Math.abs(this.pitch) < 1e-3) this.recentering = false;
    }

    if (this.mode === 'first') {
      this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
      return;
    }

    const root = this.zamboni.root;
    const h = root.rotation.y + this.yaw;
    const fx = -Math.sin(h);
    const fz = -Math.cos(h);
    _desired.set(
      root.position.x - fx * CAMERA.chaseDistance,
      CAMERA.chaseHeight - this.pitch * 3,
      root.position.z - fz * CAMERA.chaseDistance,
    );
    if (!this.chaseInit) {
      this.chasePos.copy(_desired);
      this.chaseInit = true;
    } else {
      this.chasePos.lerp(_desired, 1 - Math.exp(-CAMERA.chaseSmoothing * dt));
    }
    this.camera.position.copy(this.chasePos);
    _target.set(root.position.x + fx * CAMERA.chaseLookAhead, 1.2, root.position.z + fz * CAMERA.chaseLookAhead);
    this.camera.lookAt(_target);
  }
}
