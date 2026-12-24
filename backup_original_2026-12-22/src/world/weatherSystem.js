import * as THREE from 'three';

export const WEATHER_PRESETS = {
  day: {
    id: 'day',
    label: 'Gündüz',
    skyTop: 0x1e56b3,
    skyHorizon: 0xcbe4fa,
    groundColor: 0x3b4837,
    fogColor: 0xc5dff5,
    fogDensity: 0.00058,
    sunColor: 0xfff5e0,
    sunGlowColor: 0xffe8ba,
    sunIntensity: 2.55,
    sunOffset: [95, 118, 65],
    hemiSky: 0xdbeafe,
    hemiGround: 0x3e4b39,
    hemiIntensity: 0.92,
    exposure: 1.06,
    cloudColor: 0xffffff,
    cloudShadow: 0x9eb8d6,
    cloudCoverage: 0.44,
    nightAmount: 0.0,
    wetness: 0.0,
    isNight: false,
    isRain: false,
  },
  sunset: {
    id: 'sunset',
    label: 'Gün Batımı',
    skyTop: 0x26286e,
    skyHorizon: 0xf9843c,
    groundColor: 0x2a2130,
    fogColor: 0xec9c6d,
    fogDensity: 0.00078,
    sunColor: 0xff8a3d,
    sunGlowColor: 0xff6b2b,
    sunIntensity: 2.25,
    sunOffset: [-150, 32, 90],
    hemiSky: 0xfed7aa,
    hemiGround: 0x322434,
    hemiIntensity: 0.72,
    exposure: 1.05,
    cloudColor: 0xffc699,
    cloudShadow: 0x6b4b6e,
    cloudCoverage: 0.50,
    nightAmount: 0.12,
    wetness: 0.0,
    isNight: false,
    isRain: false,
  },
  night: {
    id: 'night',
    label: 'Gece',
    skyTop: 0x020614,
    skyHorizon: 0x0e192f,
    groundColor: 0x080c14,
    fogColor: 0x08101e,
    fogDensity: 0.00105,
    sunColor: 0x9ec5fe,
    sunGlowColor: 0x60a5fa,
    sunIntensity: 0.42,
    sunOffset: [-75, 115, -45],
    hemiSky: 0x1e2d4a,
    hemiGround: 0x070a12,
    hemiIntensity: 0.34,
    exposure: 1.04,
    cloudColor: 0x293b5c,
    cloudShadow: 0x0b1220,
    cloudCoverage: 0.35,
    nightAmount: 1.0,
    wetness: 0.0,
    isNight: true,
    isRain: false,
  },
  rain: {
    id: 'rain',
    label: 'Yağmurlu',
    skyTop: 0x2e3b4b,
    skyHorizon: 0x8998a8,
    groundColor: 0x222c24,
    fogColor: 0x7b8b9c,
    fogDensity: 0.00138,
    sunColor: 0xcbd5e1,
    sunGlowColor: 0x94a3b8,
    sunIntensity: 1.05,
    sunOffset: [45, 110, 45],
    hemiSky: 0x94a3b8,
    hemiGround: 0x263229,
    hemiIntensity: 0.78,
    exposure: 0.98,
    cloudColor: 0x8a99aa,
    cloudShadow: 0x3b4754,
    cloudCoverage: 0.82,
    nightAmount: 0.08,
    wetness: 1.0,
    isNight: false,
    isRain: true,
  },
};

