import * as THREE from 'three';
import {
  createAsphaltMaps,
  createSidewalkTextures,
  createTerrainTextures,
  createBuildingFacadeSets,
  createBarkTextures,
  createFoliageTextures,
  createWaterNormalMap,
} from '../car/textures.js';

const POINTS_PER_CHUNK = 20; // 20 * 20m = 400m per chunk

function createHighwaySignTexture(topText, subText, bgColor = '#0b5ed7') {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, 512, 192);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, 496, 176);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 52px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(topText, 256, 74);

  ctx.font = '600 32px "Segoe UI", Arial, sans-serif';
  ctx.fillStyle = '#dbeafe';
  ctx.fillText(subText, 256, 134);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createSpeedSignTexture(speed) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(64, 64, 60, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 14;
  ctx.strokeStyle = '#dc2626';
  ctx.beginPath();
  ctx.arc(64, 64, 52, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#111827';
  ctx.font = 'bold 48px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(speed), 64, 67);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createLampHaloTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  g.addColorStop(0, 'rgba(255, 226, 150, 0.9)');
  g.addColorStop(0.28, 'rgba(255, 204, 110, 0.35)');
  g.addColorStop(1, 'rgba(255, 190, 90, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const JERSEY_PROFILE = [
  [-0.28, -0.08],
  [-0.25, 0.14],
  [-0.11, 0.36],
  [-0.09, 0.86],
  [0.09, 0.86],
  [0.11, 0.36],
  [0.25, 0.14],
  [0.28, -0.08],
];

const PARAPET_PROFILE = [
  [-0.22, -0.08],
  [-0.18, 0.24],
  [-0.13, 0.96],
  [0.13, 0.96],
  [0.18, 0.24],
  [0.22, -0.08],
];

const CURB_PROFILE = [
  [-0.12, -0.05],
  [-0.11, 0.17],
  [0.11, 0.17],
  [0.12, -0.05],
];

function makeWBeamProfile(facingSign = 1) {
  return [
    [-0.04 * facingSign, 0.44],
    [0.07 * facingSign, 0.50],
    [0.01 * facingSign, 0.60],
    [0.07 * facingSign, 0.70],
    [-0.04 * facingSign, 0.76],
    [-0.08 * facingSign, 0.76],
    [-0.08 * facingSign, 0.44],
  ];
}

/**
 * Sweeps a closed 2D cross-section profile [(u, h), ...] along a 3D road-offset spine,
 * with forward monotonicity guard so sharp inner curves never self-intersect.
 */
function buildSweptProfileGeometry(spine, profile) {
  if (spine.length < 2) return null;

  // Filter out any folded/reversed vertices on extreme tight inner curves
  const clean = [spine[0]];
  for (let i = 1; i < spine.length; i++) {
    const prev = clean[clean.length - 1];
    const curr = spine[i];
    const dx = curr.x - prev.x;
    const dz = curr.z - prev.z;
    const fwdDot = dx * prev.tx + dz * prev.tz;
    if (fwdDot > 1.2 || i === spine.length - 1 && fwdDot > 0.2) {
      clean.push(curr);
    }
  }
  if (clean.length < 2) return null;

  const pCount = profile.length;
  const positions = [];
  const uvs = [];
  const indices = [];

  // Duplicate profile edges with separate normals per quad face for crisp shading
  let cumDist = 0;
  for (let i = 0; i < clean.length - 1; i++) {
    const a = clean[i];
    const b = clean[i + 1];
    const segD = Math.hypot(b.x - a.x, b.z - a.z);
    const nextDist = cumDist + segD;

    for (let j = 0; j < pCount; j++) {
      const [u0, h0] = profile[j];
      const [u1, h1] = profile[(j + 1) % pCount];

      const base = positions.length / 3;
      positions.push(
        a.x + a.lx * u0, a.y + h0, a.z + a.lz * u0,
        a.x + a.lx * u1, a.y + h1, a.z + a.lz * u1,
        b.x + b.lx * u0, b.y + h0, b.z + b.lz * u0,
        b.x + b.lx * u1, b.y + h1, b.z + b.lz * u1
      );
      uvs.push(
        0, cumDist * 0.25,
        1, cumDist * 0.25,
        0, nextDist * 0.25,
        1, nextDist * 0.25
      );
      indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
    }
    cumDist = nextDist;
  }

  // End caps
  for (const endIdx of [0, clean.length - 1]) {
    const pt = clean[endIdx];
    const isStart = endIdx === 0;
    const cx = pt.x;
    const cy = pt.y + (profile[0][1] + profile[Math.floor(pCount / 2)][1]) * 0.5;
    const cz = pt.z;
    const centerBase = positions.length / 3;
    positions.push(cx, cy, cz);
    uvs.push(0.5, 0.5);
    for (let j = 0; j < pCount; j++) {
      const [u, h] = profile[j];
      positions.push(pt.x + pt.lx * u, pt.y + h, pt.z + pt.lz * u);
      uvs.push(u + 0.5, h);
    }
    for (let j = 0; j < pCount; j++) {
      const n = (j + 1) % pCount;
      if (isStart) indices.push(centerBase, centerBase + 1 + j, centerBase + 1 + n);
      else indices.push(centerBase, centerBase + 1 + n, centerBase + 1 + j);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

export class ChunkWorld {
  constructor(scene, routeSystem) {
    this.scene = scene;
    this.route = routeSystem;
    this.chunks = new Map();
    // Objects dropped/moved because they would stand on a road (diagnostics)
    this.rejected = { buildings: 0, trees: 0, shrubs: 0, lamps: 0, bollards: 0 };

    this.totalChunks = Math.ceil((this.route.points.length - 1) / POINTS_PER_CHUNK);

    this.backChunks = 2;
    this.aheadChunks = 4;

    // Shared PBR textures & materials
    const asphalt = createAsphaltMaps();
    this.roadMat = new THREE.MeshPhysicalMaterial({
      map: asphalt.map,
      normalMap: asphalt.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: asphalt.roughnessMap,
      color: 0xb6bec8,
      roughness: 0.88,
      metalness: 0.05,
      clearcoat: 0.0,
      clearcoatRoughness: 0.1,
      envMapIntensity: 0.9,
    });

    const sidewalk = createSidewalkTextures();
    this.sidewalkMat = new THREE.MeshStandardMaterial({
      map: sidewalk.map,
      normalMap: sidewalk.normalMap,
      normalScale: new THREE.Vector2(0.7, 0.7),
      color: 0xaab1ba,
      roughness: 0.86,
      metalness: 0.04,
    });
    this.curbMat = new THREE.MeshStandardMaterial({
      color: 0x707884,
      roughness: 0.78,
      metalness: 0.05,
    });

    const urbanTerr = createTerrainTextures('urban');
    this.terrainUrbanMat = new THREE.MeshStandardMaterial({
      map: urbanTerr.map,
      normalMap: urbanTerr.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 0.94,
      metalness: 0.02,
    });

    const forestTerr = createTerrainTextures('forest');
    this.terrainForestMat = new THREE.MeshStandardMaterial({
      map: forestTerr.map,
      normalMap: forestTerr.normalMap,
      normalScale: new THREE.Vector2(0.9, 0.9),
      roughness: 0.94,
      metalness: 0.02,
    });

    // Real-lit road paint so tree/car shadows & headlights interact naturally
    this.whiteLineMat = new THREE.MeshStandardMaterial({
      color: 0xe8edf3,
      roughness: 0.52,
      metalness: 0.02,
    });
    this.yellowLineMat = new THREE.MeshStandardMaterial({
      color: 0xf5b82e,
      roughness: 0.52,
      metalness: 0.02,
    });

    this.concreteMat = new THREE.MeshStandardMaterial({
      color: 0x9aa4b2,
      roughness: 0.84,
      metalness: 0.06,
    });
    this.guardrailMat = new THREE.MeshStandardMaterial({
      color: 0xb8c2ce,
      metalness: 0.78,
      roughness: 0.30,
      envMapIntensity: 1.2,
    });
    this.delineatorPostMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.45,
    });
    this.delineatorReflectMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xef4444,
      emissiveIntensity: 0.85,
      roughness: 0.25,
    });

    this.tunnelMat = new THREE.MeshStandardMaterial({
      color: 0x293545,
      roughness: 0.88,
      side: THREE.DoubleSide,
    });
    this.poleMat = new THREE.MeshStandardMaterial({
      color: 0x526070,
      metalness: 0.72,
      roughness: 0.32,
    });
    this.lampGlowMat = new THREE.MeshStandardMaterial({
      color: 0xfff5d6,
      emissive: 0xffe4a0,
      emissiveIntensity: 0.6,
      roughness: 0.2,
    });
    this.lampHaloMat = new THREE.SpriteMaterial({
      map: createLampHaloTexture(),
      color: 0xffd98e,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    const bark = createBarkTextures();
    this.trunkMat = new THREE.MeshStandardMaterial({
      map: bark.map,
      normalMap: bark.normalMap,
      roughness: 0.92,
    });

    const fol1 = createFoliageTextures('#234c24');
    const fol2 = createFoliageTextures('#315d28');
    const fol3 = createFoliageTextures('#3f6b32');
    this.foliageMats = [
      new THREE.MeshStandardMaterial({
        map: fol1.map,
        normalMap: fol1.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughness: 0.86,
      }),
      new THREE.MeshStandardMaterial({
        map: fol2.map,
        normalMap: fol2.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughness: 0.84,
      }),
      new THREE.MeshStandardMaterial({
        map: fol3.map,
        normalMap: fol3.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughness: 0.85,
      }),
    ];

    const facadeSets = createBuildingFacadeSets();
    this.buildingMats = facadeSets.map((fs) =>
      new THREE.MeshStandardMaterial({
        map: fs.map,
        normalMap: fs.normalMap,
        normalScale: new THREE.Vector2(0.7, 0.7),
        roughnessMap: fs.roughnessMap,
        roughness: fs.isGlass ? 0.45 : 0.82,
        metalness: fs.isGlass ? 0.55 : 0.08,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: fs.emissiveMap,
        emissiveIntensity: 0.0,
        envMapIntensity: fs.isGlass ? 1.55 : 0.85,
      })
    );
    this.roofCapMat = new THREE.MeshStandardMaterial({
      color: 0x64707d,
      roughness: 0.82,
      metalness: 0.12,
    });

    this.speedSignMats = new Map();
    for (const sp of [50, 70, 90, 110]) {
      this.speedSignMats.set(
        sp,
        new THREE.MeshStandardMaterial({
          map: createSpeedSignTexture(sp),
          roughness: 0.38,
          metalness: 0.08,
        })
      );
    }

    // Animated water normal map
    this.waterNormalTex = createWaterNormalMap();
    this.waterNormalTex.repeat.set(36, 36);
    this.damNormalTex = this.waterNormalTex.clone();
    this.damNormalTex.repeat.set(10, 10);
    this.damNormalTex.needsUpdate = true;

    this._buildGlobalLandmarks();
  }

  _buildGlobalLandmarks() {
    // 1. Bosphorus Strait & Black Sea animated reflective water
    const seaWaterMat = new THREE.MeshPhysicalMaterial({
      color: 0x0b486b,
      normalMap: this.waterNormalTex,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughness: 0.11,
      metalness: 0.14,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.65,
    });
    const damWaterMat = new THREE.MeshPhysicalMaterial({
      color: 0x0f566e,
      normalMap: this.damNormalTex,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.14,
      metalness: 0.12,
      clearcoat: 0.9,
      envMapIntensity: 1.5,
    });
    this.waterMats = [seaWaterMat, damWaterMat];

    const bosphorus = new THREE.Mesh(new THREE.PlaneGeometry(5000, 7000), seaWaterMat);
    bosphorus.rotation.x = -Math.PI / 2;
    bosphorus.position.set(-2580, 0.0, -300);
    this.scene.add(bosphorus);

    // Uskudar Meydani promenade stone plaza & Mihrimah-inspired dome landmark
    const p0 = this.route.points[0];
    const plaza = new THREE.Mesh(new THREE.BoxGeometry(110, 0.6, 130), this.sidewalkMat);
    plaza.position.set(p0.x - 45, p0.y - 0.35, p0.z + 10);
    plaza.receiveShadow = true;
    this.scene.add(plaza);

    const stoneMat = new THREE.MeshStandardMaterial({ color: 0xe6dfd3, roughness: 0.78 });
    const domeMat = new THREE.MeshStandardMaterial({ color: 0x5c6b7a, metalness: 0.35, roughness: 0.45 });
    const mosque = new THREE.Group();
    mosque.position.set(p0.x - 36, p0.y, p0.z - 42);
    const hall = new THREE.Mesh(new THREE.BoxGeometry(24, 13, 24), stoneMat);
    hall.position.y = 6.5;
    hall.castShadow = true;
    hall.receiveShadow = true;
    mosque.add(hall);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(10.5, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2), domeMat);
    dome.position.y = 13;
    dome.castShadow = true;
    mosque.add(dome);
    for (const sx of [-13, 13]) {
      const min = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.25, 32, 12), stoneMat);
      min.position.set(sx, 16, 10);
      min.castShadow = true;
      mosque.add(min);
      const balcony = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.35, 0.9, 12), stoneMat);
      balcony.position.set(sx, 25, 10);
      mosque.add(balcony);
      const cone = new THREE.Mesh(new THREE.ConeGeometry(1.1, 4.5, 12), domeMat);
      cone.position.set(sx, 34.2, 10);
      mosque.add(cone);
    }
    this.scene.add(mosque);

    // 2. Iconic Camlica TV & Radio Tower (369m tall landmark near Camlica Hill!)
    const camlicaPt = this.route.sampleAtS(4600);
    const tower = new THREE.Group();
    tower.position.set(camlicaPt.x + 280, camlicaPt.y + 85, camlicaPt.z + 320);
    const tMat = new THREE.MeshStandardMaterial({ color: 0xdbe2ea, metalness: 0.45, roughness: 0.32 });
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(5, 11, 220, 16), tMat);
    shaft.position.y = 110;
    tower.add(shaft);
    const pod = new THREE.Mesh(new THREE.CylinderGeometry(16, 12, 34, 18), tMat);
    pod.position.y = 178;
    tower.add(pod);
    const podGlass = new THREE.Mesh(
      new THREE.CylinderGeometry(16.2, 14.8, 10, 18),
      new THREE.MeshStandardMaterial({ color: 0x1e3a5f, metalness: 0.7, roughness: 0.15 })
    );
    podGlass.position.y = 182;
    tower.add(podGlass);
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 3.8, 120, 12), tMat);
    spire.position.y = 275;
    tower.add(spire);
    const beacon = new THREE.Mesh(
      new THREE.SphereGeometry(2.4, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xff3b3b })
    );
    beacon.position.y = 336;
    tower.add(beacon);
    this.scene.add(tower);

    // 3. Black Sea (Karadeniz) north of Sile end point
    const sileEnd = this.route.points[this.route.points.length - 1];
    const blackSea = new THREE.Mesh(new THREE.PlaneGeometry(14000, 8000), seaWaterMat);
    blackSea.rotation.x = -Math.PI / 2;
    blackSea.position.set(sileEnd.x + 800, 0.0, sileEnd.z - 4250);
    this.scene.add(blackSea);

    // 4. OSM Water bodies (Omerli Dam / ponds along corridor)
    for (const w of this.route.waters) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w.rx * 2, w.rz * 2), damWaterMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(w.x, Math.max(0.5, this.route.sampleAtS(32000).y - 16), w.z);
      this.scene.add(m);
    }

    // 5. Regional Directional Highway Gantries at verified transitions
    const signs = [
      { s: 3400, top: 'ÇAMLICA • KISIKLI', sub: 'Ümraniye / Şile Yönü ↗', bg: '#0b5ed7' },
      { s: 8800, top: 'ÜMRANİYE MERKEZ', sub: 'D020 Şile Otoyolu →', bg: '#0b5ed7' },
      { s: 13800, top: 'D020 ŞİLE OTOYOLU', sub: 'Alemdağ • Ömerli • Şile', bg: '#15803d' },
      { s: 24200, top: 'ALEMDAĞ', sub: 'Ömerli 8 km • Şile 44 km', bg: '#0b5ed7' },
      { s: 32500, top: 'ÖMERLİ', sub: 'D020 • Şile 36 km', bg: '#0b5ed7' },
      { s: this.route.totalS - 1800, top: 'ŞİLE', sub: 'Merkez / Sahil', bg: '#0b5ed7' },
    ];
    for (const sg of signs) {
      const smp = this.route.sampleAtS(sg.s);
      const grp = new THREE.Group();
      grp.position.set(smp.x, smp.y, smp.z);
      grp.rotation.y = smp.heading;

      const board = new THREE.Mesh(
        new THREE.PlaneGeometry(7.2, 2.4),
        new THREE.MeshStandardMaterial({
          map: createHighwaySignTexture(sg.top, sg.sub, sg.bg),
          roughness: 0.35,
          metalness: 0.1,
          side: THREE.DoubleSide,
        })
      );
      board.position.set(0, 6.2, 0);
      board.rotation.y = Math.PI;
      grp.add(board);

      const postL = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 7.2, 8), this.poleMat);
      // Posts 0.9 m outside the asphalt edge (were 0.02·width → touching / on the lane edge)
      const gP = this.route.points;
      const postLat = Math.max(gP[smp.index].width, gP[Math.min(gP.length - 1, smp.index + 1)].width) * 0.5 + 0.9;
      postL.position.set(postLat, 3.6, 0);
      postL.castShadow = true;
      grp.add(postL);
      const postR = postL.clone();
      postR.position.x = -postLat;
      grp.add(postR);
      const beam = new THREE.Mesh(new THREE.BoxGeometry(postLat * 2 + 0.4, 0.22, 0.22), this.poleMat);
      beam.position.set(0, 6.3, -0.05);
      grp.add(beam);

      this.scene.add(grp);
    }
  }

  _buildChunk(chunkIdx) {
    const startIdx = chunkIdx * POINTS_PER_CHUNK;
    const endIdx = Math.min(this.route.points.length - 1, startIdx + POINTS_PER_CHUNK);
    if (endIdx <= startIdx) return null;

    const grp = new THREE.Group();
    const pts = this.route.points.slice(startIdx, endIdx + 1);

    // 1. Road Ribbon + Sidewalks + World-UV Rolling Terrain
    const roadPos = [];
    const roadUvs = [];
    const roadIdx = [];

    const oppRoadPos = [];
    const oppRoadUvs = [];
    const oppRoadIdx = [];

    const medianPos = [];
    const medianUvs = [];
    const medianIdx = [];

    const terrPos = [];
    const terrUvs = [];
    const terrIdx = [];

    const sidewalkPos = [];
    const sidewalkUvs = [];
    const sidewalkIdx = [];

    let hasOpp = false;
    let hasSidewalk = false;
    const medGap = 2.2;

    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const hw = p.width * 0.5;
      const vCoord = p.s * 0.14;
      const isDivided = this.route.isDividedHighway(p);
      const isUrbanSidewalk =
        !p.bridge && (p.hw === 'primary' || p.hw === 'secondary' || p.hw === 'tertiary' || p.hw === 'residential');

      // Main carriageway
      roadPos.push(p.x + p.lx * hw, p.y + 0.02, p.z + p.lz * hw);
      roadPos.push(p.x - p.lx * hw, p.y + 0.02, p.z - p.lz * hw);
      roadUvs.push(0, vCoord, 1, vCoord);

      // Opposing carriageway + flush paved median strip on divided D020 / motorway / trunk
      if (isDivided) {
        hasOpp = true;
        const oL = hw + medGap + p.width;
        const oR = hw + medGap;
        oppRoadPos.push(p.x + p.lx * oL, p.y + 0.02, p.z + p.lz * oL);
        oppRoadPos.push(p.x + p.lx * oR, p.y + 0.02, p.z + p.lz * oR);
        oppRoadUvs.push(0, vCoord, 1, vCoord);

        medianPos.push(p.x + p.lx * oR, p.y + 0.015, p.z + p.lz * oR);
        medianPos.push(p.x + p.lx * hw, p.y + 0.015, p.z + p.lz * hw);
        medianUvs.push(0, vCoord, 1, vCoord);
      } else {
        oppRoadPos.push(p.x, p.y - 2, p.z, p.x, p.y - 2, p.z);
        oppRoadUvs.push(0, 0, 1, 0);
        medianPos.push(p.x, p.y - 2, p.z, p.x, p.y - 2, p.z);
        medianUvs.push(0, 0, 1, 0);
      }

      // Urban sidewalks with tiled world-space UVs
      if (isUrbanSidewalk) {
        hasSidewalk = true;
        const swIn = hw;
        const swOut = hw + 2.9;
        const swV = p.s * 0.35;
        sidewalkPos.push(p.x - p.lx * swIn, p.y + 0.16, p.z - p.lz * swIn);
        sidewalkPos.push(p.x - p.lx * swOut, p.y + 0.16, p.z - p.lz * swOut);
        sidewalkPos.push(p.x + p.lx * swOut, p.y + 0.16, p.z + p.lz * swOut);
        sidewalkPos.push(p.x + p.lx * swIn, p.y + 0.16, p.z + p.lz * swIn);
        sidewalkUvs.push(0, swV, 1, swV, 1, swV, 0, swV);
      } else {
        for (let k = 0; k < 4; k++) {
          sidewalkPos.push(p.x, p.y - 2, p.z);
          sidewalkUvs.push(0, 0);
        }
      }

      // 6-point lateral terrain skirt with organic hill undulations & world-space UVs
      // Overpass (route crosses over another part of itself, e.g. km 9.26 over km 10.0) is
      // treated like a bridge for the terrain, so the lower road is not buried under it.
      const terrDrop = p.bridge || this._isOverpass(p) ? -9.5 : -0.14;
      const hillBase = p.forest ? 18.0 : 5.0;
      const waveL = Math.sin(p.s * 0.008) * (p.forest ? 7.5 : 2.2) + Math.cos(p.s * 0.021) * 2.5;
      const waveR = Math.cos(p.s * 0.009 + 1.1) * (p.forest ? 6.5 : 2.0) + Math.sin(p.s * 0.019) * 2.2;

      const latOffsets = [
        { lat: 360, y: Math.max(0.1, p.y + hillBase + waveL) },
        { lat: 78, y: Math.max(0.1, p.y + (p.forest ? 4.2 : 1.0) + waveL * 0.35) },
        { lat: hw + (isDivided ? p.width + 10 : 8), y: p.y + terrDrop },
        { lat: -(hw + 8), y: p.y + terrDrop },
        { lat: -78, y: Math.max(0.1, p.y + (p.forest ? 3.8 : 0.9) + waveR * 0.35) },
        { lat: -360, y: Math.max(0.1, p.y + hillBase * 0.8 + waveR) },
      ];
      // On tight bends the inner skirt points crossed the curve centre and folded the
      // hill terrain back OVER the road (car hidden from chase/free cameras). Clamp the
      // inner-side lateral reach to ~85 % of the local turn radius.
      // Local turn radius: the tightest of the 80 m average and the adjacent 20 m segments
      // (the 80 m average alone hid hairpins, e.g. km 25.3 with R ≈ 16 m → hill folded over the road).
      const P = this.route.points;
      const gi = Math.round(p.s / this.route.stepM);
      const segTurn = (a, b) => {
        const qa = P[Math.max(0, Math.min(P.length - 1, a))], qb = P[Math.max(0, Math.min(P.length - 1, b))];
        let d = qb.heading - qa.heading;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        const arcL = Math.max(1, qb.s - qa.s);
        return { d, r: Math.abs(d) > 1e-4 ? arcL / Math.abs(d) : Infinity };
      };
      const cands = [segTurn(gi - 2, gi + 2), segTurn(gi - 1, gi), segTurn(gi, gi + 1)];
      let turnR = Infinity, dHead = 0;
      for (const c of cands) if (c.r < turnR) { turnR = c.r; dHead = c.d; }
      const innerSign = dHead > 0 ? 1 : -1; // heading increasing → turning left (+lat side)
      const minLat = hw + (isDivided ? p.width + 10 : 8) + 2;
      const reach = { 1: this._freeLateralReach(p, 1, minLat), [-1]: this._freeLateralReach(p, -1, minLat) };
      // Band clamp first: if another (lower/upper) section of the route runs right next to this
      // one (km 9.97: route passes over itself ~3 m higher), the terrain on that side must stop
      // before it — band AND hills, otherwise the slope triangles span over the other road.
      const bandLim = {};
      for (const lo of latOffsets) {
        if (Math.abs(lo.lat) >= minLat) continue;
        const sg = Math.sign(lo.lat);
        bandLim[sg] = this._bandReach(p, sg, hw, Math.abs(lo.lat));
      }
      for (const lo of latOffsets) {
        const sg = Math.sign(lo.lat);
        const isBand = Math.abs(lo.lat) < minLat; // flat strip under/next to the road
        let lim = reach[sg];
        if (sg === innerSign) lim = Math.min(lim, turnR * 0.7);
        if (isBand) {
          // flat band vertex must not cross the curve centre either
          lo.lat = sg * Math.max(hw + 0.6, Math.min(Math.abs(lo.lat), lim, bandLim[sg]));
          continue;
        }
        if (bandLim[sg] !== undefined && bandLim[sg] < minLat - 2.1) {
          lo.lat = sg * Math.max(hw + 0.6, Math.min(lim, bandLim[sg]));
          lo.y = p.y + terrDrop;
          continue;
        }
        if (lim < minLat) {
          // No room for a hill here: keep the terrain flat & low instead of a wall over the road
          lo.lat = sg * Math.max(hw + 0.7, lim);
          lo.y = p.y + terrDrop - 0.05;
        } else {
          lo.lat = sg * Math.min(Math.abs(lo.lat), lim);
        }
      }
      for (const lo of latOffsets) {
        const vx = p.x + p.lx * lo.lat;
        const vz = p.z + p.lz * lo.lat;
        terrPos.push(vx, lo.y, vz);
        terrUvs.push(vx * 0.045, vz * 0.045);
      }

      if (i < pts.length - 1) {
        const b = i * 2;
        roadIdx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
        oppRoadIdx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
        medianIdx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);

        const sb = i * 4;
        sidewalkIdx.push(sb, sb + 1, sb + 4, sb + 1, sb + 5, sb + 4);
        sidewalkIdx.push(sb + 2, sb + 3, sb + 6, sb + 3, sb + 7, sb + 6);

        const tb = i * 6;
        for (let k = 0; k < 5; k++) {
          terrIdx.push(tb + k, tb + k + 1, tb + k + 6, tb + k + 1, tb + k + 7, tb + k + 6);
        }
      }
    }

    const makeRibbon = (pos, uvs, idx, mat, receiveShadow = true) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      if (uvs) g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, mat);
      m.receiveShadow = receiveShadow;
      return m;
    };

    grp.add(makeRibbon(roadPos, roadUvs, roadIdx, this.roadMat));
    if (hasOpp) {
      grp.add(makeRibbon(oppRoadPos, oppRoadUvs, oppRoadIdx, this.roadMat));
      grp.add(makeRibbon(medianPos, medianUvs, medianIdx, this.curbMat));
    }
    if (hasSidewalk) grp.add(makeRibbon(sidewalkPos, sidewalkUvs, sidewalkIdx, this.sidewalkMat));

    const isForestChunk = pts[Math.floor(pts.length / 2)].forest;
    grp.add(makeRibbon(terrPos, terrUvs, terrIdx, isForestChunk ? this.terrainForestMat : this.terrainUrbanMat));

    // 2. Continuous Swept Road Edge Lines, Curbs, Median Jersey Barriers, Steel Guardrails & Bridge Parapets
    const addContinuousRuns = (predicateFn, latFn, profile, mat, castShadow = true, receiveShadow = true, postMatrices = null, postSideSign = 1) => {
      let run = [];
      const flush = () => {
        if (run.length >= 2) {
          const geom = buildSweptProfileGeometry(run, profile);
          if (geom) {
            const mesh = new THREE.Mesh(geom, mat);
            mesh.castShadow = castShadow;
            mesh.receiveShadow = receiveShadow;
            grp.add(mesh);
          }
          if (postMatrices) {
            const pDummy = new THREE.Object3D();
            for (let k = 0; k < run.length - 1; k++) {
              const a = run[k];
              const b = run[k + 1];
              const segD = Math.hypot(b.x - a.x, b.z - a.z);
              if (segD < 1.0) continue;
              const posts = Math.max(2, Math.round(segD / 4.5));
              for (let s = 0; s < posts; s++) {
                const f = (s + 0.5) / posts;
                const lx = a.lx + (b.lx - a.lx) * f;
                const lz = a.lz + (b.lz - a.lz) * f;
                const px = a.x + (b.x - a.x) * f - lx * (0.09 * postSideSign);
                const py = a.y + (b.y - a.y) * f + 0.30;
                const pz = a.z + (b.z - a.z) * f - lz * (0.09 * postSideSign);
                pDummy.position.set(px, py, pz);
                pDummy.rotation.set(0, Math.atan2(b.x - a.x, b.z - a.z), 0);
                pDummy.scale.set(0.09, 0.84, 0.09);
                pDummy.updateMatrix();
                postMatrices.push(pDummy.matrix.clone());
              }
            }
          }
        }
        run = [];
      };

      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        if (predicateFn(p)) {
          const lat = latFn(p);
          run.push({
            x: p.x + p.lx * lat,
            y: p.y,
            z: p.z + p.lz * lat,
            lx: p.lx,
            lz: p.lz,
            tx: p.tx,
            tz: p.tz,
          });
        } else {
          flush();
        }
      }
      flush();
    };

    const nearCrossingAt = (p) => this.route.crossings.some((cr) => Math.abs(cr.s - p.s) < 16);
    const hasSidewalkAt = (p) =>
      !p.bridge && (p.hw === 'primary' || p.hw === 'secondary' || p.hw === 'tertiary' || p.hw === 'residential');

    const EDGE_LINE_PROFILE = [
      [-0.075, 0.025],
      [0.075, 0.025],
      [0.075, 0.036],
      [-0.075, 0.036],
    ];
    const steelPostMatrices = [];

    // Continuous edge white lines (both sides of main carriageway + opposing carriageway)
    addContinuousRuns(() => true, (p) => -(p.width * 0.5 - 0.32), EDGE_LINE_PROFILE, this.whiteLineMat, false, true);
    addContinuousRuns(() => true, (p) => p.width * 0.5 - 0.32, EDGE_LINE_PROFILE, this.whiteLineMat, false, true);
    addContinuousRuns(
      (p) => this.route.isDividedHighway(p),
      (p) => p.width * 0.5 + medGap + 0.32,
      EDGE_LINE_PROFILE,
      this.whiteLineMat,
      false,
      true
    );
    addContinuousRuns(
      (p) => this.route.isDividedHighway(p),
      (p) => p.width * 0.5 + medGap + p.width - 0.32,
      EDGE_LINE_PROFILE,
      this.whiteLineMat,
      false,
      true
    );

    // Continuous granite curbs on urban streets
    addContinuousRuns(
      (p) => hasSidewalkAt(p) && !nearCrossingAt(p),
      (p) => -(p.width * 0.5 + 0.12),
      CURB_PROFILE,
      this.curbMat,
      false,
      true
    );
    addContinuousRuns(
      (p) => hasSidewalkAt(p) && !nearCrossingAt(p),
      (p) => p.width * 0.5 + 0.12,
      CURB_PROFILE,
      this.curbMat,
      false,
      true
    );

    // Median New Jersey Concrete Barrier centered in median gap (hw + 1.1) on divided highways
    addContinuousRuns(
      (p) => this.route.isDividedHighway(p) && !p.tunnel && !nearCrossingAt(p),
      (p) => p.width * 0.5 + medGap * 0.5,
      JERSEY_PROFILE,
      this.concreteMat,
      true,
      true
    );

    // Outer Bridge Parapets (properly placed at outer deck limits, never inside median!)
    addContinuousRuns(
      (p) => !!p.bridge,
      (p) => -(p.width * 0.5 + 0.34),
      PARAPET_PROFILE,
      this.concreteMat,
      true,
      true
    );
    addContinuousRuns(
      (p) => !!p.bridge && this.route.isDividedHighway(p),
      (p) => p.width * 0.5 + medGap + p.width + 0.34,
      PARAPET_PROFILE,
      this.concreteMat,
      true,
      true
    );
    addContinuousRuns(
      (p) => !!p.bridge && !this.route.isDividedHighway(p),
      (p) => p.width * 0.5 + 0.34,
      PARAPET_PROFILE,
      this.concreteMat,
      true,
      true
    );

    // Outer Roadside Steel W-Beam Guardrails (divided highways, link ramps, rural D020 forest roads)
    const rightGuardrailCond = (p) =>
      !p.bridge &&
      !p.tunnel &&
      !nearCrossingAt(p) &&
      (this.route.isDividedHighway(p) || p.hw === 'trunk_link' || p.hw === 'primary_link' || (!hasSidewalkAt(p) && (p.forest || p.maxspeed >= 70)));
    const leftGuardrailDividedCond = (p) =>
      !p.bridge && !p.tunnel && !nearCrossingAt(p) && this.route.isDividedHighway(p);
    const leftGuardrailSingleCond = (p) =>
      !p.bridge &&
      !p.tunnel &&
      !nearCrossingAt(p) &&
      !this.route.isDividedHighway(p) &&
      (p.hw === 'trunk_link' || p.hw === 'primary_link' || (!hasSidewalkAt(p) && (p.forest || p.maxspeed >= 70)));

    addContinuousRuns(
      rightGuardrailCond,
      (p) => -(p.width * 0.5 + 0.68),
      makeWBeamProfile(1),
      this.guardrailMat,
      true,
      true,
      steelPostMatrices,
      1
    );
    addContinuousRuns(
      leftGuardrailDividedCond,
      (p) => p.width * 0.5 + medGap + p.width + 0.68,
      makeWBeamProfile(-1),
      this.guardrailMat,
      true,
      true,
      steelPostMatrices,
      -1
    );
    addContinuousRuns(
      leftGuardrailSingleCond,
      (p) => p.width * 0.5 + 0.68,
      makeWBeamProfile(-1),
      this.guardrailMat,
      true,
      true,
      steelPostMatrices,
      -1
    );

    // Lane markings, Piers, Delineators, Street Lights & Tunnels
    const dashMatrices = [];
    const yellowDashMatrices = [];
    const poleMatrices = [];
    const lampArmMatrices = [];
    const lampMatrices = [];
    const delineatorPostMatrices = [];
    const delineatorReflectMatrices = [];
    const lampHaloSprites = [];

    const dummy = new THREE.Object3D();

    for (let i = 0; i < pts.length - 1; i++) {
      const p = pts[i];
      const pN = pts[i + 1];
      const mx = (p.x + pN.x) * 0.5;
      const my = (p.y + pN.y) * 0.5;
      const mz = (p.z + pN.z) * 0.5;
      const segLen = Math.hypot(pN.x - p.x, pN.z - p.z) || 20;
      const segHeading = Math.atan2(pN.x - p.x, pN.z - p.z);
      const segSlope = Math.atan2(pN.y - p.y, segLen);
      const hw = p.width * 0.5;
      const isDivided = this.route.isDividedHighway(p);
      const nearCrossing = nearCrossingAt(p);

      // Dashed lane dividers (main + opposing carriageway on divided highway)
      if (p.oneway) {
        for (let l = 1; l < p.lanes; l++) {
          const offset = -hw + (p.width / p.lanes) * l;
          for (const dStep of [0.22, 0.72]) {
            const px = p.x + (pN.x - p.x) * dStep + p.lx * offset;
            const py = p.y + (pN.y - p.y) * dStep + 0.032;
            const pz = p.z + (pN.z - p.z) * dStep + p.lz * offset;
            dummy.position.set(px, py, pz);
            dummy.rotation.set(-segSlope, segHeading, 0, 'YXZ');
            dummy.scale.set(0.16, 0.015, 4.2);
            dummy.updateMatrix();
            dashMatrices.push(dummy.matrix.clone());

            if (isDivided) {
              const oppOff = hw + medGap + (p.width / p.lanes) * l;
              dummy.position.set(
                p.x + (pN.x - p.x) * dStep + p.lx * oppOff,
                py,
                p.z + (pN.z - p.z) * dStep + p.lz * oppOff
              );
              dummy.updateMatrix();
              dashMatrices.push(dummy.matrix.clone());
            }
          }
        }
      } else {
        // Two-way road centerline: solid double yellow on bridges/curves/tunnels, dashed yellow on passing straights
        const isNoPass = p.bridge || p.tunnel || Math.abs(pN.heading - p.heading) > 0.08;
        if (isNoPass) {
          for (const yOff of [-0.14, 0.14]) {
            dummy.position.set(mx + p.lx * yOff, my + 0.032, mz + p.lz * yOff);
            dummy.rotation.set(-segSlope, segHeading, 0, 'YXZ');
            dummy.scale.set(0.12, 0.015, segLen);
            dummy.updateMatrix();
            yellowDashMatrices.push(dummy.matrix.clone());
          }
        } else {
          for (const dStep of [0.25, 0.75]) {
            const px = p.x + (pN.x - p.x) * dStep;
            const py = p.y + (pN.y - p.y) * dStep + 0.032;
            const pz = p.z + (pN.z - p.z) * dStep;
            dummy.position.set(px, py, pz);
            dummy.rotation.set(-segSlope, segHeading, 0, 'YXZ');
            dummy.scale.set(0.16, 0.015, 5.2);
            dummy.updateMatrix();
            yellowDashMatrices.push(dummy.matrix.clone());
          }
        }
      }

      // Bridge support piers
      if (p.bridge && i % 2 === 0) {
        const pierCenterLat = isDivided ? (hw + medGap * 0.5) : 0;
        const pier = new THREE.Mesh(
          new THREE.BoxGeometry(isDivided ? 3.8 : 2.2, 12, 1.4),
          this.concreteMat
        );
        pier.position.set(p.x + p.lx * pierCenterLat, p.y - 6.0, p.z + p.lz * pierCenterLat);
        pier.rotation.y = segHeading;
        grp.add(pier);
      }

      // Roadside reflective delineator bollards on sections without W-beam guardrails
      if (!p.bridge && !p.tunnel && !nearCrossing && !rightGuardrailCond(p) && !hasSidewalkAt(p) && i % 2 === 0) {
        for (const side of [-1, 1]) {
          const bx = p.x + p.lx * (side * (hw + 0.95));
          const bz = p.z + p.lz * (side * (hw + 0.95));
          if (!this._clearOfRoad(bx, bz, 0.4, false)) { this.rejected.bollards++; continue; }
          dummy.position.set(bx, p.y + 0.45, bz);
          dummy.rotation.set(0, p.heading, 0);
          dummy.scale.set(0.12, 0.9, 0.08);
          dummy.updateMatrix();
          delineatorPostMatrices.push(dummy.matrix.clone());

          dummy.position.set(bx, p.y + 0.76, bz);
          dummy.scale.set(0.13, 0.14, 0.09);
          dummy.updateMatrix();
          delineatorReflectMatrices.push(dummy.matrix.clone());
        }
      }

      // Tunnel shell
      if (p.tunnel) {
        const roof = new THREE.Mesh(new THREE.BoxGeometry(p.width + 2.4, 0.6, segLen + 0.5), this.tunnelMat);
        roof.position.set(mx, my + 5.6, mz);
        roof.rotation.set(-segSlope, segHeading, 0, 'YXZ');
        grp.add(roof);
        for (const side of [-1, 1]) {
          const wall = new THREE.Mesh(new THREE.BoxGeometry(0.6, 5.6, segLen + 0.5), this.tunnelMat);
          wall.position.set(mx + p.lx * (side * (hw + 0.8)), my + 2.8, mz + p.lz * (side * (hw + 0.8)));
          wall.rotation.set(-segSlope, segHeading, 0, 'YXZ');
          grp.add(wall);
        }
      }

      // Street lights every ~40m when lit
      const lampX = p.x - p.lx * (hw + 1.15);
      const lampZ = p.z - p.lz * (hw + 1.15);
      const lampOk = p.lit && i % 2 === 0 && !p.tunnel && this._clearOfRoad(lampX, lampZ, 0.5, false);
      if (p.lit && i % 2 === 0 && !p.tunnel && !lampOk) this.rejected.lamps++;
      if (lampOk) {
        const px = lampX;
        const pz = lampZ;
        dummy.position.set(px, p.y + 3.9, pz);
        dummy.rotation.set(0, p.heading, 0);
        dummy.scale.set(0.14, 7.8, 0.14);
        dummy.updateMatrix();
        poleMatrices.push(dummy.matrix.clone());

        dummy.position.set(px + p.lx * 0.75, p.y + 7.75, pz + p.lz * 0.75);
        dummy.rotation.set(0, p.heading, 0.15);
        dummy.scale.set(1.6, 0.10, 0.12);
        dummy.updateMatrix();
        lampArmMatrices.push(dummy.matrix.clone());

        dummy.position.set(px + p.lx * 1.45, p.y + 7.82, pz + p.lz * 1.45);
        dummy.rotation.set(0, p.heading, 0);
        dummy.scale.set(0.62, 0.12, 0.28);
        dummy.updateMatrix();
        lampMatrices.push(dummy.matrix.clone());

        const halo = new THREE.Sprite(this.lampHaloMat);
        halo.position.set(px + p.lx * 1.45, p.y + 7.65, pz + p.lz * 1.45);
        halo.scale.set(5.8, 5.8, 1);
        grp.add(halo);
        lampHaloSprites.push(halo);
      }
    }

    const addInstanced = (geom, mat, matrices, castShadow = false, receiveShadow = false) => {
      if (!matrices.length) return;
      const im = new THREE.InstancedMesh(geom, mat, matrices.length);
      for (let i = 0; i < matrices.length; i++) im.setMatrixAt(i, matrices[i]);
      im.instanceMatrix.needsUpdate = true;
      im.castShadow = castShadow;
      im.receiveShadow = receiveShadow;
      grp.add(im);
    };

    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    addInstanced(unitBox, this.whiteLineMat, dashMatrices, false, true);
    addInstanced(unitBox, this.yellowLineMat, yellowDashMatrices, false, true);
    addInstanced(unitBox, this.poleMat, poleMatrices, true, false);
    addInstanced(unitBox, this.poleMat, lampArmMatrices, false, false);
    addInstanced(unitBox, this.lampGlowMat, lampMatrices, false, false);
    addInstanced(unitBox, this.poleMat, steelPostMatrices, true, false);
    addInstanced(unitBox, this.delineatorPostMat, delineatorPostMatrices, false, false);
    addInstanced(unitBox, this.delineatorReflectMat, delineatorReflectMatrices, false, false);

    // 3. Intersecting OSRM/OSM Cross-Streets
    const sMin = pts[0].s;
    const sMax = pts[pts.length - 1].s;
    for (const cr of this.route.crossings) {
      if (cr.s >= sMin && cr.s < sMax) {
        const angles = cr.angles || (cr.angle !== undefined ? [cr.angle] : []);
        for (const ang of angles) {
          const branchLen = 48;
          const road = new THREE.Mesh(new THREE.BoxGeometry(cr.width, 0.06, branchLen), this.roadMat);
          road.position.set(
            cr.x + Math.sin(ang) * (branchLen * 0.5),
            cr.y - 0.02,
            cr.z + Math.cos(ang) * (branchLen * 0.5)
          );
          road.rotation.y = ang;
          road.receiveShadow = true;
          grp.add(road);
        }
      }
    }

    // 4. Real OSM Traffic Lights
    const chunkSignals = [];
    for (const sig of this.route.signals) {
      if (sig.s >= sMin && sig.s < sMax) {
        const smp = this.route.sampleAtS(sig.s);
        const poleGrp = new THREE.Group();
        // Widest of the neighbouring points: the ribbon interpolates width, so a pole based on the
        // narrower point ended up ~0.5 m inside the carriageway where the road widens.
        const sigPts = this.route.points;
        const wMax = Math.max(sigPts[smp.index].width, sigPts[Math.min(sigPts.length - 1, smp.index + 1)].width);
        poleGrp.position.set(
          smp.x - smp.lx * (wMax * 0.5 + 1.2),
          smp.y,
          smp.z - smp.lz * (wMax * 0.5 + 1.2)
        );
        poleGrp.rotation.y = smp.heading;

        const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 5.6, 8), this.poleMat);
        mast.position.y = 2.8;
        mast.castShadow = true;
        poleGrp.add(mast);

        const arm = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.14, 0.14), this.poleMat);
        arm.position.set(2.0, 5.4, 0);
        poleGrp.add(arm);

        const box = new THREE.Mesh(
          new THREE.BoxGeometry(0.45, 1.15, 0.35),
          new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5 })
        );
        box.position.set(2.6, 5.0, 0);
        poleGrp.add(box);

        const bulbGeom = new THREE.SphereGeometry(0.13, 10, 10);
        const redMat = new THREE.MeshBasicMaterial({ color: 0x330000 });
        const amberMat = new THREE.MeshBasicMaterial({ color: 0x332200 });
        const greenMat = new THREE.MeshBasicMaterial({ color: 0x003300 });

        const redMesh = new THREE.Mesh(bulbGeom, redMat);
        redMesh.position.set(2.6, 5.34, -0.18);
        const amberMesh = new THREE.Mesh(bulbGeom, amberMat);
        amberMesh.position.set(2.6, 5.0, -0.18);
        const greenMesh = new THREE.Mesh(bulbGeom, greenMat);
        greenMesh.position.set(2.6, 4.66, -0.18);

        poleGrp.add(redMesh, amberMesh, greenMesh);
        grp.add(poleGrp);
        chunkSignals.push({ signal: sig, redMat, amberMat, greenMat });
      }
    }

    // 5. Speed Limit Signs
    if (chunkIdx % 3 === 0) {
      const sp = pts[0].maxspeed;
      const nearestSp = [50, 70, 90, 110].reduce((a, b) =>
        Math.abs(b - sp) < Math.abs(a - sp) ? b : a
      );
      const signGrp = new THREE.Group();
      signGrp.position.set(
        pts[0].x - pts[0].lx * (pts[0].width * 0.5 + 1.4),
        pts[0].y,
        pts[0].z - pts[0].lz * (pts[0].width * 0.5 + 1.4)
      );
      signGrp.rotation.y = pts[0].heading;
      const spPost = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.7, 6), this.poleMat);
      spPost.position.y = 1.35;
      spPost.castShadow = true;
      signGrp.add(spPost);
      const spFace = new THREE.Mesh(
        new THREE.CircleGeometry(0.42, 18),
        this.speedSignMats.get(nearestSp)
      );
      spFace.position.set(0, 2.65, -0.06);
      spFace.rotation.y = Math.PI;
      signGrp.add(spFace);
      grp.add(signGrp);
    }

    // 6. Architectural Istanbul Buildings + Rooftop Details + Organic Multi-Cluster Trees
    const trunkMats = [];
    const canopyBuckets = [[], [], []];
    const shrubMats = [];
    const bldgBuckets = this.buildingMats.map(() => []);
    const roofCapMats = [];

    let seed = (chunkIdx + 1) * 7919;
    const rand = () => {
      seed = (seed * 48271) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    for (let i = 0; i < pts.length - 1; i++) {
      const p = pts[i];
      if (p.bridge || p.tunnel) continue;
      const hw = p.width * 0.5;
      const km = p.s / 1000;
      const urbanDensity = km < 12 ? 0.92 : km < 26 ? 0.65 : km > 64.5 ? 0.85 : 0.18;

      for (const side of [-1, 1]) {
        // Keep mission sites (charging station, pickup point …) free of buildings & trees
        if (this.clearZones?.some((zn) => zn.side === side && p.s >= zn.sFrom && p.s <= zn.sTo)) continue;
        const minLat = p.oneway && side > 0 ? hw + p.width + 8.5 : hw + 7.5;

        // Urban buildings + rooftop parapets/penthouses
        if (rand() < urbanDensity) {
          let latDist = minLat + 6 + rand() * 32;
          const bw = 9 + rand() * 14;
          const bd = 10 + rand() * 16;
          const bh = km < 12 ? 12 + rand() * 24 : 7 + rand() * 14;
          const bRot = p.heading + (rand() - 0.5) * 0.12;
          const capR = rand();
          const capH = 1.3 + rand() * 1.4;
          // Whole footprint (not just its centre) must clear every road section by ≥ 3 m;
          // push the building further out, otherwise drop it.
          let bx = 0, bz = 0, placed = false;
          for (let tries = 0; tries < 3 && !placed; tries++, latDist += 14) {
            bx = p.x + p.lx * (side * latDist);
            bz = p.z + p.lz * (side * latDist);
            placed = this._boxClearOfRoad(bx, bz, bRot, bw, bd, 3);
          }
          if (!placed) { this.rejected.buildings++; } else {

          dummy.position.set(bx, p.y + bh * 0.5 - 0.5, bz);
          dummy.rotation.set(0, bRot, 0);
          dummy.scale.set(bw, bh, bd);
          dummy.updateMatrix();
          bldgBuckets[Math.floor(rand() * bldgBuckets.length)].push(dummy.matrix.clone());

          // Rooftop parapet / mechanical penthouse cap
          if (capR > 0.35) {
            dummy.position.set(bx, p.y + bh - 0.15, bz);
            dummy.scale.set(bw * 0.55, capH, bd * 0.55);
            dummy.updateMatrix();
            roofCapMats.push(dummy.matrix.clone());
          }
          this.placedFootprints?.push({ x: bx, z: bz, rot: bRot, w: bw, d: bd });
          }
        }

        // Organic multi-crown trees (Stone Pine / Plane / Cypress)
        const treeCount = p.forest ? 4 : 1;
        for (let t = 0; t < treeCount; t++) {
          if (!p.forest && rand() > 0.6) continue;
          const tLat = minLat + 1.8 + rand() * (p.forest ? 82 : 17);
          const tLong = (rand() - 0.5) * 18;
          const tx = p.x + p.lx * (side * tLat) + p.tx * tLong;
          const tz = p.z + p.lz * (side * tLat) + p.tz * tLong;
          const scale = 0.78 + rand() * 0.9;
          const treeYaw = rand() * Math.PI * 2;
          const matIdx = Math.floor(rand() * canopyBuckets.length);
          // Trunk + canopy (radius ≈ 2.3·scale) must not stand on / hang over any road
          if (!this._clearOfRoad(tx, tz, 1.0 + 2.3 * scale)) { this.rejected.trees++; continue; }
          this.placedTrees?.push({ x: tx, z: tz, r: 2.3 * scale });

          // Trunk
          dummy.position.set(tx, p.y + 1.9 * scale, tz);
          dummy.rotation.set(0, treeYaw, 0);
          dummy.scale.set(0.32 * scale, 3.8 * scale, 0.32 * scale);
          dummy.updateMatrix();
          trunkMats.push(dummy.matrix.clone());

          // Main lower broad foliage cluster
          dummy.position.set(tx, p.y + 4.4 * scale, tz);
          dummy.rotation.set((rand() - 0.5) * 0.18, treeYaw, (rand() - 0.5) * 0.18);
          dummy.scale.set(2.3 * scale, 1.85 * scale, 2.1 * scale);
          dummy.updateMatrix();
          canopyBuckets[matIdx].push(dummy.matrix.clone());

          // Offset secondary foliage cluster for natural asymmetric silhouette
          const ox = (rand() - 0.5) * 1.1 * scale;
          const oz = (rand() - 0.5) * 1.1 * scale;
          dummy.position.set(tx + ox, p.y + 5.7 * scale, tz + oz);
          dummy.rotation.set(0, treeYaw + 1.1, 0);
          dummy.scale.set(1.75 * scale, 1.55 * scale, 1.75 * scale);
          dummy.updateMatrix();
          canopyBuckets[(matIdx + 1) % canopyBuckets.length].push(dummy.matrix.clone());

          if (p.forest) {
            // Taller Mediterranean pine crown tier
            dummy.position.set(tx - ox * 0.5, p.y + 6.9 * scale, tz - oz * 0.5);
            dummy.scale.set(1.35 * scale, 1.35 * scale, 1.35 * scale);
            dummy.updateMatrix();
            canopyBuckets[(matIdx + 2) % canopyBuckets.length].push(dummy.matrix.clone());
          }
        }

        // Roadside bushes/shrubs
        if (rand() < (p.forest ? 0.85 : 0.4)) {
          const sLat = minLat + 0.8 + rand() * 8;
          const sx = p.x + p.lx * (side * sLat) + p.tx * ((rand() - 0.5) * 14);
          const sz = p.z + p.lz * (side * sLat) + p.tz * ((rand() - 0.5) * 14);
          const sc = 0.8 + rand() * 1.1;
          if (!this._clearOfRoad(sx, sz, 0.5 + 1.3 * sc)) { this.rejected.shrubs++; continue; }
          dummy.position.set(sx, p.y + 0.42 * sc, sz);
          dummy.rotation.set(0, rand() * Math.PI, 0);
          dummy.scale.set(1.3 * sc, 0.8 * sc, 1.15 * sc);
          dummy.updateMatrix();
          shrubMats.push(dummy.matrix.clone());
        }
      }
    }

    for (let bi = 0; bi < bldgBuckets.length; bi++) {
      addInstanced(unitBox, this.buildingMats[bi], bldgBuckets[bi], true, true);
    }
    addInstanced(unitBox, this.roofCapMat, roofCapMats, true, true);
    addInstanced(new THREE.CylinderGeometry(0.42, 0.62, 1, 7), this.trunkMat, trunkMats, true, true);

    const canopyGeom = new THREE.IcosahedronGeometry(1, 1);
    for (let ci = 0; ci < canopyBuckets.length; ci++) {
      addInstanced(canopyGeom, this.foliageMats[ci], canopyBuckets[ci], true, true);
    }
    addInstanced(canopyGeom, this.foliageMats[1], shrubMats, false, true);

    // Drivable / walkable surfaces actually drawn (road, opposite road, median, sidewalks, terrain)
    const surfaceMats = [this.roadMat, this.sidewalkMat, this.curbMat, this.terrainUrbanMat, this.terrainForestMat];
    const surfaces = [];
    for (const c of grp.children) {
      if (c.isMesh && !c.isInstancedMesh && c.geometry?.type === 'BufferGeometry' && surfaceMats.includes(c.material)) surfaces.push(c);
    }
    return { group: grp, signals: chunkSignals, lampHalos: lampHaloSprites, surfaces };
  }

  setEnvironmentState({ wetness = 0, isNight = false }) {
    // Wet asphalt reflects headlights and sky cleanly
    this.roadMat.roughness = 0.88 - wetness * 0.72;
    this.roadMat.clearcoat = wetness * 0.94;
    this.roadMat.metalness = 0.05 + wetness * 0.25;
    this.roadMat.normalScale.set(0.75 - wetness * 0.42, 0.75 - wetness * 0.42);
    this.roadMat.color.setHex(wetness > 0.5 ? 0x626b78 : 0xb6bec8);

    this.sidewalkMat.roughness = 0.86 - wetness * 0.5;
    this.sidewalkMat.color.setHex(wetness > 0.5 ? 0x737b85 : 0xaab1ba);

    this.lampGlowMat.emissive.setHex(isNight ? 0xffe49e : wetness > 0.5 ? 0xffefc2 : 0xffe4a0);
    this.lampGlowMat.emissiveIntensity = isNight ? 3.2 : wetness > 0.5 ? 1.4 : 0.35;
    this.lampHaloMat.opacity = isNight ? 0.55 : wetness > 0.5 ? 0.22 : 0.0;

    for (const m of this.buildingMats) {
      m.emissiveIntensity = isNight ? 1.15 : 0.0;
    }
  }

  setViewRange(backChunks, aheadChunks) {
    this.backChunks = backChunks;
    this.aheadChunks = aheadChunks;
  }

  /**
   * How far (m) the terrain skirt may extend laterally from route point `p` on side `sign`
   * before it would cover another, non-adjacent part of the route (route loops back near
   * itself, e.g. Ümraniye km 9–10). Prevents hill terrain being drawn over the road.
   */
  /**
   * True if (x,z) is at least `clearance` m away from every paved surface of the WHOLE route
   * (carriageway, opposite carriageway of divided roads, optionally sidewalks). Checked against
   * route segments, not just the object's own route point → nothing ends up on another section
   * of road where the route bends or loops back near itself.
   */
  _clearOfRoad(x, z, clearance = 1, withSidewalk = true) {
    const pts = this.route.points;
    this._freeLateralReach(pts[0], 1, 1e9); // ensures this._routeGrid
    const step = this.route.stepM;
    const cx = Math.floor(x / 100);
    const cz = Math.floor(z / 100);
    for (let gx = cx - 1; gx <= cx + 1; gx++) {
      for (let gz = cz - 1; gz <= cz + 1; gz++) {
        const cell = this._routeGrid.get(`${gx},${gz}`);
        if (!cell) continue;
        for (const q of cell) {
          const qi = Math.round(q.s / step);
          for (const n of [pts[qi + 1], pts[qi - 1]]) {
            if (!n) continue;
            const dx = n.x - q.x, dz = n.z - q.z;
            const len2 = dx * dx + dz * dz || 1;
            const t = Math.max(0, Math.min(0.5, ((x - q.x) * dx + (z - q.z) * dz) / len2));
            const px = q.x + dx * t, pz = q.z + dz * t;
            const along = Math.abs(((x - q.x) * dx + (z - q.z) * dz) / Math.sqrt(len2) - t * Math.sqrt(len2));
            if (along > clearance + 1) continue; // beyond this half-segment
            const lat = (x - px) * q.lx + (z - pz) * q.lz;
            const a = Math.abs(lat);
            const hw = q.width * 0.5;
            let ext = hw;
            if (withSidewalk && !q.bridge && (q.hw === 'primary' || q.hw === 'secondary' || q.hw === 'tertiary' || q.hw === 'residential')) ext = hw + 2.9;
            if (a < ext + clearance) return false;
            if (lat > 0 && this.route.isDividedHighway(q) && lat > hw + 2.2 - clearance && lat < hw + 2.2 + q.width + clearance) return false;
          }
        }
      }
    }
    return true;
  }

  /**
   * Height of the surface actually drawn under (x,z) — road, sidewalk, median or terrain —
   * found with a short downward ray starting `up` m above yHint (so bridges/tunnel roofs above
   * and roads far below are ignored). Returns null if nothing is drawn there.
   */
  groundHeight(x, z, yHint, up = 1.2, down = 6, hintIndex = null) {
    if (!this._gRay) {
      this._gRay = new THREE.Raycaster();
      this._gOrigin = new THREE.Vector3();
      this._gDown = new THREE.Vector3(0, -1, 0);
      this._gList = [];
    }
    const list = this._gList;
    list.length = 0;
    const hintChunk = hintIndex !== null ? Math.floor(hintIndex / POINTS_PER_CHUNK) : null;
    for (const [idx, ch] of this.chunks.entries()) {
      if (hintChunk !== null && Math.abs(idx - hintChunk) > 1) continue;
      for (const m of ch.surfaces || []) list.push(m);
    }
    this._gOrigin.set(x, yHint + up, z);
    this._gRay.set(this._gOrigin, this._gDown);
    this._gRay.far = up + down;
    let hit = this._gRay.intersectObjects(list, false)[0];
    if (!hit && hintChunk !== null) {
      list.length = 0;
      for (const [idx, ch] of this.chunks.entries()) {
        if (Math.abs(idx - hintChunk) <= 1) continue;
        for (const m of ch.surfaces || []) list.push(m);
      }
      if (list.length > 0) hit = this._gRay.intersectObjects(list, false)[0];
    }
    return hit ? hit.point.y : null;
  }

  /** Footprint test for an oriented box (buildings): centre, corners and edge midpoints. */
  _boxClearOfRoad(x, z, rot, w, d, clearance) {
    const c = Math.cos(rot), s = Math.sin(rot);
    for (const [u, v] of [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1], [-1, 0], [1, 0]]) {
      const lx = u * w * 0.5, lz = v * d * 0.5;
      // three.js Y rotation: local x → (cos, -sin), local z → (sin, cos)
      if (!this._clearOfRoad(x + lx * c + lz * s, z - lx * s + lz * c, clearance)) return false;
    }
    return true;
  }

  /** True if another, LOWER section of the route passes under/next to point p (≥ 2 m lower). */
  _isOverpass(p) {
    if (p._ovp !== undefined) return p._ovp;
    this._freeLateralReach(p, 1, 1e9); // ensures grid
    p._ovp = false;
    const cx = Math.floor(p.x / 100);
    const cz = Math.floor(p.z / 100);
    for (let gx = cx - 1; gx <= cx + 1 && !p._ovp; gx++) {
      for (let gz = cz - 1; gz <= cz + 1 && !p._ovp; gz++) {
        for (const q of this._routeGrid.get(`${gx},${gz}`) || []) {
          if (Math.abs(q.s - p.s) < 70 || p.y - q.y < 2) continue;
          if (Math.hypot(q.x - p.x, q.z - p.z) < (p.width + q.width) * 0.5 + 12) { p._ovp = true; break; }
        }
      }
    }
    return p._ovp;
  }

  /** Fine-grained reach of the flat terrain band next to the road (stops 2.5 m before other sections). */
  _bandReach(p, sign, hw, maxLat) {
    this._freeLateralReach(p, sign, 1e9); // ensures grid
    for (let l = hw + 0.5; l <= maxLat; l += 1) {
      const x = p.x + p.lx * sign * l;
      const z = p.z + p.lz * sign * l;
      const cx = Math.floor(x / 100);
      const cz = Math.floor(z / 100);
      for (let gx = cx - 1; gx <= cx + 1; gx++) {
        for (let gz = cz - 1; gz <= cz + 1; gz++) {
          const cell = this._routeGrid.get(`${gx},${gz}`);
          if (!cell) continue;
          for (const q of cell) {
            if (Math.abs(q.s - p.s) < 70) continue;
            if (Math.hypot(q.x - x, q.z - z) < q.width * 0.5 + 3.5) return Math.max(hw + 0.3, l - 1);
          }
        }
      }
    }
    return maxLat;
  }

  _freeLateralReach(p, sign, minLat) {
    const pts = this.route.points;
    if (!this._routeGrid) {
      this._routeGrid = new Map();
      for (const q of pts) {
        const k = `${Math.floor(q.x / 100)},${Math.floor(q.z / 100)}`;
        if (!this._routeGrid.has(k)) this._routeGrid.set(k, []);
        this._routeGrid.get(k).push(q);
      }
    }
    for (let l = minLat; l <= 360; l += 15) {
      const x = p.x + p.lx * sign * l;
      const z = p.z + p.lz * sign * l;
      const cx = Math.floor(x / 100);
      const cz = Math.floor(z / 100);
      for (let gx = cx - 1; gx <= cx + 1; gx++) {
        for (let gz = cz - 1; gz <= cz + 1; gz++) {
          const cell = this._routeGrid.get(`${gx},${gz}`);
          if (!cell) continue;
          for (const q of cell) {
            // (was 400 m → hairpins folding back within 400 m were never detected)
            if (Math.abs(q.s - p.s) < 70) continue;
            if (Math.hypot(q.x - x, q.z - z) < q.width * 0.5 + 30) return Math.max(minLat, l - 30);
          }
        }
      }
    }
    return 360;
  }

  update(playerIndex, simTime, dt = 0.016) {
    // Animate ocean & lake ripples
    if (this.waterNormalTex) {
      this.waterNormalTex.offset.x = (this.waterNormalTex.offset.x + dt * 0.018) % 1;
      this.waterNormalTex.offset.y = (this.waterNormalTex.offset.y + dt * 0.011) % 1;
      this.damNormalTex.offset.x = (this.damNormalTex.offset.x - dt * 0.009) % 1;
      this.damNormalTex.offset.y = (this.damNormalTex.offset.y + dt * 0.007) % 1;
    }

    const currentChunk = Math.floor(playerIndex / POINTS_PER_CHUNK);
    const minChunk = Math.max(0, currentChunk - this.backChunks);
    const maxChunk = Math.min(this.totalChunks - 1, currentChunk + this.aheadChunks);

    for (const [idx, chunk] of this.chunks.entries()) {
      if (idx < minChunk || idx > maxChunk) {
        this.scene.remove(chunk.group);
        chunk.group.traverse((obj) => {
          if (obj.geometry && obj.geometry.dispose) obj.geometry.dispose();
        });
        this.chunks.delete(idx);
      }
    }

    for (let c = minChunk; c <= maxChunk; c++) {
      if (!this.chunks.has(c)) {
        const built = this._buildChunk(c);
        if (built) {
          this.scene.add(built.group);
          this.chunks.set(c, built);
        }
      }
    }

    // Update active traffic signal bulbs
    for (const chunk of this.chunks.values()) {
      for (const sObj of chunk.signals) {
        const st = this.route.getSignalState(sObj.signal, simTime);
        sObj.redMat.color.setHex(st === 'red' ? 0xff2b2b : 0x330808);
        sObj.amberMat.color.setHex(st === 'amber' ? 0xffaa00 : 0x332200);
        sObj.greenMat.color.setHex(st === 'green' ? 0x22ff55 : 0x063310);
      }
    }
  }
}
