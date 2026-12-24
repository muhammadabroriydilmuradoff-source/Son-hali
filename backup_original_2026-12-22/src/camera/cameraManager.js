import * as THREE from 'three';

export const CAMERA_MODES = [
  { id: 'chase', name: 'Takip Kamerası' },
  { id: 'cockpit', name: 'Sürücü Kokpiti' },
  { id: 'front', name: 'Ön Kamera' },
  { id: 'free', name: 'Serbest Kamera' },
];

export class CameraManager {
  constructor(camera, domElement) {
    this.camera = camera;
    this.domElement = domElement;
    this.modeIndex = 0;

    // Smooth state
    this.currentPos = new THREE.Vector3();
    this.currentLook = new THREE.Vector3();
    this.initialized = false;

    // Free camera spherical offset
    this.freeYaw = 0.55;
    this.freePitch = 0.28;
    this.freeDist = 7.5;
    this.isDragging = false;
    this.lastX = 0;
    this.lastY = 0;

    this.showcaseAngle = 0.65;

    this._bindEvents();
  }

  _bindEvents() {
    this.domElement.addEventListener('pointerdown', (e) => {
      if (this.getMode().id !== 'free') return;
      this.isDragging = true;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
    });

    window.addEventListener('pointerup', () => {
      this.isDragging = false;
    });

    window.addEventListener('pointermove', (e) => {
      if (!this.isDragging || this.getMode().id !== 'free') return;
      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.freeYaw -= dx * 0.007;
      this.freePitch = Math.max(0.06, Math.min(1.15, this.freePitch + dy * 0.005));
    });

    this.domElement.addEventListener(
      'wheel',
      (e) => {
        if (this.getMode().id !== 'free') return;
        e.preventDefault();
        this.freeDist = Math.max(3.8, Math.min(22, this.freeDist + e.deltaY * 0.008));
      },
      { passive: false }
    );
  }

  getMode() {
    return CAMERA_MODES[this.modeIndex];
  }

  cycleMode() {
    this.modeIndex = (this.modeIndex + 1) % CAMERA_MODES.length;
    return this.getMode();
  }

  snapTo(carPos, heading, isStartScreen = false) {
    this.initialized = false;
    this.update(1, carPos, heading, 0, isStartScreen);
  }

  /** Chassis object (car body group). Cockpit camera is rigidly mounted to it. */
  setCockpitMount(chassisObj) {
    this.cockpitMount = chassisObj;
  }

