export class HudController {
  constructor(routeSystem, onJumpToCheckpoint, onReturnMenu, onCycleWeather, onCycleLights) {
    this.route = routeSystem;
    this.onJumpToCheckpoint = onJumpToCheckpoint;
    this.onReturnMenu = onReturnMenu;
    this.onCycleWeather = onCycleWeather;
    this.onCycleLights = onCycleLights;

    this.startScreen = document.getElementById('start-screen');
    this.hud = document.getElementById('hud');

    this.elSpeed = document.getElementById('hud-speed');
    this.elGears = document.querySelectorAll('#hud-gears span');
    this.elHandbrake = document.getElementById('hud-handbrake');
    this.elBattery = document.getElementById('hud-battery');
    this.elRange = document.getElementById('hud-range');
    this.elConsumption = document.getElementById('hud-consumption');
    this.elDistance = document.getElementById('hud-distance');
    this.elDuration = document.getElementById('hud-duration');
    this.elTraffic = document.getElementById('hud-traffic-light');
    this.elRoadName = document.getElementById('hud-road-name');
    this.elRegionName = document.getElementById('hud-region-name');
    this.elRoadMeta = document.getElementById('hud-road-meta');
    this.elRemaining = document.getElementById('hud-remaining');
    this.elTime = document.getElementById('hud-time');
    this.elCamName = document.getElementById('hud-cam-name');
    this.elWeatherBtn = document.getElementById('hud-weather-btn');
    this.elLightsBtn = document.getElementById('hud-lights-btn');
    this.elElev = document.getElementById('minimap-elev');

    this.minimapCanvas = document.getElementById('minimap-canvas');
    this.mmCtx = this.minimapCanvas.getContext('2d');

    this.jumpMenu = document.getElementById('jump-menu');
    this.jumpList = document.getElementById('jump-list');

    this._buildJumpMenu();
    this._bindButtons();
    this._precomputeMinimapBounds();
  }

