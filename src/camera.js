import * as THREE from 'three';
import { CAMERA } from './config.js';

export class CameraRig {
  constructor(zamboni) {
    this.zamboni = zamboni;
    this.camera = new THREE.PerspectiveCamera(CAMERA.fov, window.innerWidth / window.innerHeight, CAMERA.near, CAMERA.far);
    this.yaw = 0;
    this.pitch = 0;
    this.stand = 0;
    this.recentering = false;
    this.sensitivity = 1;
    this.reattach();
  }

  reattach() {
    this.zamboni.eyeAnchor.add(this.camera);
  }

  setAspect(aspect) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  recenter() {
    this.recentering = true;
  }

  update(dt, mouse, standing) {
    this.stand += ((standing ? 1 : 0) - this.stand) * (1 - Math.exp(-CAMERA.standRate * dt));

    if (mouse.x || mouse.y) {
      this.recentering = false;
      this.yaw -= mouse.x * CAMERA.mouseSensitivity * this.sensitivity;
      this.pitch -= mouse.y * CAMERA.mouseSensitivity * this.sensitivity;
    } else if (this.recentering) {
      const k = Math.exp(-CAMERA.recenterRate * dt);
      this.yaw *= k;
      this.pitch *= k;
      if (Math.abs(this.yaw) + Math.abs(this.pitch) < 1e-3) this.recentering = false;
    }
    const lookDown = THREE.MathUtils.lerp(CAMERA.maxPitch, CAMERA.standMaxLookDown, this.stand);
    this.yaw = THREE.MathUtils.clamp(this.yaw, -CAMERA.maxYaw, CAMERA.maxYaw);
    this.pitch = THREE.MathUtils.clamp(this.pitch, -lookDown, CAMERA.maxPitch);

    this.camera.position.set(
      -Math.sin(this.yaw) * CAMERA.standLeanSide * this.stand,
      CAMERA.standHeight * this.stand,
      -Math.cos(this.yaw) * CAMERA.standLeanForward * this.stand,
    );
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }
}
