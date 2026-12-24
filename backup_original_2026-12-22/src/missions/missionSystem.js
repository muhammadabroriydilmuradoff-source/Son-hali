import * as THREE from 'three';
import { createExtraMissions } from './extraMissions.js';

/**
 * GTA-style mission system integrated into the existing Üsküdar–Şile route:
 *  1) Şarj İstasyonuna Uğra  – real DC charging that changes physics.batteryPct
 *  2) Yolcu Al ve Bırak      – articulated 3D passenger boards / leaves the EQE
 * Missions unlock sequentially, can be replayed and selected from the mission list (M).
 */

const BATTERY_KWH = 90.6; // EQE 350+ usable capacity
const CHARGE_TIME_SCALE = 20; // simulated seconds per real second while charging
const CHARGE_PORT_LOCAL = new THREE.Vector3(-0.93, 0.82, -1.92); // right-rear quarter (car local, +X = left)
const PASSENGER_DOOR_STAND = new THREE.Vector3(-1.25, 0, 0.1); // where passenger stands at open right door
const PASSENGER_SEAT = new THREE.Vector3(-0.38, -0.34, -0.02); // human root in chassis space (seated)

/** DC fast-charge curve (kW) of an EQE 350 on a 180 kW charger vs state of charge (%). */
export function chargePowerKw(pct) {
  if (pct < 10) return 110 + pct * 6;
  if (pct < 55) return 170;
  if (pct < 80) return 170 - (pct - 55) * 3.6; // 170 → 80 kW
  return Math.max(11, 80 - (pct - 80) * 3.45); // 80 → 11 kW
}

// ---------------------------------------------------------------------------
// Articulated human character (anatomical proportions, ~1.75 m)
// ---------------------------------------------------------------------------
export function createHuman({
  skin = 0xc99a76, shirt = 0x9f1239, pants = 0x1e293b, hair = 0x2a1a12, shoes = 0x111111, longHair = true,
} = {}) {
  const M = (c, r = 0.8) => new THREE.MeshStandardMaterial({ color: c, roughness: r });
  const skinM = M(skin, 0.6);
  const shirtM = M(shirt);
  const pantsM = M(pants);
  const hairM = M(hair, 0.9);
  const shoeM = M(shoes, 0.45);
  const root = new THREE.Group();
  root.name = 'Passenger';

  const mesh = (geo, mat, parent, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    parent.add(m);
    return m;
  };
  const limb = (parent, r, len, mat, x, y, z) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, z);
    mesh(new THREE.CapsuleGeometry(r, len, 6, 12), mat, pivot, 0, -len / 2 - r * 0.3);
    parent.add(pivot);
    return pivot;
  };

  const hips = new THREE.Group();
  hips.position.y = 0.9;
  root.add(hips);
  mesh(new THREE.CapsuleGeometry(0.135, 0.08, 6, 12), pantsM, hips, 0, 0.02).scale.set(1.12, 0.62, 0.72);

  const spine = new THREE.Group();
  spine.position.y = 0.06;
  hips.add(spine);
  mesh(new THREE.CapsuleGeometry(0.15, 0.24, 8, 14), shirtM, spine, 0, 0.2).scale.set(1.08, 1, 0.66);
  mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.09, 10), skinM, spine, 0, 0.53);

  const head = new THREE.Group();
  head.position.y = 0.6;
  spine.add(head);
  mesh(new THREE.SphereGeometry(0.1, 20, 16), skinM, head, 0, 0.1).scale.set(0.88, 1.12, 0.98);
  mesh(new THREE.SphereGeometry(0.106, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), hairM, head, 0, 0.12, -0.012).scale.set(0.92, 1.12, 1.04);
  if (longHair) mesh(new THREE.CapsuleGeometry(0.06, 0.16, 4, 10), hairM, head, 0, 0.0, -0.07).scale.set(1.3, 1, 0.6);
  const eyeM = M(0x111111, 0.3);
  for (const ex of [-0.032, 0.032]) mesh(new THREE.SphereGeometry(0.012, 8, 6), eyeM, head, ex, 0.115, 0.088);
  mesh(new THREE.ConeGeometry(0.014, 0.035, 8), skinM, head, 0, 0.085, 0.1).rotation.x = Math.PI / 2;

  // Arms (character faces +Z → its right side is -X)
  const arms = {};
  for (const s of [1, -1]) {
    const upper = limb(spine, 0.048, 0.22, shirtM, s * 0.2, 0.44, 0);
    const fore = limb(upper, 0.04, 0.2, skinM, 0, -0.3, 0);
    mesh(new THREE.SphereGeometry(0.042, 10, 8), skinM, fore, 0, -0.28, 0).scale.set(0.8, 1.15, 0.6);
    arms[s > 0 ? 'L' : 'R'] = { upper, fore };
  }
  // Legs
  const legs = {};
  for (const s of [1, -1]) {
    const thigh = limb(hips, 0.068, 0.3, pantsM, s * 0.088, -0.02, 0);
    const shin = limb(thigh, 0.054, 0.3, pantsM, 0, -0.43, 0);
    mesh(new THREE.BoxGeometry(0.09, 0.06, 0.22), shoeM, shin, 0, -0.42, 0.05);
    legs[s > 0 ? 'L' : 'R'] = { thigh, shin };
  }

  let phase = 0;
  const human = {
    root,
    state: 'idle',
    sitBlend: 0,
    update(dt) {
      phase += dt * (this.state === 'walk' ? 7.2 : 2.4);
      const sb = this.sitBlend;
      const sw = this.state === 'walk' ? 1 : 0;
      for (const [k, s] of [['L', 1], ['R', -1]]) {
        const ph = phase + (s > 0 ? 0 : Math.PI);
        const L = legs[k];
        const A = arms[k];
        const walkThigh = Math.sin(ph) * 0.5 * sw;
        const walkKnee = Math.max(0, Math.sin(ph - 1.3)) * 0.75 * sw;
        L.thigh.rotation.x = walkThigh * (1 - sb) + -1.5 * sb;
        L.shin.rotation.x = walkKnee * (1 - sb) + 1.45 * sb;
        L.thigh.rotation.z = 0;
        A.upper.rotation.x = -Math.sin(ph) * 0.42 * sw * (1 - sb) - 0.5 * sb;
        A.upper.rotation.z = s * 0.06;
        A.fore.rotation.x = (-0.15 - 0.25 * sw) * (1 - sb) - 0.9 * sb;
        A.fore.rotation.z = 0;
      }
      if (this.state === 'wave' && sb < 0.5) {
        arms.R.upper.rotation.z = -2.55;
        arms.R.upper.rotation.x = 0;
        arms.R.fore.rotation.x = 0;
        arms.R.fore.rotation.z = Math.sin(phase * 3.2) * 0.45;
      }
      hips.position.y = 0.9 + Math.abs(Math.sin(phase)) * 0.025 * sw;
      spine.rotation.x = 0.05 * sw - 0.12 * sb;
      head.rotation.y = this.state === 'idle' ? Math.sin(phase * 0.4) * 0.35 : 0;
    },
  };
  return human;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
