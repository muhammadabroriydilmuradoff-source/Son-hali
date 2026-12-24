import * as THREE from 'three';
import { createTrafficVehicleMesh } from '../traffic/trafficVehicles.js';

/**
 * Eight additional missions (3–10) placed in route order after the two original missions,
 * so the player never has to drive back. Each mission is { id, title, desc, status, handler }
 * where handler = { start(), update(ctx) → { target, prompt, progress, info, marker }, cleanup() }.
 * Shared state / helpers come from the MissionSystem instance (`sys`).
 */

const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const fmtTime = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
const std = (c, r = 0.7, m = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });

function addBox(parent, w, h, d, mat, x, y, z, ry = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.rotation.y = ry;
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

/** Roadside site on the right of the road; local +Z = driving direction, -X = away from road. */
function makeSite(sys, s, { width = 14, length = 28, offset = 1.0, pad = true, padColor = 0x3a3f47 } = {}) {
  const smp = sys.route.sampleAtS(s);
  const edge = smp.point.width * 0.5;
  const f = sys._frame(s, -(edge + offset));
  const g = new THREE.Group();
  g.position.copy(f.pos);
  g.rotation.y = f.heading;
  sys.scene.add(g);
  if (pad) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(width, 0.2, length), std(padColor, 0.92));
    m.position.set(-width / 2 + 0.5, -0.08, 0);
    m.receiveShadow = true;
    g.add(m);
    sys.pads.push({ group: g, minX: -width + 0.5, maxX: 2.5, minZ: -length / 2, maxZ: length / 2, y: f.pos.y + 0.02 });
  }
  g.updateMatrixWorld(true);
  return { s, g, heading: f.heading, edge, smp, world: (x, y, z) => { g.updateMatrixWorld(true); return g.localToWorld(new THREE.Vector3(x, y, z)); } };
}

function slotOutline(parent, x, z, w, l, color = 0xf8fafc) {
  const mat = new THREE.MeshBasicMaterial({ color });
  const mk = (pw, pl, px, pz) => {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(pw, pl), mat);
    p.rotation.x = -Math.PI / 2;
    p.position.set(px, 0.035, pz);
    parent.add(p);
  };
  mk(0.12, l, x - w / 2, z);
  mk(0.12, l, x + w / 2, z);
  mk(w, 0.12, x, z - l / 2);
  mk(w, 0.12, x, z + l / 2);
  return mat;
}

/** Car pose relative to a slot in a site's local frame. */
function slotPose(site, carPos, heading, sx, sz) {
  const l = site.g.worldToLocal(carPos.clone());
  return { dx: l.x - sx, dz: l.z - sz, dh: angDiff(heading, site.heading), lx: l.x, lz: l.z };
}

function signBoard(parent, textTexture, lines, w, h, x, y, z, ry = 0, bg = '#0f172a') {
  const t = textTexture(lines, 512, Math.round((512 * h) / w), bg);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t.tex, side: THREE.DoubleSide }));
  m.position.set(x, y, z);
  m.rotation.y = ry;
  parent.add(m);
  return t;
}

/** Arch spanning the road at route distance s (checkpoint / start / finish gates). */
function makeGate(sys, textTexture, s, label, color = '#f97316') {
  const smp = sys.route.sampleAtS(s);
  const hw = smp.point.width * 0.5 + 0.8;
  const g = new THREE.Group();
  g.position.set(smp.x, smp.y, smp.z);
  g.rotation.y = smp.heading;
  const mat = std(0xf8fafc, 0.4, 0.3);
  for (const sx of [hw, -hw]) addBox(g, 0.35, 5.6, 0.35, mat, sx, 2.8, 0);
  const t = textTexture([{ text: label, size: 70, bold: true }], 1024, 96, color);
  const banner = new THREE.Mesh(new THREE.PlaneGeometry(hw * 2 + 0.4, 0.9), new THREE.MeshBasicMaterial({ map: t.tex, side: THREE.DoubleSide }));
  banner.position.set(0, 5.4, 0);
  banner.rotation.y = Math.PI;
  g.add(banner);
  g.visible = false;
  sys.scene.add(g);
  return { g, s, pos: new THREE.Vector3(smp.x, smp.y, smp.z) };
}

/** Generic "drive to a spot, stop, press F, perform a timed action" mission handler. */
function stopActionHandler(sys, cfg) {
  let st = { phase: 'goto', t: 0 };
  return {
    start() {
      st = { phase: 'goto', t: 0 };
      cfg.onStart?.();
    },
    cleanup() {
      cfg.onCleanup?.();
    },
    update(ctx) {
      const target = { pos: cfg.targetPos(), s: cfg.s, label: cfg.label };
      if (st.phase === 'goto') {
        cfg.onGoto?.(ctx);
        const r = cfg.check(ctx);
        let prompt = '';
        if (r.ok && ctx.stopped) {
          prompt = `[F] ${cfg.actLabel}`;
          if (ctx.keys.interact) {
            st = { phase: 'act', t: 0 };
            sys.locksVehicle = true;
            sys.physics.gear = 'P';
            sys.physics.speedMs = 0;
            cfg.onAct?.();
          }
        } else if (r.ok) prompt = 'Aracı tamamen durdurun';
        else prompt = r.msg || '';
        return { target, prompt, info: r.info || '' };
      }
      st.t += ctx.dt;
      const k = Math.min(1, st.t / cfg.duration);
      const info = cfg.onActUpdate?.(k, ctx) || '';
      if (k >= 1) {
        sys.locksVehicle = false;
        sys.physics.gear = 'D';
        cfg.onCleanup?.();
        sys._complete(cfg.doneMsg());
      }
      return { target, prompt: cfg.actProgressLabel, progress: k, info, marker: false };
    },
  };
}

