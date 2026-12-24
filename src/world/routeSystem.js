import * as THREE from 'three';

/**
 * Manages the verified OSRM/OSM route centerline, elevation profile,
 * lateral road projection, and synchronized Istanbul traffic signal states.
 */
/**
 * Expands compact dictionary-encoded route.json (v: 1) back into standard point objects,
 * or returns legacy full-object route data unchanged.
 */
export function expandRouteData(routeData) {
  if (routeData && routeData.v === 1 && Array.isArray(routeData.pts) && routeData.dict) {
    const { n, r, h } = routeData.dict;
    return {
      meta: routeData.meta,
      checkpoints: routeData.checkpoints,
      signals: routeData.signals,
      crossings: routeData.crossings,
      waters: routeData.waters || [],
      points: routeData.pts.map((a) => ({
        s: a[0],
        x: a[1],
        y: a[2],
        z: a[3],
        name: n[a[4]],
        region: r[a[5]],
        hw: h[a[6]],
        oneway: Boolean(a[7] & 1),
        lanes: a[8],
        width: a[9],
        maxspeed: a[10],
        bridge: Boolean(a[7] & 2),
        tunnel: Boolean(a[7] & 4),
        lit: Boolean(a[7] & 8),
        forest: Boolean(a[7] & 16),
      })),
    };
  }
  return routeData;
}

export class RouteSystem {
  constructor(rawRouteData) {
    const routeData = expandRouteData(rawRouteData);
    this.meta = routeData.meta;
    this.checkpoints = routeData.checkpoints;
    this.points = routeData.points;
    this.signals = routeData.signals;
    this.crossings = routeData.crossings;
    this.waters = routeData.waters || [];
    this.stepM = this.meta.stepMeters || 20;
    this.totalS = this.points[this.points.length - 1].s;

    // Precompute tangents & slopes
    for (let i = 0; i < this.points.length; i++) {
      const pPrev = this.points[Math.max(0, i - 1)];
      const pNext = this.points[Math.min(this.points.length - 1, i + 1)];
      const dx = pNext.x - pPrev.x;
      const dz = pNext.z - pPrev.z;
      const dy = pNext.y - pPrev.y;
      const horiz = Math.hypot(dx, dz) || 1;
      const heading = Math.atan2(dx, dz);
      this.points[i].heading = heading;
      this.points[i].tx = dx / horiz;
      this.points[i].tz = dz / horiz;
      // Left normal (+X when heading=0/+Z)
      this.points[i].lx = this.points[i].tz;
      this.points[i].lz = -this.points[i].tx;
      this.points[i].slopeRad = Math.atan2(dy, horiz);
    }
  }

