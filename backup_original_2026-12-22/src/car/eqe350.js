import * as THREE from 'three';
import {
  createTurkishPlateTexture,
  createBlackPanelStarPatternTexture,
  createDynamicClusterRenderer,
  createDynamicMbuxRenderer,
  createContactShadowTexture,
  createTireTextures,
  createHelixTaillightTexture,
  createLeatherTexture,
  createCabinTrimTexture,
  createEqeBadgeTexture,
} from './textures.js';

/**
 * Builds a high-detail sculpted Mercedes-Benz EQE 350 (V295) in Glossy Metallic Obsidian Black
 * with Turkish plate 34 MS 5467, parametric One-Bow V295 body shell, opening doors,
 * authentic Black Panel front fascia, DIGITAL LIGHT headlamps, 3D Helix taillight bar,
 * 20" bi-color Mercedes-EQ aero wheels, HD MBUX cockpit, and real-time mirrors.
 *
 * Coordinate convention: +Z = forward, +Y = up, +X = left.
 */
export function createEQE350() {
  const root = new THREE.Group();
  root.name = 'MercedesEQE350';

  // Ground ambient-occlusion contact shadow directly under the vehicle
  const shadowTex = createContactShadowTexture();
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.55, 5.45),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      alphaTest: 0.02,
      opacity: 0.78,
      depthWrite: false,
    })
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.03;
  root.add(contactShadow);

  const chassis = new THREE.Group();
  root.add(chassis);

  // Materials — deep Glossy Metallic Obsidian Black (V295)
  const blackPaint = new THREE.MeshPhysicalMaterial({
    color: 0x090c13,
    metalness: 0.86,
    roughness: 0.09,
    clearcoat: 1.0,
    clearcoatRoughness: 0.025,
    reflectivity: 1.0,
    envMapIntensity: 2.1,
  });

  const glossTrim = new THREE.MeshPhysicalMaterial({
    color: 0x050608,
    metalness: 0.45,
    roughness: 0.06,
    clearcoat: 1.0,
    envMapIntensity: 1.65,
  });

  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xf1f5f9,
    metalness: 0.96,
    roughness: 0.09,
    envMapIntensity: 1.95,
  });

  const glassExtMat = new THREE.MeshPhysicalMaterial({
    color: 0x0c1622,
    metalness: 0.14,
    roughness: 0.025,
    clearcoat: 1.0,
    clearcoatRoughness: 0.015,
    transparent: true,
    opacity: 0.36,
    envMapIntensity: 2.3,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const clearLensMat = new THREE.MeshPhysicalMaterial({
    color: 0xe2eefc,
    metalness: 0.05,
    roughness: 0.03,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.24,
    envMapIntensity: 2.0,
    depthWrite: false,
  });

  const darkUnderbody = new THREE.MeshStandardMaterial({
    color: 0x0a0c10,
    metalness: 0.12,
    roughness: 0.92,
  });

  const leatherTex = createLeatherTexture();
  const interiorLeather = new THREE.MeshStandardMaterial({
    map: leatherTex.map,
    normalMap: leatherTex.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    color: 0x1b1f27,
    metalness: 0.06,
    roughness: 0.68,
  });

  const seatLeather = new THREE.MeshStandardMaterial({
    map: leatherTex.map,
    normalMap: leatherTex.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    color: 0x202530,
    metalness: 0.05,
    roughness: 0.62,
  });

  const cabinTrimTex = createCabinTrimTexture();
  const brushedTrimMat = new THREE.MeshStandardMaterial({
    map: cabinTrimTex,
    metalness: 0.72,
    roughness: 0.26,
    envMapIntensity: 1.25,
  });

  const headlinerMat = new THREE.MeshStandardMaterial({
    color: 0x1e222b,
    roughness: 0.9,
  });

  const ambientLedMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });

  // Helper: Mercedes 3-Pointed Star Emblem
  function createMercedesStar(radius = 0.095, withBacking = false) {
    const starGrp = new THREE.Group();
    if (withBacking) {
      const back = new THREE.Mesh(
        new THREE.CylinderGeometry(radius * 1.03, radius * 1.03, radius * 0.06, 28),
        glossTrim
      );
      back.rotation.x = Math.PI / 2;
      back.position.z = -radius * 0.04;
      starGrp.add(back);
    }
    const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, radius * 0.105, 12, 28), chromeMat);
    starGrp.add(ring);
    const spokeGeom = new THREE.ConeGeometry(radius * 0.13, radius * 0.96, 4);
    for (let i = 0; i < 3; i++) {
      const sp = new THREE.Mesh(spokeGeom, chromeMat);
      const ang = (i * Math.PI * 2) / 3;
      sp.position.set(Math.sin(ang) * radius * 0.46, Math.cos(ang) * radius * 0.46, 0.002);
      sp.rotation.z = -ang;
      starGrp.add(sp);
    }
    return starGrp;
  }

  // =========================================================================
  // 1. SCULPTED V295 EQE PARAMETRIC BODY SHELL (One-Bow Aero Sedan)
  // =========================================================================
  // Build smooth cross-section lofted hull for lower body + hood + fenders + rear deck
  // Length: 4.946m (z: -2.473 to +2.473), Wheelbase: 3.12m (axles at z = +1.56, -1.56)
  function buildSculptedBodyShell() {
    const zStations = [];
    const Nz = 66;
    for (let i = 0; i <= Nz; i++) {
      zStations.push(-2.47 + (i / Nz) * 4.94);
    }

    // Smooth helper curves for V295 planform & elevation
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    const smoothstep = (e0, e1, x) => {
      const t = clamp((x - e0) / (e1 - e0), 0, 1);
      return t * t * (3 - 2 * t);
    };

    const getBeltHeight = (z) => {
      // V295: short low hood ending in a ~0.70 m nose; high fastback tail ending ~0.87 m
      if (z > 2.38) return 0.74 - ((z - 2.38) / 0.10) * 0.06;
      if (z > 1.05) return 0.96 - Math.pow((z - 1.05) / 1.33, 1.45) * 0.22;
      if (z > -1.25) return 0.96 + (1.05 - z) * 0.032; // gently rising shoulder line
      if (z > -2.35) return 1.03 - Math.pow((-1.25 - z) / 1.15, 1.8) * 0.12;
      return 0.919 - ((-2.35 - z) / 0.13) * 0.05;
    };

    const getBodyHalfWidth = (z) => {
      let w = 0.945;
      // Front aerodynamic taper
      if (z > 1.82) {
        const t = (z - 1.82) / 0.65;
        w -= Math.pow(t, 1.95) * 0.28;
      }
      // Rear fastback boat-tail taper
      if (z < -1.85) {
        const t = (-1.85 - z) / 0.62;
        w -= Math.pow(t, 1.85) * 0.24;
      }
      // Front & rear muscular wheel arch haunches
      const frontHaunch = Math.exp(-Math.pow((z - 1.56) / 0.44, 2)) * 0.038;
      const rearHaunch = Math.exp(-Math.pow((z + 1.56) / 0.48, 2)) * 0.048;
      return w + frontHaunch + rearHaunch;
    };

    const getSillHeight = (z) => {
      let base = 0.23;
      if (z > 2.15) base += ((z - 2.15) / 0.32) * 0.06;
      if (z < -2.05) base += ((-2.05 - z) / 0.42) * 0.08;
      // Lift sill cleanly over front & rear wheel arch cutouts (centered at z=+1.56, -1.56)
      for (const az of [1.56, -1.56]) {
        const dz = Math.abs(z - az);
        if (dz < 0.42) {
          const arch = Math.sqrt(Math.max(0, 0.42 * 0.42 - dz * dz));
          base = Math.max(base, 0.355 + arch * 0.96);
        }
      }
      return base;
    };

    // 13-point lateral cross-section (from right sill -> right shoulder -> hood/deck -> left shoulder -> left sill)
    const profileFrac = [
      { s: -1, yf: 0.0, xf: 0.88 },
      { s: -1, yf: 0.22, xf: 0.985 },
      { s: -1, yf: 0.58, xf: 1.0 },
      { s: -1, yf: 0.85, xf: 0.975 }, // shoulder crease
      { s: -1, yf: 1.0, xf: 0.87 },   // top fender / beltline
      { s: -0.5, yf: 1.03, xf: 0.45 },
      { s: 0, yf: 1.045, xf: 0.0 },   // center crown
      { s: 0.5, yf: 1.03, xf: 0.45 },
      { s: 1, yf: 1.0, xf: 0.87 },
      { s: 1, yf: 0.85, xf: 0.975 },
      { s: 1, yf: 0.58, xf: 1.0 },
      { s: 1, yf: 0.22, xf: 0.985 },
      { s: 1, yf: 0.0, xf: 0.88 },
    ];

    const positions = [];
    const indices = [];
    const Np = profileFrac.length;

    for (let i = 0; i < zStations.length; i++) {
      const z = zStations[i];
      const hw = getBodyHalfWidth(z);
      const yTop = getBeltHeight(z);
      const yBot = getSillHeight(z);
      const span = Math.max(0.06, yTop - yBot);

      // Keep cabin top open between z = -1.25 and z = +0.96 so interior & seats are visible!
      const isCabin = z > -1.25 && z < 0.96;
      // Front hood twin powerdomes
      const hoodZone = smoothstep(0.98, 1.25, z) * (1 - smoothstep(2.10, 2.38, z));

      for (let j = 0; j < Np; j++) {
        const pf = profileFrac[j];
        const x = pf.s * hw * pf.xf;
        let y = yBot + span * pf.yf;

        if (pf.yf >= 0.99) {
          // Depress cabin floor/tub in center if inside cabin, keep fenders/beltline up
          if (isCabin && Math.abs(pf.s) < 0.9) {
            y = 0.26; // Cabin floor level inside!
          } else {
            // Subtle clamshell hood powerdomes at x = +/- 0.36
            const dome = hoodZone * Math.exp(-Math.pow((Math.abs(x) - 0.36) / 0.14, 2)) * 0.022;
            y += dome;
          }
        }
        positions.push(x, y, z);
      }

      if (i < zStations.length - 1) {
        const r0 = i * Np;
        const r1 = (i + 1) * Np;
        for (let j = 0; j < Np - 1; j++) {
          indices.push(r0 + j, r1 + j, r0 + j + 1, r0 + j + 1, r1 + j, r1 + j + 1);
        }
      }
    }

    // Close the nose & tail with slightly domed caps (previously both ends were open/hollow)
    for (const [ringIdx, dir] of [[zStations.length - 1, 1], [0, -1]]) {
      const base = ringIdx * Np;
      let ySum = 0;
      for (let j = 0; j < Np; j++) ySum += positions[(base + j) * 3 + 1];
      const c = positions.length / 3;
      // Slightly recessed so grille, plate and lamps mounted on the end faces stay visible
      positions.push(0, ySum / Np, zStations[ringIdx] - dir * 0.03);
      for (let j = 0; j < Np; j++) {
        const a = base + j;
        const b = base + ((j + 1) % Np);
        if (dir > 0) indices.push(c, b, a);
        else indices.push(c, a, b);
      }
    }

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setIndex(indices);
    g.computeVertexNormals();
    return g;
  }

  const sculptedBody = new THREE.Mesh(buildSculptedBodyShell(), blackPaint);
  sculptedBody.castShadow = true;
  sculptedBody.receiveShadow = true;
  chassis.add(sculptedBody);

  // Underbody floor pan & recessed dark wheel-well liners
  const floorPan = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.07, 4.45), darkUnderbody);
  floorPan.position.set(0, 0.23, 0);
  chassis.add(floorPan);

  const fenderPositions = [
    { x: 0.93, z: 1.56, side: 1 },
    { x: -0.93, z: 1.56, side: -1 },
    { x: 0.94, z: -1.56, side: 1 },
    { x: -0.94, z: -1.56, side: -1 },
  ];
  const archGeom = new THREE.TorusGeometry(0.415, 0.055, 12, 28, Math.PI);
  const linerGeom = new THREE.CylinderGeometry(0.425, 0.425, 0.36, 20, 1, true, 0, Math.PI);
  const linerMat = new THREE.MeshStandardMaterial({
    color: 0x07080b,
    roughness: 0.96,
    side: THREE.DoubleSide,
  });
  for (const fp of fenderPositions) {
    const arch = new THREE.Mesh(archGeom, blackPaint);
    arch.rotation.y = Math.PI / 2;
    arch.position.set(fp.x, 0.36, fp.z);
    arch.castShadow = true;
    chassis.add(arch);

    const liner = new THREE.Mesh(linerGeom, linerMat);
    liner.rotation.z = Math.PI / 2;
    liner.position.set(fp.side * 0.80, 0.36, fp.z);
    chassis.add(liner);
  }

  // Glossy black rocker side skirts
  for (const side of [-1, 1]) {
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.11, 2.28), glossTrim);
    skirt.position.set(side * 0.915, 0.24, 0.0);
    skirt.castShadow = true;
    chassis.add(skirt);

    const skirtChrome = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.02, 2.22), chromeMat);
    skirtChrome.position.set(side * 0.965, 0.25, 0.0);
    chassis.add(skirtChrome);
  }

  // =========================================================================
  // 2. ONE-BOW GREENHOUSE (continuous cab-forward loft: windshield → roof → fastback)
  // =========================================================================
  // Replaces the former box pillars + flat glass planes. One lofted surface whose faces
  // are split into glass / pillar paint / gloss-black roof, so the V295 arc is seamless.
  const ghBelt = (z) => {
    if (z > 1.05) return 0.96;
    if (z > -1.25) return 0.96 + (1.05 - z) * 0.032;
    return 1.03 - Math.pow(Math.min(1, (-1.25 - z) / 1.15), 1.8) * 0.12;
  };
  const roofSamples = new THREE.CatmullRomCurve3(
    [
      [1.07, 0.965], [0.78, 1.16], [0.45, 1.385], [0.10, 1.478], [-0.35, 1.502],
      [-0.80, 1.468], [-1.20, 1.37], [-1.60, 1.19], [-1.95, 1.015], [-2.09, 0.975],
    ].map(([z, y]) => new THREE.Vector3(0, y, z))
  ).getPoints(400);
  const ghRoof = (z) => {
    for (let i = 0; i < roofSamples.length - 1; i++) {
      const a = roofSamples[i];
      const b = roofSamples[i + 1];
      if (z <= a.z && z >= b.z) return a.y + ((z - a.z) / (b.z - a.z || 1)) * (b.y - a.y);
    }
    return z > 0 ? roofSamples[0].y : roofSamples[roofSamples.length - 1].y;
  };
  const ghHalfW = (z) => {
    let w = 0.8;
    if (z > 0.55) w -= Math.pow((z - 0.55) / 0.52, 2) * 0.06;
    if (z < -1.1) w -= Math.pow((-1.1 - z) / 0.99, 1.6) * 0.1;
    return w;
  };

  const GH_COLS = 9;
  const ghZ = [];
  for (let z = -2.08; z <= 1.0601; z += 0.04) ghZ.push(z);
  const ghPos = [];
  for (const z of ghZ) {
    const belt = ghBelt(z) - 0.008;
    const h = Math.max(0, ghRoof(z) - belt);
    const k = Math.min(1, h / 0.5);
    const bw = ghHalfW(z);
    const rw = bw * 0.72;
    const half = [
      [bw, belt],
      [bw - 0.06 * k, belt + 0.5 * h],
      [bw - 0.13 * k, belt + 0.86 * h],
      [rw, belt + 0.975 * h],
    ];
    for (const [x, y] of half) ghPos.push(x, y, z);
    ghPos.push(0, belt + h + 0.018 * k, z);
    for (let j = 3; j >= 0; j--) ghPos.push(-half[j][0], half[j][1], z);
  }

  const ghIdx = { wind: [], glass: [], paint: [], roof: [], trim: [], door: { 1: [], [-1]: [] } };
  for (let i = 0; i < ghZ.length - 1; i++) {
    const zm = (ghZ[i] + ghZ[i + 1]) * 0.5;
    const r0 = i * GH_COLS;
    const r1 = (i + 1) * GH_COLS;
    for (let c = 0; c < GH_COLS - 1; c++) {
      const tri = [r0 + c, r0 + c + 1, r1 + c, r0 + c + 1, r1 + c + 1, r1 + c];
      const kind = c === 3 || c === 4 ? 'top' : c === 2 || c === 5 ? 'rail' : 'side';
      const side = c < 4 ? 1 : -1;
      let bucket;
      if (kind === 'top') {
        if (zm > 0.4) bucket = ghIdx.wind; // windshield
        else if (zm < -0.95 && zm > -1.96) bucket = ghIdx.glass; // fastback rear window
        else if (zm <= -1.96) bucket = ghIdx.paint; // trunk lid edge
        else bucket = ghIdx.roof; // panoramic black roof
      } else if (kind === 'rail') {
        bucket = ghIdx.paint; // A-pillar / drip rail / C-pillar
      } else if (zm > 1.0) bucket = ghIdx.paint;
      else if (zm > -0.09) bucket = ghIdx.door[side]; // front door glass (moves with door)
      else if (zm > -0.19) bucket = ghIdx.trim; // gloss-black B-pillar
      else if (zm > -1.55) bucket = ghIdx.glass; // rear door + quarter glass
      else bucket = ghIdx.paint; // wide fastback C-pillar
      bucket.push(...tri);
    }
  }

  const ghPosAttr = new THREE.Float32BufferAttribute(ghPos, 3);
  const makeGh = (idx, mat, offset = null) => {
    const g = new THREE.BufferGeometry();
    if (offset) {
      const p = ghPos.slice();
      for (let n = 0; n < p.length; n += 3) {
        p[n] -= offset.x;
        p[n + 2] -= offset.z;
      }
      g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    } else {
      g.setAttribute('position', ghPosAttr);
    }
    g.setIndex(idx);
    g.computeVertexNormals();
    return new THREE.Mesh(g, mat);
  };

  const ghPaint = makeGh(ghIdx.paint, blackPaint);
  ghPaint.castShadow = true;
  const ghRoofMesh = makeGh(ghIdx.roof, glossTrim);
  ghRoofMesh.castShadow = true;
  const ghTrim = makeGh(ghIdx.trim, glossTrim);
  // Tinted side/rear glass (dark, highly reflective like the real car) + clearer windshield
  const tintGlassMat = glassExtMat.clone();
  tintGlassMat.opacity = 0.8; // dark privacy glass as in the reference photos
  tintGlassMat.color.setHex(0x05080d);
  const ghGlass = makeGh(ghIdx.glass, tintGlassMat);
  ghGlass.renderOrder = 2;
  const ghWind = makeGh(ghIdx.wind, glassExtMat);
  ghWind.renderOrder = 2;
  // Headliner seen from inside the cockpit (back faces of roof + pillars)
  const headlinerInner = new THREE.MeshStandardMaterial({ color: 0x1e222b, roughness: 0.9, side: THREE.BackSide });
  const ghInner = makeGh([...ghIdx.roof, ...ghIdx.paint, ...ghIdx.trim], headlinerInner);
  chassis.add(ghPaint, ghRoofMesh, ghTrim, ghGlass, ghWind, ghInner);

  // Front door glass geometry expressed in each door-pivot's local space
  const doorGlassMeshes = {};
  for (const side of [-1, 1]) {
    const m = makeGh(ghIdx.door[side], tintGlassMat, new THREE.Vector3(side * 0.92, 0, 0.95));
    m.renderOrder = 2;
    doorGlassMeshes[side] = m;
  }

  // Chrome DLO surround + chrome beltline following the real window graphic
  for (const side of [-1, 1]) {
    const topCol = side > 0 ? 2 : 6;
    const beltCol = side > 0 ? 0 : 8;
    const topPts = [];
    const beltPts = [];
    for (let i = 0; i < ghZ.length; i += 2) {
      if (ghZ[i] < -1.56 || ghZ[i] > 1.04) continue;
      const t = (i * GH_COLS + topCol) * 3;
      const b = (i * GH_COLS + beltCol) * 3;
      topPts.push(new THREE.Vector3(ghPos[t] + side * 0.006, ghPos[t + 1], ghPos[t + 2]));
      beltPts.push(new THREE.Vector3(ghPos[b] + side * 0.012, ghPos[b + 1], ghPos[b + 2]));
    }
    chassis.add(
      new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(topPts), 64, 0.011, 6, false), chromeMat),
      new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(beltPts), 64, 0.01, 6, false), chromeMat)
    );

    // Flush rear door handle (gizli kapı kolu)
    const rHandlePocket = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.036, 0.22), glossTrim);
    rHandlePocket.position.set(side * 0.935, 0.85, -0.58);
    chassis.add(rHandlePocket);
    const rHandle = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.026, 0.19), blackPaint);
    rHandle.position.set(side * 0.942, 0.85, -0.58);
    chassis.add(rHandle);
  }

  // =========================================================================
  // 3. OPENING FRONT DOORS (with Flush Handles, Real-Time Mirrors & Signals)
  // =========================================================================
  const rearMirrorRT = new THREE.WebGLRenderTarget(1024, 384, { samples: 2 });
  rearMirrorRT.texture.minFilter = THREE.LinearFilter;
  rearMirrorRT.texture.magFilter = THREE.LinearFilter;

  const leftMirrorRT = new THREE.WebGLRenderTarget(640, 400, { samples: 2 });
  leftMirrorRT.texture.minFilter = THREE.LinearFilter;
  leftMirrorRT.texture.magFilter = THREE.LinearFilter;

  const rightMirrorRT = new THREE.WebGLRenderTarget(640, 400, { samples: 2 });
  rightMirrorRT.texture.minFilter = THREE.LinearFilter;
  rightMirrorRT.texture.magFilter = THREE.LinearFilter;

  const rearMirrorCam = new THREE.PerspectiveCamera(44, 1024 / 384, 0.4, 900);
  const leftMirrorCam = new THREE.PerspectiveCamera(46, 640 / 400, 0.4, 900);
  const rightMirrorCam = new THREE.PerspectiveCamera(46, 640 / 400, 0.4, 900);

  rearMirrorCam.position.set(0, 1.38, -2.50);
  rearMirrorCam.lookAt(0, 1.25, -28);

  leftMirrorCam.position.set(1.18, 1.02, 0.54);
  leftMirrorCam.lookAt(2.2, 0.95, -22);

  rightMirrorCam.position.set(-1.18, 1.02, 0.54);
  rightMirrorCam.lookAt(-2.2, 0.95, -22);

  chassis.add(rearMirrorCam, leftMirrorCam, rightMirrorCam);

  const makeMirrorMat = (rt) =>
    new THREE.MeshBasicMaterial({
      map: rt.texture,
    });

  const leftSignalMats = [];
  const rightSignalMats = [];
  const doorPivots = [];
  const doorHandles = [];

  for (const side of [-1, 1]) {
    // Hinge at A-pillar bottom (x = side * 0.92, z = 0.95)
    const doorPivot = new THREE.Group();
    doorPivot.position.set(side * 0.92, 0, 0.95);
    chassis.add(doorPivot);
    doorPivots.push({ pivot: doorPivot, side });

    // Door body skin (extends backward in local -Z from 0 to -1.04)
    const doorSkin = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.64, 1.04), blackPaint);
    doorSkin.position.set(0, 0.65, -0.52);
    doorSkin.castShadow = true;
    doorSkin.visible = false; // body shell provides the closed door surface; skin shows only when opening
    doorPivot.add(doorSkin);
    doorPivots[doorPivots.length - 1].skin = doorSkin;

    // Interior leather door card + brushed trim + ambient LED strip
    const doorCard = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.56, 0.98), interiorLeather);
    doorCard.position.set(-side * 0.045, 0.64, -0.52);
    doorPivot.add(doorCard);

    const doorTrim = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.07, 0.88), brushedTrimMat);
    doorTrim.position.set(-side * 0.068, 0.82, -0.52);
    doorPivot.add(doorTrim);

    const doorLed = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.012, 0.86), ambientLedMat);
    doorLed.position.set(-side * 0.075, 0.87, -0.52);
    doorPivot.add(doorLed);

    const doorArmrest = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.045, 0.52), seatLeather);
    doorArmrest.position.set(-side * 0.08, 0.64, -0.56);
    doorPivot.add(doorArmrest);

    // Door chrome window beltline
    const doorBelt = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.024, 1.04), chromeMat);
    doorBelt.position.set(side * 0.022, 0.98, -0.52);
    doorPivot.add(doorBelt);

    // Flush pop-out door handle (gizli kapı kolu)
    const handlePocket = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.036, 0.22), glossTrim);
    handlePocket.position.set(side * 0.025, 0.83, -0.76);
    doorPivot.add(handlePocket);
    const fHandle = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.026, 0.19), blackPaint);
    fHandle.position.set(side * 0.032, 0.83, -0.76);
    const fHandleChrome = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.006, 0.18), chromeMat);
    fHandleChrome.position.set(side * 0.008, 0.012, 0);
    fHandle.add(fHandleChrome);
    doorPivot.add(fHandle);
    doorHandles.push({ mesh: fHandle, side, baseX: side * 0.032 });

    // Frameless front door glass cut from the one-bow greenhouse loft (opens with the door)
    doorPivot.add(doorGlassMeshes[side]);

    // Sculpted aerodynamic wing mirror on door shoulder
    const mirrorGrp = new THREE.Group();
    mirrorGrp.position.set(side * 0.06, 1.00, -0.22);

    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.036, 0.075), glossTrim);
    arm.position.set(side * 0.04, -0.02, 0);
    mirrorGrp.add(arm);

    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.088, 16, 12), blackPaint);
    cap.scale.set(1.12, 0.64, 0.84);
    cap.position.set(side * 0.125, 0.015, -0.02);
    cap.castShadow = true;
    mirrorGrp.add(cap);

    const lowerShell = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.042, 0.11), glossTrim);
    lowerShell.position.set(side * 0.12, -0.015, -0.02);
    mirrorGrp.add(lowerShell);

    const mirrorGlass = new THREE.Mesh(
      new THREE.PlaneGeometry(0.155, 0.088),
      makeMirrorMat(side > 0 ? leftMirrorRT : rightMirrorRT)
    );
    mirrorGlass.position.set(side * 0.125, 0.012, -0.088);
    mirrorGlass.rotation.y = Math.PI;
    mirrorGlass.scale.x = -1;
    mirrorGrp.add(mirrorGlass);

    const indMat = new THREE.MeshBasicMaterial({ color: 0x3a2400 });
    const indicator = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.014, 0.022), indMat);
    indicator.position.set(side * 0.135, 0.012, 0.048);
    mirrorGrp.add(indicator);
    if (side > 0) leftSignalMats.push(indMat);
    else rightSignalMats.push(indMat);

    doorPivot.add(mirrorGrp);
  }

  // =========================================================================
  // 4. AUTHENTIC EQE V295 FRONT FASCIA (Curved Black Panel + DIGITAL LIGHT)
  // =========================================================================
  const grilleTex = createBlackPanelStarPatternTexture();
  const grilleMat = new THREE.MeshPhysicalMaterial({
    map: grilleTex,
    metalness: 0.35,
    roughness: 0.06,
    clearcoat: 1.0,
    envMapIntensity: 1.9,
  });

  // Curved Black Panel Grille following front nose bow (cylinder arc segment)
  const bpRadius = 2.65;
  const grilleCurve = new THREE.Mesh(
    // Ref. photos: large flush gloss-black panel spanning headlamp to headlamp, no chrome frame
    new THREE.CylinderGeometry(bpRadius, bpRadius, 0.27, 32, 1, true, -0.245, 0.49),
    grilleMat
  );
  grilleCurve.position.set(0, 0.55, 2.465 - bpRadius);
  chassis.add(grilleCurve);

  // Chrome surround trim arc around Black Panel
  const bpTopRim = new THREE.Mesh(
    new THREE.CylinderGeometry(bpRadius + 0.008, bpRadius + 0.008, 0.018, 28, 1, true, -0.23, 0.46),
    chromeMat
  );
  bpTopRim.position.set(0, 0.69, 2.46 - bpRadius);
  // Real V295 Black Panel has no chrome surround (see public/models reference photos)
  bpTopRim.visible = false;

  // Subtle signature Mercedes-EQ LED upper lightbar bridging the headlamps
  const eqLightbarMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xe6f2ff,
    emissiveIntensity: 1.8,
  });
  const eqLightbar = new THREE.Mesh(
    new THREE.CylinderGeometry(bpRadius + 0.01, bpRadius + 0.01, 0.014, 28, 1, true, -0.23, 0.46),
    eqLightbarMat
  );
  eqLightbar.position.set(0, 0.706, 2.46 - bpRadius);
  // EQE 350 (V295) has no front light band between the headlamps — kept only for material updates
  eqLightbar.visible = false;

  // Central Front Mercedes 3-Pointed Star + Front Camera
  const frontStar = createMercedesStar(0.105, true);
  frontStar.position.set(0, 0.57, 2.475);
  chassis.add(frontStar);

  const frontCam = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.02, 10), glossTrim);
  frontCam.rotation.x = Math.PI / 2;
  frontCam.position.set(0, 0.445, 2.475);
  chassis.add(frontCam);

  // Hood Nose Mercedes Laurel Badge
  const hoodBadge = createMercedesStar(0.036, true);
  hoodBadge.rotation.x = -Math.PI / 2 + 0.22;
  hoodBadge.position.set(0, 0.76, 2.31);
  chassis.add(hoodBadge);

  // AMG-Line Trapezoidal Lower Air Intake + Horizontal Aero Slats + ADAS Radar
  const lowerIntake = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.13, 0.07), darkUnderbody);
  lowerIntake.position.set(0, 0.31, 2.44);
  chassis.add(lowerIntake);

  for (const sy of [0.28, 0.33]) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.014, 0.08), glossTrim);
    slat.position.set(0, sy, 2.448);
    chassis.add(slat);
  }

  const radarSquare = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.09, 0.03), glossTrim);
  radarSquare.position.set(0, 0.31, 2.475);
  chassis.add(radarSquare);

  const frontLip = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.026, 0.09), glossTrim);
  frontLip.position.set(0, 0.235, 2.45);
  chassis.add(frontLip);
  const frontChromeLip = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.016, 0.04), chromeMat);
  frontChromeLip.position.set(0, 0.24, 2.485);
  chassis.add(frontChromeLip);

  // Sculpted Side Air-Curtain Intakes + Chrome Aero Flics
  for (const side of [-1, 1]) {
    const sideIntake = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.17, 0.09), darkUnderbody);
    sideIntake.position.set(side * 0.72, 0.39, 2.36);
    sideIntake.rotation.y = side * -0.34;
    chassis.add(sideIntake);

    const aeroFlic = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.02, 0.09), chromeMat);
    aeroFlic.position.set(side * 0.72, 0.39, 2.375);
    aeroFlic.rotation.y = side * -0.34;
    chassis.add(aeroFlic);
  }

  // Swept-Back DIGITAL LIGHT Headlamps + Dual Projectors + Signature V-DRL + Signals
  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xdbeafe,
    emissiveIntensity: 3.4,
    roughness: 0.06,
  });
  const drlMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xe6f2ff,
    emissiveIntensity: 2.3,
    roughness: 0.08,
  });
  const blueAccentMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0284c7,
    emissiveIntensity: 1.9,
  });

  headlightMat.side = THREE.DoubleSide;
  drlMat.side = THREE.DoubleSide;
  clearLensMat.side = THREE.DoubleSide;
  const lampHousingMat = new THREE.MeshPhysicalMaterial({
    color: 0x07080b, metalness: 0.5, roughness: 0.08, clearcoat: 1.0, side: THREE.DoubleSide,
  });

  /** Curved lamp ribbon following `path`; hTop/hBot = height above/below path (fn of t). */
  function makeRibbon(path, hTop, hBot, mat, side, outward = 0) {
    const pts = new THREE.CatmullRomCurve3(path).getPoints(28);
    const pos = [];
    const idx = [];
    pts.forEach((p, i) => {
      const t = i / (pts.length - 1);
      const x = p.x + side * outward * 0.7;
      const z = p.z + Math.sign(p.z) * outward * 0.7;
      pos.push(x, p.y + hTop(t), z, x, p.y - hBot(t), z);
      if (i) {
        const a = (i - 1) * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return new THREE.Mesh(g, mat);
  }

  const headlightBeams = [];
  for (const side of [-1, 1]) {
    // Slim swept-back V295 lamp wrapping the front corner from the Black Panel up the fender
    const lampPath = [
      [0.44, 0.655, 2.5], [0.62, 0.675, 2.455], [0.775, 0.71, 2.315], [0.875, 0.745, 2.135],
    ].map(([x, y, z]) => new THREE.Vector3(side * x, y, z));
    const taper = (a) => (t) => a * (1 - 0.5 * t);
    chassis.add(makeRibbon(lampPath, taper(0.048), taper(0.042), lampHousingMat, side, 0));

    for (const t of [0.12, 0.3]) {
      const p = new THREE.CatmullRomCurve3(lampPath).getPoint(t);
      const proj = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.024, 0.02, 16), headlightMat);
      proj.rotation.x = Math.PI / 2 - 0.1;
      proj.rotation.z = side * 0.3;
      proj.position.set(p.x + side * 0.004, p.y - 0.004, p.z + 0.006);
      chassis.add(proj);
    }
    // Signature EQE DRL "eyebrow" along the upper lamp edge + blue accent
    chassis.add(makeRibbon(lampPath, taper(0.044), (t) => -0.032 * (1 - 0.5 * t), drlMat, side, 0.005));
    const accP = new THREE.CatmullRomCurve3(lampPath).getPoint(0.5);
    const accent = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.012, 0.012), blueAccentMat);
    accent.position.set(accP.x + side * 0.006, accP.y - 0.012, accP.z + 0.006);
    accent.rotation.y = side * -0.6;
    chassis.add(accent);

    // Front amber turn signal (lower lamp band)
    const fSigMat = new THREE.MeshBasicMaterial({ color: 0x331c00, side: THREE.DoubleSide });
    chassis.add(makeRibbon(lampPath, (t) => -0.024 * (1 - 0.5 * t), taper(0.038), fSigMat, side, 0.005));
    if (side > 0) leftSignalMats.push(fSigMat);
    else rightSignalMats.push(fSigMat);

    // Clear polycarbonate cover over the whole lamp
    chassis.add(makeRibbon(lampPath, taper(0.052), taper(0.046), clearLensMat, side, 0.011));

    const spot = new THREE.SpotLight(0xf1f7ff, 18, 105, Math.PI / 4.8, 0.46, 1.3);
    spot.position.set(side * 0.68, 0.68, 2.48);
    const target = new THREE.Object3D();
    target.position.set(side * 0.85, 0.1, 30);
    chassis.add(target);
    spot.target = target;
    chassis.add(spot);
    headlightBeams.push(spot);
  }

  // =========================================================================
  // 5. AUTHENTIC EQE V295 REAR DESIGN (Helix Taillight Bar + Diffuser + Badges)
  // =========================================================================
  const helixTex = createHelixTaillightTexture();
  const tailBarMat = new THREE.MeshStandardMaterial({
    map: helixTex,
    emissiveMap: helixTex,
    emissive: 0xffffff,
    emissiveIntensity: 2.3,
    roughness: 0.10,
  });

  // Curved full-width 3D Helix taillight bar following rear trunk curvature
  const rearRadius = 3.2;
  const tailBar = new THREE.Mesh(
    new THREE.CylinderGeometry(rearRadius, rearRadius, 0.056, 32, 1, true, Math.PI - 0.27, 0.54),
    tailBarMat
  );
  tailBar.position.set(0, 0.86, -2.44 + rearRadius);
  // (replaced by the full-width light band ribbon below, which follows the real rear contour)
  tailBar.visible = false;

  // Subtle AMG-Line gloss black trunk lip spoiler
  const lipSpoiler = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.025, 0.065), glossTrim);
  lipSpoiler.position.set(0, 0.918, -2.39);
  lipSpoiler.rotation.x = -0.18;
  chassis.add(lipSpoiler);

  const rearStar = createMercedesStar(0.072, true);
  rearStar.position.set(0, 0.73, -2.485);
  rearStar.rotation.y = Math.PI;
  chassis.add(rearStar);

  // "EQE 350" chrome badge on left side of trunk
  const eqeBadge = new THREE.Mesh(
    new THREE.PlaneGeometry(0.24, 0.058),
    new THREE.MeshBasicMaterial({ map: createEqeBadgeTexture(), transparent: true })
  );
  eqeBadge.position.set(0.5, 0.74, -2.478);
  eqeBadge.rotation.y = Math.PI;
  chassis.add(eqeBadge);

  const brakeMat = new THREE.MeshStandardMaterial({
    color: 0xdd1111,
    emissive: 0xff2222,
    emissiveIntensity: 1.6,
    roughness: 0.12,
    side: THREE.DoubleSide,
  });
  const thirdBrake = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.022, 0.03), brakeMat);
  thirdBrake.position.set(0, 1.375, -1.14);
  chassis.add(thirdBrake);

  const reverseMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xffffff,
    emissiveIntensity: 0.0,
  });

  for (const side of [-1, 1]) {
    // Wrap-around tail lamp following the rear corner (joined by the Helix light band)
    const tailPath = [
      [0.46, 0.85, -2.505], [0.68, 0.845, -2.43], [0.845, 0.84, -2.285], [0.905, 0.835, -2.12],
    ].map(([x, y, z]) => new THREE.Vector3(side * x, y, z));
    chassis.add(makeRibbon(tailPath, (t) => 0.045 * (1 - 0.3 * t), (t) => 0.04 * (1 - 0.3 * t), brakeMat, side, 0.004));
    chassis.add(makeRibbon(tailPath, () => 0.05, () => 0.045, lampHousingMat, side, -0.004));

    const rev = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.028, 0.04), reverseMat);
    rev.position.set(side * 0.46, 0.82, -2.435);
    chassis.add(rev);

    const rSigMat = new THREE.MeshBasicMaterial({ color: 0x331c00 });
    const rSig = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.020, 0.05), rSigMat);
    rSig.position.set(side * 0.70, 0.79, -2.41);
    rSig.rotation.y = side * 0.18;
    chassis.add(rSig);
    if (side > 0) leftSignalMats.push(rSigMat);
    else rightSignalMats.push(rSigMat);

    // Rear bumper vertical air-outlet slots
    const rVent = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.16, 0.05), darkUnderbody);
    rVent.position.set(side * 0.78, 0.56, -2.38);
    rVent.rotation.y = side * 0.25;
    chassis.add(rVent);
  }

  // Full-width rear light band across the trunk lid (reference photos: thin continuous red line
  // joining both wrap-around tail lamps). Uses brakeMat so it brightens when braking.
  const bandPath = [
    [-0.905, 0.835, -2.12], [-0.845, 0.84, -2.285], [-0.68, 0.845, -2.43], [-0.4, 0.848, -2.5],
    [0, 0.85, -2.515], [0.4, 0.848, -2.5], [0.68, 0.845, -2.43], [0.845, 0.84, -2.285], [0.905, 0.835, -2.12],
  ].map(([x, y, z]) => new THREE.Vector3(x, y, z));
  chassis.add(makeRibbon(bandPath, () => 0.012, () => 0.01, brakeMat, 1, 0.006));
  chassis.add(makeRibbon(bandPath, () => 0.022, () => 0.02, lampHousingMat, 1, 0.002));

  // "4MATIC" badge on the right side of the trunk lid (mirrors the EQE 350 badge)
  {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 64;
    const ctx = c.getContext('2d');
    ctx.font = 'italic bold 40px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText('4MATIC', 128, 34);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const badge = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.05), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
    badge.position.set(-0.5, 0.74, -2.478);
    badge.rotation.y = Math.PI;
    chassis.add(badge);
  }

  // Body-colour rear bumper with slim gloss-black diffuser insert, chrome corner trims and
  // red bumper reflectors (replaces the former oversized finned black box)
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.1, 0.06), glossTrim);
  diffuser.position.set(0, 0.29, -2.47);
  chassis.add(diffuser);
  const reflMat = new THREE.MeshStandardMaterial({ color: 0x7f1010, emissive: 0x3a0505, roughness: 0.2 });
  for (const side of [-1, 1]) {
    const trim = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.022, 0.03), chromeMat);
    trim.position.set(side * 0.5, 0.31, -2.49);
    chassis.add(trim);
    const trim2 = trim.clone();
    trim2.position.y = 0.27;
    chassis.add(trim2);
    const refl = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.025, 0.02), reflMat);
    refl.position.set(side * 0.62, 0.45, -2.475);
    chassis.add(refl);
  }

  const brakePointLight = new THREE.PointLight(0xff2222, 0.4, 7.5);
  brakePointLight.position.set(0, 0.82, -2.58);
  chassis.add(brakePointLight);

  // =========================================================================
  // 6. TURKISH LICENSE PLATES (34 MS 5467)
  // =========================================================================
  const plateTex = createTurkishPlateTexture('34 MS 5467');
  const plateMat = new THREE.MeshStandardMaterial({
    map: plateTex,
    roughness: 0.30,
    metalness: 0.08,
  });
  const plateGeom = new THREE.PlaneGeometry(0.52, 0.112);

  const frontPlateHolder = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.125, 0.03), glossTrim);
  frontPlateHolder.position.set(0, 0.39, 2.465);
  chassis.add(frontPlateHolder);

  const frontPlate = new THREE.Mesh(plateGeom, plateMat);
  frontPlate.position.set(0, 0.39, 2.482);
  chassis.add(frontPlate);

  const rearPlateHolder = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.125, 0.03), glossTrim);
  rearPlateHolder.position.set(0, 0.54, -2.455);
  chassis.add(rearPlateHolder);

  const rearPlate = new THREE.Mesh(plateGeom, plateMat);
  rearPlate.position.set(0, 0.54, -2.472);
  rearPlate.rotation.y = Math.PI;
  chassis.add(rearPlate);

  // =========================================================================
  // 7. AUTHENTIC MERCEDES-BENZ EQE V295 COCKPIT INTERIOR
  // =========================================================================
  const cockpit = new THREE.Group();
  chassis.add(cockpit);

  // Sculpted upper leather dashboard cowl + instrument hood
  const dashUpper = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.14, 0.52), interiorLeather);
  dashUpper.position.set(0, 0.96, 0.72);
  cockpit.add(dashUpper);

  const dashLower = new THREE.Mesh(new THREE.BoxGeometry(1.54, 0.18, 0.44), interiorLeather);
  dashLower.position.set(0, 0.83, 0.74);
  cockpit.add(dashLower);

  const dashTrim = new THREE.Mesh(new THREE.BoxGeometry(1.54, 0.09, 0.44), brushedTrimMat);
  dashTrim.position.set(0, 0.92, 0.67);
  cockpit.add(dashTrim);

  // Wrap-around cyan/blue Mercedes ambient light piping across dashboard
  const dashLed = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.012, 0.018), ambientLedMat);
  dashLed.position.set(0, 0.995, 0.468);
  cockpit.add(dashLed);

  // 4 Signature Mercedes Turbine Air Vents (outer left/right + dual center above MBUX)
  for (const vx of [-0.66, -0.10, 0.10, 0.66]) {
    const vy = Math.abs(vx) > 0.4 ? 0.955 : 1.045;
    const vz = Math.abs(vx) > 0.4 ? 0.465 : 0.495;
    const ventRing = new THREE.Mesh(new THREE.TorusGeometry(0.044, 0.009, 10, 22), chromeMat);
    ventRing.position.set(vx, vy, vz);
    cockpit.add(ventRing);
    const ventCore = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.02, 14), brushedTrimMat);
    ventCore.rotation.x = Math.PI / 2;
    ventCore.position.set(vx, vy, vz + 0.004);
    cockpit.add(ventCore);
  }

  // Floating EQE Center Console + Storage Lid + Cupholder Trim
  const centerConsole = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.24, 1.15), glossTrim);
  centerConsole.position.set(0, 0.64, 0.02);
  cockpit.add(centerConsole);

  const centerArmrest = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.46), seatLeather);
  centerArmrest.position.set(0, 0.78, -0.26);
  cockpit.add(centerArmrest);

  for (const side of [-1, 1]) {
    const consoleLed = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.012, 0.98), ambientLedMat);
    consoleLed.position.set(side * 0.162, 0.76, 0.04);
    cockpit.add(consoleLed);
  }

  // 12.3" HD Digital Driver Cluster behind steering wheel (1024x384)
  const clusterRenderer = createDynamicClusterRenderer();
  const clusterBezel = new THREE.Mesh(new THREE.BoxGeometry(0.41, 0.165, 0.025), glossTrim);
  clusterBezel.position.set(0.36, 1.04, 0.595);
  clusterBezel.rotation.x = -0.10;
  cockpit.add(clusterBezel);

  const clusterScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.385, 0.144),
    new THREE.MeshBasicMaterial({ map: clusterRenderer.texture })
  );
  clusterScreen.position.set(0.36, 1.04, 0.578);
  clusterScreen.rotation.y = Math.PI;
  clusterScreen.rotation.x = -0.10; // must match bezel tilt (was inverted → hidden behind bezel)
  cockpit.add(clusterScreen);

  // 12.8" Portrait OLED MBUX Center Touchscreen flowing out of center console (768x960)
  const mbuxRenderer = createDynamicMbuxRenderer();
  const mbuxBezel = new THREE.Mesh(new THREE.BoxGeometry(0.29, 0.34, 0.025), glossTrim);
  mbuxBezel.position.set(0.0, 0.87, 0.49);
  mbuxBezel.rotation.x = -0.34;
  cockpit.add(mbuxBezel);

  const mbuxScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.268, 0.315),
    new THREE.MeshBasicMaterial({ map: mbuxRenderer.texture })
  );
  mbuxScreen.position.set(0.0, 0.875, 0.472);
  mbuxScreen.rotation.y = Math.PI;
  mbuxScreen.rotation.x = -0.34;
  cockpit.add(mbuxScreen);

  // Front & Rear Sculpted Leather Seats with Side Bolsters & Integrated Headrests
  for (const sz of [0.02, -0.82]) {
    for (const sx of [-0.38, 0.38]) {
      const seatGrp = new THREE.Group();
      seatGrp.position.set(sx, 0.42, sz);

      const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.12, 0.48), seatLeather);
      seatGrp.add(cushion);

      const backrest = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.56, 0.12), seatLeather);
      backrest.position.set(0, 0.30, -0.18);
      backrest.rotation.x = 0.22;
      seatGrp.add(backrest);

      for (const bSide of [-1, 1]) {
        const bolster = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.44, 0.14), seatLeather);
        bolster.position.set(bSide * 0.21, 0.26, -0.15);
        bolster.rotation.x = 0.22;
        seatGrp.add(bolster);
      }

      const headrest = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.18, 0.09), seatLeather);
      headrest.position.set(0, 0.65, -0.24);
      headrest.rotation.x = 0.12;
      seatGrp.add(headrest);

      cockpit.add(seatGrp);
    }
  }

  // Footwell Brake & Accelerator Pedals
  const accelPedal = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, 0.02), chromeMat);
  accelPedal.position.set(0.26, 0.36, 0.86);
  accelPedal.rotation.x = -0.45;
  cockpit.add(accelPedal);

  const brakePedal = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.06, 0.02), chromeMat);
  brakePedal.position.set(0.38, 0.40, 0.85);
  brakePedal.rotation.x = -0.35;
  cockpit.add(brakePedal);

  // Frameless Interior Rearview Mirror (512x192 HD) + Overhead Console
  const overheadConsole = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.04, 0.16), headlinerMat);
  overheadConsole.position.set(0, 1.435, 0.54);
  cockpit.add(overheadConsole);

  const intMirrorFrame = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.066, 0.022), glossTrim);
  intMirrorFrame.position.set(0.0, 1.355, 0.58);
  intMirrorFrame.rotation.y = -0.05;
  cockpit.add(intMirrorFrame);

  const intMirrorGlass = new THREE.Mesh(
    new THREE.PlaneGeometry(0.226, 0.055),
    makeMirrorMat(rearMirrorRT)
  );
  intMirrorGlass.position.set(0.0, 1.355, 0.567);
  intMirrorGlass.rotation.y = Math.PI - 0.05;
  intMirrorGlass.scale.x = -1;
  cockpit.add(intMirrorGlass);

  // Authentic Mercedes-Benz AMG-Line Twin-Spoke Steering Wheel
  const steeringWheel = new THREE.Group();
  steeringWheel.position.set(0.36, 0.955, 0.40);
  steeringWheel.rotation.x = -0.32;

  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.020, 14, 34), interiorLeather);
  steeringWheel.add(rim);

  // Flat-bottom sporty lower grip insert
  const flatBottom = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.026, 0.036), brushedTrimMat);
  flatBottom.position.set(0, -0.158, 0);
  steeringWheel.add(flatBottom);

  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.054, 0.058, 0.038, 24), interiorLeather);
  hub.rotation.x = Math.PI / 2;
  steeringWheel.add(hub);

  const hubChrome = new THREE.Mesh(new THREE.TorusGeometry(0.050, 0.004, 8, 24), chromeMat);
  hubChrome.position.z = -0.019;
  steeringWheel.add(hubChrome);

  // Twin horizontal spokes + split bottom V-spoke
  for (const sy of [0.015, -0.015]) {
    const spokeH = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.016, 0.018), brushedTrimMat);
    spokeH.position.y = sy;
    steeringWheel.add(spokeH);
  }
  const spokeBL = new THREE.Mesh(new THREE.BoxGeometry(0.020, 0.135, 0.018), brushedTrimMat);
  spokeBL.position.set(0.020, -0.085, 0);
  spokeBL.rotation.z = -0.12;
  const spokeBR = spokeBL.clone();
  spokeBR.position.x = -0.020;
  spokeBR.rotation.z = 0.12;
  steeringWheel.add(spokeBL, spokeBR);

  const wheelStar = createMercedesStar(0.026, false);
  wheelStar.position.z = -0.022;
  wheelStar.rotation.y = Math.PI;
  steeringWheel.add(wheelStar);
  cockpit.add(steeringWheel);

  // =========================================================================
  // 8. 20-INCH MERCEDES-EQ BI-COLOR AERO WHEELS & VENTILATED BRAKES
  // =========================================================================
  const wheelRadius = 0.355;
  const wheelWidth = 0.255;
  const tireTex = createTireTextures();
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x15171c,
    bumpMap: tireTex.treadBump,
    bumpScale: 0.018,
    roughness: 0.82,
    metalness: 0.05,
  });
  const alloyMat = new THREE.MeshStandardMaterial({
    color: 0xe6edf5,
    metalness: 0.94,
    roughness: 0.14,
    envMapIntensity: 1.75,
  });
  const darkAlloyMat = new THREE.MeshStandardMaterial({
    color: 0x0b0e14,
    metalness: 0.72,
    roughness: 0.18,
    envMapIntensity: 1.4,
  });
  const discMat = new THREE.MeshStandardMaterial({
    map: tireTex.discMap,
    metalness: 0.88,
    roughness: 0.26,
  });
  const caliperMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    metalness: 0.78,
    roughness: 0.24,
  });

  const wheelConfigs = [
    { x: 0.865, z: 1.56, front: true, side: 1 },
    { x: -0.865, z: 1.56, front: true, side: -1 },
    { x: 0.875, z: -1.56, front: false, side: 1 },
    { x: -0.875, z: -1.56, front: false, side: -1 },
  ];

  const wheels = [];
  for (const cfg of wheelConfigs) {
    const steerPivot = new THREE.Group();
    steerPivot.position.set(cfg.x, wheelRadius, cfg.z);
    root.add(steerPivot);

    // Stationary brake caliper inside wheel
    const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.145, 0.095), caliperMat);
    caliper.position.set(-cfg.side * 0.032, 0.045, -0.135);
    steerPivot.add(caliper);

    const spinGroup = new THREE.Group();
    steerPivot.add(spinGroup);

    const tire = new THREE.Mesh(
      new THREE.CylinderGeometry(wheelRadius, wheelRadius, wheelWidth - 0.03, 36),
      tireMat
    );
    tire.rotation.z = Math.PI / 2;
    tire.castShadow = true;
    spinGroup.add(tire);

    // Rounded tire sidewall shoulders
    for (const sSide of [-1, 1]) {
      const sidewall = new THREE.Mesh(
        new THREE.TorusGeometry(wheelRadius - 0.044, 0.045, 12, 32),
        tireMat
      );
      sidewall.rotation.y = Math.PI / 2;
      sidewall.position.x = sSide * (wheelWidth * 0.5 - 0.041);
      spinGroup.add(sidewall);
    }

    // Bi-color wheel barrel + outer machined rim lip
    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.258, 0.258, wheelWidth + 0.004, 30),
      darkAlloyMat
    );
    barrel.rotation.z = Math.PI / 2;
    spinGroup.add(barrel);

    const outerLip = new THREE.Mesh(new THREE.TorusGeometry(0.252, 0.011, 10, 32), alloyMat);
    outerLip.rotation.y = Math.PI / 2;
    outerLip.position.x = cfg.side * (wheelWidth / 2);
    spinGroup.add(outerLip);

    // Cross-drilled ventilated brake rotor
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.205, 0.205, 0.026, 28), discMat);
    disc.rotation.z = Math.PI / 2;
    disc.position.x = -cfg.side * 0.026;
    spinGroup.add(disc);

    // Mercedes-EQ 5-twin-spoke bi-color aero design
    for (let s = 0; s < 5; s++) {
      const baseAng = (s / 5) * Math.PI * 2;
      for (const offset of [-0.14, 0.14]) {
        const ang = baseAng + offset;
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.215, 0.022), alloyMat);
        spoke.position.set(
          cfg.side * (wheelWidth / 2 + 0.002),
          Math.cos(ang) * 0.138,
          Math.sin(ang) * 0.138
        );
        spoke.rotation.x = ang;
        spinGroup.add(spoke);
      }
      // Gloss-black aero inlay wedge between twin spokes
      const aeroInlay = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.15, 0.068), darkAlloyMat);
      aeroInlay.position.set(
        cfg.side * (wheelWidth / 2 - 0.002),
        Math.cos(baseAng + Math.PI / 5) * 0.155,
        Math.sin(baseAng + Math.PI / 5) * 0.155
      );
      aeroInlay.rotation.x = baseAng + Math.PI / 5;
      spinGroup.add(aeroInlay);
    }

    // Center cap with Mercedes Star
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.02, 18), glossTrim);
    cap.rotation.z = Math.PI / 2;
    cap.position.x = cfg.side * (wheelWidth / 2 + 0.005);
    spinGroup.add(cap);

    const hubStar = createMercedesStar(0.028, false);
    hubStar.position.x = cfg.side * (wheelWidth / 2 + 0.016);
    hubStar.rotation.y = cfg.side > 0 ? Math.PI / 2 : -Math.PI / 2;
    spinGroup.add(hubStar);

    wheels.push({ steerPivot, spinGroup, front: cfg.front });
  }

  let mirrorTick = 0;
  let doorsTargetOpen = false;
  let doorOpenProgress = 0;
  let doorSideMask = null;

  return {
    root,
    chassis,
    wheels,
    steeringWheel,
    wheelRadius,
    headlightBeams,
    mbuxScreen,
    toggleDoors() {
      doorsTargetOpen = !doorsTargetOpen;
      return doorsTargetOpen;
    },
    /** side: null = both, 1 = left/driver, -1 = right/passenger */
    setDoorsOpen(open, side = null) {
      doorsTargetOpen = !!open;
      if (open) doorSideMask = side;
    },
    isDoorsOpen() {
      return doorsTargetOpen;
    },
    updateVisuals({
      speedMs,
      speedKmh = 0,
      steerAngle,
      steeringWheelAngle = null,
      brakeOn,
      reverseOn,
      pitch,
      roll,
      bounce,
      dt,
      headlightsOn = true,
      highBeam = false,
      signalLeft = false,
      signalRight = false,
      blinkOn = false,
      powerPct = 0,
      batteryPct = 96,
      rangeKm = 550,
      gear = 'D',
      roadName = '',
      regionName = '',
      remainingKm = 69.2,
      weatherLabel = 'Gündüz',
      mediaState = null,
    }) {
      chassis.position.y = bounce;
      chassis.rotation.x = pitch;
      chassis.rotation.z = roll;

      const spinDelta = (speedMs / wheelRadius) * dt;
      for (const w of wheels) {
        if (w.front) w.steerPivot.rotation.y = steerAngle;
        w.spinGroup.rotation.x += spinDelta;
      }

      // Synchronize steering wheel directly with front wheel steering rack
      steeringWheel.rotation.z =
        steeringWheelAngle !== null ? steeringWheelAngle : -steerAngle * 14.5;

      // Auto-close doors safely above 12 km/h, smooth opening animation otherwise
      if (speedKmh > 12 && doorsTargetOpen) {
        doorsTargetOpen = false;
      }
      const targetDoor = doorsTargetOpen ? 1 : 0;
      doorOpenProgress += (targetDoor - doorOpenProgress) * (1 - Math.exp(-6.5 * dt));
      if (Math.abs(doorOpenProgress - targetDoor) < 0.002) doorOpenProgress = targetDoor;

      const openAngle = doorOpenProgress * 1.02; // ~58 deg
      for (const dp of doorPivots) {
        const a = doorSideMask === null || doorSideMask === dp.side ? openAngle : 0;
        dp.pivot.rotation.y = dp.side > 0 ? -a : a;
        if (dp.skin) dp.skin.visible = a > 0.01;
      }
      for (const dh of doorHandles) {
        dh.mesh.position.x = dh.baseX + dh.side * (doorOpenProgress * 0.018);
      }

      brakeMat.emissiveIntensity = brakeOn ? 6.5 : 1.5;
      brakePointLight.intensity = brakeOn ? 3.2 : 0.35;
      reverseMat.emissiveIntensity = reverseOn ? 4.8 : 0.0;

      const beamPower = !headlightsOn ? 0 : highBeam ? 48 : 22;
      const beamDist = highBeam ? 140 : 98;
      for (const sp of headlightBeams) {
        sp.intensity = beamPower;
        sp.distance = beamDist;
      }
      headlightMat.emissiveIntensity = headlightsOn ? (highBeam ? 4.5 : 3.4) : 0.4;
      eqLightbarMat.emissiveIntensity = headlightsOn ? 2.2 : 0.4;

      const lCol = signalLeft && blinkOn ? 0xff9900 : 0x331c00;
      const rCol = signalRight && blinkOn ? 0xff9900 : 0x331c00;
      for (const m of leftSignalMats) m.color.setHex(lCol);
      for (const m of rightSignalMats) m.color.setHex(rCol);

      clusterRenderer.update({
        speedKmh,
        powerPct,
        batteryPct,
        rangeKm,
        gear,
        signalLeft,
        signalRight,
        blinkOn,
      });
      mbuxRenderer.update({
        roadName,
        regionName,
        remainingKm,
        weather: weatherLabel,
        mediaState,
      });
    },

    updateMirrors(renderer, scene, mainCamera, activeCameraId, qualityLevel) {
      if (qualityLevel === 'low' || activeCameraId !== 'cockpit') return;
      mirrorTick++;
      const mod = qualityLevel === 'ultra' || qualityLevel === 'high' ? 1 : 2;
      if (mirrorTick > 1 && mirrorTick % mod !== 0) return;

      const prevTarget = renderer.getRenderTarget();
      const prevShadowAuto = renderer.shadowMap.autoUpdate;
      renderer.shadowMap.autoUpdate = false;

      renderer.setRenderTarget(rearMirrorRT);
      renderer.render(scene, rearMirrorCam);

      if (qualityLevel === 'high' || qualityLevel === 'ultra') {
        renderer.setRenderTarget(leftMirrorRT);
        renderer.render(scene, leftMirrorCam);

        renderer.setRenderTarget(rightMirrorRT);
        renderer.render(scene, rightMirrorCam);
      }

      renderer.shadowMap.autoUpdate = prevShadowAuto;
      renderer.setRenderTarget(prevTarget);
    },
  };
}