export function createAtmosphericSkyMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(WEATHER_PRESETS.day.skyTop) },
      horizonColor: { value: new THREE.Color(WEATHER_PRESETS.day.skyHorizon) },
      groundColor: { value: new THREE.Color(WEATHER_PRESETS.day.groundColor) },
      sunDir: { value: new THREE.Vector3(95, 118, 65).normalize() },
      sunColor: { value: new THREE.Color(WEATHER_PRESETS.day.sunGlowColor) },
      cloudColor: { value: new THREE.Color(WEATHER_PRESETS.day.cloudColor) },
      cloudShadow: { value: new THREE.Color(WEATHER_PRESETS.day.cloudShadow) },
      cloudCoverage: { value: WEATHER_PRESETS.day.cloudCoverage },
      nightAmount: { value: 0.0 },
      uTime: { value: 0.0 },
    },
    vertexShader: `
      varying vec3 vLocalDir;
      void main() {
        vLocalDir = normalize(position);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 horizonColor;
      uniform vec3 groundColor;
      uniform vec3 sunDir;
      uniform vec3 sunColor;
      uniform vec3 cloudColor;
      uniform vec3 cloudShadow;
      uniform float cloudCoverage;
      uniform float nightAmount;
      uniform float uTime;
      varying vec3 vLocalDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 5; i++) {
          v += a * noise2(p);
          p = rot * p * 2.04 + vec2(1.7, 9.2);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vLocalDir);
        float h = dir.y;

        // Rayleigh gradient above horizon, subtle earth bounce below
        float upMix = pow(max(h, 0.0), 0.52);
        vec3 sky = mix(horizonColor, topColor, upMix);
        if (h < 0.0) {
          sky = mix(horizonColor, groundColor, clamp(-h * 4.5, 0.0, 1.0));
        }

        // Mie scattering glow + solar/lunar disc
        float sunCos = max(dot(dir, normalize(sunDir)), 0.0);
        float mieHalo = pow(sunCos, 7.0) * (0.42 - nightAmount * 0.25);
        float sunCore = smoothstep(0.9991, 0.99975, sunCos);
        float corona = pow(sunCos, 95.0) * (1.15 - nightAmount * 0.65);
        sky += sunColor * (mieHalo + corona);
        sky = mix(sky, sunColor * 2.4 + vec3(0.6), sunCore * (1.0 - cloudCoverage * 0.55));

        // Night stars above horizon
        if (nightAmount > 0.2 && h > 0.04) {
          vec2 starUv = dir.xz / (h + 0.35) * 85.0;
          float sVal = hash21(floor(starUv));
          if (sVal > 0.9965) {
            float tw = 0.6 + 0.4 * sin(uTime * 2.2 + sVal * 90.0);
            float starFade = smoothstep(0.04, 0.35, h) * nightAmount;
            sky += vec3(0.82, 0.88, 1.0) * tw * starFade * 1.3;
          }
        }

        // Volumetric-feel procedural FBM clouds projected onto sky plane
        if (h > 0.012) {
          vec2 cloudUv = dir.xz / (h + 0.16) * 1.45;
          cloudUv += vec2(uTime * 0.011, uTime * 0.005);
          float cNoise = fbm(cloudUv);
          float detail = fbm(cloudUv * 2.4 - vec2(uTime * 0.006, 0.0));
          float density = cNoise * 0.72 + detail * 0.28;

          float thresh = mix(0.66, 0.30, cloudCoverage);
          float cloudMask = smoothstep(thresh, thresh + 0.24, density);
          // Fade clouds smoothly near horizon into atmospheric haze
          float horizonFade = smoothstep(0.012, 0.22, h);
          cloudMask *= horizonFade;

          float sunLightFactor = smoothstep(0.25, 0.78, detail) * 0.65 + pow(sunCos, 4.0) * 0.35;
          vec3 litCloud = mix(cloudShadow, cloudColor, clamp(sunLightFactor, 0.0, 1.0));
          litCloud += sunColor * pow(sunCos, 8.0) * 0.28;
          sky = mix(sky, litCloud, cloudMask * 0.88);
        }

        gl_FragColor = vec4(sky, 1.0);
      }
    `,
  });
}