  sampleAtS(s) {
    const clampedS = Math.max(0, Math.min(this.totalS, s));
    const exactIdx = clampedS / this.stepM;
    const i0 = Math.min(this.points.length - 2, Math.max(0, Math.floor(exactIdx)));
    const i1 = i0 + 1;
    const iPrev = Math.max(0, i0 - 1);
    const iNext = Math.min(this.points.length - 1, i1 + 1);
    const pPrev = this.points[iPrev];
    const p0 = this.points[i0];
    const p1 = this.points[i1];
    const pNext = this.points[iNext];
    const segLen = Math.max(1e-4, p1.s - p0.s);
    const t = Math.max(0, Math.min(1, (clampedS - p0.s) / segLen));

    // Interpolate heading across -PI/PI wrap
    let dh = p1.heading - p0.heading;
    while (dh > Math.PI) dh -= Math.PI * 2;
    while (dh < -Math.PI) dh += Math.PI * 2;

    const heading = p0.heading + dh * t;
    const tx = Math.sin(heading);
    const tz = Math.cos(heading);

    // Smooth Catmull-Rom vertical elevation & slope so 20m nodes never cause vertical kinks
    const t2 = t * t;
    const t3 = t2 * t;
    const y0 = p0.y;
    const y1 = p1.y;
    const m0 = i0 === 0 ? (y1 - y0) : 0.5 * (y1 - pPrev.y);
    const m1 = i1 === this.points.length - 1 ? (y1 - y0) : 0.5 * (pNext.y - y0);
    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = t3 - 2 * t2 + t;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = t3 - t2;
    const ySmooth = h00 * y0 + h10 * m0 + h01 * y1 + h11 * m1;

    // Derivative dy/ds for smooth suspension pitch & hill grade
    const dh00 = 6 * t2 - 6 * t;
    const dh10 = 3 * t2 - 4 * t + 1;
    const dh01 = -6 * t2 + 6 * t;
    const dh11 = 3 * t2 - 2 * t;
    const dydt = dh00 * y0 + dh10 * m0 + dh01 * y1 + dh11 * m1;
    const slopeRad = Math.atan2(dydt, segLen);

    return {
      s: clampedS,
      index: i0,
      x: p0.x + (p1.x - p0.x) * t,
      y: ySmooth,
      // The asphalt ribbon is built from straight 20 m segments → linear height is what is drawn
      yLin: y0 + (y1 - y0) * t,
      z: p0.z + (p1.z - p0.z) * t,
      heading,
      tx,
      tz,
      lx: tz,
      lz: -tx,
      slopeRad,
      point: t < 0.5 ? p0 : p1,
    };
  }

  /**
   * Returns true if the point is on a divided dual-carriageway (e.g. D020 trunk/motorway).
   */
  isDividedHighway(pt) {
    return !!(pt && pt.oneway && (pt.hw === 'motorway' || pt.hw === 'trunk'));
  }

  /**
   * Computes max absolute heading change ahead of s over lookaheadM meters.
   */
  getMaxCurvatureAhead(s, lookaheadM = 90) {
    const startIdx = Math.max(0, Math.floor(s / this.stepM));
    const endIdx = Math.min(this.points.length - 1, Math.ceil((s + lookaheadM) / this.stepM));
    let maxDelta = 0;
    for (let i = startIdx; i < endIdx; i++) {
      let dh = this.points[i + 1].heading - this.points[i].heading;
      while (dh > Math.PI) dh -= Math.PI * 2;
      while (dh < -Math.PI) dh += Math.PI * 2;
      const ad = Math.abs(dh);
      if (ad > maxDelta) maxDelta = ad;
    }
    return maxDelta;
  }

  /**
   * Finds nearest point on the route around hintIdx (or global fallback if far).
   */
  projectPosition(x, z, hintIdx = 0) {
    let bestIdx = hintIdx;
    let bestD2 = Infinity;
    // Narrow window first (stays on the current road section where the route passes near
    // itself / under bridges); widen only if the car is clearly elsewhere.
    for (const win of [10, 40]) {
      const start = Math.max(0, hintIdx - win);
      const end = Math.min(this.points.length - 1, hintIdx + win);
      for (let i = start; i <= end; i++) {
        const p = this.points[i];
        const d2 = (x - p.x) * (x - p.x) + (z - p.z) * (z - p.z);
        if (d2 < bestD2) {
          bestD2 = d2;
          bestIdx = i;
        }
      }
      if (bestD2 < 25 * 25) break;
    }

    // Global fallback if vehicle jumped or drifted > 180m
    if (bestD2 > 180 * 180) {
      for (let i = 0; i < this.points.length; i++) {
        const p = this.points[i];
        const d2 = (x - p.x) * (x - p.x) + (z - p.z) * (z - p.z);
        if (d2 < bestD2) {
          bestD2 = d2;
          bestIdx = i;
        }
      }
    }

    // Project onto segment around bestIdx
    const iA = Math.max(0, bestIdx - 1);
    const iB = Math.min(this.points.length - 1, bestIdx + 1);
    const pA = this.points[iA];
    const pB = this.points[iB];
    const vx = pB.x - pA.x;
    const vz = pB.z - pA.z;
    const len2 = vx * vx + vz * vz || 1;
    const segT = Math.max(0, Math.min(1, ((x - pA.x) * vx + (z - pA.z) * vz) / len2));
    const sEst = pA.s + (pB.s - pA.s) * segT;
    const sample = this.sampleAtS(sEst);

    const dx = x - sample.x;
    const dz = z - sample.z;
    // Signed lateral offset: + = left of road center, - = right of road center
    const latOffset = dx * sample.lx + dz * sample.lz;
    const halfW = sample.point.width * 0.5;
    const g = this.groundAt(sample, latOffset);

    return {
      ...sample,
      index: bestIdx,
      latOffset,
      offRoad: g.offRoad,
      roadY: g.roadY,
      // Height of whatever surface is drawn under the car (asphalt / sidewalk / terrain)
      y: g.y,
      halfW,
    };
  }