export function textTexture(lines, w = 512, h = 128, bg = '#0b3b2e', fg = '#ffffff') {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const draw = (ls) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ls.forEach((l, i) => {
      ctx.font = `${l.bold ? 'bold ' : ''}${l.size}px "Segoe UI", Arial, sans-serif`;
      ctx.fillStyle = l.color || fg;
      ctx.fillText(l.text, w / 2, l.y ?? (h / (ls.length + 1)) * (i + 1));
    });
    tex.needsUpdate = true;
  };
  draw(lines);
  return { tex, draw };
}

function createMarker(color) {
  const grp = new THREE.Group();
  const beamMat = new THREE.MeshBasicMaterial({
    color, transparent: true, opacity: 0.28, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 34, 32, 1, true), beamMat);
  beam.position.y = 17;
  grp.add(beam);
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(1.9, 2.4, 48),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.06;
  grp.add(ring);
  const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.1, 4), new THREE.MeshBasicMaterial({ color }));
  arrow.rotation.x = Math.PI;
  grp.add(arrow);
  grp.userData.update = (t) => {
    arrow.position.y = 4.2 + Math.sin(t * 2.4) * 0.35;
    arrow.rotation.y = t * 1.4;
    beamMat.opacity = 0.2 + Math.sin(t * 3) * 0.06;
  };
  return grp;
}

// ---------------------------------------------------------------------------
// Mission System
// ---------------------------------------------------------------------------
export class MissionSystem {
  constructor({ scene, route, world, eqe, physics }) {
    this.scene = scene;
    this.route = route;
    this.eqe = eqe;
    this.physics = physics;
    this.time = 0;
    this.locksVehicle = false;
    this.pads = [];

    // Pick realistic, straight, non-bridge/tunnel sites along the existing route
    const sCharge = this._findSite(3200, 60);
    const sPickup = this._findSite(sCharge + 1900, 40);
    const sDrop = this._findSite(sPickup + 3600, 40);
    world.clearZones = [
      { side: -1, sFrom: sCharge - 40, sTo: sCharge + 40 },
      { side: -1, sFrom: sPickup - 15, sTo: sPickup + 15 },
      { side: -1, sFrom: sDrop - 15, sTo: sDrop + 15 },
    ];

    this.station = this._buildChargingStation(sCharge);
    this.pickup = this._roadsideSpot(sPickup, 'Yolcu Alma Noktası');
    this.dropoff = this._roadsideSpot(sDrop, 'Bırakma Noktası');

    this.missions = [
      {
        id: 'charge', title: 'Şarj İstasyonuna Uğra',
        desc: 'Navigasyondaki ZES hızlı şarj istasyonuna git, boş şarj alanına park et ve aracı şarj et.',
        status: 'available',
      },
      {
        id: 'passenger', title: 'Yolcu Al ve Bırak',
        desc: 'Yol kenarında bekleyen Melisa\'yı al ve gideceği adrese güvenle bırak.',
        status: 'locked',
      },
    ];
    // Missions 3–10 (route-ordered, same architecture via a `handler` object)
    this.missions.push(...createExtraMissions(this, world, { createHuman, textTexture }));
    this.active = null;
    this.stage = '';
    this.stageT = 0;
    this.teleport = null; // set by main.js: (s) => place the car at route distance s

    this.marker = createMarker(0x22d3ee);
    this.marker.visible = false;
    scene.add(this.marker);

    this._buildUi();
    this.startMission('charge');
  }

