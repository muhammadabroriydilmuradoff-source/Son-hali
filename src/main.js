import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { createEQE350 } from './car/eqe350.js';
import { EQE350Physics } from './physics/vehiclePhysics.js';
import { RouteSystem } from './world/routeSystem.js';
import { ChunkWorld } from './world/chunkWorld.js';
import { createAtmosphericSkyMaterial, WeatherSystem } from './world/weatherSystem.js';
import { TrafficManager } from './traffic/trafficManager.js';
import { CameraManager } from './camera/cameraManager.js';
import { HudController } from './ui/hudController.js';
import { MissionSystem } from './missions/missionSystem.js';

const WEATHER_ORDER = ['day', 'sunset', 'night', 'rain'];
const LIGHT_MODES = ['low', 'high', 'off'];

function setLoadProgress(pct, statusText) {
  const fill = document.getElementById('loading-bar-fill');
  const label = document.getElementById('loading-status');
  const pctEl = document.getElementById('loading-pct');
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  if (fill) fill.style.width = `${clamped}%`;
  if (label && statusText) label.textContent = statusText;
  if (pctEl) pctEl.textContent = `%${clamped}`;
}

function hideLoadingOverlay() {
  const overlay = document.getElementById('loading-overlay');
  if (!overlay) return;
  overlay.classList.add('loaded');
  setTimeout(() => overlay.remove(), 520);
}

function showLoadingError(message) {
  const label = document.getElementById('loading-status');
  const pctEl = document.getElementById('loading-pct');
  if (label) {
    label.textContent = message;
    label.classList.add('loading-error');
  }
  if (pctEl) pctEl.textContent = '!';
}

async function fetchRouteWithProgress(url, onProgress) {
  let lastErr;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const resp = await fetch(url);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const total = Number(resp.headers.get('content-length')) || 0;
      if (!resp.body || !total) {
        const data = await resp.json();
        onProgress?.(1);
        return data;
      }
      const reader = resp.body.getReader();
      const chunks = [];
      let received = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        received += value.byteLength;
        onProgress?.(Math.min(1, received / total));
      }
      const merged = new Uint8Array(received);
      let offset = 0;
      for (const c of chunks) {
        merged.set(c, offset);
        offset += c.byteLength;
      }
      const text = new TextDecoder('utf-8').decode(merged);
      return JSON.parse(text);
    } catch (err) {
      lastErr = err;
      if (attempt < 3) await new Promise((r) => setTimeout(r, 600 * attempt));
    }
  }
  throw lastErr;
}