export class WeatherSystem {
  constructor(scene, renderer, skyMat, sunLight, hemiLight, world) {
    this.scene = scene;
    this.renderer = renderer;
    this.skyMat = skyMat;
    this.sunLight = sunLight;
    this.hemiLight = hemiLight;
    this.world = world;
    this.current = WEATHER_PRESETS.day;

    // Offscreen sky scene for authentic PMREM sky/cloud/ground car reflections
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.pmrem.compileEquirectangularShader();
    this.envScene = new THREE.Scene();
    this.envDome = new THREE.Mesh(new THREE.SphereGeometry(50, 24, 16), skyMat);
    this.envScene.add(this.envDome);
    this.currentEnvTarget = null;

    // 3D Falling Rain Streaks
    this.rainCount = 1600;
    const rainPos = new Float32Array(this.rainCount * 6);
    for (let i = 0; i < this.rainCount; i++) {
      const rx = (Math.random() - 0.5) * 70;
      const ry = Math.random() * 28;
      const rz = (Math.random() - 0.5) * 70;
      rainPos[i * 6] = rx;
      rainPos[i * 6 + 1] = ry;
      rainPos[i * 6 + 2] = rz;
      rainPos[i * 6 + 3] = rx - 0.14;
      rainPos[i * 6 + 4] = ry - 0.95;
      rainPos[i * 6 + 5] = rz - 0.18;
    }
    const rainGeom = new THREE.BufferGeometry();
    rainGeom.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
    this.rainMat = new THREE.LineBasicMaterial({
      color: 0xdbeafe,
      transparent: true,
      opacity: 0.42,
    });
    this.rainLines = new THREE.LineSegments(rainGeom, this.rainMat);
    this.rainLines.frustumCulled = false;
    this.rainLines.visible = false;
    this.scene.add(this.rainLines);

    // 4-Wheel Tire Water Spray Particles
    this.sprayCount = 180;
    const sprayPos = new Float32Array(this.sprayCount * 3);
    const sprayGeom = new THREE.BufferGeometry();
    sprayGeom.setAttribute('position', new THREE.BufferAttribute(sprayPos, 3));
    this.sprayMat = new THREE.PointsMaterial({
      color: 0xdbeafe,
      size: 0.52,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
    });
    this.sprayPoints = new THREE.Points(sprayGeom, this.sprayMat);
    this.sprayPoints.frustumCulled = false;
    this.sprayPoints.visible = false;
    this.scene.add(this.sprayPoints);

    this.sprayParticles = Array.from({ length: this.sprayCount }, () => ({
      x: 0,
      y: -10,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      life: 0,
    }));
    this.sprayCursor = 0;

    this._rebuildEnvironmentMap();
  }

  _rebuildEnvironmentMap() {
    const nextTarget = this.pmrem.fromScene(this.envScene, 0.025);
    if (this.currentEnvTarget) {
      this.currentEnvTarget.dispose();
    }
    this.currentEnvTarget = nextTarget;
    this.scene.environment = nextTarget.texture;
  }

  setPreset(presetId) {
    const p = WEATHER_PRESETS[presetId] || WEATHER_PRESETS.day;
    this.current = p;

    const u = this.skyMat.uniforms;
    u.topColor.value.setHex(p.skyTop);
    u.horizonColor.value.setHex(p.skyHorizon);
    u.groundColor.value.setHex(p.groundColor);
    u.sunDir.value.set(p.sunOffset[0], p.sunOffset[1], p.sunOffset[2]).normalize();
    u.sunColor.value.setHex(p.sunGlowColor);
    u.cloudColor.value.setHex(p.cloudColor);
    u.cloudShadow.value.setHex(p.cloudShadow);
    u.cloudCoverage.value = p.cloudCoverage;
    u.nightAmount.value = p.nightAmount;

    this.scene.background.setHex(p.fogColor);
    this.scene.fog.color.setHex(p.fogColor);
    this.scene.fog.density = p.fogDensity;

    this.sunLight.color.setHex(p.sunColor);
    this.sunLight.intensity = p.sunIntensity;
    this.hemiLight.color.setHex(p.hemiSky);
    this.hemiLight.groundColor.setHex(p.hemiGround);
    this.hemiLight.intensity = p.hemiIntensity;
    this.renderer.toneMappingExposure = p.exposure;

    this.world.setEnvironmentState({ wetness: p.wetness, isNight: p.isNight });
    this.rainLines.visible = p.isRain;
    this.sprayPoints.visible = p.isRain;

    this._rebuildEnvironmentMap();
    return p;
  }