  // ---------------- Site helpers ----------------
  _findSite(desiredS, len) {
    const r = this.route;
    for (let d = 0; d < 4000; d += 20) {
      for (const s of [desiredS + d, desiredS - d]) {
        if (s < len || s > r.totalS - len) continue;
        let ok = true;
        for (let q = s - len; q <= s + len; q += r.stepM) {
          const p = r.points[Math.round(q / r.stepM)];
          if (!p || p.bridge || p.tunnel) { ok = false; break; }
        }
        if (ok && r.getMaxCurvatureAhead(s - len, len * 2) < 0.06) return s;
      }
    }
    return desiredS;
  }

  /** Local frame at route distance s, lateral offset `lat` (negative = right of centerline). */
  _frame(s, lat) {
    const smp = this.route.sampleAtS(s);
    return {
      smp,
      pos: new THREE.Vector3(smp.x + smp.lx * lat, smp.y, smp.z + smp.lz * lat),
      heading: smp.heading,
    };
  }

  _rightEdge(smp) {
    // Distance from centerline to right road edge
    return smp.point.width * 0.5;
  }

  _roadsideSpot(s, label) {
    const smp = this.route.sampleAtS(s);
    const edge = this._rightEdge(smp);
    const f = this._frame(s, -(edge + 2.3));
    const stop = this._frame(s - 6, -(edge - 1.6));
    return { s, label, pos: f.pos, heading: f.heading, stopPos: stop.pos };
  }