  _updateCockpit(dt) {
    // Eye point in chassis-local space (+X = left, left-hand drive seat at x = +0.38)
    const chassis = this.cockpitMount;
    chassis.updateWorldMatrix(true, false);
    const eye = new THREE.Vector3(0.37, 1.19, -0.12).applyMatrix4(chassis.matrixWorld);
    // Yaw/pitch are rigid with the car body (no lag → dashboard never shakes against the view);
    // body roll is passed at 70% (head stabilisation). Physics already spring-damps pitch/roll.
    const root = chassis.parent;
    // root carries heading + road grade (YXZ), so the view tilts with the slope like the body
    const q = root.quaternion.clone();
    q.multiply(new THREE.Quaternion().setFromEuler(
      new THREE.Euler(chassis.rotation.x, 0, chassis.rotation.z * 0.7)
    ));
    // Camera looks toward +Z of the car; three.js cameras look down -Z → 180° yaw + slight down tilt
    q.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.07, Math.PI, 0, 'YXZ')));
    this.cockpitQ = q;
    this.camera.position.copy(eye);
    this.camera.quaternion.copy(q);
    if (Math.abs(this.camera.fov - 62) > 0.05) {
      this.camera.fov += (62 - this.camera.fov) * (1 - Math.exp(-6 * dt));
      this.camera.updateProjectionMatrix();
    }
    this.currentPos.copy(eye);
    this.currentLook.copy(eye).add(new THREE.Vector3(0, 0, -1).applyQuaternion(q).multiplyScalar(24));
  }

  update(dt, carPos, heading, speedMs, isStartScreen) {
    if (!isStartScreen && this.getMode().id === 'cockpit' && this.cockpitMount) {
      this._updateCockpit(dt);
      return;
    }
    this.cockpitQ = null;
    const forward = new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading));
    const left = new THREE.Vector3(Math.cos(heading), 0, -Math.sin(heading));

    const desiredPos = new THREE.Vector3();
    const desiredLook = new THREE.Vector3();
    let targetFov = 54;
    let lerpRate = 8.0;

    if (isStartScreen) {
      this.showcaseAngle += dt * 0.18;
      const angle = heading + 0.48 + Math.sin(this.showcaseAngle) * 0.18;
      const r = 6.7;
      desiredPos.set(
        carPos.x + Math.sin(angle) * r,
        carPos.y + 1.52,
        carPos.z + Math.cos(angle) * r
      );
      desiredLook
        .copy(carPos)
        .addScaledVector(left, -1.45)
        .add(new THREE.Vector3(0, 0.72, 0));
      targetFov = 44;
      lerpRate = 6.0;
    } else {
      const modeId = this.getMode().id;
      const speedKmh = Math.abs(speedMs) * 3.6;

      if (modeId === 'cockpit') {
        // Left-hand driver seat eye position
        desiredPos
          .copy(carPos)
          .addScaledVector(left, 0.36)
          .addScaledVector(forward, 0.02)
          .add(new THREE.Vector3(0, 1.28, 0));
        desiredLook
          .copy(desiredPos)
          .addScaledVector(forward, 24)
          .add(new THREE.Vector3(0, -0.14, 0));
        targetFov = 60;
        lerpRate = 28.0;
      } else if (modeId === 'chase') {
        const distBack = 6.85 + Math.min(2.1, speedKmh * 0.015);
        desiredPos
          .copy(carPos)
          .addScaledVector(forward, -distBack)
          .add(new THREE.Vector3(0, 2.72, 0));
        desiredLook
          .copy(carPos)
          .addScaledVector(forward, 9.2)
          .add(new THREE.Vector3(0, 0.56, 0));
        targetFov = 54 + Math.min(11, speedKmh * 0.08);
        lerpRate = 9.5;
      } else if (modeId === 'front') {
        // Front camera ahead of EQE 350 facing back at grille & plate 34 MS 5467
        desiredPos
          .copy(carPos)
          .addScaledVector(forward, 6.4)
          .addScaledVector(left, 0.9)
          .add(new THREE.Vector3(0, 1.45, 0));
        desiredLook
          .copy(carPos)
          .addScaledVector(forward, 0.5)
          .add(new THREE.Vector3(0, 0.72, 0));
        targetFov = 48;
        lerpRate = 11.0;
      } else {
        // Free orbit camera around the vehicle
        const totalYaw = heading + this.freeYaw;
        const horizDist = Math.cos(this.freePitch) * this.freeDist;
        const vertDist = Math.sin(this.freePitch) * this.freeDist;
        desiredPos.set(
          carPos.x - Math.sin(totalYaw) * horizDist,
          carPos.y + 0.8 + vertDist,
          carPos.z - Math.cos(totalYaw) * horizDist
        );
        desiredLook.copy(carPos).add(new THREE.Vector3(0, 0.85, 0));
        targetFov = 54;
        lerpRate = 12.0;
      }
    }

    if (!this.initialized) {
      this.currentPos.copy(desiredPos);
      this.currentLook.copy(desiredLook);
      this.camera.fov = targetFov;
      this.camera.updateProjectionMatrix();
      this.initialized = true;
    } else {
      // Frame-rate independent exponential smoothing
      const alpha = 1 - Math.exp(-lerpRate * dt);
      this.currentPos.lerp(desiredPos, alpha);
      this.currentLook.lerp(desiredLook, alpha);
      if (Math.abs(this.camera.fov - targetFov) > 0.05) {
        this.camera.fov += (targetFov - this.camera.fov) * (1 - Math.exp(-6 * dt));
        this.camera.updateProjectionMatrix();
      }
    }

    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLook);
  }
}