  _precomputeMinimapBounds() {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of this.route.points) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }
    this.mmBounds = { minX, maxX, minZ, maxZ };
  }

  _buildJumpMenu() {
    this.jumpList.innerHTML = '';
    for (const cp of this.route.checkpoints) {
      const btn = document.createElement('button');
      btn.className = 'jump-item-btn';
      btn.innerHTML = `<span>${cp.label}</span><span class="jump-item-km">${(cp.s / 1000).toFixed(1)} km</span>`;
      btn.addEventListener('click', () => {
        this.jumpMenu.classList.add('hidden');
        this.onJumpToCheckpoint(cp);
      });
      this.jumpList.appendChild(btn);
    }
  }

  _bindButtons() {
    document.getElementById('hud-teleport-btn').addEventListener('click', () => {
      this.jumpMenu.classList.toggle('hidden');
    });

    this.elWeatherBtn?.addEventListener('click', () => {
      this.onCycleWeather?.();
    });

    this.elLightsBtn?.addEventListener('click', () => {
      this.onCycleLights?.();
    });

    document.getElementById('hud-menu-btn').addEventListener('click', () => {
      this.jumpMenu.classList.add('hidden');
      this.onReturnMenu();
    });

    const toggleFs = () => {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen?.().catch(() => {});
      } else {
        document.exitFullscreen?.().catch(() => {});
      }
    };
    document.getElementById('hud-fullscreen-btn').addEventListener('click', toggleFs);
    document.getElementById('btn-toggle-fullscreen').addEventListener('click', toggleFs);
  }

  setMode(driving) {
    if (driving) {
      this.startScreen.classList.add('hidden');
      this.hud.classList.remove('hidden');
    } else {
      this.startScreen.classList.remove('hidden');
      this.hud.classList.add('hidden');
      this.jumpMenu.classList.add('hidden');
    }
  }

  setCameraName(name) {
    this.elCamName.textContent = name;
  }

  setWeatherLabel(id, label) {
    if (!this.elWeatherBtn) return;
    const icons = { day: '☀', sunset: '🌇', night: '🌙', rain: '🌧' };
    this.elWeatherBtn.textContent = `${icons[id] || '☀'} ${label}`;
  }

  setLightsLabel(mode) {
    if (!this.elLightsBtn) return;
    const labels = { off: 'Far: Kapalı', low: 'Far: Kısa', high: 'Far: Uzun' };
    this.elLightsBtn.textContent = labels[mode] || 'Far: Kısa';
    this.elLightsBtn.classList.toggle('active-btn', mode !== 'off');
  }

  update({ physics, surfaceSample, simTime, speedKmh }) {
    this.elSpeed.textContent = Math.round(speedKmh);

    for (const sp of this.elGears) {
      sp.classList.toggle('active', sp.dataset.gear === physics.gear);
    }
    this.elHandbrake.classList.toggle('hidden', !physics.handbrake);

    this.elBattery.textContent = `${physics.batteryPct.toFixed(1)}%`;
    this.elRange.textContent = `${physics.getRemainingRangeKm()} km`;

    const cons = physics.smoothedKwhPer100;
    this.elConsumption.textContent = `${cons >= 0 ? '' : ''}${cons.toFixed(1)} kWh/100`;
    this.elConsumption.style.color = cons < -0.5 ? '#34d399' : '#f8fafc';

    this.elDistance.textContent = `${(physics.distanceMeters / 1000).toFixed(2)} km`;

    const totalSec = Math.floor(physics.tripSeconds);
    const mins = String(Math.floor(totalSec / 60)).padStart(2, '0');
    const secs = String(totalSec % 60).padStart(2, '0');
    this.elDuration.textContent = `${mins}:${secs}`;

    // Real clock time (HH:MM)
    const now = new Date();
    this.elTime.textContent = now.toLocaleTimeString('tr-TR', {
      hour: '2-digit',
      minute: '2-digit',
    });

    // Current street & district info
    const pt = surfaceSample.point;
    this.elRoadName.textContent = pt.name || 'Güzergâh Yolu';
    this.elRegionName.textContent = pt.region || 'İstanbul';
    const laneText = pt.oneway ? `${pt.lanes} Şerit (Bölünmüş)` : `${pt.lanes * 2} Şerit (Çift Yön)`;
    this.elRoadMeta.textContent = `${laneText} • ${pt.maxspeed} km/sa sınırı`;

    const remKm = Math.max(0, (this.route.totalS - surfaceSample.s) / 1000);
    this.elRemaining.textContent = `Kalan: ${remKm.toFixed(1)} km`;
    this.elElev.textContent = `Rakım: ${Math.round(surfaceSample.y)} m`;

    // Traffic signal ahead
    const sigAhead = this.route.getNextSignalAhead(surfaceSample.s, 150);
    if (!sigAhead) {
      this.elTraffic.textContent = 'Açık Yol';
      this.elTraffic.style.color = '#94a3b8';
    } else {
      const st = this.route.getSignalState(sigAhead.signal, simTime);
      const distStr = `${Math.round(sigAhead.distance)}m`;
      if (st === 'red') {
        this.elTraffic.textContent = `Kırmızı (${distStr})`;
        this.elTraffic.style.color = '#f87171';
      } else if (st === 'amber') {
        this.elTraffic.textContent = `Sarı (${distStr})`;
        this.elTraffic.style.color = '#fbbf24';
      } else {
        this.elTraffic.textContent = `Yeşil (${distStr})`;
        this.elTraffic.style.color = '#4ade80';
      }
    }

    this._drawMinimap(physics.pos.x, physics.pos.z, physics.heading, surfaceSample.index);
  }

  _drawMinimap(px, pz, heading, idx) {
    const ctx = this.mmCtx;
    const w = this.minimapCanvas.width;
    const h = this.minimapCanvas.height;
    ctx.clearRect(0, 0, w, h);

    // Local radar-style zoomed route around player (~1.8 km view)
    const span = 1200;
    const toMm = (wx, wz) => {
      const sx = w * 0.5 + ((wx - px) / span) * (w * 0.48);
      const sy = h * 0.5 + ((wz - pz) / span) * (h * 0.48);
      return [sx, sy];
    };

    // Draw local route polyline
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    const lo = Math.max(0, idx - 45);
    const hi = Math.min(this.route.points.length - 1, idx + 70);
    for (let i = lo; i <= hi; i++) {
      const p = this.route.points[i];
      const [mx, my] = toMm(p.x, p.z);
      if (i === lo) ctx.moveTo(mx, my);
      else ctx.lineTo(mx, my);
    }
    ctx.stroke();

    // Highlight remaining route ahead in blue
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = idx; i <= hi; i++) {
      const p = this.route.points[i];
      const [mx, my] = toMm(p.x, p.z);
      if (i === idx) ctx.moveTo(mx, my);
      else ctx.lineTo(mx, my);
    }
    ctx.stroke();

    // Mission target marker (clamped to the radar edge with a direction pip when far away)
    const mk = this.mapMarker;
    if (mk) {
      let [mx, my] = toMm(mk.x, mk.z);
      const cx = w * 0.5;
      const cy = h * 0.5;
      const r = Math.hypot(mx - cx, my - cy);
      const maxR = w * 0.44;
      const outside = r > maxR;
      if (outside) {
        mx = cx + ((mx - cx) / r) * maxR;
        my = cy + ((my - cy) / r) * maxR;
      }
      ctx.fillStyle = mk.color;
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(mx, my, outside ? 5 : 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (!outside) {
        ctx.font = '10px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#0f172a';
        ctx.fillText(mk.icon, mx, my + 0.5);
      }
    }

    // Player arrow at center
    ctx.save();
    ctx.translate(w * 0.5, h * 0.5);
    // heading 0 = +Z (down on canvas), heading PI = -Z (up), +heading rotates +Z toward +X (CCW in 3D = -angle in 2D screen)
    ctx.rotate(-heading);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, 7);
    ctx.lineTo(-5, -6);
    ctx.lineTo(0, -3);
    ctx.lineTo(5, -6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}