  // ---------------- Charging station ----------------
  _buildChargingStation(s) {
    const smp = this.route.sampleAtS(s);
    const edge = this._rightEdge(smp);
    const origin = this._frame(s, -(edge + 1.0));
    const g = new THREE.Group();
    g.position.copy(origin.pos);
    g.rotation.y = origin.heading; // local +Z = driving direction, local -X = away from road (right)
    this.scene.add(g);

    const std = (c, r = 0.6, m = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
    const padW = 15;
    const padL = 36;
    const pad = new THREE.Mesh(new THREE.BoxGeometry(padW, 0.2, padL), std(0x2b2f36, 0.9));
    pad.position.set(-padW / 2 + 0.5, -0.08, 0);
    pad.receiveShadow = true;
    g.add(pad);
    // Drivable surface for the vehicle physics (world-space rectangle)
    this.pads.push({ group: g, minX: -padW + 0.5, maxX: 2.5, minZ: -padL / 2, maxZ: padL / 2, y: origin.pos.y + 0.02 });

    const lineM = new THREE.MeshBasicMaterial({ color: 0xf1f5f9 });
    const evM = new THREE.MeshStandardMaterial({ color: 0x059669, roughness: 0.8 });
    const bays = [];
    for (const bx of [-4.6, -9.4]) {
      const fill = new THREE.Mesh(new THREE.PlaneGeometry(2.7, 6.2), evM);
      fill.rotation.x = -Math.PI / 2;
      fill.position.set(bx, 0.025, 0);
      g.add(fill);
      for (const lx of [-1.45, 1.45]) {
        const l = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 6.4), lineM);
        l.rotation.x = -Math.PI / 2;
        l.position.set(bx + lx, 0.03, 0);
        g.add(l);
      }
      // EV pictogram
      const ev = textTexture([{ text: '⚡ EV', size: 70, bold: true }], 256, 128, '#059669');
      const evDecal = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.8), new THREE.MeshBasicMaterial({ map: ev.tex }));
      evDecal.rotation.x = -Math.PI / 2;
      evDecal.rotation.z = Math.PI;
      evDecal.position.set(bx, 0.035, -1.6);
      g.add(evDecal);

      // Charger pylon on the right side of the bay (EQE port: right-rear)
      const py = new THREE.Group();
      py.position.set(bx - 2.0, 0, -1.6);
      py.rotation.y = Math.PI / 2; // screen faces the bay (+X local of station)
      g.add(py);
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.62, 2.05, 0.42), std(0xf8fafc, 0.35, 0.1));
      body.position.y = 1.025;
      body.castShadow = true;
      py.add(body);
      const side = new THREE.Mesh(new THREE.BoxGeometry(0.64, 2.06, 0.1), std(0x0f766e, 0.4));
      side.position.set(0, 1.03, -0.17);
      py.add(side);
      const scr = textTexture([{ text: 'ZES 180 kW', size: 40, bold: true }, { text: 'Hazır', size: 34, color: '#34d399' }], 256, 192, '#020617');
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.32), new THREE.MeshBasicMaterial({ map: scr.tex }));
      screen.position.set(0, 1.5, 0.215);
      py.add(screen);
      const ledM = new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x22c55e, emissiveIntensity: 2.2 });
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.04, 0.02), ledM);
      led.position.set(0, 1.84, 0.215);
      py.add(led);
      const holster = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.2, 0.12), std(0x111827, 0.5));
      holster.position.set(0.18, 1.0, 0.25);
      py.add(holster);
      const coiled = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.022, 8, 24), std(0x111111, 0.7));
      coiled.position.set(-0.05, 0.8, 0.24);
      py.add(coiled);
      const socket = new THREE.Object3D();
      socket.position.set(0.18, 1.0, 0.3);
      py.add(socket);

      bays.push({ local: new THREE.Vector3(bx, 0, 0), pylon: py, socket, screen: scr, ledM, holster, coiled });
    }

    // Canopy with LED underside
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(10.4, 0.45, 11), std(0xe2e8f0, 0.4, 0.2));
    canopy.position.set(-7, 5.4, 0);
    canopy.castShadow = true;
    g.add(canopy);
    const ledPanel = new THREE.Mesh(
      new THREE.PlaneGeometry(9.6, 10.2),
      new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xf0f9ff, emissiveIntensity: 1.1 })
    );
    ledPanel.rotation.x = Math.PI / 2;
    ledPanel.position.set(-7, 5.17, 0);
    g.add(ledPanel);
    const fasciaTex = textTexture([{ text: 'ZES  ⚡  HIZLI ŞARJ', size: 64, bold: true }], 1024, 96, '#0f766e');
    for (const fz of [5.52, -5.52]) {
      const fascia = new THREE.Mesh(new THREE.PlaneGeometry(10.4, 0.45), new THREE.MeshBasicMaterial({ map: fasciaTex.tex }));
      fascia.position.set(-7, 5.4, fz);
      if (fz < 0) fascia.rotation.y = Math.PI;
      g.add(fascia);
    }
    for (const [cx, cz] of [[-2.4, 4.6], [-2.4, -4.6], [-11.6, 4.6], [-11.6, -4.6]]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 5.2, 14), std(0x94a3b8, 0.3, 0.7));
      col.position.set(cx, 2.6, cz);
      col.castShadow = true;
      g.add(col);
    }
    const light = new THREE.PointLight(0xf0f9ff, 6, 16);
    light.position.set(-7, 4.6, 0);
    g.add(light);

    // Roadside totem sign (visible from the approach)
    const totemTex = textTexture(
      [{ text: 'ZES', size: 92, bold: true, y: 70 }, { text: '⚡ Şarj İstasyonu', size: 40, y: 150 }, { text: '180 kW DC  •  22 kW AC', size: 30, y: 210, color: '#a7f3d0' }],
      320, 256, '#0f766e'
    );
    const totem = new THREE.Mesh(new THREE.BoxGeometry(0.4, 4.2, 1.6), std(0x0f766e, 0.4));
    totem.position.set(0.6, 2.1, -20);
    g.add(totem);
    for (const sx of [0.21, -0.21]) {
      const face = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.2), new THREE.MeshBasicMaterial({ map: totemTex.tex }));
      face.position.set(sx, 3.3, -20);
      face.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2;
      g.add(face);
    }

    g.updateMatrixWorld(true);
    const entry = this._frame(s - 14, -(edge + 4.6));
    return { s, group: g, bays, pos: g.localToWorld(bays[0].local.clone()), entryPos: entry.pos, heading: origin.heading };
  }

  // ---------------- Surface integration ----------------
  /** Lets the car drive on mission pads (station forecourt) without off-road penalties. */
  surfaceOverride(sample, x, z) {
    for (const p of this.pads) {
      const l = p.group.worldToLocal(new THREE.Vector3(x, p.y, z));
      if (l.x > p.minX && l.x < p.maxX && l.z > p.minZ && l.z < p.maxZ) {
        return { ...sample, y: p.y - 0.02, offRoad: false, onPad: true };
      }
    }
    return sample;
  }

  // ---------------- Mission flow ----------------
  startMission(id) {
    const m = this.missions.find((q) => q.id === id);
    if (!m || m.status === 'locked') return;
    this._cleanupPassenger();
    this.active = m;
    m.status = 'active';
    this.stageT = 0;
    if (m.handler) {
      this.stage = 'goto';
      m.handler.start();
    } else if (id === 'charge') {
      this.stage = 'goto';
      this.bay = null;
    } else {
      this.stage = 'goto_pickup';
      this._spawnPassenger();
    }
    this._notify('YENİ GÖREV', m.title, '#22d3ee');
    this._renderList();
  }

  _complete(msg) {
    const m = this.active;
    m.status = 'done';
    m.completions = (m.completions || 0) + 1;
    const idx = this.missions.indexOf(m);
    const next = this.missions[idx + 1];
    if (next && next.status === 'locked') next.status = 'available';
    this._notify('GÖREV TAMAMLANDI', msg, '#facc15');
    this.active = null;
    this.stage = '';
    this.locksVehicle = false;
    this.marker.visible = false;
    this._renderList();
    // Auto-start the next unlocked mission after the banner
    if (next && next.status === 'available') {
      setTimeout(() => { if (!this.active) this.startMission(next.id); }, 4500);
    }
  }

  /** Mission failed: show banner, then restart it (optionally placing the car before the start). */
  _fail(msg, retryS = null) {
    const m = this.active;
    if (!m || this.failing) return;
    this.failing = true;
    this._notify('GÖREV BAŞARISIZ', msg + ' — tekrar deneniyor', '#ef4444');
    this.locksVehicle = false;
    m.handler?.cleanup();
    this.active = null;
    this.stage = '';
    m.status = 'available';
    setTimeout(() => {
      this.failing = false;
      if (this.active) return;
      if (retryS !== null && this.teleport) this.teleport(retryS);
      this.startMission(m.id);
    }, 2600);
    this._renderList();
  }

  _carLocal(v) {
    return this.eqe.root.worldToLocal(v.clone());
  }

  _carWorld(local, obj = this.eqe.root) {
    obj.updateMatrixWorld(true);
    return obj.localToWorld(local.clone());
  }

  /** Called every frame while driving. */
  update(dt, { carPos, heading, speedKmh, surface, keys, simTime = 0 }) {
    this.time += dt;
    this.marker.userData.update(this.time);
    if (this.passenger) this.passenger.update(dt);
    this._fadeToast(dt);
    for (const q of this.missions) q.tick?.(dt);

    const m = this.active;
    let target = null;
    let prompt = '';
    let progress = null;
    let info = '';
    let markerOn = null;
    const stopped = speedKmh < 1.2;
    // Real contact reported by main.js (OBB collision, closing speed m/s); consumed once.
    const impact = this.impactEvent || 0;
    this.impactEvent = 0;

    if (m?.handler) {
      const r = m.handler.update({ dt, carPos, heading, speedKmh, surface, keys, simTime, stopped, impact }) || {};
      target = r.target || null;
      prompt = r.prompt || '';
      progress = r.progress ?? null;
      info = r.info || '';
      markerOn = r.marker !== false;
    } else if (m?.id === 'charge') {
      const st = this.station;
      target = { pos: st.pos, s: st.s, label: 'ZES Şarj İstasyonu' };
      if (this.stage === 'goto') {
        // Find which bay the car is in
        let best = null;
        for (const b of st.bays) {
          const l = st.group.worldToLocal(carPos.clone()).sub(b.local);
          const dh = Math.abs(Math.atan2(Math.sin(heading - st.heading), Math.cos(heading - st.heading)));
          const inBay = Math.abs(l.x) < 1.3 && Math.abs(l.z) < 2.4 && dh < 0.45;
          const portW = this._carWorld(CHARGE_PORT_LOCAL);
          const sockW = b.socket.getWorldPosition(new THREE.Vector3());
          const d = portW.distanceTo(sockW);
          if (inBay && (!best || d < best.d)) best = { b, d };
        }
        const distToSt = carPos.distanceTo(st.pos);
        if (best && stopped) {
          if (best.d > 2.6) prompt = 'Şarj soketi uzak — aracı şarj ünitesine biraz daha yaklaştırın';
          else {
            prompt = '[F] Şarj kablosunu tak';
            if (keys.interact) this._startCharging(best.b);
          }
        } else if (best) prompt = 'Şarj alanındasınız — aracı durdurun';
        else if (distToSt < 30) prompt = 'Yeşil EV şarj alanlarından birine düz park edin';
      } else {
        this._updateCharging(dt, keys);
        prompt = this.chargePrompt;
        progress = this.physics.batteryPct / 100;
        info = this.chargeInfo;
      }
    } else if (m?.id === 'passenger') {
      const pk = this.pickup;
      const dr = this.dropoff;
      if (this.stage === 'goto_pickup') {
        target = { pos: pk.stopPos, s: pk.s, label: 'Yolcu: Melisa' };
        const d = carPos.distanceTo(pk.pos);
        this.passenger.state = d < 70 ? 'wave' : 'idle';
        this._faceTo(this.passenger.root, carPos);
        if (d < 11 && stopped) this._beginBoarding();
        else if (d < 11) prompt = 'Yolcunun yanında durun';
        else if (d < 45) prompt = 'Yolcuyu almak için sağa yanaşın';
      } else if (this.stage === 'goto_drop') {
        target = { pos: dr.stopPos, s: dr.s, label: 'Varış: ' + dr.label };
        const d = carPos.distanceTo(dr.stopPos);
        if (d < 12 && stopped) this._beginExit();
        else if (d < 12) prompt = 'Yolcuyu indirmek için durun';
        else if (d < 50) prompt = 'Bırakma noktasına yaklaşıyorsunuz — sağa yanaşın';
        info = 'Yolcu: Melisa (araçta)';
      } else {
        this._updatePassengerAnim(dt);
        prompt = this.animPrompt || '';
      }
    }

    // Marker & navigation
    this.target = target;
    if (target && (markerOn !== null ? markerOn : this.stage.startsWith('goto'))) {
      this.marker.visible = true;
      this.marker.position.copy(target.pos);
    } else this.marker.visible = false;

    this._renderPanel({ target, carPos, heading, surface, prompt, progress, info });
    keys.interact = false;
  }

  // ---------------- Charging ----------------
  _startCharging(bay) {
    this.bay = bay;
    this.stage = 'connecting';
    this.stageT = 0;
    this.locksVehicle = true;
    this.physics.gear = 'P';
    this.physics.speedMs = 0;
    this.startPct = this.physics.batteryPct;
    this.addedKwh = 0;
    this.simChargeSec = 0;
    bay.holster.visible = false;

    // Cable: socket → sagging curve → car charge port (right-rear)
    const a = bay.socket.getWorldPosition(new THREE.Vector3());
    const b = this._carWorld(CHARGE_PORT_LOCAL);
    const mid = a.clone().lerp(b, 0.5);
    mid.y = Math.min(a.y, b.y) - 0.55;
    const curve = new THREE.CatmullRomCurve3([a, a.clone().lerp(mid, 0.5).setY(a.y - 0.35), mid, b.clone().lerp(mid, 0.4).setY(b.y - 0.2), b]);
    const geo = new THREE.TubeGeometry(curve, 64, 0.022, 8, false);
    this.cableTotal = geo.index.count;
    geo.setDrawRange(0, 0);
    this.cable = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.55 }));
    this.cable.castShadow = true;
    this.scene.add(this.cable);
    this.plug = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.12, 0.16), new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.4 }));
    this.plug.position.copy(a);
    this.scene.add(this.plug);
    this.cableCurve = curve;
    this.chargePrompt = 'Şarj kablosu bağlanıyor…';
  }

  _updateCharging(dt, keys) {
    const bay = this.bay;
    this.stageT += dt;
    const ph = this.physics;
    if (this.stage === 'connecting') {
      const k = Math.min(1, this.stageT / 1.6);
      this.cable.geometry.setDrawRange(0, Math.floor(this.cableTotal * k / 6) * 6);
      this.plug.position.copy(this.cableCurve.getPoint(k));
      bay.ledM.color.setHex(0x3b82f6);
      bay.ledM.emissive.setHex(0x3b82f6);
      if (k >= 1) {
        this.stage = 'charging';
        this.stageT = 0;
        this._notify('ŞARJ BAŞLADI', 'DC hızlı şarj • ZES 180 kW', '#22d3ee');
      }
      this.chargeInfo = '';
      return;
    }
    if (this.stage === 'charging') {
      // Real energy integration: kW from the SOC-dependent curve, accelerated simulation time
      const kw = chargePowerKw(ph.batteryPct);
      const simDt = dt * CHARGE_TIME_SCALE;
      const kwh = (kw * simDt) / 3600;
      ph.batteryPct = Math.min(100, ph.batteryPct + (kwh / BATTERY_KWH) * 100);
      this.addedKwh += kwh;
      this.simChargeSec += simDt;
      // ETA to 100 % by integrating the curve
      let eta = 0;
      for (let p = ph.batteryPct; p < 100; p += 0.5) eta += ((0.5 / 100) * BATTERY_KWH / chargePowerKw(p)) * 3600;
      const pulse = 0.5 + 0.5 * Math.sin(this.time * 4);
      bay.ledM.emissiveIntensity = 1.2 + pulse * 2;
      const mm = (sec) => `${Math.floor(sec / 60)} dk ${String(Math.floor(sec % 60)).padStart(2, '0')} sn`;
      bay.screen.draw([
        { text: `${kw.toFixed(0)} kW`, size: 52, bold: true, y: 50 },
        { text: `%${ph.batteryPct.toFixed(1)}`, size: 44, color: '#34d399', y: 112 },
        { text: `+${this.addedKwh.toFixed(1)} kWh`, size: 28, color: '#94a3b8', y: 162 },
      ]);
      this.chargeInfo = `Güç: ${kw.toFixed(0)} kW • Eklenen: ${this.addedKwh.toFixed(2)} kWh • Şarj süresi: ${mm(this.simChargeSec)} • Kalan: ${mm(eta)} (x${CHARGE_TIME_SCALE} hız)`;
      this.chargePrompt = '[F] Şarjı durdur ve kabloyu çıkar';
      if (ph.batteryPct >= 99.95 || keys.interact) {
        if (ph.batteryPct >= 99.95) ph.batteryPct = 100;
        this.stage = 'unplug';
        this.stageT = 0;
        this._notify('ŞARJ TAMAMLANDI', `Batarya %${ph.batteryPct.toFixed(1)} • +${this.addedKwh.toFixed(1)} kWh`, '#34d399');
      }
      return;
    }
    if (this.stage === 'unplug') {
      const k = Math.max(0, 1 - this.stageT / 1.3);
      this.cable.geometry.setDrawRange(0, Math.floor(this.cableTotal * k / 6) * 6);
      this.plug.position.copy(this.cableCurve.getPoint(k));
      this.chargePrompt = 'Kablo çıkarılıyor…';
      if (k <= 0) {
        this.scene.remove(this.cable, this.plug);
        this.cable.geometry.dispose();
        bay.holster.visible = true;
        bay.ledM.color.setHex(0x22c55e);
        bay.ledM.emissive.setHex(0x22c55e);
        bay.ledM.emissiveIntensity = 2.2;
        bay.screen.draw([{ text: 'ZES 180 kW', size: 40, bold: true }, { text: 'Hazır', size: 34, color: '#34d399' }]);
        this.locksVehicle = false;
        this.physics.gear = 'D';
        this._complete(`Şarj edildi: %${this.startPct.toFixed(1)} → %${this.physics.batteryPct.toFixed(1)}  (+${this.addedKwh.toFixed(1)} kWh)`);
      }
    }
  }

  // ---------------- Passenger ----------------
  _spawnPassenger() {
    const h = createHuman();
    h.root.position.copy(this.pickup.pos);
    h.root.rotation.y = this.pickup.heading + Math.PI / 2;
    this.scene.add(h.root);
    this.passenger = h;
  }

  _cleanupPassenger() {
    if (this.passenger) {
      this.passenger.root.parent?.remove(this.passenger.root);
      this.passenger = null;
    }
  }

  _faceTo(obj, p, rate = 1) {
    const wp = obj.getWorldPosition(new THREE.Vector3());
    const target = Math.atan2(p.x - wp.x, p.z - wp.z);
    let d = target - obj.rotation.y;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    obj.rotation.y += d * rate;
  }

  _beginBoarding() {
    this.stage = 'board_door';
    this.stageT = 0;
    this.locksVehicle = true;
    this.physics.gear = 'P';
    this.physics.speedMs = 0;
    this.eqe.setDoorsOpen(true, -1);
    this.animPrompt = 'Yolcu araca biniyor…';
  }

  _beginExit() {
    this.stage = 'exit_door';
    this.stageT = 0;
    this.locksVehicle = true;
    this.physics.gear = 'P';
    this.physics.speedMs = 0;
    this.eqe.setDoorsOpen(true, -1);
    this.animPrompt = 'Yolcu araçtan iniyor…';
  }

  _walkTo(dt, dest, speed = 1.35) {
    const r = this.passenger.root;
    const d = new THREE.Vector3(dest.x - r.position.x, 0, dest.z - r.position.z);
    const len = d.length();
    this.passenger.state = 'walk';
    this._faceTo(r, dest, 1 - Math.exp(-10 * dt));
    if (len < 0.08) return true;
    r.position.addScaledVector(d.normalize(), Math.min(len, speed * dt));
    r.position.y += (dest.y - r.position.y) * (1 - Math.exp(-8 * dt));
    return false;
  }

  _updatePassengerAnim(dt) {
    this.stageT += dt;
    const h = this.passenger;
    const chassis = this.eqe.chassis;
    switch (this.stage) {
      case 'board_door':
        h.state = 'idle';
        if (this.stageT > 1.0) { this.stage = 'board_walk'; this.stageT = 0; }
        break;
      case 'board_walk': {
        const dest = this._carWorld(PASSENGER_DOOR_STAND);
        if (this._walkTo(dt, dest) || this.stageT > 12) {
          this.stage = 'board_enter';
          this.stageT = 0;
          chassis.attach(h.root); // keep world transform, now moves with the car
          this.enterFrom = h.root.position.clone();
          this.enterRotFrom = h.root.rotation.y;
        }
        break;
      }
      case 'board_enter': {
        const k = Math.min(1, this.stageT / 1.8);
        const e = k * k * (3 - 2 * k);
        h.state = 'idle';
        h.sitBlend = e;
        h.root.position.lerpVectors(this.enterFrom, PASSENGER_SEAT, e);
        h.root.position.y = THREE.MathUtils.lerp(this.enterFrom.y, PASSENGER_SEAT.y, Math.min(1, e * 1.6));
        h.root.rotation.set(0, THREE.MathUtils.lerp(this.enterRotFrom, 0, e), 0);
        if (k >= 1) {
          this.stage = 'board_close';
          this.stageT = 0;
          this.eqe.setDoorsOpen(false);
        }
        break;
      }
      case 'board_close':
        if (this.stageT > 1.2) {
          this.stage = 'goto_drop';
          this.locksVehicle = false;
          this.physics.gear = 'D';
          this._notify('YOLCU ARACA BİNDİ', 'Melisa: "Merhaba! ' + this.dropoff.label + '\'na gidebilir miyiz?"', '#22d3ee');
        }
        break;
      case 'exit_door':
        if (this.stageT > 1.0) {
          this.stage = 'exit_out';
          this.stageT = 0;
          this.exitFrom = h.root.position.clone();
        }
        break;
      case 'exit_out': {
        const k = Math.min(1, this.stageT / 1.8);
        const e = k * k * (3 - 2 * k);
        h.sitBlend = 1 - e;
        h.root.position.lerpVectors(this.exitFrom, PASSENGER_DOOR_STAND, e);
        h.root.rotation.set(0, THREE.MathUtils.lerp(0, -Math.PI / 2, e), 0);
        if (k >= 1) {
          this.scene.attach(h.root);
          h.root.position.y = this.dropoff.pos.y;
          h.root.rotation.set(0, h.root.rotation.y, 0);
          this.stage = 'exit_walk';
          this.stageT = 0;
          this.eqe.setDoorsOpen(false);
        }
        break;
      }
      case 'exit_walk':
        if (this._walkTo(dt, this.dropoff.pos) || this.stageT > 12) {
          this.stage = 'exit_wave';
          this.stageT = 0;
        }
        break;
      case 'exit_wave':
        h.state = 'wave';
        this._faceTo(h.root, this.eqe.root.position, 1 - Math.exp(-6 * dt));
        if (this.stageT > 1.8) {
          this.locksVehicle = false;
          this.physics.gear = 'D';
          this._complete('Melisa güvenle bırakıldı. Ücret: ₺ 285');
        }
        break;
      default:
        break;
    }
  }

  // ---------------- UI ----------------
  _buildUi() {
    const hud = document.getElementById('hud') || document.body;
    const el = document.createElement('div');
    el.id = 'mission-panel';
    el.innerHTML = `
      <div class="ms-head"><span class="ms-tag">GÖREV</span><span id="ms-title">—</span></div>
      <div id="ms-desc" class="ms-desc"></div>
      <div class="ms-nav"><span id="ms-dir" class="ms-dir">▲</span><div><div id="ms-dist" class="ms-dist">—</div><div id="ms-hint" class="ms-hint"></div></div></div>
      <div id="ms-progress" class="ms-progress hidden"><div id="ms-bar"></div></div>
      <div id="ms-info" class="ms-info"></div>
      <div class="ms-list-head">Görevler <span class="ms-key">M</span></div>
      <div id="ms-list" class="ms-list"></div>`;
    hud.appendChild(el);
    const prompt = document.createElement('div');
    prompt.id = 'mission-prompt';
    prompt.className = 'hidden';
    hud.appendChild(prompt);
    const toast = document.createElement('div');
    toast.id = 'mission-toast';
    toast.innerHTML = '<div id="mt-title"></div><div id="mt-sub"></div>';
    hud.appendChild(toast);
    this.ui = {
      panel: el, title: el.querySelector('#ms-title'), desc: el.querySelector('#ms-desc'),
      dir: el.querySelector('#ms-dir'), dist: el.querySelector('#ms-dist'), hint: el.querySelector('#ms-hint'),
      progress: el.querySelector('#ms-progress'), bar: el.querySelector('#ms-bar'), info: el.querySelector('#ms-info'),
      list: el.querySelector('#ms-list'), prompt, toast, tTitle: toast.querySelector('#mt-title'), tSub: toast.querySelector('#mt-sub'),
    };
    this.toastT = 0;
  }

  toggleList() {
    this.ui.panel.classList.toggle('ms-expanded');
  }

  _renderList() {
    if (!this.ui) return;
    this.ui.list.innerHTML = '';
    for (const m of this.missions) {
      const b = document.createElement('button');
      const icon = { locked: '🔒', available: '▶', active: '●', done: '✔' }[m.status];
      b.className = `ms-item ms-${m.status}`;
      b.disabled = m.status === 'locked' || m.status === 'active';
      b.innerHTML = `<span>${icon} ${m.title}</span><span>${m.status === 'done' ? 'Tekrar oyna' : m.status === 'locked' ? 'Kilitli' : m.status === 'active' ? 'Aktif' : 'Başlat'}</span>`;
      b.addEventListener('click', () => {
        if (this.locksVehicle) return;
        if (this.active) this._abortActive();
        this.startMission(m.id);
      });
      this.ui.list.appendChild(b);
    }
  }

  _abortActive() {
    const m = this.active;
    if (!m) return;
    m.handler?.cleanup();
    this.locksVehicle = false;
    m.status = m.completions ? 'done' : 'available';
    if (this.passenger?.root.parent === this.eqe.chassis) this._cleanupPassenger();
    this.active = null;
  }

  _notify(title, sub, color) {
    this.ui.tTitle.textContent = title;
    this.ui.tTitle.style.color = color;
    this.ui.tSub.textContent = sub;
    this.ui.toast.classList.add('show');
    this.toastT = 4.2;
  }

  _fadeToast(dt) {
    if (this.toastT > 0) {
      this.toastT -= dt;
      if (this.toastT <= 0) this.ui.toast.classList.remove('show');
    }
  }

  _renderPanel({ target, carPos, heading, surface, prompt, progress, info }) {
    const u = this.ui;
    const m = this.active;
    u.title.textContent = m ? m.title : 'Aktif görev yok';
    u.desc.textContent = m ? m.desc : 'Tüm görevler tamamlandı. Listeden bir görevi tekrar oynayabilirsiniz.';
    if (target) {
      const dx = target.pos.x - carPos.x;
      const dz = target.pos.z - carPos.z;
      const straight = Math.hypot(dx, dz);
      const routeDist = Math.abs(target.s - surface.s);
      const dist = straight < 150 ? straight : Math.max(straight, routeDist);
      u.dist.textContent = dist >= 1000 ? `${(dist / 1000).toFixed(1)} km` : `${Math.round(dist)} m`;
      // Relative bearing (heading 0 = +Z; positive angle → target on the left)
      const bearing = Math.atan2(dx, dz) - heading;
      const rel = Math.atan2(Math.sin(bearing), Math.cos(bearing));
      u.dir.style.transform = `rotate(${-rel}rad)`;
      let hint;
      if (target.s < surface.s - 40 && straight > 60) hint = 'Hedef geride kaldı — geri dönün';
      else if (straight < 150) hint = Math.abs(rel) < 0.35 ? `${target.label} • düz ileride` : rel < 0 ? `${target.label} • sağda` : `${target.label} • solda`;
      else hint = `${target.label} • güzergâhı takip edin`;
      u.hint.textContent = hint;
    } else {
      u.dist.textContent = '—';
      u.hint.textContent = '';
      u.dir.style.transform = '';
    }
    u.progress.classList.toggle('hidden', progress === null);
    if (progress !== null) u.bar.style.width = `${(progress * 100).toFixed(1)}%`;
    u.info.textContent = info || '';
    u.prompt.classList.toggle('hidden', !prompt);
    if (prompt) u.prompt.textContent = prompt;
  }

  /** Minimap marker for the HUD. */
  getMapMarker() {
    if (!this.target) return null;
    const icons = { charge: '⚡', passenger: '👤', cafe: '☕', parcel: '📦', traffic: '🚦', roadhelp: '🔧', timetrial: '⏱', parking: 'P', viewpoint: '📷', eco: '🌿' };
    const id = this.active?.id;
    return { x: this.target.pos.x, z: this.target.pos.z, color: id === 'charge' ? '#22d3ee' : '#facc15', icon: icons[id] || '★' };
  }
}
