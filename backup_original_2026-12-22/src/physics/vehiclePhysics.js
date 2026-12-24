/**
 * Realistic EV Vehicle Dynamics, Dynamic 2-DOF Bicycle Cornering, Weight Transfer,
 * Tire Friction, ESP Stability & Fixed-Timestep Suspension Model
 * for Mercedes-Benz EQE 350 (2355 kg, 90.6 kWh, 215 kW RWD, Cd 0.22, Wheelbase 3.12m).
 */
const FIXED_DT = 1 / 120;

export class EQE350Physics {
  constructor() {
    this.massKg = 2355;
    this.yawInertia = 3950;
    this.cgHeight = 0.52;
    this.wheelbase = 3.12;
    this.lf = 1.54;
    this.lr = 1.58;
    this.cd = 0.22;
    this.frontalArea = 2.51;
    this.batteryKwhMax = 90.6;
    this.batteryPct = 96.0;
    this.baseWhPerKm = 162;
    this.steeringRatio = 14.5;

    this.resetState();
  }

  resetState() {
    this.pos = { x: 0, y: 0, z: 0 };
    this.heading = 0;
    this.speedMs = 0;
    this.lateralVel = 0;
    this.yawRate = 0;
    this.steerCommand = 0;
    this.steerAngle = 0;
    this.steeringWheelAngle = 0;
    this.gear = 'D';
    this.handbrake = false;
    this.reverseHoldTimer = 0;
    this._accumulator = 0;

    // Spring-damper suspension states
    this.pitch = 0;
    this.pitchVel = 0;
    this.roll = 0;
    this.rollVel = 0;
    this.bounce = 0;
    this.bounceVel = 0;
    this.prevSpeedMs = 0;

    // Telemetry
    this.distanceMeters = 0;
    this.tripSeconds = 0;
    this.instantKwhPer100 = 0;
    this.smoothedKwhPer100 = 0;
    this.powerPct = 0;
    this.offRoadPenalty = false;
    this.slipRatio = 0;
    this.roadBumpIntensity = 0;
    this.lastBrakeOn = false;
  }

  setPose(x, y, z, headingRad) {
    this.pos.x = x;
    this.pos.y = y;
    this.pos.z = z;
    this.heading = headingRad;
    this.speedMs = 0;
    this.lateralVel = 0;
    this.yawRate = 0;
    this.steerCommand = 0;
    this.steerAngle = 0;
    this.steeringWheelAngle = 0;
    this.pitch = 0;
    this.pitchVel = 0;
    this.roll = 0;
    this.rollVel = 0;
    this.bounce = 0;
    this.bounceVel = 0;
    this.prevSpeedMs = 0;
    this._accumulator = 0;
    this.lastBrakeOn = false;
  }

  settleY(surfaceSample) {
    const y = surfaceSample?.y;
    if (Number.isFinite(y)) this.pos.y = y;
  }

  update(dt, inputs, surfaceSample, env = { wetness: 0 }) {
    const safeDt = Math.min(Math.max(dt, 0), 0.05);
    if (safeDt <= 0) {
      return {
        speedKmh: Math.abs(this.speedMs) * 3.6,
        brakeOn: this.lastBrakeOn,
        reverseOn: this.gear === 'R',
        isBraking: this.lastBrakeOn,
      };
    }

    // Frame-rate independent fixed-timestep sub-stepping (120 Hz)
    this._accumulator += safeDt;
    const maxSteps = 8;
    let steps = 0;
    let lastStepResult = null;
    while (this._accumulator >= FIXED_DT && steps < maxSteps) {
      lastStepResult = this._stepFixed(FIXED_DT, inputs, surfaceSample, env);
      this._accumulator -= FIXED_DT;
      steps++;
    }
    // If frame delta was smaller than FIXED_DT (e.g. >120Hz monitor), advance fractional step safely
    if (steps === 0) {
      lastStepResult = this._stepFixed(this._accumulator, inputs, surfaceSample, env);
      this._accumulator = 0;
    }

    return lastStepResult;
  }

