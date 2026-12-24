import { createTrafficVehicleMesh } from './trafficVehicles.js';

const MAX_POOL_SIZE = 48;
const DENSITY_COUNTS = {
  low: 14,
  normal: 28,
  high: 48,
};

const DENSITY_PARAMS = {
  low: { headwaySec: 0.95, minStandstill: 6.5, overtakeGapScale: 0.9, twoWayAllowed: true },
  normal: { headwaySec: 1.25, minStandstill: 7.5, overtakeGapScale: 1.0, twoWayAllowed: true },
  high: { headwaySec: 1.60, minStandstill: 8.5, overtakeGapScale: 1.22, twoWayAllowed: false },
};

const TYPES = [
  'car', 'car', 'car', 'car', 'car',
  'minibus', 'minibus',
  'bus',
  'truck',
  'motorcycle',
];

export class TrafficManager {
  constructor(scene, routeSystem) {
    this.scene = scene;
    this.route = routeSystem;
    this.vehicles = [];
    this.density = 'normal';
    this.resetStats();
    this.activeCount = DENSITY_COUNTS.normal;

    for (let i = 0; i < MAX_POOL_SIZE; i++) {
      const type = TYPES[i % TYPES.length];
      const built = createTrafficVehicleMesh(type, i * 7 + 3);
      built.mesh.visible = false;
      this.scene.add(built.mesh);

      const dir = i % 3 === 0 ? -1 : 1;
      const isSlowHeavy = type === 'truck' || type === 'bus';
      const laneIndex = isSlowHeavy ? 0 : (i % 5 === 0 ? 1 : 0);
      const baseSpeedKmh =
        type === 'truck'
          ? 62 + (i % 3) * 3
          : type === 'bus'
            ? 56 + (i % 3) * 3
            : type === 'minibus'
              ? 72 + (i % 3) * 4
              : type === 'motorcycle'
                ? 92 + (i % 3) * 4
                : 82 + (i % 4) * 6;

      // Real footprint widths for collision boxes & lane-overlap tests
      const width = { car: 1.85, minibus: 2.0, bus: 2.55, truck: 2.5, motorcycle: 0.8 }[type] || 1.9;
      // Individual drivers: how they treat the speed limit (makes speeds differ → real overtakes)
      const limitFactor =
        type === 'truck' || type === 'bus' ? 0.78 + (i % 3) * 0.04
          : type === 'minibus' ? 0.9 + (i % 3) * 0.04
            : 0.9 + ((i * 7) % 5) * 0.045;
      built.mesh.rotation.order = 'YXZ';

      this.vehicles.push({
        id: i,
        type,
        mesh: built.mesh,
        length: built.length,
        width,
        limitFactor,
        accelMax: type === 'truck' || type === 'bus' ? 0.9 : type === 'motorcycle' ? 2.6 : 1.7,
        tailMat: built.tailMat,
        leftSigMat: built.leftSigMat,
        rightSigMat: built.rightSigMat,
        dir,
        laneIndex,
        homeLane: laneIndex,
        s: 0,
        latOffset: 0,
        prevLatOffset: 0,
        laneYaw: 0,
        speedMs: baseSpeedKmh / 3.6,
        targetCruiseMs: baseSpeedKmh / 3.6,
        overtakeCooldown: 0,
        aiState: 'cruise', // 'cruise' | 'prep_overtake' | 'passing' | 'returning'
        targetLane: laneIndex,
        overtakeTarget: null,
        prepTimer: 0,
        passTimer: 0,
        returnTimer: 0,
        signal: null, // 'left' | 'right' | null
        isTwoWayOvertake: false,
        active: false,
      });
    }
  }

  resetStats() {
    this.stats = { overtakes: 0, aiOvertakes: 0, playerOvertaken: 0, minGap: Infinity, hardBrakeFrames: 0 };
  }

  setDensity(level) {
    this.density = DENSITY_PARAMS[level] ? level : 'normal';
    this.activeCount = DENSITY_COUNTS[this.density] || DENSITY_COUNTS.normal;
    for (let i = 0; i < this.vehicles.length; i++) {
      if (i >= this.activeCount) {
        this.vehicles[i].active = false;
        this.vehicles[i].mesh.visible = false;
      } else {
        this.vehicles[i].active = true;
      }
    }
  }