  /**
   * Ground height at lateral offset `lat` from a route sample — mirrors the geometry built in
   * ChunkWorld (road ribbon +0.02, sidewalks +0.16, opposite carriageway, terrain skirt).
   */
  groundAt(sample, lat) {
    const p = sample.point;
    const hw = p.width * 0.5;
    const roadY = sample.yLin + 0.02;
    const a = Math.abs(lat);
    const left = lat > 0;
    const divided = this.isDividedHighway(p);
    if (a <= hw + 0.15 || p.bridge || p.tunnel) return { y: roadY, roadY, offRoad: a > hw + 2.8 && !p.bridge && !p.tunnel };
    if (divided && left && lat <= hw + 2.2 + p.width + 0.15) return { y: roadY, roadY, offRoad: false };
    const urban = p.hw === 'primary' || p.hw === 'secondary' || p.hw === 'tertiary' || p.hw === 'residential';
    if (urban && a <= hw + 2.9) return { y: sample.yLin + 0.16, roadY, offRoad: false };
    // Terrain skirt: flat band at y-0.14 up to `inner`, then rising toward the 78 m ring
    const inner = divided && left ? hw + p.width + 10 : hw + 8;
    const flatY = sample.yLin - 0.14;
    let y = flatY;
    if (a > inner) {
      const s = sample.s;
      const wave = left
        ? Math.sin(s * 0.008) * (p.forest ? 7.5 : 2.2) + Math.cos(s * 0.021) * 2.5
        : Math.cos(s * 0.009 + 1.1) * (p.forest ? 6.5 : 2.0) + Math.sin(s * 0.019) * 2.2;
      const ringY = Math.max(0.1, sample.yLin + (left ? (p.forest ? 4.2 : 1.0) : (p.forest ? 3.8 : 0.9)) + wave * 0.35);
      const k = Math.min(1, (a - inner) / Math.max(1, 78 - inner));
      y = flatY + (ringY - flatY) * k;
    }
    return { y, roadY, offRoad: a > hw + 2.8 };
  }

  /**
   * Returns traffic signal state ('green' | 'amber' | 'red') at simulation time.
   */
  getSignalState(signal, simTime) {
    const cycle = 24.0;
    const t = (simTime + (signal.phaseOffset || 0)) % cycle;
    if (t < 13.0) return 'green';
    if (t < 16.0) return 'amber';
    return 'red';
  }

  getNextSignalAhead(s, maxDist = 140) {
    for (let i = 0; i < this.signals.length; i++) {
      const sig = this.signals[i];
      const d = sig.s - s;
      if (d > 2 && d <= maxDist) {
        return { signal: sig, distance: d };
      }
    }
    return null;
  }

  /**
   * Default driving lane offset (- = right side of centerline).
   */
  getDefaultLaneOffset(point, laneIndex = 0) {
    if (point.oneway) {
      // Spread across lanes on oneway carriageway
      const laneW = 3.5;
      const centerShift = ((point.lanes - 1) * 0.5 - laneIndex) * laneW;
      return -centerShift;
    }
    // Two-way road: right half is negative latOffset
    return -(point.width * 0.25);
  }
}