export function createExtraMissions(sys, world, { createHuman, textTexture }) {
  const R = sys.route;
  const zones = world.clearZones;
  const zone = (s, half) => zones.push({ side: -1, sFrom: s - half, sTo: s + half });
  const human = (opts, parent, x, z, ry) => {
    const h = createHuman(opts);
    h.root.position.set(x, 0, z);
    h.root.rotation.y = ry;
    h.update(0.016);
    parent.add(h.root);
    return h;
  };
  const missions = [];

  // =====================================================================
  // 3. KAFE MOLASI (~km 12)
  // =====================================================================
  {
    const s = sys._findSite(12000, 40);
    zone(s, 30);
    const site = makeSite(sys, s, { width: 18, length: 30 });
    const g = site.g;
    const wall = std(0xe7e5e4, 0.8);
    addBox(g, 8, 3.6, 10, wall, -13.5, 1.8, 0);
    addBox(g, 8.6, 0.25, 10.6, std(0x44403c, 0.6), -13.5, 3.7, 0);
    const glass = new THREE.MeshPhysicalMaterial({ color: 0x1e293b, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.55 });
    addBox(g, 0.08, 2.2, 7.5, glass, -9.45, 1.4, 0);
    addBox(g, 0.1, 2.3, 1.2, std(0x7c2d12, 0.6), -9.44, 1.15, 4.2); // door
    // Striped awning
    const aw = document.createElement('canvas');
    aw.width = 256;
    aw.height = 32;
    const actx = aw.getContext('2d');
    for (let i = 0; i < 16; i++) {
      actx.fillStyle = i % 2 ? '#f8fafc' : '#b45309';
      actx.fillRect(i * 16, 0, 16, 32);
    }
    const awTex = new THREE.CanvasTexture(aw);
    awTex.colorSpace = THREE.SRGBColorSpace;
    const awning = new THREE.Mesh(new THREE.PlaneGeometry(10, 1.8), new THREE.MeshStandardMaterial({ map: awTex, side: THREE.DoubleSide }));
    awning.position.set(-8.7, 2.9, 0);
    awning.rotation.set(-Math.PI / 2 + 0.45, -Math.PI / 2, 0, 'YXZ');
    g.add(awning);
    signBoard(g, textTexture, [{ text: '☕ KAHVE DURAĞI', size: 64, bold: true }], 6, 0.9, -9.35, 3.35, 0, Math.PI / 2, '#78350f');
    // Terrace tables + umbrellas
    for (const tz of [-3.2, 3.2]) {
      addBox(g, 0.9, 0.05, 0.9, std(0xfafaf9, 0.5), -7.6, 0.75, tz);
      addBox(g, 0.08, 0.75, 0.08, std(0x57534e), -7.6, 0.37, tz);
      const umb = new THREE.Mesh(new THREE.ConeGeometry(1.4, 0.5, 8), std(0xb45309, 0.7));
      umb.position.set(-7.6, 2.4, tz);
      g.add(umb);
      addBox(g, 0.05, 1.7, 0.05, std(0x57534e), -7.6, 1.6, tz);
      for (const cx of [-0.75, 0.75]) addBox(g, 0.45, 0.45, 0.45, std(0x292524), -7.6 + cx, 0.22, tz);
    }
    const waiter = human({ shirt: 0xfafaf9, pants: 0x1c1917, skin: 0xd6a77a, hair: 0x111111, longHair: false }, g, -8.6, 1.5, -Math.PI / 2);
    const slot = { x: -3.6, z: 0 };
    const slotMat = slotOutline(g, slot.x, slot.z, 2.7, 5.6);
    signBoard(g, textTexture, [{ text: 'P  Müşteri', size: 56, bold: true }], 1.0, 0.6, slot.x, 0.04, 3.4, 0, '#1d4ed8').tex;
    let cup = null;
    missions.push({
      id: 'cafe', title: 'Kafe Molası',
      desc: 'Uzun yolculuk öncesi dinlen: Kahve Durağı\'nın müşteri park yerine park et ve kahve molası ver.',
      status: 'locked',
      handler: stopActionHandler(sys, {
        s, label: 'Kahve Durağı', actLabel: 'Kahve molası ver', actProgressLabel: 'Kahve molası… ☕', duration: 7,
        targetPos: () => site.world(slot.x, 0, slot.z),
        onStart: () => slotMat.color.setHex(0x22c55e),
        onCleanup: () => slotMat.color.setHex(0xf8fafc),
        check: (ctx) => {
          const p = slotPose(site, ctx.carPos, ctx.heading, slot.x, slot.z);
          if (Math.abs(p.dx) < 1.1 && Math.abs(p.dz) < 2.0 && Math.abs(p.dh) < 0.35) return { ok: true };
          return { ok: false, msg: ctx.carPos.distanceTo(site.world(slot.x, 0, slot.z)) < 35 ? 'Yeşil çizgili müşteri park yerine düz park edin' : '' };
        },
        onAct: () => { waiter.state = 'walk'; },
        onActUpdate: (k, ctx) => {
          waiter.update(ctx.dt);
          const wp = new THREE.Vector3(-8.6 + k * 2.4, 0, 1.5 - k * 1.4);
          waiter.root.position.copy(wp);
          if (k > 0.8) waiter.state = 'wave';
          return `Dinlenme: %${Math.round(k * 100)} • Garson siparişinizi getiriyor`;
        },
        doneMsg: () => {
          waiter.state = 'idle';
          if (!cup) {
            // Coffee cup stays in the EQE's centre-console cupholder as a souvenir
            cup = new THREE.Group();
            const c = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.028, 0.11, 14), std(0xfafaf9, 0.4));
            const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.037, 0.037, 0.015, 14), std(0x78350f, 0.5));
            lid.position.y = 0.062;
            cup.add(c, lid);
            cup.position.set(0.06, 0.83, 0.25);
            sys.eqe.chassis.add(cup);
          }
          return 'Kahve molası verildi — dinlenmiş olarak yola devam ediyorsunuz.';
        },
      }),
    });
  }

  // =====================================================================
  // 4. PAKET TESLİMATI (~km 15 depo → ~km 20.5 ev) — süre + paket hasarı
  // =====================================================================
  {
    const sDepot = sys._findSite(15200, 35);
    const sHouse = sys._findSite(sDepot + 5300, 30);
    zone(sDepot, 25);
    zone(sHouse, 22);
    const depot = makeSite(sys, sDepot, { width: 16, length: 24 });
    const dg = depot.g;
    addBox(dg, 7, 4.2, 12, std(0xd4d4d8, 0.6, 0.3), -12, 2.1, 0);
    addBox(dg, 0.1, 3, 4, std(0x52525b, 0.5, 0.5), -8.45, 1.5, 0); // roller door
    signBoard(dg, textTexture, [{ text: '📦 HIZLI KARGO', size: 64, bold: true }], 6, 0.9, -8.4, 3.7, 0, Math.PI / 2, '#b91c1c');
    const boxMat = std(0xc8a26b, 0.85);
    for (let i = 0; i < 6; i++) addBox(dg, 0.6, 0.45, 0.6, boxMat, -7.6 - (i % 2) * 0.7, 0.23 + Math.floor(i / 4) * 0.46, -3 + (i % 3) * 0.7);
    const courier = human({ shirt: 0xb91c1c, pants: 0x27272a, skin: 0xc68e6a, longHair: false }, dg, -6.8, -1.5, -Math.PI / 2);
    const loadPt = { x: -4.2, z: 0 };
    const loadMat = slotOutline(dg, loadPt.x, loadPt.z, 2.8, 6, 0xfacc15);

    const house = makeSite(sys, sHouse, { width: 12, length: 20, padColor: 0x52525b });
    const hg = house.g;
    addBox(hg, 7, 3.2, 8, std(0xfde68a, 0.8), -10.5, 1.6, 0);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(6.2, 2.2, 4), std(0x9a3412, 0.7));
    roof.position.set(-10.5, 4.3, 0);
    roof.rotation.y = Math.PI / 4;
    hg.add(roof);
    addBox(hg, 0.12, 2.1, 1.0, std(0x14532d, 0.5), -6.95, 1.05, 0);
    addBox(hg, 0.3, 1.1, 0.3, std(0x1d4ed8, 0.5), -3.0, 0.55, 3.5); // mailbox
    for (let z = -9; z <= 9; z += 1.5) if (Math.abs(z) > 1.6) addBox(hg, 0.08, 0.9, 1.4, std(0xfafafa, 0.6), -2.6, 0.45, z);
    signBoard(hg, textTexture, [{ text: 'Çamlık Sk. No: 14', size: 52, bold: true }], 1.4, 0.35, -2.6, 1.2, 1.8, Math.PI / 2, '#1e3a8a');
    const receiver = human({ shirt: 0x15803d, pants: 0x334155, skin: 0xe0b48f, hair: 0x6b4423 }, hg, -6.4, 0, -Math.PI / 2);

    const parcel = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.35, 0.45), boxMat);
    parcel.castShadow = true;
    let st = {};
    missions.push({
      id: 'parcel', title: 'Paket Teslimatı',
      desc: 'Hızlı Kargo deposundan paketi al, süre dolmadan ve paketi hasar görmeden Çamlık Sk. No:14\'e teslim et. Sert fren/gaz ve çarpışmalar pakete zarar verir.',
      status: 'locked',
      handler: {
        start() {
          st = { phase: 'goto_depot', t: 0, cond: 100, prevV: null, fa: 0 };
          parcel.parent?.remove(parcel);
          loadMat.color.setHex(0x22c55e);
          // Legal-pace time budget depot → house (+40 %), plus loading margin
          let legal = 0;
          for (let q = sDepot; q < sHouse; q += R.stepM) {
            const p = R.points[Math.round(q / R.stepM)];
            legal += R.stepM / (Math.max(30, p?.maxspeed || 50) / 3.6);
          }
          // Generous: signals + traffic easily cost 40 % over the legal pace
          st.budget = Math.round(legal * 1.6 + 90);
        },
        cleanup() {
          parcel.parent?.remove(parcel);
          loadMat.color.setHex(0xfacc15);
          sys.locksVehicle = false;
        },
        update(ctx) {
          const ph = sys.physics;
          if (st.phase === 'goto_depot') {
            const target = { pos: depot.world(loadPt.x, 0, loadPt.z), s: sDepot, label: 'Hızlı Kargo Deposu' };
            const p = slotPose(depot, ctx.carPos, ctx.heading, loadPt.x, loadPt.z);
            // Anywhere on/near the yellow bay counts (old ±1.4 m × ±2.6 m box was too strict)
            const inZone = Math.abs(p.dx) < 4.5 && Math.abs(p.dz) < 7;
            let prompt = '';
            if (inZone && ctx.stopped) {
              prompt = '[F] Paketi yükle';
              if (ctx.keys.interact) {
                st.phase = 'loading';
                st.t = 0;
                sys.locksVehicle = true;
                ph.gear = 'P';
                ph.speedMs = 0;
                courier.state = 'walk';
                dg.add(parcel);
              }
            } else if (inZone) prompt = 'Aracı durdurun';
            else if (ctx.carPos.distanceTo(target.pos) < 35) prompt = 'Sarı yükleme alanına park edin';
            return { target, prompt };
          }
          if (st.phase === 'loading') {
            st.t += ctx.dt;
            const k = Math.min(1, st.t / 3.5);
            courier.update(ctx.dt);
            // Courier carries the parcel from the shelf to the car's rear door
            const a = new THREE.Vector3(-7.4, 0, -2.2);
            const b = new THREE.Vector3(loadPt.x - 1.3, 0, -1.0);
            courier.root.position.lerpVectors(a, b, Math.min(1, k * 1.3));
            parcel.position.copy(courier.root.position).add(new THREE.Vector3(0, 1.0, 0.25));
            if (k >= 1) {
              courier.state = 'wave';
              courier.root.position.copy(a);
              sys.eqe.chassis.attach(parcel);
              parcel.position.set(-0.38, 0.72, -0.82); // rear seat
              parcel.rotation.set(0, 0.2, 0);
              st.phase = 'deliver';
              st.t = 0;
              sys.locksVehicle = false;
              ph.gear = 'D';
              sys._notify('PAKET YÜKLENDİ', `Teslimat süresi: ${fmtTime(st.budget)} • Paketi sarsmadan sürün`, '#22d3ee');
            }
            return { target: null, prompt: 'Paket yükleniyor…', progress: k, marker: false };
          }
          if (st.phase === 'deliver') {
            st.t += ctx.dt;
            // Package damage from harsh longitudinal accel and impacts
            // Only genuinely harsh driving (> 6.5 m/s² sustained) or a real impact (OBB contact
            // reported by main.js as sys.impactEvent) hurts the parcel — no false "collisions".
            const v = ph.speedMs;
            if (st.prevV !== null && ctx.dt > 1e-3) {
              const a = (v - st.prevV) / ctx.dt;
              st.fa += (a - st.fa) * (1 - Math.exp(-6 * ctx.dt));
              if (Math.abs(st.fa) > 6.5) st.cond -= (Math.abs(st.fa) - 6.5) * ctx.dt * 4;
            }
            if (ctx.impact > 0) {
              st.cond -= Math.min(40, 6 + ctx.impact * 3);
              sys._notify('ÇARPIŞMA!', `Paket durumu: %${Math.max(0, Math.round(st.cond))}`, '#f97316');
            }
            st.prevV = v;
            st.cond = Math.max(0, st.cond);
            const left = st.budget - st.t;
            if (st.cond <= 0) return sys._fail('Paket hasar gördü!', sDepot - 60), {};
            if (left <= 0) return sys._fail('Teslimat süresi doldu!', sDepot - 60), {};
            const doorPt = house.world(-3.4, 0, 0);
            const target = { pos: doorPt, s: sHouse, label: 'Çamlık Sk. No:14' };
            // 2-D distance, generous radius: on the pad, at the kerb or in the right lane all count
            const dist = Math.hypot(ctx.carPos.x - doorPt.x, ctx.carPos.z - doorPt.z);
            const near = dist < 16;
            let prompt = dist < 60 && !near ? `Teslimat adresi ${Math.round(dist)} m — sağdaki eve yanaşın` : '';
            if (near && ctx.stopped) {
              prompt = '[F] Paketi teslim et';
              if (ctx.keys.interact) {
                st.phase = 'handover';
                st.used = st.t;
                st.t = 0;
                sys.locksVehicle = true;
                ph.gear = 'P';
                ph.speedMs = 0;
                sys.scene.attach(parcel);
                st.pFrom = parcel.position.clone();
                receiver.state = 'walk';
              }
            } else if (near) prompt = 'Aracı durdurun';
            const info = `Süre: ${fmtTime(left)} • Paket durumu: %${Math.round(st.cond)}`;
            return { target, prompt, info, progress: st.cond / 100 };
          }
          if (st.phase === 'handover') {
            st.t += ctx.dt;
            const k = Math.min(1, st.t / 2.5);
            receiver.update(ctx.dt);
            receiver.root.position.set(-6.4 + k * 2.6, 0, 0);
            const dest = house.world(-3.9, 1.0, 0.2);
            parcel.position.lerpVectors(st.pFrom, dest, k);
            if (k >= 1) {
              receiver.state = 'wave';
              hg.attach(parcel);
              sys.locksVehicle = false;
              ph.gear = 'D';
              sys._complete(`Paket teslim edildi • Süre: ${fmtTime(st.used)} / ${fmtTime(st.budget)} • Paket durumu: %${Math.round(st.cond)}`);
            }
            return { target: null, prompt: 'Paket teslim ediliyor…', progress: k, marker: false };
          }
          return {};
        },
      },
    });
  }

  // =====================================================================
  // 5. TRAFİK KURALLARI (~km 22–27): hız sınırı + kırmızı ışık, max 2 ihlal
  // =====================================================================
  {
    // Pick the 4.5 km window after km 21.5 with the most traffic signals
    let sStart = 22500;
    let best = -1;
    for (let s0 = 21500; s0 <= 27000; s0 += 250) {
      const n = R.signals.filter((g) => g.s >= s0 && g.s <= s0 + 4500).length;
      if (n > best) { best = n; sStart = s0; }
    }
    const sEnd = sStart + 4500;
    const gStart = makeGate(sys, textTexture, sStart, 'TRAFİK KURALLARI • BAŞLANGIÇ', '#1d4ed8');
    const gEnd = makeGate(sys, textTexture, sEnd, 'BİTİŞ', '#15803d');
    let st = {};
    missions.push({
      id: 'traffic', title: 'Trafik Kurallarına Uy',
      desc: `${((sEnd - sStart) / 1000).toFixed(1)} km\'lik bölümü hız sınırlarını aşmadan ve kırmızı ışıkta geçmeden tamamla. En fazla 2 ihlal hakkın var.`,
      status: 'locked',
      handler: {
        start() {
          st = { phase: 'approach', violations: 0, overT: 0, overActive: false, prevS: null, log: '' };
          gStart.g.visible = gEnd.g.visible = true;
        },
        cleanup() {
          gStart.g.visible = gEnd.g.visible = false;
        },
        update(ctx) {
          const s = ctx.surface.s;
          if (st.phase === 'approach') {
            if (s >= sStart && s < sStart + 200) {
              st.phase = 'run';
              st.prevS = s;
              st.t0 = ctx.simTime;
              sys._notify('KONTROL BAŞLADI', 'Hız sınırlarına ve trafik ışıklarına uyun', '#3b82f6');
            }
            return { target: { pos: gStart.pos, s: sStart, label: 'Başlangıç kapısı' } };
          }
          const limit = ctx.surface.point.maxspeed || 50;
          // Speeding: > limit + 6 km/h for more than 1.5 s counts once per episode
          if (ctx.speedKmh > limit + 6) {
            st.overT += ctx.dt;
            if (st.overT > 1.5 && !st.overActive) {
              st.overActive = true;
              st.violations++;
              st.log = `Hız ihlali (${Math.round(ctx.speedKmh)} / ${limit})`;
              sys._notify('İHLAL!', st.log, '#ef4444');
            }
          } else {
            st.overT = 0;
            st.overActive = false;
          }
          // Red-light running: crossing a signal stop line while it is red
          // (a >60 m jump in one frame is a teleport / region jump, not driving → ignored)
          const teleported = s - st.prevS > 60 || s < st.prevS - 60;
          for (const sig of teleported ? [] : R.signals) {
            if (sig.s > st.prevS && sig.s <= s && sig.s >= sStart && sig.s <= sEnd) {
              if (R.getSignalState(sig, ctx.simTime) === 'red') {
                st.violations++;
                st.log = 'Kırmızı ışık ihlali';
                sys._notify('İHLAL!', st.log, '#ef4444');
              }
            }
          }
          st.prevS = s;
          if (st.violations > 2) {
            sys._fail('3 trafik ihlali yaptınız', sStart - 250);
            return {};
          }
          if (s >= sEnd) {
            gStart.g.visible = gEnd.g.visible = false;
            sys._complete(`Kurallara uygun sürüş tamamlandı • İhlal: ${st.violations}`);
            return {};
          }
          const prog = (s - sStart) / (sEnd - sStart);
          const over = ctx.speedKmh > limit + 6;
          return {
            target: { pos: gEnd.pos, s: sEnd, label: 'Bitiş kapısı' },
            progress: Math.max(0, prog),
            prompt: over ? `Yavaşlayın! Sınır ${limit} km/sa` : '',
            info: `Hız sınırı: ${limit} km/sa • İhlal: ${st.violations}/2${st.log ? ' • Son: ' + st.log : ''}`,
          };
        },
      },
    });
  }

  // =====================================================================
  // 6. YOL KENARINDA YARDIM (~km 31): arızalı araca takviye
  // =====================================================================
  {
    const s = sys._findSite(31000, 60);
    zone(s, 40);
    const site = makeSite(sys, s, { width: 6, length: 46, offset: 0.2, padColor: 0x44474d });
    const g = site.g;
    const broken = createTrafficVehicleMesh('car', 7);
    broken.mesh.position.set(-2.6, 0, 8);
    g.add(broken.mesh);
    const driver = human({ shirt: 0x7c3aed, pants: 0x1e293b, skin: 0xc99a76, hair: 0x3f2a1d }, g, -4.4, 10.5, -Math.PI / 2);
    // Warning triangle 20 m behind the broken car
    const tri = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.55, 3), new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0x7f1d1d }));
    tri.position.set(-1.6, 0.28, -12);
    g.add(tri);
    const sigMats = [broken.leftSigMat, broken.rightSigMat].filter(Boolean);
    const setHaz = (on) => sigMats.forEach((m) => { m.color?.setHex(on ? 0xff9900 : 0x331c00); m.emissive?.setHex(on ? 0xff7700 : 0x000000); });
    const helpPt = { x: -2.4, z: -1.5 };
    let driveOff = 0;
    missions.push({
      id: 'roadhelp', title: 'Yol Kenarında Yardım',
      desc: 'Aküsü biten bir sürücü yardım bekliyor. Arızalı aracın arkasındaki emniyet şeridinde dur ve EQE\'nin bataryasıyla takviye yap.',
      status: 'locked',
      handler: stopActionHandler(sys, {
        s, label: 'Arızalı araç', actLabel: 'Takviye yap (V2V enerji aktarımı)', actProgressLabel: 'Takviye yapılıyor… ⚡', duration: 6,
        targetPos: () => site.world(helpPt.x, 0, helpPt.z),
        onStart: () => {
          driveOff = 0;
          broken.mesh.position.set(-2.6, 0, 8);
          broken.mesh.visible = true;
          driver.state = 'wave';
        },
        onGoto: (ctx) => {
          setHaz(Math.floor(sys.time * 2.4) % 2 === 0);
          driver.update(ctx.dt);
        },
        check: (ctx) => {
          const p = slotPose(site, ctx.carPos, ctx.heading, helpPt.x, helpPt.z);
          if (Math.abs(p.dx) < 2.2 && Math.abs(p.dz) < 5 && Math.abs(p.dh) < 0.6) return { ok: true };
          const d = ctx.carPos.distanceTo(site.world(helpPt.x, 0, helpPt.z));
          return { ok: false, msg: d < 60 ? 'Arızalı aracın arkasında, emniyet şeridinde durun' : '' };
        },
        onActUpdate: (k, ctx) => {
          // 0.6 kWh transferred from the EQE battery to the broken car
          sys.physics.batteryPct -= ((0.6 / 90.6) * 100 * ctx.dt) / 6;
          driver.state = k > 0.7 ? 'wave' : 'idle';
          driver.update(ctx.dt);
          setHaz(Math.floor(sys.time * 2.4) % 2 === 0);
          return `Aktarılan enerji: ${(k * 0.6).toFixed(2)} kWh`;
        },
        doneMsg: () => {
          setHaz(false);
          driveOff = 1;
          return 'Sürücünün aracı çalıştı! "Çok teşekkürler!" • -0.6 kWh';
        },
      }),
      tick(dt) {
        // Rescued car pulls away and leaves
        if (driveOff > 0 && broken.mesh.visible) {
          driveOff += dt;
          broken.mesh.position.z += dt * Math.min(14, driveOff * 3);
          broken.mesh.position.x = -2.6 + Math.min(1, driveOff / 4) * 1.6;
          if (driveOff > 9) broken.mesh.visible = false;
        }
      },
    });
  }

  // =====================================================================
  // 7. ZAMANA KARŞI SÜRÜŞ (~km 34–41.5): 3 kontrol kapısı, yasal tempoda süre
  // =====================================================================
  {
    const s0 = sys._findSite(34000, 30);
    const gatesS = [s0, s0 + 2500, s0 + 5000, s0 + 7500];
    const gates = gatesS.map((s, i) => makeGate(sys, textTexture, s, i === 0 ? 'ZAMANA KARŞI • START' : i === 3 ? 'FİNİŞ' : `KONTROL ${i}`, i === 3 ? '#15803d' : '#f97316'));
    let legal = 0;
    for (let q = s0; q < gatesS[3]; q += R.stepM) {
      const p = R.points[Math.round(q / R.stepM)];
      legal += R.stepM / (Math.max(30, p?.maxspeed || 50) / 3.6);
    }
    const limitSec = Math.round(legal * 1.12);
    let st = {};
    missions.push({
      id: 'timetrial', title: 'Zamana Karşı Sürüş',
      desc: `Start kapısından geçince süre başlar. 3 kontrol kapısını ${fmtTime(limitSec)} içinde geç (yaklaşık yasal hız temposu gerekir).`,
      status: 'locked',
      handler: {
        start() {
          st = { next: 0, t: 0, splits: [] };
          gates.forEach((g) => { g.g.visible = true; });
        },
        cleanup() {
          gates.forEach((g) => { g.g.visible = false; });
        },
        update(ctx) {
          const s = ctx.surface.s;
          const gt = gates[st.next];
          if (st.next > 0) st.t += ctx.dt;
          if (s >= gt.s && s < gt.s + 300) {
            if (st.next === 0) sys._notify('SÜRE BAŞLADI', `Limit: ${fmtTime(limitSec)}`, '#f97316');
            else {
              st.splits.push(st.t);
              if (st.next < 3) sys._notify(`KONTROL ${st.next}`, `Ara süre: ${fmtTime(st.t)}`, '#f97316');
            }
            gt.g.visible = false;
            st.next++;
            if (st.next > 3) {
              sys._complete(`Finiş süresi: ${fmtTime(st.t)} / ${fmtTime(limitSec)}`);
              return {};
            }
          }
          if (st.next > 0 && st.t > limitSec) {
            sys._fail('Süre doldu!', s0 - 250);
            return {};
          }
          const ng = gates[Math.min(st.next, 3)];
          return {
            target: { pos: ng.pos, s: ng.s, label: st.next === 0 ? 'Start kapısı' : st.next === 3 ? 'Finiş' : `Kontrol ${st.next}` },
            progress: st.next > 0 ? Math.min(1, st.t / limitSec) : null,
            info: st.next > 0 ? `Süre: ${fmtTime(st.t)} / ${fmtTime(limitSec)} • Kapı: ${st.next - 1}/3` : 'Start kapısından geçtiğinizde süre başlar',
          };
        },
      },
    });
  }

  // =====================================================================
  // 8. HASSAS PARK (~km 47.5): park edilmiş araçların arasına paralel park
  // =====================================================================
  {
    const s = sys._findSite(47500, 40);
    zone(s, 32);
    const site = makeSite(sys, s, { width: 16, length: 34, padColor: 0x33363c });
    const g = site.g;
    const slotX = -9.5;
    const slotZs = [-10.5, -4.5, 1.5, 7.5];
    const targetIdx = 1;
    const parked = [];
    slotZs.forEach((z, i) => {
      const mat = slotOutline(g, slotX, z, 2.6, 5.8);
      if (i === targetIdx) parked.push({ target: true, mat, z });
      else {
        const car = createTrafficVehicleMesh('car', 11 + i * 3);
        car.mesh.position.set(slotX, 0, z);
        g.add(car.mesh);
        parked.push({ target: false, z });
      }
    });
    const tgt = parked[targetIdx];
    signBoard(g, textTexture, [{ text: 'P  OTOPARK', size: 64, bold: true }], 2.4, 0.9, -14.5, 2.2, 0, Math.PI / 2, '#1d4ed8');
    addBox(g, 0.12, 2.2, 0.12, std(0x64748b, 0.4, 0.6), -14.5, 1.1, 0);
    let st = {};
    missions.push({
      id: 'parking', title: 'Hassas Park',
      desc: 'Otoparktaki yeşil işaretli boşluğa, diğer araçlara çarpmadan düz şekilde park et ve vitesi P\'ye al.',
      status: 'locked',
      handler: {
        start() {
          st = { hitCooldown: 0 };
          tgt.mat.color.setHex(0x22c55e);
        },
        cleanup() {
          tgt.mat.color.setHex(0xf8fafc);
        },
        update(ctx) {
          const p = slotPose(site, ctx.carPos, ctx.heading, slotX, tgt.z);
          st.hitCooldown = Math.max(0, st.hitCooldown - ctx.dt);
          // Contact with parked cars (oriented-box overlap approximation in lot frame)
          for (const c of parked) {
            if (c.target) continue;
            const dz = p.lz - c.z;
            const dx = p.lx - slotX;
            const cosA = Math.abs(Math.cos(p.dh));
            const sinA = Math.abs(Math.sin(p.dh));
            const halfX = 0.95 + 0.95 * cosA + 2.45 * sinA;
            const halfZ = 2.25 + 2.45 * cosA + 0.95 * sinA;
            if (Math.abs(dx) < halfX - 0.1 && Math.abs(dz) < halfZ - 0.1 && st.hitCooldown <= 0) {
              st.hitCooldown = 2;
              sys._fail('Park halindeki araca çarptınız!', s - 120);
              return {};
            }
          }
          const target = { pos: site.world(slotX, 0, tgt.z), s, label: 'Yeşil park yeri' };
          const okPos = Math.abs(p.dx) < 0.45 && Math.abs(p.dz) < 0.7;
          const okAng = Math.abs(p.dh) < 0.12;
          let prompt = '';
          let info = '';
          if (Math.abs(p.dx) < 3 && Math.abs(p.dz) < 5) {
            info = `Yanal: ${p.dx.toFixed(2)} m • Boyuna: ${p.dz.toFixed(2)} m • Açı: ${(p.dh * 57.3).toFixed(1)}°`;
            if (okPos && okAng && ctx.stopped) {
              prompt = sys.physics.gear === 'P' ? '' : '[P] Vitesi P\'ye alarak parkı tamamlayın';
              if (sys.physics.gear === 'P') {
                sys._complete(`Kusursuz park! Sapma ${Math.abs(p.dx).toFixed(2)} m / ${(Math.abs(p.dh) * 57.3).toFixed(1)}°`);
                return {};
              }
            } else if (!okAng) prompt = 'Aracı park yerine paralel hizalayın';
            else prompt = 'Park yerinin ortasına konumlanın';
          } else if (ctx.carPos.distanceTo(target.pos) < 40) prompt = 'Yeşil işaretli boş park yerine paralel park edin';
          return { target, prompt, info };
        },
      },
    });
  }

  // =====================================================================
  // 9. MANZARA NOKTASI (~km 58.5, Şile yolu): dur ve fotoğraf çek
  // =====================================================================
  {
    const s = sys._findSite(58500, 40);
    zone(s, 28);
    const site = makeSite(sys, s, { width: 14, length: 26, padColor: 0x57534e });
    const g = site.g;
    const wood = std(0x8b5a2b, 0.8);
    for (let z = -12; z <= 12; z += 2) addBox(g, 0.12, 1.0, 0.12, wood, -13, 0.5, z);
    addBox(g, 0.08, 0.08, 24.5, wood, -13, 1.0, 0);
    addBox(g, 0.08, 0.08, 24.5, wood, -13, 0.6, 0);
    for (const bz of [-6, 6]) {
      addBox(g, 0.5, 0.06, 1.8, wood, -11.6, 0.45, bz);
      addBox(g, 0.08, 0.5, 1.8, wood, -11.9, 0.7, bz);
    }
    // Coin-operated binoculars
    addBox(g, 0.12, 1.1, 0.12, std(0x0f766e, 0.4, 0.5), -12.2, 0.55, 0);
    addBox(g, 0.32, 0.18, 0.4, std(0x0f766e, 0.4, 0.5), -12.2, 1.2, 0);
    signBoard(g, textTexture, [{ text: 'ŞİLE MANZARA TERASI', size: 46, bold: true, y: 40 }, { text: 'Karadeniz • 142 m', size: 34, y: 95, color: '#a7f3d0' }], 2.2, 0.6, -2.5, 1.6, -10, Math.PI / 2, '#14532d');
    addBox(g, 0.1, 1.3, 0.1, wood, -2.5, 0.65, -10);
    const tourist = human({ shirt: 0xf59e0b, pants: 0x1e3a8a, skin: 0xe8c39e, hair: 0xd4a373 }, g, -12, -3, -Math.PI / 2);
    const spot = { x: -5, z: 0 };
    const spotMat = slotOutline(g, spot.x, spot.z, 2.7, 5.6);
    const flash = document.createElement('div');
    flash.style.cssText = 'position:fixed;inset:0;background:#fff;opacity:0;pointer-events:none;transition:opacity .5s;z-index:50';
    document.body.appendChild(flash);
    missions.push({
      id: 'viewpoint', title: 'Manzara Noktası',
      desc: 'Şile yolundaki manzara terasında park et, Karadeniz manzarasının fotoğrafını çek.',
      status: 'locked',
      handler: stopActionHandler(sys, {
        s, label: 'Şile Manzara Terası', actLabel: 'Manzaranın fotoğrafını çek 📸', actProgressLabel: 'Manzarayı izliyorsunuz…', duration: 4,
        targetPos: () => site.world(spot.x, 0, spot.z),
        onStart: () => spotMat.color.setHex(0x22c55e),
        onCleanup: () => spotMat.color.setHex(0xf8fafc),
        check: (ctx) => {
          const p = slotPose(site, ctx.carPos, ctx.heading, spot.x, spot.z);
          if (Math.abs(p.dx) < 1.5 && Math.abs(p.dz) < 2.6) return { ok: true };
          return { ok: false, msg: ctx.carPos.distanceTo(site.world(spot.x, 0, spot.z)) < 40 ? 'Seyir terasındaki park yerine girin' : '' };
        },
        onAct: () => {
          flash.style.transition = 'none';
          flash.style.opacity = '0.95';
          requestAnimationFrame(() => { flash.style.transition = 'opacity .8s'; flash.style.opacity = '0'; });
        },
        onActUpdate: (k, ctx) => {
          tourist.state = 'wave';
          tourist.update(ctx.dt);
          return '📸 Fotoğraf galeriye kaydedildi';
        },
        doneMsg: () => 'Şile manzarası fotoğraflandı! Karadeniz ufukta.',
      }),
    });
  }

  // =====================================================================
  // 10. EKO SÜRÜŞLE ŞİLE'YE VARIŞ (~km 61.5 → Şile): ≤ 17 kWh/100 km
  // =====================================================================
  {
    const sStart = Math.min(61500, R.totalS - 6000);
    const sEnd = R.totalS - 150;
    const LIMIT = 17;
    const gStart = makeGate(sys, textTexture, sStart, 'EKO SÜRÜŞ • BAŞLANGIÇ', '#059669');
    const fin = R.sampleAtS(sEnd);
    const finPos = new THREE.Vector3(fin.x, fin.y, fin.z);
    let st = {};
    missions.push({
      id: 'eco', title: 'Eko Sürüşle Şile\'ye Varış',
      desc: `Son bölümü (${((sEnd - sStart) / 1000).toFixed(1)} km) ortalama ${LIMIT} kWh/100 km altında tüketimle tamamla ve Şile merkezinde dur. Rejeneratif frenlemeyi kullan!`,
      status: 'locked',
      handler: {
        start() {
          st = { phase: 'approach' };
          gStart.g.visible = true;
        },
        cleanup() {
          gStart.g.visible = false;
        },
        update(ctx) {
          const s = ctx.surface.s;
          const ph = sys.physics;
          if (st.phase === 'approach') {
            if (s >= sStart && s < sStart + 200) {
              st = { phase: 'run', b0: ph.batteryPct, s0: s };
              gStart.g.visible = false;
              sys._notify('EKO SÜRÜŞ BAŞLADI', `Hedef: ≤ ${LIMIT} kWh/100 km`, '#10b981');
            }
            return { target: { pos: gStart.pos, s: sStart, label: 'Eko sürüş başlangıcı' } };
          }
          const km = Math.max(0.01, (s - st.s0) / 1000);
          const kwh = ((st.b0 - ph.batteryPct) / 100) * 90.6;
          const avg = (kwh / km) * 100;
          const near = ctx.carPos.distanceTo(finPos) < 25 || s >= sEnd - 10;
          if (near && ctx.stopped && km > 1) {
            if (avg <= LIMIT) sys._complete(`Şile'ye ulaştınız! Ortalama tüketim ${avg.toFixed(1)} kWh/100 km 🌿`);
            else sys._fail(`Tüketim çok yüksek: ${avg.toFixed(1)} kWh/100 km`, sStart - 250);
            return {};
          }
          return {
            target: { pos: finPos, s: sEnd, label: 'Şile merkez' },
            progress: Math.min(1, (s - st.s0) / (sEnd - st.s0)),
            prompt: near ? 'Şile merkezinde durun' : avg > LIMIT && km > 0.5 ? 'Tüketim yüksek — daha yumuşak hızlanın' : '',
            info: `Ortalama: ${km > 0.3 ? avg.toFixed(1) : '—'} kWh/100 km (hedef ≤ ${LIMIT}) • Harcanan: ${kwh.toFixed(2)} kWh`,
          };
        },
      },
    });
  }

  return missions;
}