  spawnAround(playerS) {
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (i >= this.activeCount) {
        v.active = false;
        v.mesh.visible = false;
        continue;
      }
      const offset = v.dir > 0 ? 45 + i * 24 : 85 + i * 27;
      v.s = Math.max(25, Math.min(this.route.totalS - 25, playerS + offset));
      const smp = this.route.sampleAtS(v.s);
      v.laneIndex = v.homeLane;
      if (!smp.point.oneway && v.dir > 0) v.laneIndex = 0;
      v.latOffset = this._computeLaneOffset(smp.point, v.dir, v.laneIndex) || 0;
      v.prevLatOffset = v.latOffset;
      v.laneYaw = 0;
      v.speedMs = Math.min(v.targetCruiseMs, ((smp.point.maxspeed || 70) * 0.9) / 3.6);
      v.overtakeCooldown = 0;
      v.aiState = 'cruise';
      v.targetLane = v.laneIndex;
      v.overtakeTarget = null;
      v.signal = null;
      v.isTwoWayOvertake = false;
      v.active = true;
      v.mesh.visible = true;
      this._placeMesh(v, smp);
    }
  }

  _computeLaneOffset(pt, dir, laneIndex) {
    if (dir > 0) {
      if (pt.oneway) {
        const lanes = Math.max(1, pt.lanes);
        const li = Math.max(0, Math.min(lanes - 1, laneIndex));
        const laneW = pt.width / lanes;
        // lane 0 is rightmost (-X side), lane (lanes-1) is leftmost (+X side)
        return -pt.width * 0.5 + laneW * (li + 0.5);
      }
      // Two-way road: lane 0 is own right lane (-), lane 1 is oncoming passing lane (+)
      return laneIndex === 1 ? pt.width * 0.25 : -(pt.width * 0.25);
    } else {
      if (pt.oneway && (pt.hw === 'motorway' || pt.hw === 'trunk')) {
        const lanes = Math.max(1, pt.lanes);
        const li = Math.max(0, Math.min(lanes - 1, laneIndex));
        const laneW = pt.width / lanes;
        const medGap = 2.2;
        return pt.width * 0.5 + medGap + laneW * (li + 0.5);
      }
      if (pt.oneway) {
        return null;
      }
      return pt.width * 0.25;
    }
  }

  _isTargetLaneClear(v, targetLane, pt, playerState, checkOncoming = false) {
    const targetLat = this._computeLaneOffset(pt, v.dir, targetLane);
    if (targetLat === null) return false;
    const dParams = DENSITY_PARAMS[this.density] || DENSITY_PARAMS.normal;
    const scale = dParams.overtakeGapScale;

    // 1. Check player in target lane (forward gap + rear approaching TTC)
    if (v.dir > 0 && Math.abs(playerState.latOffset - targetLat) < 2.35) {
      const ds = playerState.s - v.s;
      if (ds > -26 * scale && ds < 34 * scale) return false;
      // Fast approaching player from behind in target lane
      const closingFromBehind = playerState.speedMs - v.speedMs;
      if (ds <= -26 && ds > -140 && closingFromBehind > 1.5) {
        const ttc = -ds / closingFromBehind;
        if (ttc < 4.2 * scale) return false;
      }
    }

    // 2. Check all other AI vehicles in target lane or oncoming lane
    for (let j = 0; j < this.activeCount; j++) {
      const o = this.vehicles[j];
      if (o === v || !o.mesh.visible) continue;

      if (o.dir === v.dir) {
        // A car that is itself about to move into the same lane counts as already being there
        // (two cars changing into one lane at the same moment collided before).
        const headingThere =
          (o.aiState === 'prep_overtake' && o.targetLane === targetLane) ||
          ((o.aiState === 'passing' || o.aiState === 'returning') && o.laneIndex === targetLane);
        if (Math.abs(o.latOffset - targetLat) < 2.35 || headingThere) {
          const gapSigned = v.dir > 0 ? o.s - v.s : v.s - o.s;
          const minFront = (v.length + o.length) * 0.5 + 24 * scale;
          const minRear = (v.length + o.length) * 0.5 + 16 * scale;
          if (gapSigned > -minRear && gapSigned < minFront) return false;

          // Rear approaching vehicle TTC check
          const rearClosing = o.speedMs - v.speedMs;
          if (gapSigned <= -minRear && gapSigned > -130 && rearClosing > 1.0) {
            const ttc = -gapSigned / rearClosing;
            if (ttc < 4.0 * scale) return false;
          }
        }
      } else if (checkOncoming && v.dir > 0) {
        // Two-way road oncoming check: verify generous passing sight distance
        const distAhead = o.s - v.s;
        if (distAhead > -12 && distAhead < 280 * scale) {
          const closingSpeed = Math.max(15, v.speedMs + o.speedMs);
          const requiredDist = Math.max(155, closingSpeed * 5.6 * scale);
          if (distAhead < requiredDist) return false;
        }
      }
    }

    return true;
  }

  _canTwoWayOvertake(v, smp, blockedAhead, roadLimitMs) {
    const pt = smp.point;
    if (pt.oneway || v.dir < 0 || pt.bridge || pt.tunnel) return false;
    const dParams = DENSITY_PARAMS[this.density] || DENSITY_PARAMS.normal;
    if (!dParams.twoWayAllowed) return false;
    if (v.speedMs < 6 || roadLimitMs < 15) return false;

    // Do not overtake near signals, crossings, or blind curves
    const sigAhead = this.route.getNextSignalAhead(v.s, 140);
    if (sigAhead) return false;
    for (let k = 0; k < this.route.crossings.length; k++) {
      const d = this.route.crossings[k].s - v.s;
      if (d > -20 && d < 110) return false;
    }
    // Narrow road (lanes < ~3 m) or curve within the passing distance → no overtake
    if ((pt.width || 0) < 6.2) return false;
    // the whole pass (≈ 12 s at current speed) must be on a straight-ish road
    if (this.route.getMaxCurvatureAhead(v.s, Math.max(160, v.speedMs * 12)) > 0.085) return false;
    // Not when the leader is the player braking hard / near standstill
    if (blockedAhead.speedMs < 3) return false;

    // Verify space ahead of blocked vehicle to merge back in
    const neededAheadSpace = blockedAhead.length + v.length + 22;
    for (let j = 0; j < this.activeCount; j++) {
      const o = this.vehicles[j];
      if (o === v || o === blockedAhead || !o.mesh.visible || o.dir !== v.dir) continue;
      if (Math.abs(o.latOffset - v.latOffset) < 2.2) {
        const g = o.s - blockedAhead.s;
        if (g > 0 && g < neededAheadSpace) return false;
      }
    }
    return true;
  }

  _findVehicleById(id) {
    if (id < 0 || id >= this.vehicles.length) return null;
    const o = this.vehicles[id];
    return o && o.mesh.visible ? o : null;
  }

  _placeMesh(v, smp) {
    const lat = v.latOffset + (v.evade || 0);
    // Long vehicles: body follows the lane with BOTH axles (front & rear point on the lane path)
    // instead of a rigid box tangent at the centre → on tight curves the ends no longer swing
    // into the neighbouring lane (that caused false bus contacts with the player / oncoming cars).
    const half = v.length * 0.36;
    const f = this.route.sampleAtS(v.s + half);
    const r = this.route.sampleAtS(v.s - half);
    const fx = f.x + f.lx * lat, fz = f.z + f.lz * lat;
    const rx = r.x + r.lx * lat, rz = r.z + r.lz * lat;
    const x = (fx + rx) * 0.5;
    const z = (fz + rz) * 0.5;
    // road ribbon is linear between 20 m nodes and drawn 2 cm above them
    v.mesh.position.set(x, (smp.yLin ?? smp.y) + 0.02, z);
    const chordHeading = Math.atan2(fx - rx, fz - rz);
    const baseRot = v.dir > 0 ? chordHeading : chordHeading + Math.PI;
    v.mesh.rotation.y = baseRot + v.laneYaw;
    // Follow the road grade (previously flat → wheels sank on slopes)
    v.mesh.rotation.x = -smp.slopeRad * v.dir;
  }

  /** Intelligent Driver Model acceleration (smooth following, no sudden full stops). */
  _idm(v, v0, gap, dv) {
    const A = v.accelMax;
    const B = 2.6;
    const T = (DENSITY_PARAMS[this.density] || DENSITY_PARAMS.normal).headwaySec + (v.type === 'truck' || v.type === 'bus' ? 0.35 : 0);
    const s0 = 2.6;
    const free = v0 > 0.1 ? 1 - Math.pow(v.speedMs / v0, 4) : -1;
    if (gap === Infinity) return A * free;
    const sStar = s0 + Math.max(0, v.speedMs * T + (v.speedMs * dv) / (2 * Math.sqrt(A * B)));
    return A * (free - Math.pow(sStar / Math.max(gap, 0.3), 2));
  }

  /** Picks a respawn s that keeps a safe gap to vehicles already in that lane. */
  _freeSpawnS(v, s, lat) {
    // Try candidates; if none is fully free, use the one with the largest clearance
    // (previously the last candidate was returned unchecked → spawned inside another car).
    let best = s, bestClear = -Infinity;
    for (let k = 0; k < 16; k++) {
      let clear = Infinity;
      if (this._player && Math.abs(this._player.lat - lat) < 2.6) clear = Math.abs(this._player.s - s) - 35;
      for (let j = 0; j < this.activeCount; j++) {
        const o = this.vehicles[j];
        if (o === v || !o.mesh.visible || o.dir !== v.dir) continue;
        if (Math.abs(o.latOffset - lat) < 2.4) clear = Math.min(clear, Math.abs(o.s - s) - (30 + (o.length + v.length) * 0.5));
      }
      if (clear >= 0) return s;
      if (clear > bestClear) { bestClear = clear; best = s; }
      s += 38;
    }
    return best;
  }

  update(dt, simTime, playerState) {
    const safeDt = Math.min(dt, 0.05);
    const playerS = playerState.s;
    this._player = { s: playerS, lat: playerState.latOffset };
    const dParams = DENSITY_PARAMS[this.density] || DENSITY_PARAMS.normal;
    const blinkOn = Math.floor(simTime * 2.4) % 2 === 0;

    // Recycle active vehicles outside streaming window
    for (let i = 0; i < this.activeCount; i++) {
      const v = this.vehicles[i];
      if (!v.active) {
        v.s = Math.min(this.route.totalS - 25, playerS + 60 + i * 22);
        v.active = true;
      }
      if (v.s < playerS - 230 || v.s > playerS + 750) {
        v.s = Math.min(this.route.totalS - 20, playerS + (v.dir > 0 ? 290 : 370) + (i % 8) * 52);
        if (v.s < 20) v.s = 60 + i * 24;
        v.aiState = 'cruise';
        v.signal = null;
        v.isTwoWayOvertake = false;
        const smpReset = this.route.sampleAtS(v.s);
        v.laneIndex = smpReset.point.oneway ? Math.min(v.homeLane, smpReset.point.lanes - 1) : 0;
        v.latOffset = this._computeLaneOffset(smpReset.point, v.dir, v.laneIndex) || 0;
        v.prevLatOffset = v.latOffset;
        v.laneYaw = 0;
        v.overtakeTarget = null;
        v.s = Math.min(this.route.totalS - 20, this._freeSpawnS(v, v.s, v.latOffset));
        v.speedMs = Math.min(v.targetCruiseMs, ((smpReset.point.maxspeed || 60) / 3.6) * v.limitFactor);
      }
    }

    // Player proxy so the AI can follow / overtake the player exactly like another vehicle
    const playerProxy = { id: -2, s: playerS, speedMs: Math.max(0, playerState.speedMs), length: 4.95, width: 1.91, latOffset: playerState.latOffset, isPlayer: true };

    let closestWhooshSpeed = 0;

    for (let i = 0; i < this.activeCount; i++) {
      const v = this.vehicles[i];
      const smp = this.route.sampleAtS(v.s);
      if (v.overtakeCooldown > 0) v.overtakeCooldown -= safeDt;

      // Clamp laneIndex if road narrows from 3 lanes to 2 lanes or two-way
      const laneBefore = v.laneIndex;
      if (!smp.point.oneway && v.aiState !== 'passing' && v.aiState !== 'aborting') {
        v.laneIndex = 0; // (dir<0 too: a two-way road has one lane per direction)
      } else if (smp.point.oneway && v.laneIndex >= smp.point.lanes) {
        v.laneIndex = Math.max(0, smp.point.lanes - 1);
      }
      if (v.laneIndex !== laneBefore) {
        // Lane ends: merge, but yield (slow down) if someone is alongside in the remaining lane
        if (v.aiState !== 'cruise') { v.aiState = 'cruise'; v.signal = null; v.overtakeTarget = null; }
        if (!this._isTargetLaneClear(v, v.laneIndex, smp.point, playerState, false)) v.mergeYieldT = 3;
      }
      if (v.mergeYieldT > 0) v.mergeYieldT -= safeDt;

      const laneOff = this._computeLaneOffset(smp.point, v.dir, v.laneIndex);
      if (laneOff === null) {
        v.mesh.visible = false;
        v.hiddenMove = true;
        v.s += v.dir * 18 * safeDt;
        continue;
      }
      if (v.hiddenMove) {
        // Re-appearing after a section without lanes for its direction: never pop up inside another car
        v.hiddenMove = false;
        v.latOffset = laneOff;
        v.s = this._freeSpawnS(v, v.s, laneOff);
      }
      v.mesh.visible = true;

      // Lateral movement needs forward speed (stopped cars don't slide sideways); a merge into an
      // occupied lane is held until there is room (max 4 s).
      let mergeHold = false;
      if (v.mergeYieldT > 0) {
        mergeHold = v.mergeYieldT > 1 && !this._isTargetLaneClear(v, v.laneIndex, smp.point, playerState, false);
        if (!mergeHold) v.mergeYieldT = 0;
      }
      const latAlpha = mergeHold ? 0 : 1 - Math.exp(-3.4 * safeDt * Math.min(1, 0.15 + v.speedMs / 6));
      v.prevLatOffset = v.latOffset;
      v.latOffset += (laneOff - v.latOffset) * latAlpha;
      const latVel = safeDt > 0.0005 ? (v.latOffset - v.prevLatOffset) / safeDt : 0;
      const yawCap = Math.min(0.18, 0.9 / Math.max(4, v.length)); // long buses/trucks yaw less
      const targetLaneYaw = Math.max(-yawCap, Math.min(yawCap, Math.atan2(latVel, Math.max(5, v.speedMs)) * (v.dir > 0 ? 1 : -1)));
      v.laneYaw += (targetLaneYaw - v.laneYaw) * (1 - Math.exp(-8 * safeDt));

      const roadLimitMs = ((smp.point.maxspeed || 60) * 0.96) / 3.6;
      const densitySpeedFactor = this.density === 'high' ? 0.88 : this.density === 'low' ? 1.04 : 1.0;
      // Personal desired speed: each driver treats the limit differently (trucks slower)
      let desiredSpeed = Math.min(v.targetCruiseMs, roadLimitMs * v.limitFactor) * densitySpeedFactor;
      let braking = false;
      let blockedAhead = null;
      let blockedGap = Infinity;
      let leaderGap = Infinity;
      let leaderDv = 0;
      let stoppingForSignal = false;
      const myLaneLat = laneOff;
      const overlapsLane = (lat, w) =>
        Math.abs(lat - v.latOffset) < (v.width + w) * 0.5 + 0.55 ||
        Math.abs(lat - myLaneLat) < (v.width + w) * 0.5 + 0.55;

      // 1. Traffic lights → virtual stationary leader at the stop line (smooth IDM stop).
      //    Amber when already too close to stop comfortably → drive through (no panic braking).
      if (v.dir > 0) {
        const sigAhead = this.route.getNextSignalAhead(v.s, 110);
        if (sigAhead) {
          const st = this.route.getSignalState(sigAhead.signal, simTime);
          const stopDist = sigAhead.distance - v.length * 0.5 - 2;
          const comfortStop = (v.speedMs * v.speedMs) / (2 * 3.5);
          // Decided to go through on amber → committed, even if it turns red before the line
          if (st === 'amber' && stopDist <= comfortStop) v.committedSignal = sigAhead.signal;
          if (v.committedSignal === sigAhead.signal) {
            // keep going
          } else if (st === 'red' || (st === 'amber' && stopDist > comfortStop)) {
            if (stopDist > -1 && stopDist < leaderGap) {
              leaderGap = Math.max(0.3, stopDist);
              leaderDv = v.speedMs;
              stoppingForSignal = true;
            }
          }
        }
      }

      // 2. Nearest leader in my lane (AI vehicles) — bumper-to-bumper gap
      for (let j = 0; j < this.activeCount; j++) {
        if (i === j) continue;
        const other = this.vehicles[j];
        if (!other.mesh.visible) continue;

        if (other.dir === v.dir) {
          if (!overlapsLane(other.latOffset, other.width)) continue;
          // The car being overtaken (still in its own lane) is not my leader any more —
          // but anything else in the passing lane is (fixes two passers running into each other).
          // (only once there is real lateral clearance between the two bodies)
          if ((v.aiState === 'passing' || v.aiState === 'aborting') && other === v.overtakeTarget &&
              Math.abs(other.latOffset - v.latOffset) > (v.width + other.width) * 0.5 + 0.35) continue;
          const centerGap = v.dir > 0 ? other.s - v.s : v.s - other.s;
          if (centerGap <= 0 || centerGap > 140) continue;
          const gap = centerGap - (v.length + other.length) * 0.5;
          if (gap < blockedGap) {
            blockedAhead = other;
            blockedGap = gap;
          }
          if (gap < leaderGap) {
            leaderGap = gap;
            leaderDv = v.speedMs - other.speedMs;
          }
        } else if (v.dir > 0 && !smp.point.oneway && v.laneIndex === 1) {
          // Oncoming car in opposing lane while we are overtaking!
          const oncomingDist = other.s - v.s;
          if (oncomingDist > 0 && oncomingDist < 220) {
            const closing = v.speedMs + other.speedMs;
            const timeLeft = oncomingDist / Math.max(10, closing);
            if (timeLeft < 3.1 && (v.aiState === 'passing' || v.aiState === 'prep_overtake')) {
              const tg = v.overtakeTarget;
              const tgObj = tg ? (tg.isPlayer ? playerProxy : tg.mesh?.visible ? tg : null) : null;
              const ahead = tgObj ? v.s - tgObj.s - (v.length + tgObj.length) * 0.5 : 99;
              if (ahead > 3) {
                // Already past the slower car → tuck in ahead of it
                v.aiState = 'returning';
                v.laneIndex = 0;
                v.returnTimer = 1.1;
                v.overtakeTarget = null;
              } else {
                // Not past yet → brake and fall back BEHIND it instead of cutting in
                v.aiState = 'aborting';
                v.abortT = 0;
                this.stats.aborted = (this.stats.aborted || 0) + 1;
              }
              v.targetLane = 0;
              v.signal = 'right';
              v.isTwoWayOvertake = false;
            }
          }
        }
      }

      // 3. Player: follow when ahead in my lane; hold speed (don't race) while being overtaken;
      //    oncoming traffic eases off and moves toward its own edge if the player overtakes head-on.
      v.evadeTarget = 0;
      if (v.dir > 0) {
        const centerGap = playerS - v.s;
        if (overlapsLane(playerState.latOffset, playerProxy.width) && centerGap > 0 && centerGap < 140) {
          const gap = centerGap - (v.length + playerProxy.length) * 0.5;
          if (gap < blockedGap) {
            blockedAhead = playerProxy;
            blockedGap = gap;
          }
          if (gap < leaderGap) {
            leaderGap = gap;
            leaderDv = v.speedMs - playerProxy.speedMs;
          }
        }
        const beingPassed =
          Math.abs(centerGap) < (v.length + playerProxy.length) * 0.5 + 6 &&
          Math.abs(playerState.latOffset - v.latOffset) > 2.4 &&
          Math.abs(playerState.latOffset - v.latOffset) < 6 &&
          playerProxy.speedMs > v.speedMs + 0.5;
        if (beingPassed && v.aiState === 'cruise') desiredSpeed = Math.min(desiredSpeed, v.speedMs);
      } else {
        const ahead = v.s - playerS; // player in front of an oncoming (dir<0) car
        if (ahead > 0 && ahead < 160 && overlapsLane(playerState.latOffset, playerProxy.width)) {
          const closing = v.speedMs + playerProxy.speedMs;
          if (ahead / Math.max(5, closing) < 5) {
            desiredSpeed = Math.min(desiredSpeed, v.speedMs * 0.7);
            v.evadeTarget = 0.9; // dir<0 lanes: +lat is their right-hand edge
            braking = true;
          }
        }
      }
      v.evade = (v.evade || 0) + (v.evadeTarget - (v.evade || 0)) * (1 - Math.exp(-2.5 * safeDt));

      // 4. Overtaking State Machine
      if (v.aiState === 'cruise') {
        // Overtake when a slower leader (AI or the player) is close ahead and we're not stopping
        // for a light. (Old trigger required "!braking", which was true whenever following → never passed.)
        if (
          blockedAhead &&
          v.overtakeCooldown <= 0 &&
          blockedAhead.speedMs < desiredSpeed - 1.6 &&
          blockedGap < 10 + v.speedMs * 1.4 && // close up first, then pull out (not 60 m behind)
          v.speedMs > 4 &&
          !stoppingForSignal
        ) {
          if (smp.point.oneway && smp.point.lanes >= 2 && v.laneIndex < smp.point.lanes - 1 &&
              this.route.getMaxCurvatureAhead(v.s, 120) < 0.12 && !smp.point.tunnel &&
              (v.width < 2.2 || smp.point.width / smp.point.lanes >= 3.0)) { // wide vehicles: no passing in narrow lanes
            // Multi-lane overtake to the left
            const targetL = v.laneIndex + 1;
            if (this._isTargetLaneClear(v, targetL, smp.point, playerState, false)) {
              v.aiState = 'prep_overtake';
              v.targetLane = targetL;
              v.overtakeTarget = blockedAhead;
              v.prepTimer = 0.5;
              v.signal = 'left';
              v.isTwoWayOvertake = false;
            }
          } else if (this._canTwoWayOvertake(v, smp, blockedAhead, roadLimitMs)) {
            if (this._isTargetLaneClear(v, 1, smp.point, playerState, true)) {
              v.aiState = 'prep_overtake';
              v.targetLane = 1;
              v.overtakeTarget = blockedAhead;
              v.prepTimer = 0.55;
              v.signal = 'left';
              v.isTwoWayOvertake = true;
            }
          }
        }
      } else if (v.aiState === 'prep_overtake') {
        v.prepTimer -= safeDt;
        v.signal = 'left';
        const stillClear = this._isTargetLaneClear(
          v,
          v.targetLane,
          smp.point,
          playerState,
          v.isTwoWayOvertake
        );
        if (!stillClear) {
          v.aiState = 'cruise';
          v.signal = null;
          v.overtakeCooldown = 1.5 + (v.id % 5) * 0.45; // de-synchronised retry
          v.isTwoWayOvertake = false;
        } else if (v.prepTimer <= 0) {
          v.aiState = 'passing';
          v.laneIndex = v.targetLane;
          v.passTimer = 0;
          v.passWasTwoWay = v.isTwoWayOvertake;
          this.stats.started = (this.stats.started || 0) + 1;
          if (v.isTwoWayOvertake) this.stats.twoWayStarted = (this.stats.twoWayStarted || 0) + 1;
        }
      } else if (v.aiState === 'passing') {
        v.passTimer += safeDt;
        const boostFactor = v.isTwoWayOvertake ? 1.22 : 1.15;
        desiredSpeed = Math.min(Math.max(desiredSpeed, v.targetCruiseMs) * boostFactor, roadLimitMs * 1.1);
        v.signal = v.passTimer < 1.1 ? 'left' : null;
        v.overtakesDone = v.overtakesDone || 0;

        const tgt = v.overtakeTarget;
        const targetObj = tgt ? (tgt.isPlayer ? playerProxy : tgt.mesh && tgt.mesh.visible ? tgt : null) : null;
        let clearedTarget = false;
        if (!targetObj) {
          clearedTarget = v.passTimer > 2.4;
        } else {
          const passedBy = v.dir > 0 ? v.s - targetObj.s : targetObj.s - v.s;
          const safeReturnGap = (v.length + targetObj.length) * 0.5 + 8.5 + v.speedMs * 0.32;
          clearedTarget = passedBy > safeReturnGap;
          // Sharp bend coming up while still beside the slower car (two-way road) → give up
          // the pass and fall back behind it instead of overtaking in the curve.
          if (v.isTwoWayOvertake && !clearedTarget && this.route.getMaxCurvatureAhead(v.s, 70) > 0.2) {
            if (passedBy > (v.length + targetObj.length) * 0.5 + 3) {
              v.aiState = 'returning'; v.laneIndex = 0; v.returnTimer = 1.1; v.overtakeTarget = null;
            } else {
              v.aiState = 'aborting'; v.abortT = 0;
            }
            v.targetLane = 0; v.signal = 'right'; v.isTwoWayOvertake = false;
            this.stats.aborted = (this.stats.aborted || 0) + 1;
          }
        }

        // Return to right/home lane after safely passing (or timeout on multi-lane)
        const homeLane = smp.point.oneway ? 0 : 0;
        if ((clearedTarget || (v.isTwoWayOvertake && v.passTimer > 6.5)) && v.laneIndex > homeLane) {
          const returnLane = v.laneIndex - 1;
          if (this._isTargetLaneClear(v, returnLane, smp.point, playerState, false)) {
            v.aiState = 'returning';
            v.targetLane = returnLane;
            v.laneIndex = returnLane;
            v.signal = 'right';
            v.returnTimer = 1.15;
            v.isTwoWayOvertake = false;
            if (clearedTarget) {
              v.overtakesDone++;
              this.stats.overtakes++;
              if (v.passWasTwoWay) this.stats.twoWayDone = (this.stats.twoWayDone || 0) + 1;
              if (tgt && tgt.isPlayer) this.stats.playerOvertaken++;
              else this.stats.aiOvertakes++;
            }
            v.overtakeTarget = null;
          }
        }
      } else if (v.aiState === 'aborting') {
        // Fall back behind the car we tried to pass, then return to our lane
        v.abortT += safeDt;
        v.signal = 'right';
        const tg = v.overtakeTarget;
        const tgObj = tg ? (tg.isPlayer ? playerProxy : tg.mesh?.visible ? tg : null) : null;
        const behind = tgObj ? tgObj.s - v.s - (v.length + tgObj.length) * 0.5 : 99;
        if (tgObj) desiredSpeed = Math.min(desiredSpeed, tgObj.speedMs * 0.6);
        if (behind > 4 || v.abortT > 8) {
          v.aiState = 'returning';
          v.laneIndex = 0;
          v.returnTimer = 1.2;
          v.overtakeTarget = null;
          v.overtakeCooldown = 5;
        }
      } else if (v.aiState === 'returning') {
        v.returnTimer -= safeDt;
        v.signal = 'right';
        const targetOff = this._computeLaneOffset(smp.point, v.dir, v.laneIndex);
        if (targetOff !== null && (Math.abs(v.latOffset - targetOff) < 0.25 || v.returnTimer <= 0)) {
          v.aiState = 'cruise';
          v.signal = null;
          v.overtakeCooldown = 3.8;
          v.isTwoWayOvertake = false;
        }
      }

      // Smooth longitudinal acceleration / braking
      // IDM: smooth following of the leader (AI / player / red light) – no instantaneous stops
      // While passing, the overtaken vehicle (now beside us) is not a leader.
      if (v.mergeYieldT > 0) desiredSpeed *= 0.75;
      const idmGap = leaderGap;
      const accCap = v.accelMax * (v.aiState === 'passing' ? 1.35 : 1);
      let acc = this._idm(v, desiredSpeed, idmGap, leaderDv);
      acc = Math.max(-7.5, Math.min(accCap, acc));
      v.accel = acc;
      v.speedMs = Math.max(0, v.speedMs + acc * safeDt);
      if (acc < -1.0) braking = true;
      if (!stoppingForSignal && idmGap < this.stats.minGap && v.speedMs > 3) this.stats.minGap = idmGap;
      if (acc < -6) this.stats.hardBrakeFrames++;

      v.s += v.dir * v.speedMs * safeDt;
      // Route ends → respawn far from the player in free space (not right behind the player)
      if (v.s >= this.route.totalS - 15 || v.s <= 15) {
        v.s = Math.max(30, Math.min(this.route.totalS - 30, playerS + (v.dir > 0 ? -220 : 520)));
        v.s = this._freeSpawnS(v, v.s, v.latOffset);
        v.aiState = 'cruise';
        v.overtakeTarget = null;
      }

      v.tailMat.emissiveIntensity = braking || v.speedMs < 0.5 ? 4.8 : 1.4;
      if (v.leftSigMat && v.rightSigMat) {
        const lOn = v.signal === 'left' && blinkOn;
        const rOn = v.signal === 'right' && blinkOn;
        v.leftSigMat.color.setHex(lOn ? 0xff9900 : 0x3b2200);
        v.rightSigMat.color.setHex(rOn ? 0xff9900 : 0x3b2200);
      }

      const nextSmp = this.route.sampleAtS(v.s);
      this._placeMesh(v, nextSmp);

      if (Math.abs(v.s - playerS) < 14 && Math.abs(v.latOffset - playerState.latOffset) < 12) {
        const rel = Math.abs(v.speedMs * v.dir - playerState.speedMs);
        if (rel > closestWhooshSpeed) closestWhooshSpeed = rel;
      }
    }

    return { passingRelSpeed: closestWhooshSpeed };
  }

  /**
   * Real-contact test: oriented bounding boxes (real length/width of both vehicles, their
   * positions and headings) via the separating-axis theorem. Mere proximity → null.
   * Returns { nx, nz, overlap, otherVx, otherVz, closing, vehicle } — n points from AI to player.
   */
  checkPlayerCollision(px, pz, py, heading = 0, speedMs = 0, playerLen = 4.95, playerW = 1.91) {
    const pfx = Math.sin(heading), pfz = Math.cos(heading);
    const pHL = playerLen * 0.5, pHW = playerW * 0.5;
    let best = null;
    for (let i = 0; i < this.activeCount; i++) {
      const v = this.vehicles[i];
      if (!v.mesh.visible) continue;
      const vx = v.mesh.position.x, vz = v.mesh.position.z;
      const dx = px - vx, dz = pz - vz;
      if (Math.abs(py - v.mesh.position.y) > 2.5) continue;
      const reach = pHL + v.length * 0.5 + 0.5;
      if (dx * dx + dz * dz > reach * reach) continue; // broad phase

      const yaw = v.mesh.rotation.y;
      const ofx = Math.sin(yaw), ofz = Math.cos(yaw);
      const oHL = v.length * 0.5, oHW = v.width * 0.5;
      const axes = [[pfx, pfz], [pfz, -pfx], [ofx, ofz], [ofz, -ofx]];
      let minOv = Infinity, nx = 0, nz = 0, separated = false;
      for (const [ax, az] of axes) {
        const rP = pHL * Math.abs(pfx * ax + pfz * az) + pHW * Math.abs(pfz * ax - pfx * az);
        const rO = oHL * Math.abs(ofx * ax + ofz * az) + oHW * Math.abs(ofz * ax - ofx * az);
        const dist = dx * ax + dz * az;
        const ov = rP + rO - Math.abs(dist);
        if (ov <= 0) { separated = true; break; }
        if (ov < minOv) {
          minOv = ov;
          const sgn = dist >= 0 ? 1 : -1;
          nx = ax * sgn;
          nz = az * sgn;
        }
      }
      if (separated) continue;
      const otherVx = ofx * v.speedMs;
      const otherVz = ofz * v.speedMs;
      // closing speed along the contact normal (positive = moving into each other)
      const closing = -((pfx * speedMs - otherVx) * nx + (pfz * speedMs - otherVz) * nz);
      if (!best || minOv > best.overlap) best = { nx, nz, overlap: minOv, otherVx, otherVz, closing, vehicle: v };
    }
    if (best) {
      this.stats.contacts = (this.stats.contacts || 0) + 1;
      // the AI driver reacts to a real contact: brakes softly
      best.vehicle.speedMs *= 0.97;
    }
    return best;
  }
}