  update(dt, simTime, carPos, carHeading, speedMs, qualityLevel = 'high') {
    const p = this.current;
    this.skyMat.uniforms.uTime.value = simTime;

    // Texel-snap shadow camera target slightly so shadows don't shimmer as the car moves
    const snap = 0.5;
    const sx = Math.round(carPos.x / snap) * snap;
    const sy = Math.round(carPos.y / snap) * snap;
    const sz = Math.round(carPos.z / snap) * snap;

    this.sunLight.position.set(
      sx + p.sunOffset[0],
      sy + p.sunOffset[1],
      sz + p.sunOffset[2]
    );
    this.sunLight.target.position.set(sx, sy, sz);
    this.sunLight.target.updateMatrixWorld();

    if (!p.isRain) return;

    // Move rain volume around car & animate streaks
    const posAttr = this.rainLines.geometry.attributes.position;
    const arr = posAttr.array;
    const activeRain = qualityLevel === 'low' ? 450 : qualityLevel === 'medium' ? 950 : this.rainCount;
    this.rainLines.geometry.setDrawRange(0, activeRain * 2);

    const fall = 28 * dt;
    for (let i = 0; i < activeRain; i++) {
      const idx = i * 6;
      arr[idx + 1] -= fall;
      arr[idx + 4] -= fall;
      if (arr[idx + 1] < -1) {
        const rx = (Math.random() - 0.5) * 68;
        const ry = 22 + Math.random() * 8;
        const rz = (Math.random() - 0.5) * 68;
        arr[idx] = rx;
        arr[idx + 1] = ry;
        arr[idx + 2] = rz;
        arr[idx + 3] = rx - 0.14;
        arr[idx + 4] = ry - 0.95;
        arr[idx + 5] = rz - 0.18;
      }
    }
    posAttr.needsUpdate = true;
    this.rainLines.position.set(carPos.x, carPos.y, carPos.z);

    // Tire spray plumes behind 4 wheels proportional to car speed
    const absSpeed = Math.abs(speedMs);
    const spArr = this.sprayPoints.geometry.attributes.position.array;
    if (absSpeed > 3.5) {
      const fx = Math.sin(carHeading);
      const fz = Math.cos(carHeading);
      const lx = fz;
      const lz = -fx;

      const wheelOffsets = [
        [0.87, 1.54],
        [-0.87, 1.54],
        [0.87, -1.56],
        [-0.87, -1.56],
      ];

      const spawnPerFrame = Math.min(8, Math.floor(absSpeed * 0.25));
      for (let s = 0; s < spawnPerFrame; s++) {
        const w = wheelOffsets[s % 4];
        const pt = this.sprayParticles[this.sprayCursor];
        this.sprayCursor = (this.sprayCursor + 1) % this.sprayCount;
        pt.x = carPos.x + lx * w[0] + fx * (w[1] - 0.35) + (Math.random() - 0.5) * 0.22;
        pt.y = carPos.y + 0.18 + Math.random() * 0.22;
        pt.z = carPos.z + lz * w[0] + fz * (w[1] - 0.35) + (Math.random() - 0.5) * 0.22;
        pt.vx = -fx * (absSpeed * 0.35) + (Math.random() - 0.5) * 1.1;
        pt.vy = 0.8 + Math.random() * Math.min(2.2, absSpeed * 0.08);
        pt.vz = -fz * (absSpeed * 0.35) + (Math.random() - 0.5) * 1.1;
        pt.life = 0.45 + Math.random() * 0.35;
      }
    }

    for (let i = 0; i < this.sprayCount; i++) {
      const pt = this.sprayParticles[i];
      if (pt.life > 0) {
        pt.life -= dt;
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.z += pt.vz * dt;
        pt.vy -= 3.5 * dt;
        spArr[i * 3] = pt.x;
        spArr[i * 3 + 1] = pt.y;
        spArr[i * 3 + 2] = pt.z;
      } else {
        spArr[i * 3 + 1] = -500;
      }
    }
    this.sprayPoints.geometry.attributes.position.needsUpdate = true;
    this.sprayMat.opacity = Math.min(0.45, 0.12 + absSpeed * 0.012);
  }
}