async function init() {
  setLoadProgress(6, '3D grafik motoru başlatılıyor...');
  const canvas = document.getElementById('sim-canvas');
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  // Native resolution up to 2x (4K/retina capped for performance); never below 1
  const pixelRatio = Math.max(1, Math.min(window.devicePixelRatio || 1, 2));
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xc5dff5);
  scene.fog = new THREE.FogExp2(0xc5dff5, 0.00058);

  // Atmospheric Sky Dome with Sun Disc, Mie Scattering & Procedural Clouds
  const skyMat = createAtmosphericSkyMaterial();
  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(2800, 32, 20), skyMat);
  scene.add(skyDome);

  // Atmospheric Lights
  const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x3e4b39, 0.92);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfff5e0, 2.55);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 6;
  sunLight.shadow.camera.far = 260;
  sunLight.shadow.camera.left = -64;
  sunLight.shadow.camera.right = 64;
  sunLight.shadow.camera.top = 64;
  sunLight.shadow.camera.bottom = -64;
  sunLight.shadow.bias = -0.00025;
  sunLight.shadow.normalBias = 0.032;
  sunLight.shadow.radius = 2.2;
  scene.add(sunLight);
  scene.add(sunLight.target);

  // Camera
  const camera = new THREE.PerspectiveCamera(54, window.innerWidth / window.innerHeight, 0.2, 3500);
  const camMgr = new CameraManager(camera, canvas);

  // Post-Processing Pipeline (RenderPass -> Subtle HDR Bloom -> ACES OutputPass)
  // NOTE: renderer `antialias` does NOT apply to composer render targets — give the
  // composer a multisampled (MSAA x4) HDR target, otherwise every edge is aliased.
  const msaaTarget = new THREE.WebGLRenderTarget(
    Math.floor(window.innerWidth * pixelRatio),
    Math.floor(window.innerHeight * pixelRatio),
    { type: THREE.HalfFloatType, samples: Math.min(4, renderer.capabilities.maxSamples || 4) }
  );
  const composer = new EffectComposer(renderer, msaaTarget);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(window.innerWidth, window.innerHeight);

  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    0.26, // strength
    0.42, // radius
    0.92  // threshold: only true HDR headlights, taillights, lamps & sun glints bloom
  );
  composer.addPass(bloomPass);

  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  // Load verified OSRM/OSM route data (relative path works on root & subpath hosts)
  setLoadProgress(12, 'Üsküdar – Şile rota verisi indiriliyor...');
  const routeData = await fetchRouteWithProgress('./data/route.json', (ratio) => {
    setLoadProgress(12 + ratio * 38, 'Üsküdar – Şile rota verisi indiriliyor...');
  });
  document.getElementById('stat-distance').textContent = `${routeData.meta.totalDistanceKm.toFixed(1)} km`;

  setLoadProgress(58, 'Harita ve atmosfer hazırlanıyor...');
  const route = new RouteSystem(routeData);
  const world = new ChunkWorld(scene, route);
  const weather = new WeatherSystem(scene, renderer, skyMat, sunLight, hemiLight, world);
  const traffic = new TrafficManager(scene, route);

  // Apply initial daytime sky-based PMREM reflections
  weather.setPreset('day');

  // Player Mercedes-Benz EQE 350
  setLoadProgress(74, 'Mercedes-Benz EQE 350 oluşturuluyor...');
  const eqe = createEQE350();
  scene.add(eqe.root);

  camMgr.setCockpitMount(eqe.chassis);

  const physics = new EQE350Physics();

  // Mission system (must exist before the first chunk build so mission sites stay clear)
  setLoadProgress(86, 'Görevler ve trafik yükleniyor...');
  const missions = new MissionSystem({ scene, route, world, eqe, physics });

  // Lazy-load MBUX multimedia & phone bridge to shrink initial startup bundle
  let multimedia = null;
  let multimediaPromise = null;
  const ensureMultimedia = (openAfterLoad = false) => {
    if (multimedia) {
      if (openAfterLoad) multimedia.toggle();
      return Promise.resolve(multimedia);
    }
    if (!multimediaPromise) {
      multimediaPromise = import('./multimedia/multimediaSystem.js')
        .then(({ MultimediaSystem }) => {
          multimedia = new MultimediaSystem();
          if (window.__sim) window.__sim.multimedia = multimedia;
          if (openAfterLoad) multimedia.setOpen(true);
          return multimedia;
        })
        .catch((err) => {
          multimediaPromise = null;
          console.error('Multimedya modülü yüklenemedi:', err);
          return null;
        });
    } else if (openAfterLoad) {
      multimediaPromise.then((m) => m?.toggle());
    }
    return multimediaPromise;
  };
  document.getElementById('hud-mbux-btn')?.addEventListener('click', () => {
    if (!multimedia) ensureMultimedia(true);
  });

  const LOCKED_KEYS = { forward: false, backward: false, left: false, right: false, handbrake: true };

  function placeCarOnRoute(s, isShowcase = false) {
    const smp = route.sampleAtS(s);
    const laneOff = route.getDefaultLaneOffset(smp.point, 0);
    const x = smp.x + smp.lx * laneOff;
    const z = smp.z + smp.lz * laneOff;
    const gy = smp.yLin + 0.02; // drawn asphalt height
    physics.setPose(x, gy, z, smp.heading);
    eqe.root.position.set(x, gy, z);
    eqe.root.rotation.set(-smp.slopeRad, smp.heading, 0, 'YXZ');
    world.update(smp.index, 0, 0.016);
    traffic.spawnAround(smp.s);
    camMgr.snapTo(new THREE.Vector3(x, smp.y, z), smp.heading, isShowcase);
    return smp;
  }

  let currentSurface = placeCarOnRoute(0, true);
  // Failed missions put the car back before the mission start (GTA-style retry)
  missions.teleport = (s) => {
    currentSurface = placeCarOnRoute(s);
    physics.gear = 'D';
  };

  // Simulation state
  let isDriving = false;
  let simTime = 0;
  let weatherIdx = 0;
  let lightIdx = 0; // 'low'
  let signalLeft = false;
  let signalRight = false;

  const updateBloomForWeather = (preset) => {
    if (preset.isNight) {
      bloomPass.strength = 0.44;
      bloomPass.threshold = 0.84;
    } else if (preset.id === 'sunset') {
      bloomPass.strength = 0.34;
      bloomPass.threshold = 0.88;
    } else if (preset.isRain) {
      bloomPass.strength = 0.36;
      bloomPass.threshold = 0.86;
    } else {
      bloomPass.strength = 0.24;
      bloomPass.threshold = 0.93;
    }
  };

  const cycleWeather = () => {
    weatherIdx = (weatherIdx + 1) % WEATHER_ORDER.length;
    const preset = weather.setPreset(WEATHER_ORDER[weatherIdx]);
    updateBloomForWeather(preset);
    hud.setWeatherLabel(preset.id, preset.label);
    if ((preset.isNight || preset.isRain) && LIGHT_MODES[lightIdx] === 'off') {
      lightIdx = 0;
      hud.setLightsLabel(LIGHT_MODES[lightIdx]);
    }
  };

  const cycleLights = () => {
    lightIdx = (lightIdx + 1) % LIGHT_MODES.length;
    hud.setLightsLabel(LIGHT_MODES[lightIdx]);
  };

  const hud = new HudController(
    route,
    (cp) => {
      currentSurface = placeCarOnRoute(cp.s);
      physics.gear = 'D';
    },
    () => {
      isDriving = false;
      physics.gear = 'P';
      hud.setMode(false);
    },
    cycleWeather,
    cycleLights
  );
  hud.setCameraName(camMgr.getMode().name);
  hud.setWeatherLabel(weather.current.id, weather.current.label);
  hud.setLightsLabel(LIGHT_MODES[lightIdx]);

  // Start button
  document.getElementById('btn-start-drive').addEventListener('click', () => {
    isDriving = true;
    physics.gear = 'D';
    hud.setMode(true);
  });

  // Keyboard inputs
  const keys = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    handbrake: false,
    interact: false,
  };

  window.addEventListener('keydown', (e) => {
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || e.target?.isContentEditable) return;
    const code = e.code;
    if (code === 'KeyW' || code === 'ArrowUp') keys.forward = true;
    if (code === 'KeyS' || code === 'ArrowDown') keys.backward = true;
    if (code === 'KeyA' || code === 'ArrowLeft') keys.left = true;
    if (code === 'KeyD' || code === 'ArrowRight') keys.right = true;
    if (code === 'Space') {
      keys.handbrake = true;
      if (isDriving) e.preventDefault();
    }
    if (code === 'KeyC' && !e.repeat && isDriving) {
      const m = camMgr.cycleMode();
      hud.setCameraName(m.name);
    }
    if (code === 'KeyL' && !e.repeat && isDriving) {
      cycleLights();
    }
    if (code === 'KeyT' && !e.repeat) {
      cycleWeather();
    }
    if (code === 'KeyQ' && !e.repeat && isDriving) {
      signalLeft = !signalLeft;
      if (signalLeft) signalRight = false;
    }
    if (code === 'KeyE' && !e.repeat && isDriving) {
      signalRight = !signalRight;
      if (signalRight) signalLeft = false;
    }
    if (code === 'KeyR' && !e.repeat && isDriving) {
      currentSurface = placeCarOnRoute(currentSurface.s);
    }
    if (code === 'KeyF' && !e.repeat && isDriving) keys.interact = true;
    if (code === 'KeyM' && !e.repeat && isDriving) missions.toggleList();
    if (code === 'KeyU' && !e.repeat) {
      if (multimedia) multimedia.toggle();
      else ensureMultimedia(true);
    }
    if (code === 'KeyP' && !e.repeat && isDriving) {
      physics.gear = 'P';
    }
    if (code === 'KeyN' && !e.repeat && isDriving) {
      physics.gear = 'N';
    }
  });

  window.addEventListener('keyup', (e) => {
    const code = e.code;
    if (code === 'KeyW' || code === 'ArrowUp') keys.forward = false;
    if (code === 'KeyS' || code === 'ArrowDown') keys.backward = false;
    if (code === 'KeyA' || code === 'ArrowLeft') keys.left = false;
    if (code === 'KeyD' || code === 'ArrowRight') keys.right = false;
    if (code === 'Space') keys.handbrake = false;
  });

  // Click directly on the 3D cockpit MBUX screen to open/toggle multimedia panel
  const screenRay = new THREE.Raycaster();
  const screenPointer = new THREE.Vector2();
  canvas.addEventListener('pointerdown', (e) => {
    if (!isDriving || camMgr.getMode().id !== 'cockpit' || !eqe.mbuxScreen) return;
    const rect = canvas.getBoundingClientRect();
    screenPointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    screenPointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    screenRay.setFromCamera(screenPointer, camera);
    if (screenRay.intersectObject(eqe.mbuxScreen, false).length > 0) {
      if (multimedia) multimedia.toggle();
      else ensureMultimedia(true);
    }
  });

  window.addEventListener('resize', () => {
    const pr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2));
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(pr);
    renderer.setSize(window.innerWidth, window.innerHeight);
    composer.setPixelRatio(pr);
    composer.setSize(window.innerWidth, window.innerHeight);
    bloomPass.resolution.set(window.innerWidth, window.innerHeight);
  });

  // Main render & physics loop
  let lastTime = performance.now();
  function animate(now) {
    requestAnimationFrame(animate);
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;

    const blinkOn = Math.floor(now / 420) % 2 === 0;
    const lightMode = LIGHT_MODES[lightIdx];
    const headlightsOn = lightMode !== 'off';
    const highBeam = lightMode === 'high';
    const remKm = Math.max(0, (route.totalS - currentSurface.s) / 1000);

    if (isDriving) {
      simTime += dt;
      currentSurface = missions.surfaceOverride(
        route.projectPosition(physics.pos.x, physics.pos.z, currentSurface.index),
        physics.pos.x,
        physics.pos.z
      );
      const dyn = physics.update(dt, missions.locksVehicle ? LOCKED_KEYS : keys, currentSurface, {
        wetness: weather.current.wetness,
      });

      // Collision with AI traffic: only on real contact of the oriented boxes (SAT).
      const hit = traffic.checkPlayerCollision(
        physics.pos.x, physics.pos.z, physics.pos.y, physics.heading, physics.speedMs
      );
      if (hit) {
        physics.pos.x += hit.nx * (hit.overlap + 0.01);
        physics.pos.z += hit.nz * (hit.overlap + 0.01);
        const fx = Math.sin(physics.heading), fz = Math.cos(physics.heading);
        const dot = fx * hit.nx + fz * hit.nz; // forward·normal
        const otherVn = hit.otherVx * hit.nx + hit.otherVz * hit.nz;
        const rel = physics.speedMs * dot - otherVn; // <0 → moving into the other vehicle
        if (rel < 0 && Math.abs(dot) > 0.25) {
          // Remove only the approaching component (rear-end → match the leader's speed), small energy loss
          const matched = otherVn / dot;
          physics.speedMs = Math.sign(physics.speedMs) === Math.sign(matched) || matched === 0
            ? matched * 0.92
            : 0;
        } else if (rel < 0) {
          physics.speedMs *= 0.97; // glancing side contact
        }
        physics.lateralVel *= 0.5;
        if (hit.closing > 2) missions.impactEvent = Math.max(missions.impactEvent || 0, hit.closing);
      }

      // Re-sample the ground at the NEW position so wheels never lag below the asphalt
      currentSurface = missions.surfaceOverride(
        route.projectPosition(physics.pos.x, physics.pos.z, currentSurface.index),
        physics.pos.x,
        physics.pos.z
      );
      // Wheels on the surface that is actually drawn (exact even at hairpins, transitions, tunnels)
      const drawnY = world.groundHeight(
        physics.pos.x,
        physics.pos.z,
        Math.max(currentSurface.y, physics.pos.y),
        1.2,
        6,
        currentSurface.index
      );
      // (on a bridge never drop to the valley floor beside the deck)
      if (drawnY !== null && !((currentSurface.point.bridge || currentSurface.point._ovp) && drawnY < currentSurface.y - 1)) {
        currentSurface.y = currentSurface.onPad ? Math.max(currentSurface.y, drawnY) : drawnY;
      }
      physics.settleY(currentSurface);

      eqe.root.position.set(physics.pos.x, physics.pos.y, physics.pos.z);
      // Whole car (incl. wheels) follows the road grade; chassis only adds its own pitch/roll.
      eqe.root.rotation.set(-currentSurface.slopeRad, physics.heading, 0, 'YXZ');

      eqe.updateVisuals({
        speedMs: physics.speedMs,
        speedKmh: dyn.speedKmh,
        steerAngle: physics.steerAngle,
        brakeOn: dyn.brakeOn,
        reverseOn: dyn.reverseOn,
        pitch: physics.pitch,
        roll: physics.roll,
        bounce: physics.bounce,
        dt,
        headlightsOn,
        highBeam,
        signalLeft,
        signalRight,
        blinkOn,
        powerPct: physics.powerPct,
        batteryPct: physics.batteryPct,
        rangeKm: physics.getRemainingRangeKm(),
        gear: physics.gear,
        roadName: currentSurface.point.name || 'Güzergâh Yolu',
        regionName: currentSurface.point.region || 'İstanbul',
        remainingKm: remKm,
        weatherLabel: weather.current.label,
        mediaState: multimedia?.getCockpitState() ?? null,
      });
      multimedia?.updateTelemetry({
        speedKmh: dyn.speedKmh,
        roadName: currentSurface.point.name || 'Güzergâh Yolu',
        regionName: currentSurface.point.region || 'İstanbul',
        batteryPct: physics.batteryPct,
        gear: physics.gear,
      });

      world.update(currentSurface.index, simTime, dt);
      traffic.update(dt, simTime, {
        s: currentSurface.s,
        latOffset: currentSurface.latOffset,
        speedMs: physics.speedMs,
      });

      missions.update(dt, {
        carPos: eqe.root.position,
        heading: physics.heading,
        speedKmh: Math.abs(dyn.speedKmh),
        surface: currentSurface,
        keys,
        simTime,
      });
      hud.mapMarker = missions.getMapMarker();

      hud.update({
        physics,
        surfaceSample: currentSurface,
        simTime,
        speedKmh: dyn.speedKmh,
      });
    } else {
      simTime += dt * 0.5;
      world.update(currentSurface.index, simTime, dt);
      eqe.updateVisuals({
        speedMs: 0,
        speedKmh: 0,
        steerAngle: 0.22,
        brakeOn: true,
        reverseOn: false,
        pitch: 0,
        roll: 0,
        bounce: 0,
        dt,
        headlightsOn: true,
        highBeam: false,
        weatherLabel: weather.current.label,
        mediaState: multimedia?.getCockpitState() ?? null,
      });
    }

    const carVec = new THREE.Vector3(physics.pos.x, physics.pos.y, physics.pos.z);
    skyDome.position.copy(carVec);
    weather.update(dt, simTime, carVec, physics.heading, physics.speedMs, 'high');

    camMgr.update(dt, carVec, physics.heading, physics.speedMs, !isDriving);

    if (isDriving) {
      eqe.updateMirrors(renderer, scene, camera, camMgr.getMode().id, 'high');
    }

    composer.render();
  }

  setLoadProgress(100, 'Hazır!');
  hideLoadingOverlay();
  requestAnimationFrame(animate);

  // Preload multimedia chunk quietly after startup so U / MBUX opens instantly
  if (typeof requestIdleCallback === 'function') {
    requestIdleCallback(() => ensureMultimedia(false), { timeout: 2500 });
  } else {
    setTimeout(() => ensureMultimedia(false), 1500);
  }

  // Debug/test handle (used by automated visual checks; harmless in normal use)
  window.__sim = { THREE, camera, camMgr, eqe, physics, route, keys, renderer, missions, multimedia, placeCarOnRoute, world, traffic, ensureMultimedia };
}

init().catch((err) => {
  console.error('Simulation init failed:', err);
  showLoadingError(`Simülasyon başlatılamadı: ${err?.message || err}`);
});