  _stepFixed(dt, inputs, surfaceSample, env) {
    this.tripSeconds += dt;

    const throttle = inputs.forward ? 1 : 0;
    const brakeInput = inputs.backward ? 1 : 0;
    const steerInput = (inputs.left ? 1 : 0) - (inputs.right ? 1 : 0);
    this.handbrake = !!inputs.handbrake;

    if (inputs.gearSelect) {
      this.gear = inputs.gearSelect;
    }

    if (this.gear === 'P' && throttle > 0 && !this.handbrake) {
      this.gear = 'D';
    }

    if (Math.abs(this.speedMs) < 0.35) {
      if (brakeInput > 0 && throttle === 0 && !this.handbrake) {
        this.reverseHoldTimer += dt;
        if (this.reverseHoldTimer > 0.35) {
          this.gear = 'R';
        }
      } else {
        this.reverseHoldTimer = 0;
        if (throttle > 0 && this.gear === 'R') {
          this.gear = 'D';
        }
      }
    } else {
      this.reverseHoldTimer = 0;
    }

    // Tire-road friction coefficient (dry asphalt vs wet rain vs off-road shoulder)
    const wetness = env?.wetness || 0;
    let mu = surfaceSample?.offRoad ? 0.52 : 0.98 - wetness * 0.32;
    const absSpeed = Math.abs(this.speedMs);
    if (wetness > 0.3 && absSpeed > 22) {
      mu = Math.max(0.44, mu - (absSpeed - 22) * 0.0038);
    }

    const maxTireForce = this.massKg * 9.81 * mu;
    const speedKmh = absSpeed * 3.6;

    // Progressive speed-sensitive steering rack + natural self-centering
    // Smooth input ramp (slower at high speed to avoid twitchy lane snaps)
    const inputRate = 3.4 - Math.min(1.4, speedKmh * 0.0095);
    // Self-aligning return-to-center torque grows smoothly with speed
    const returnRate = 2.9 + Math.min(3.4, speedKmh * 0.024);

    if (steerInput !== 0) {
      const alpha = 1 - Math.exp(-inputRate * dt);
      this.steerCommand += (steerInput - this.steerCommand) * alpha;
    } else {
      const alpha = 1 - Math.exp(-returnRate * dt);
      this.steerCommand += (0 - this.steerCommand) * alpha;
      if (Math.abs(this.steerCommand) < 0.0008) this.steerCommand = 0;
    }

    // Smooth hyperbolic/rational speed sensitivity curve:
    // 0 km/h -> 0.58 rad (33.2 deg) | 50 km/h -> 0.22 rad | 100 km/h -> 0.10 rad | 150 km/h -> 0.056 rad
    const maxSteer = clamp(0.58 / (1 + Math.pow(speedKmh / 38, 1.62)), 0.034, 0.58);
    const targetSteerAngle = this.steerCommand * maxSteer;
    const rackAlpha = 1 - Math.exp(-16.0 * dt);
    this.steerAngle += (targetSteerAngle - this.steerAngle) * rackAlpha;
    this.steeringWheelAngle = -this.steerAngle * this.steeringRatio;

    // Aerodynamic drag, rolling resistance, road grade gravity
    const slopeSin = Math.sin(surfaceSample?.slopeRad || 0);
    const gravityForce = this.massKg * 9.81 * slopeSin;
    const aeroDrag = 0.5 * 1.225 * this.cd * this.frontalArea * this.speedMs * absSpeed;
    const rollingCoeff = surfaceSample?.offRoad ? 0.048 : 0.011 + wetness * 0.003;
    const rollingRes =
      absSpeed > 0.05 ? Math.sign(this.speedMs) * this.massKg * 9.81 * rollingCoeff : 0;

    let driveForce = 0;
    let isBraking = false;
    let powerKw = 0;

    const maxSpeedMs = 210 / 3.6;
    const maxReverseMs = 32 / 3.6;

    if (this.handbrake) {
      isBraking = true;
      if (absSpeed > 0.1) {
        driveForce = -Math.sign(this.speedMs) * Math.min(maxTireForce * 0.92, this.massKg * 11.5);
      } else {
        this.speedMs = 0;
      }
    } else if (this.gear === 'P') {
      this.speedMs *= Math.exp(-12 * dt);
      if (absSpeed < 0.08) this.speedMs = 0;
    } else if (this.gear === 'D') {
      if (throttle > 0 && this.speedMs < maxSpeedMs) {
        const availablePower = 215000;
        const rawForce = Math.min(9400, availablePower / Math.max(8.2, absSpeed));
        driveForce = Math.min(rawForce, maxTireForce * 0.72);
        powerKw = (driveForce * Math.max(1.5, absSpeed)) / 1000 / 0.91;
      }
      if (brakeInput > 0) {
        isBraking = true;
        if (this.speedMs > 0.1) {
          const requestedBrake = this.massKg * 10.2;
          driveForce = -Math.min(requestedBrake, maxTireForce);
          powerKw = -Math.min(115, absSpeed * 4.4);
        } else {
          this.speedMs = 0;
        }
      } else if (throttle === 0 && this.speedMs > 0.4) {
        driveForce = -460;
        powerKw = -Math.min(38, this.speedMs * 1.15);
      }
    } else if (this.gear === 'R') {
      if (brakeInput > 0 && this.speedMs > -maxReverseMs) {
        driveForce = -Math.min(4300, maxTireForce * 0.65);
        powerKw = 18;
      } else if (throttle > 0) {
        isBraking = true;
        if (this.speedMs < -0.1) {
          driveForce = Math.min(this.massKg * 9.5, maxTireForce);
        } else {
          this.speedMs = 0;
        }
      }
    } else if (this.gear === 'N') {
      if (brakeInput > 0) {
        isBraking = true;
        if (absSpeed > 0.1) {
          driveForce = -Math.sign(this.speedMs) * Math.min(this.massKg * 8.8, maxTireForce);
        } else {
          this.speedMs = 0;
        }
      }
    }

    const netForce = driveForce - aeroDrag - rollingRes - gravityForce;
    const longAccel = netForce / this.massKg;
    this.speedMs += longAccel * dt;

    if ((this.handbrake || this.gear === 'P' || (isBraking && Math.abs(this.speedMs) < 0.25)) && throttle === 0) {
      if (this.gear !== 'R' || throttle > 0) {
        this.speedMs = 0;
      }
    }
    this.speedMs = clamp(this.speedMs, -maxReverseMs, maxSpeedMs);

    // 2-DOF Dynamic Bicycle Cornering + Low-Speed Kinematic Blend + ESP Stability
    const kinematicYawRate = (this.speedMs / this.wheelbase) * Math.tan(this.steerAngle);
    let effectiveYawRate = kinematicYawRate;

    if (absSpeed > 2.2) {
      const vx = Math.max(2.2, absSpeed);
      const dirSign = Math.sign(this.speedMs) || 1;
      const steerEff = dirSign * this.steerAngle;

      // Dynamic axle normal loads under longitudinal acceleration
      const staticF = (this.massKg * 9.81 * this.lr) / this.wheelbase;
      const staticR = (this.massKg * 9.81 * this.lf) / this.wheelbase;
      const loadTransfer = (this.massKg * longAccel * this.cgHeight) / this.wheelbase;
      const fzf = clamp(staticF - loadTransfer, 2000, this.massKg * 9.81 * 0.85);
      const fzr = clamp(staticR + loadTransfer, 2000, this.massKg * 9.81 * 0.85);

      // Slip angles (positive left-turn -> +yawRate, -lateralVel drift outward)
      const alphaF = steerEff - (this.lateralVel + this.lf * this.yawRate) / vx;
      const alphaR = -(this.lateralVel - this.lr * this.yawRate) / vx;

      // Cornering stiffness scaled by surface grip & smooth tanh Pacejka saturation
      const cf = 115000 * (mu / 0.96);
      const cr = 132000 * (mu / 0.96); // slightly understeer-biased stability
      const maxFyf = fzf * mu * 1.05;
      const maxFyr = fzr * mu * (this.handbrake ? 0.55 : 1.08);

      const fyf = maxFyf * Math.tanh((cf * alphaF) / Math.max(100, maxFyf));
      const fyr = maxFyr * Math.tanh((cr * alphaR) / Math.max(100, maxFyr));

      // ESP stability damping when body slip angle or yaw error grows on sudden swerves
      const bodySlip = Math.atan2(this.lateralVel, vx);
      const espYawError = this.yawRate - kinematicYawRate;
      const espMoment = -espYawError * 4200 - bodySlip * 5500;

      const latAccelDyn = (fyf + fyr) / this.massKg - vx * this.yawRate;
      const yawAccelDyn = (this.lf * fyf - this.lr * fyr + espMoment) / this.yawInertia;

      this.lateralVel += latAccelDyn * dt;
      this.yawRate += yawAccelDyn * dt;

      // Smoothly blend kinematic to dynamic above 2.5 -> 7.0 m/s
      const blend = clamp((absSpeed - 2.5) / 4.5, 0, 1);
      effectiveYawRate = kinematicYawRate * (1 - blend) + this.yawRate * blend;
      this.lateralVel *= blend;
      if (blend < 1) {
        this.yawRate = this.yawRate * blend + kinematicYawRate * (1 - blend);
      }

      const maxLatCap = 9.81 * mu;
      const idealLat = Math.abs(this.speedMs * kinematicYawRate);
      this.slipRatio = clamp(Math.max(Math.abs(bodySlip) * 3.5, idealLat > maxLatCap ? 1 - maxLatCap / idealLat : 0), 0, 1);
    } else {
      this.lateralVel *= Math.exp(-12 * dt);
      this.yawRate = kinematicYawRate;
      this.slipRatio = 0;
    }

    this.heading += effectiveYawRate * dt;

    // Move along forward (sin(h), cos(h)) + lateral slip along left (cos(h), -sin(h))
    const sinH = Math.sin(this.heading);
    const cosH = Math.cos(this.heading);
    const dx = (sinH * this.speedMs + cosH * this.lateralVel) * dt;
    const dz = (cosH * this.speedMs - sinH * this.lateralVel) * dt;
    this.pos.x += dx;
    this.pos.z += dz;

    const stepDist = Math.hypot(dx, dz);
    this.distanceMeters += stepDist;

    // Wheels sit exactly on the drawn surface (old 24/s lag let the car sink ~15 cm uphill).
    // main.js re-projects after the move and calls settleY() with the new position's height.
    this.settleY(surfaceSample);
    this.offRoadPenalty = !!surfaceSample?.offRoad;

    // Road micro-bumps / expansion joints driving spring-damper suspension
    // Low-frequency undulation only (high-frequency joints aliased into artificial shake at speed)
    const jointWave = Math.sin(this.distanceMeters * 0.11) * Math.cos(this.distanceMeters * 0.037);
    const bumpAmp = surfaceSample?.offRoad ? 0.022 : 0.0025;
    const roadBump = bumpAmp * jointWave * Math.min(1, absSpeed / 12);
    this.roadBumpIntensity = Math.abs(roadBump) * 18;

    // Weight transfer & spring-damper pitch/roll/bounce
    // Low-pass filtered longitudinal accel: raw per-frame difference is noisy with variable dt
    const rawAccel = clamp((this.speedMs - this.prevSpeedMs) / Math.max(dt, 1e-3), -12, 12);
    this.prevSpeedMs = this.speedMs;
    this.filteredAccel = (this.filteredAccel || 0) + (rawAccel - (this.filteredAccel || 0)) * (1 - Math.exp(-6 * dt));
    const measuredAccel = this.filteredAccel;
    const actualLatAccel = this.speedMs * effectiveYawRate;

    const targetPitch = clamp(-(measuredAccel * this.cgHeight) / (9.81 * this.wheelbase) * 0.16, -0.055, 0.055);
    const targetRoll = clamp((actualLatAccel * this.cgHeight) / (9.81 * 1.62) * 0.15, -0.068, 0.068);

    // 2nd-order spring-damper integration
    const kPitch = 65;
    const cPitch = 12.2;
    this.pitchVel += ((targetPitch - this.pitch) * kPitch - this.pitchVel * cPitch) * dt;
    this.pitch += this.pitchVel * dt;

    const kRoll = 72;
    const cRoll = 12.8;
    this.rollVel += ((targetRoll - this.roll) * kRoll - this.rollVel * cRoll) * dt;
    this.roll += this.rollVel * dt;

    const kBounce = 140;
    const cBounce = 19.0;
    this.bounceVel += ((roadBump - this.bounce) * kBounce - this.bounceVel * cBounce) * dt;
    this.bounce += this.bounceVel * dt;

    // Energy & Power%
    const idleAuxKw = 0.85;
    const netPowerKw = powerKw + idleAuxKw;
    const kwhUsed = (netPowerKw * dt) / 3600;
    this.batteryPct = clamp(this.batteryPct - (kwhUsed / this.batteryKwhMax) * 100, 1, 100);
    this.powerPct = clamp((powerKw / 215) * 100, -50, 100);

    if (absSpeed > 1.5) {
      this.instantKwhPer100 = clamp((netPowerKw / (absSpeed * 3.6)) * 100, -25, 65);
    } else {
      this.instantKwhPer100 = 0;
    }
    this.smoothedKwhPer100 += (this.instantKwhPer100 - this.smoothedKwhPer100) * (1 - Math.exp(-4 * dt));

    const brakeOn = isBraking || (absSpeed < 0.05 && this.gear === 'P');
    this.lastBrakeOn = brakeOn;

    return {
      speedKmh: absSpeed * 3.6,
      brakeOn,
      reverseOn: this.gear === 'R',
      isBraking,
    };
  }

  getRemainingRangeKm() {
    const remainingKwh = (this.batteryPct / 100) * this.batteryKwhMax;
    return Math.round((remainingKwh * 1000) / this.baseWhPerKm);
  }
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}
