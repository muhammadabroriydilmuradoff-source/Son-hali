import * as THREE from 'three';
import { createContactShadowTexture } from '../car/textures.js';

const CAR_COLORS = [0xe2e8f0, 0x334155, 0x991b1b, 0x1e3a8a, 0x475569, 0x111827, 0xd97706, 0x0f766e];

let sharedShadowTex = null;
function getContactShadowTexture() {
  if (!sharedShadowTex) sharedShadowTex = createContactShadowTexture();
  return sharedShadowTex;
}

function addGroundContactShadow(grp, width, length) {
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(width, length),
    new THREE.MeshBasicMaterial({
      map: getContactShadowTexture(),
      transparent: true,
      alphaTest: 0.02,
      opacity: 0.72,
      depthWrite: false,
    })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.03;
  grp.add(shadow);
}

/**
 * Creates sculpted, realistic Istanbul traffic vehicles:
 * 'car' (sedan & crossover silhouettes), 'bus' (IETT yellow city bus),
 * 'minibus' (Istanbul dolmus/minibus), 'truck', 'motorcycle'.
 * Forward = +Z.
 */
export function createTrafficVehicleMesh(type, seed = 0) {
  const grp = new THREE.Group();
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x15171c, roughness: 0.85 });
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    metalness: 0.86,
    roughness: 0.22,
  });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x0f1217, roughness: 0.55, metalness: 0.25 });
  const plateMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.4 });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x101c28,
    roughness: 0.06,
    metalness: 0.25,
    clearcoat: 1.0,
    envMapIntensity: 1.8,
  });
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xfff5d6,
    emissiveIntensity: 2.2,
    roughness: 0.1,
  });
  const tailMat = new THREE.MeshStandardMaterial({
    color: 0xbb1111,
    emissive: 0xff1e1e,
    emissiveIntensity: 1.5,
    roughness: 0.15,
  });
  const leftSigMat = new THREE.MeshBasicMaterial({ color: 0x3b2200 });
  const rightSigMat = new THREE.MeshBasicMaterial({ color: 0x3b2200 });

  const addWheel = (x, y, z, r = 0.33, w = 0.22, withAlloy = true) => {
    const tire = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 18), wheelMat);
    tire.rotation.z = Math.PI / 2;
    tire.position.set(x, y, z);
    tire.castShadow = true;
    grp.add(tire);

    if (withAlloy) {
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.62, r * 0.62, w + 0.012, 14), rimMat);
      hub.rotation.z = Math.PI / 2;
      hub.position.set(x, y, z);
      grp.add(hub);
    }
  };

  const addLights = (halfW, headY, tailY, frontZ, rearZ) => {
    for (const s of [-1, 1]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.10, 0.05), headMat);
      hl.position.set(s * halfW, headY, frontZ);
      grp.add(hl);
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.11, 0.05), tailMat);
      tl.position.set(s * halfW, tailY, rearZ);
      grp.add(tl);

      const sigMat = s > 0 ? leftSigMat : rightSigMat;
      const fSig = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.055, 0.055), sigMat);
      fSig.position.set(s * (halfW + 0.09), headY - 0.03, frontZ);
      grp.add(fSig);
      const rSig = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.055, 0.055), sigMat);
      rSig.position.set(s * (halfW + 0.09), tailY - 0.05, rearZ);
      grp.add(rSig);
    }
  };

  if (type === 'car') {
    const color = CAR_COLORS[seed % CAR_COLORS.length];
    const isSuv = seed % 3 === 0;
    const bodyMat = new THREE.MeshPhysicalMaterial({
      color,
      metalness: 0.68,
      roughness: 0.18,
      clearcoat: 0.9,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.5,
    });

    // Sculpted side profile (extruded along X)
    const shape = new THREE.Shape();
    if (isSuv) {
      shape.moveTo(-2.05, 0.24);
      shape.lineTo(2.05, 0.24);
      shape.quadraticCurveTo(2.18, 0.26, 2.18, 0.56);
      shape.lineTo(2.10, 0.94);
      shape.quadraticCurveTo(1.65, 1.05, 1.05, 1.12);
      shape.lineTo(0.45, 1.60);
      shape.lineTo(-1.35, 1.58);
      shape.quadraticCurveTo(-1.92, 1.30, -2.14, 1.02);
      shape.lineTo(-2.16, 0.45);
      shape.closePath();
    } else {
      shape.moveTo(-2.12, 0.22);
      shape.lineTo(2.12, 0.22);
      shape.quadraticCurveTo(2.24, 0.25, 2.24, 0.50);
      shape.quadraticCurveTo(2.20, 0.74, 2.02, 0.80);
      shape.quadraticCurveTo(1.48, 0.90, 1.02, 0.96);
      shape.lineTo(0.38, 1.38);
      shape.quadraticCurveTo(-0.35, 1.44, -0.96, 1.34);
      shape.quadraticCurveTo(-1.46, 1.14, -1.85, 0.96);
      shape.quadraticCurveTo(-2.18, 0.92, -2.20, 0.45);
      shape.closePath();
    }

    const bodyGeom = new THREE.ExtrudeGeometry(shape, {
      depth: 1.62,
      bevelEnabled: true,
      bevelThickness: 0.09,
      bevelSize: 0.06,
      bevelSegments: 3,
      curveSegments: 12,
    });
    bodyGeom.rotateY(-Math.PI / 2);
    bodyGeom.translate(0.81, 0, 0);
    bodyGeom.computeVertexNormals();

    const body = new THREE.Mesh(bodyGeom, bodyMat);
    body.castShadow = true;
    body.receiveShadow = true;
    grp.add(body);

    // Flush glass greenhouse shell
    const ws = new THREE.Mesh(
      new THREE.PlaneGeometry(1.42, isSuv ? 0.76 : 0.72),
      glassMat
    );
    ws.position.set(0, isSuv ? 1.34 : 1.18, 0.76);
    ws.rotation.x = -Math.PI / 2 + (isSuv ? 0.62 : 0.52);
    grp.add(ws);

    const sideWin = new THREE.Mesh(
      new THREE.BoxGeometry(1.78, isSuv ? 0.38 : 0.32, isSuv ? 1.75 : 1.45),
      glassMat
    );
    sideWin.position.set(0, isSuv ? 1.30 : 1.16, -0.25);
    grp.add(sideWin);

    // Grille & plates
    const grille = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.24, 0.06), trimMat);
    grille.position.set(0, 0.56, 2.23);
    grp.add(grille);

    const fPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.10), plateMat);
    fPlate.position.set(0, 0.39, 2.255);
    grp.add(fPlate);

    const rPlate = fPlate.clone();
    rPlate.position.set(0, 0.52, -2.225);
    rPlate.rotation.y = Math.PI;
    grp.add(rPlate);

    for (const s of [-1, 1]) {
      const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.08, 0.10), bodyMat);
      mirror.position.set(s * 0.96, 0.95, 0.62);
      grp.add(mirror);
    }

    const rWheel = isSuv ? 0.36 : 0.33;
    addWheel(0.84, rWheel, 1.34, rWheel, 0.22);
    addWheel(-0.84, rWheel, 1.34, rWheel, 0.22);
    addWheel(0.84, rWheel, -1.34, rWheel, 0.22);
    addWheel(-0.84, rWheel, -1.34, rWheel, 0.22);
    addLights(0.66, 0.64, 0.74, 2.24, -2.21);
    addGroundContactShadow(grp, 2.3, 4.9);
    return { mesh: grp, length: 4.55, tailMat, leftSigMat, rightSigMat };
  }

  if (type === 'bus') {
    const busYellow = new THREE.MeshPhysicalMaterial({
      color: 0xeab308,
      metalness: 0.25,
      roughness: 0.32,
      clearcoat: 0.6,
    });
    const whiteTop = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.38 });

    const bShape = new THREE.Shape();
    bShape.moveTo(-5.25, 0.42);
    bShape.lineTo(5.15, 0.42);
    bShape.quadraticCurveTo(5.32, 0.45, 5.32, 0.72);
    bShape.lineTo(5.26, 2.86);
    bShape.quadraticCurveTo(5.22, 3.05, 4.95, 3.06);
    bShape.lineTo(-5.10, 3.06);
    bShape.quadraticCurveTo(-5.30, 3.04, -5.30, 2.82);
    bShape.closePath();

    const bGeom = new THREE.ExtrudeGeometry(bShape, {
      depth: 2.38,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.06,
      bevelSegments: 2,
    });
    bGeom.rotateY(-Math.PI / 2);
    bGeom.translate(1.19, 0, 0);
    bGeom.computeVertexNormals();

    const body = new THREE.Mesh(bGeom, busYellow);
    body.castShadow = true;
    body.receiveShadow = true;
    grp.add(body);

    const winStrip = new THREE.Mesh(new THREE.BoxGeometry(2.53, 1.08, 10.2), glassMat);
    winStrip.position.y = 2.12;
    grp.add(winStrip);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(2.34, 0.18, 10.3), whiteTop);
    roof.position.y = 3.16;
    grp.add(roof);

    // Front windshield & destination LED
    const frontWs = new THREE.Mesh(new THREE.PlaneGeometry(2.26, 1.35), glassMat);
    frontWs.position.set(0, 2.08, 5.35);
    grp.add(frontWs);

    const led = new THREE.Mesh(
      new THREE.PlaneGeometry(1.45, 0.24),
      new THREE.MeshBasicMaterial({ color: 0xf97316 })
    );
    led.position.set(0, 2.84, 5.36);
    grp.add(led);

    for (const z of [3.2, -2.9]) {
      addWheel(1.18, 0.46, z, 0.46, 0.30);
      addWheel(-1.18, 0.46, z, 0.46, 0.30);
    }
    addLights(0.95, 0.78, 0.92, 5.38, -5.36);
    addGroundContactShadow(grp, 3.1, 11.4);
    return { mesh: grp, length: 10.8, tailMat, leftSigMat, rightSigMat };
  }

  if (type === 'minibus') {
    const bodyMat = new THREE.MeshPhysicalMaterial({
      color: 0xf1f5f9,
      metalness: 0.22,
      roughness: 0.30,
      clearcoat: 0.7,
    });
    const stripeMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.38 });

    const mShape = new THREE.Shape();
    mShape.moveTo(-3.0, 0.36);
    mShape.lineTo(2.95, 0.36);
    mShape.quadraticCurveTo(3.12, 0.42, 3.10, 0.88);
    mShape.lineTo(2.55, 1.38);
    mShape.lineTo(1.85, 2.28);
    mShape.lineTo(-2.90, 2.30);
    mShape.quadraticCurveTo(-3.08, 2.26, -3.08, 1.98);
    mShape.closePath();

    const mGeom = new THREE.ExtrudeGeometry(mShape, {
      depth: 1.92,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.06,
      bevelSegments: 3,
    });
    mGeom.rotateY(-Math.PI / 2);
    mGeom.translate(0.96, 0, 0);
    mGeom.computeVertexNormals();

    const body = new THREE.Mesh(mGeom, bodyMat);
    body.castShadow = true;
    body.receiveShadow = true;
    grp.add(body);

    const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.07, 0.20, 6.08), stripeMat);
    stripe.position.set(0, 1.02, -0.05);
    grp.add(stripe);

    const win = new THREE.Mesh(new THREE.BoxGeometry(2.06, 0.72, 4.7), glassMat);
    win.position.set(0, 1.76, -0.45);
    grp.add(win);

    const frontWs = new THREE.Mesh(new THREE.PlaneGeometry(1.75, 0.82), glassMat);
    frontWs.position.set(0, 1.82, 2.24);
    frontWs.rotation.x = -0.62;
    grp.add(frontWs);

    for (const z of [1.95, -1.95]) {
      addWheel(0.95, 0.37, z, 0.37, 0.24);
      addWheel(-0.95, 0.37, z, 0.37, 0.24);
    }
    addLights(0.78, 0.72, 0.85, 3.16, -3.14);
    addGroundContactShadow(grp, 2.6, 6.8);
    return { mesh: grp, length: 6.4, tailMat, leftSigMat, rightSigMat };
  }

  if (type === 'truck') {
    const cabMat = new THREE.MeshPhysicalMaterial({
      color: seed % 2 === 0 ? 0xf8fafc : 0x1d4ed8,
      metalness: 0.38,
      roughness: 0.26,
      clearcoat: 0.75,
    });
    const cargoMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.56 });

    const cabShape = new THREE.Shape();
    cabShape.moveTo(1.6, 0.45);
    cabShape.lineTo(3.75, 0.45);
    cabShape.quadraticCurveTo(3.92, 0.48, 3.92, 0.85);
    cabShape.lineTo(3.85, 2.72);
    cabShape.quadraticCurveTo(3.78, 2.95, 3.45, 2.96);
    cabShape.lineTo(1.65, 2.96);
    cabShape.closePath();

    const cabGeom = new THREE.ExtrudeGeometry(cabShape, {
      depth: 2.26,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.06,
      bevelSegments: 2,
    });
    cabGeom.rotateY(-Math.PI / 2);
    cabGeom.translate(1.13, 0, 0);
    cabGeom.computeVertexNormals();

    const cab = new THREE.Mesh(cabGeom, cabMat);
    cab.castShadow = true;
    grp.add(cab);

    const ws = new THREE.Mesh(new THREE.PlaneGeometry(2.14, 0.92), glassMat);
    ws.position.set(0, 2.15, 3.95);
    grp.add(ws);

    const grille = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.75, 0.06), trimMat);
    grille.position.set(0, 1.15, 3.95);
    grp.add(grille);

    const cargo = new THREE.Mesh(new THREE.BoxGeometry(2.48, 2.58, 5.65), cargoMat);
    cargo.position.set(0, 1.94, -1.35);
    cargo.castShadow = true;
    cargo.receiveShadow = true;
    grp.add(cargo);

    for (const z of [2.75, -1.9, -3.2]) {
      addWheel(1.14, 0.46, z, 0.46, 0.30);
      addWheel(-1.14, 0.46, z, 0.46, 0.30);
    }
    addLights(0.92, 0.72, 0.85, 3.98, -4.18);
    addGroundContactShadow(grp, 3.0, 8.9);
    return { mesh: grp, length: 8.4, tailMat, leftSigMat, rightSigMat };
  }

  // Motorcycle (with rider silhouette)
  const bikeMat = new THREE.MeshPhysicalMaterial({
    color: 0xdc2626,
    metalness: 0.65,
    roughness: 0.22,
    clearcoat: 0.9,
  });
  const jacketMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7 });
  const helmetMat = new THREE.MeshPhysicalMaterial({
    color: 0xf8fafc,
    metalness: 0.35,
    roughness: 0.14,
    clearcoat: 1.0,
  });

  const frame = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.48, 1.45), bikeMat);
  frame.position.set(0, 0.62, 0);
  frame.castShadow = true;
  grp.add(frame);

  addWheel(0, 0.31, 0.68, 0.31, 0.14);
  addWheel(0, 0.31, -0.68, 0.31, 0.16);

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.62, 0.32), jacketMat);
  torso.position.set(0, 1.16, -0.08);
  torso.rotation.x = 0.28;
  torso.castShadow = true;
  grp.add(torso);

  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 14), helmetMat);
  helmet.position.set(0, 1.56, 0.05);
  grp.add(helmet);

  const hl = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.05), headMat);
  hl.position.set(0, 0.84, 0.76);
  grp.add(hl);
  const tl = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.05), tailMat);
  tl.position.set(0, 0.84, -0.78);
  grp.add(tl);
  addGroundContactShadow(grp, 0.95, 2.3);

  return { mesh: grp, length: 2.1, tailMat, leftSigMat, rightSigMat };
}
