import * as THREE from 'three';

function createSeededRand(seedInit = 1337) {
  let seed = seedInit;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

/**
 * Converts a grayscale height array [0..255] (width x height, tileable) into a tangent-space NormalMap CanvasTexture.
 */
function heightToNormalTexture(heightData, width, height, strength = 2.2, repeat = true, anisotropy = 8) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(width, height);
  const out = img.data;

  const sample = (x, y) => {
    const wx = ((x % width) + width) % width;
    const wy = ((y % height) + height) % height;
    return heightData[wy * width + wx] / 255;
  };

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const hL = sample(x - 1, y);
      const hR = sample(x + 1, y);
      const hU = sample(x, y - 1);
      const hD = sample(x, y + 1);

      const dx = (hL - hR) * strength;
      const dy = (hU - hD) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);

      const idx = (y * width + x) * 4;
      out[idx] = Math.round((dx * invLen * 0.5 + 0.5) * 255);
      out[idx + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
      out[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      out[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  tex.anisotropy = anisotropy;
  return tex;
}

/**
 * Generates a realistic Turkish license plate CanvasTexture:
 * Blue TR strip on the left, white background, black border and bold black characters.
 */
export function createTurkishPlateTexture(plateText = '34 MS 5467') {
  const canvas = document.createElement('canvas');
  canvas.width = 520;
  canvas.height = 112;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#111317';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = '#f5f7fa';
  ctx.fillRect(5, 5, canvas.width - 10, canvas.height - 10);

  ctx.fillStyle = '#003399';
  ctx.fillRect(5, 5, 56, canvas.height - 10);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 26px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillText('TR', 33, canvas.height - 14);

  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(33, 30, 12, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#0a0c10';
  ctx.font = '800 66px "Bahnschrift", "Arial Narrow", "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(plateText, 288, canvas.height / 2 + 3);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Mercedes-EQ Black Panel grille texture with signature micro 3-pointed star pattern.
 */
export function createBlackPanelStarPatternTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createLinearGradient(0, 0, 512, 160);
  grad.addColorStop(0, '#040609');
  grad.addColorStop(0.5, '#0d131d');
  grad.addColorStop(1, '#040609');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 160);

  ctx.strokeStyle = 'rgba(220, 232, 248, 0.56)';
  ctx.lineWidth = 1.4;
  const cols = 18;
  const rows = 5;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cx = 24 + c * 27 + (r % 2 ? 13 : 0);
      const cy = 22 + r * 28;
      if (Math.abs(cx - 256) < 42 && Math.abs(cy - 80) < 42) continue;
      for (let k = 0; k < 3; k++) {
        const a = (k * Math.PI * 2) / 3 - Math.PI / 2;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(a) * 5.2, cy + Math.sin(a) * 5.2);
        ctx.stroke();
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Photorealistic PBR Istanbul asphalt texture set: albedo + normalMap + roughnessMap.
 */
export function createAsphaltMaps() {
  const size = 512;
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const ctx = albedoCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d');

  ctx.fillStyle = '#2d323a';
  ctx.fillRect(0, 0, size, size);

  rCtx.fillStyle = 'rgb(218, 218, 218)';
  rCtx.fillRect(0, 0, size, size);

  // Longitudinal tire-wear tracks (darker & smoother/shinier)
  for (const tx of [96, 178, 334, 416]) {
    const g = ctx.createLinearGradient(tx - 34, 0, tx + 34, 0);
    g.addColorStop(0, 'rgba(16,18,22,0)');
    g.addColorStop(0.5, 'rgba(15,17,21,0.38)');
    g.addColorStop(1, 'rgba(16,18,22,0)');
    ctx.fillStyle = g;
    ctx.fillRect(tx - 34, 0, 68, size);

    const rg = rCtx.createLinearGradient(tx - 34, 0, tx + 34, 0);
    rg.addColorStop(0, 'rgba(148,148,148,0)');
    rg.addColorStop(0.5, 'rgba(142,142,142,0.7)');
    rg.addColorStop(1, 'rgba(148,148,148,0)');
    rCtx.fillStyle = rg;
    rCtx.fillRect(tx - 34, 0, 68, size);
  }

  const rand = createSeededRand(4242);

  // Subtle asphalt repair patches
  for (let p = 0; p < 5; p++) {
    const px = rand() * 420;
    const py = rand() * 420;
    const pw = 32 + rand() * 54;
    const ph = 42 + rand() * 80;
    ctx.fillStyle = p % 2 === 0 ? 'rgba(20,23,28,0.36)' : 'rgba(56,61,70,0.22)';
    ctx.fillRect(px, py, pw, ph);
    ctx.strokeStyle = 'rgba(10,12,16,0.58)';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(px, py, pw, ph);

    rCtx.fillStyle = p % 2 === 0 ? 'rgb(180,180,180)' : 'rgb(230,230,230)';
    rCtx.fillRect(px, py, pw, ph);
  }

  // Subtle sealed hairline cracks
  ctx.strokeStyle = 'rgba(10, 12, 15, 0.55)';
  rCtx.strokeStyle = 'rgb(115, 115, 115)';
  for (let c = 0; c < 7; c++) {
    const lw = 0.9 + rand() * 0.9;
    ctx.lineWidth = lw;
    rCtx.lineWidth = lw + 0.4;
    ctx.beginPath();
    rCtx.beginPath();
    let cx = rand() * size;
    let cy = rand() * size;
    ctx.moveTo(cx, cy);
    rCtx.moveTo(cx, cy);
    for (let s = 0; s < 7; s++) {
      cx += (rand() - 0.5) * 18;
      cy += 10 + rand() * 16;
      ctx.lineTo(cx, cy);
      rCtx.lineTo(cx, cy);
    }
    ctx.stroke();
    rCtx.stroke();
  }

  const imgData = ctx.getImageData(0, 0, size, size);
  const data = imgData.data;
  const rImg = rCtx.getImageData(0, 0, size, size);
  const rData = rImg.data;
  const heightData = new Float32Array(size * size);

  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const grain = (rand() - 0.5) * 30;
    const speck = rand() > 0.965 ? 20 : 0;
    heightData[p] = Math.max(0, Math.min(255, 128 + grain * 1.35 + speck * 1.6));

    data[i] = Math.max(0, Math.min(255, data[i] + grain * 0.72 + speck));
    data[i + 1] = Math.max(0, Math.min(255, data[i + 1] + grain * 0.72 + speck));
    data[i + 2] = Math.max(0, Math.min(255, data[i + 2] + grain * 0.72 + speck));

    const rn = Math.max(95, Math.min(250, rData[i] + grain * 0.55));
    rData[i] = rData[i + 1] = rData[i + 2] = rn;
  }
  ctx.putImageData(imgData, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = new THREE.CanvasTexture(albedoCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = 8;

  const normalMap = heightToNormalTexture(heightData, size, size, 1.9, true, 8);
  return { map, normalMap, roughnessMap };
}

export function createAsphaltTexture() {
  return createAsphaltMaps().map;
}

/**
 * Istanbul interlocking concrete/granite sidewalk paver textures.
 */
export function createSidewalkTextures() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#9aa1aa';
  ctx.fillRect(0, 0, size, size);

  const heightData = new Float32Array(size * size).fill(180);
  const rand = createSeededRand(707);

  const rows = 8;
  const cols = 4;
  const cellW = size / cols;
  const cellH = size / rows;

  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (cellW * 0.5);
    for (let c = -1; c <= cols; c++) {
      const x = c * cellW + offset;
      const y = r * cellH;
      const shade = Math.round(145 + (rand() - 0.5) * 24);
      const warm = Math.round((rand() - 0.5) * 10);
      ctx.fillStyle = `rgb(${shade + warm}, ${shade}, ${shade - warm})`;
      ctx.fillRect(x + 2, y + 2, cellW - 4, cellH - 4);
    }
  }

  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const n = (rand() - 0.5) * 14;
      d[idx] = Math.max(0, Math.min(255, d[idx] + n));
      d[idx + 1] = Math.max(0, Math.min(255, d[idx + 1] + n));
      d[idx + 2] = Math.max(0, Math.min(255, d[idx + 2] + n));

      const rowY = y % cellH;
      const rowIdx = Math.floor(y / cellH);
      const xShift = (rowIdx % 2) * (cellW * 0.5);
      const colX = (x + xShift) % cellW;
      const isSeam = rowY < 2 || rowY > cellH - 2 || colX < 2 || colX > cellW - 2;
      heightData[y * size + x] = isSeam ? 60 : 185 + n * 1.5;
    }
  }
  ctx.putImageData(img, 0, 0);

  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const normalMap = heightToNormalTexture(heightData, size, size, 1.8, true, 4);
  return { map, normalMap };
}

/**
 * Google-Earth style satellite terrain textures:
 * - 'urban': concrete courtyards, asphalt parking bays, inner alleys & green courtyard patches
 * - 'forest': rich Anatolian pine forest floor, dry Mediterranean earth, limestone outcrops & wild grass
 */
export function createTerrainTextures(variant = 'forest') {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const rand = createSeededRand(variant === 'forest' ? 2027 : 3037);

  if (variant === 'urban') {
    // Realistic Google-Earth urban ground fabric (concrete/asphalt blocks + green courtyard pockets)
    ctx.fillStyle = '#5f6368';
    ctx.fillRect(0, 0, size, size);

    // Block grid of paved lots & inner courtyards
    for (let gy = 0; gy < 4; gy++) {
      for (let gx = 0; gx < 4; gx++) {
        const bx = gx * 128;
        const by = gy * 128;
        const r = rand();
        if (r > 0.72) {
          // Green courtyard / park patch
          ctx.fillStyle = '#3b4e33';
        } else if (r > 0.36) {
          // Concrete / stone courtyard
          const v = 96 + Math.round((rand() - 0.5) * 24);
          ctx.fillStyle = `rgb(${v + 4}, ${v + 2}, ${v - 2})`;
        } else {
          // Dark paved alley / parking lot
          const v = 64 + Math.round((rand() - 0.5) * 16);
          ctx.fillStyle = `rgb(${v}, ${v + 2}, ${v + 5})`;
        }
        ctx.fillRect(bx + 3, by + 3, 122, 122);

        // Subtle roof/courtyard lines & parked lot markings
        ctx.strokeStyle = 'rgba(30, 34, 40, 0.35)';
        ctx.lineWidth = 2;
        ctx.strokeRect(bx + 3, by + 3, 122, 122);
      }
    }

    // Organic mottled wear & foliage blotches
    for (let i = 0; i < 240; i++) {
      const px = rand() * size;
      const py = rand() * size;
      const rad = 6 + rand() * 20;
      const g = ctx.createRadialGradient(px, py, 0, px, py, rad);
      g.addColorStop(0, rand() > 0.6 ? 'rgba(54, 72, 46, 0.25)' : 'rgba(35, 38, 42, 0.22)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px, py, rad, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // Rich satellite-grade Anatolian hillside: pine canopy floor, dry soil, limestone & scrub
    ctx.fillStyle = '#324627';
    ctx.fillRect(0, 0, size, size);

    for (let i = 0; i < 600; i++) {
      const px = rand() * size;
      const py = rand() * size;
      const rad = 8 + rand() * 34;
      const g = ctx.createRadialGradient(px, py, 0, px, py, rad);
      const r = rand();
      let col;
      if (r > 0.72) col = 'rgba(72, 92, 46, 0.32)';
      else if (r > 0.44) col = 'rgba(34, 54, 26, 0.36)';
      else if (r > 0.20) col = 'rgba(96, 82, 54, 0.26)';
      else col = 'rgba(128, 118, 98, 0.20)'; // limestone earth
      g.addColorStop(0, col);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px, py, rad, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;
  const heightData = new Float32Array(size * size);
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    const n = (rand() - 0.5) * 26;
    d[i] = Math.max(0, Math.min(255, d[i] + n * 0.75));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n * 0.85));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n * 0.65));
    heightData[p] = 128 + n * 2.2;
  }
  ctx.putImageData(img, 0, 0);

  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const normalMap = heightToNormalTexture(heightData, size, size, 1.7, true, 4);
  return { map, normalMap };
}

/**
 * Generates an Istanbul apartment/office window grid facade texture (legacy single-texture export).
 */
export function createWindowGridTexture() {
  return createBuildingFacadeSets()[0].map;
}

/**
 * Generates 8 realistic Google-Earth / Istanbul Street-View architectural facade sets:
 * Turkish apartments with shopfront ground floors, awnings, balconies, varied curtain tones,
 * terracotta plaster, travertine, red brick, concrete, and smoked glass office towers.
 */
export function createBuildingFacadeSets() {
  const styles = [
    { wall: '#e4dccf', trim: '#c4b9a8', glass: '#1a2735', litCol: '#ffd88a', cols: 4, rows: 7, seed: 919, isGlass: false, balcony: true, shopAwning: '#0f4c81' },
    { wall: '#d8c5a8', trim: '#b39d7d', glass: '#1e2c3a', litCol: '#ffe4a3', cols: 5, rows: 6, seed: 1031, isGlass: false, balcony: true, shopAwning: '#991b1b' },
    { wall: '#4a5d70', trim: '#2b3847', glass: '#26415c', litCol: '#fef08a', cols: 6, rows: 10, seed: 1123, isGlass: true, balcony: false, shopAwning: null },
    { wall: '#b87658', trim: '#8f553c', glass: '#17222e', litCol: '#fde68a', cols: 4, rows: 6, seed: 1451, isGlass: false, balcony: true, shopAwning: '#166534' },
    { wall: '#dcdad5', trim: '#9ca3af', glass: '#1b2f44', litCol: '#ffedd5', cols: 5, rows: 8, seed: 1789, isGlass: false, balcony: false, shopAwning: '#1f2937' },
    { wall: '#cfbaa2', trim: '#a68f77', glass: '#1d2936', litCol: '#fed7aa', cols: 4, rows: 5, seed: 2087, isGlass: false, balcony: true, shopAwning: '#b45309' },
    { wall: '#66788a', trim: '#3b4a59', glass: '#2e4c6b', litCol: '#fef9c3', cols: 6, rows: 11, seed: 2411, isGlass: true, balcony: false, shopAwning: null },
    { wall: '#c7ccd1', trim: '#9199a3', glass: '#1a2634', litCol: '#fde68a', cols: 5, rows: 7, seed: 2801, isGlass: false, balcony: true, shopAwning: '#0369a1' },
  ];

  return styles.map((st) => {
    const w = 256;
    const h = 512;
    const albedo = document.createElement('canvas');
    albedo.width = w;
    albedo.height = h;
    const ctx = albedo.getContext('2d');

    const rough = document.createElement('canvas');
    rough.width = w;
    rough.height = h;
    const rCtx = rough.getContext('2d');

    const emissive = document.createElement('canvas');
    emissive.width = w;
    emissive.height = h;
    const eCtx = emissive.getContext('2d');

    const heightData = new Float32Array(w * h).fill(185);
    const rand = createSeededRand(st.seed);

    ctx.fillStyle = st.wall;
    ctx.fillRect(0, 0, w, h);

    rCtx.fillStyle = st.isGlass ? 'rgb(80,80,80)' : 'rgb(218,218,218)';
    rCtx.fillRect(0, 0, w, h);

    eCtx.fillStyle = '#000000';
    eCtx.fillRect(0, 0, w, h);

    const floorH = h / st.rows;
    const colW = w / st.cols;

    for (let r = 0; r < st.rows; r++) {
      const fy = r * floorH;
      const isGroundFloor = r === st.rows - 1;

      // Subtle floor cornice line
      ctx.fillStyle = st.trim;
      ctx.fillRect(0, fy, w, 4);

      if (isGroundFloor && !st.isGlass) {
        // Istanbul street-level commercial shopfronts
        ctx.fillStyle = '#1f2630';
        ctx.fillRect(0, fy + 4, w, floorH - 4);
        for (let c = 0; c < st.cols; c++) {
          const sx = c * colW + 5;
          const sw = colW - 10;
          const sy = fy + 16;
          const sh = floorH - 20;

          // Lit shop display window
          const sGrad = ctx.createLinearGradient(sx, sy, sx, sy + sh);
          sGrad.addColorStop(0, '#384b61');
          sGrad.addColorStop(0.5, '#6b5e48');
          sGrad.addColorStop(1, '#262f3b');
          ctx.fillStyle = sGrad;
          ctx.fillRect(sx, sy, sw, sh);

          rCtx.fillStyle = 'rgb(24,24,24)';
          rCtx.fillRect(sx, sy, sw, sh);

          // Shop sign fascia & awning
          if (st.shopAwning) {
            ctx.fillStyle = st.shopAwning;
            ctx.fillRect(sx - 2, fy + 6, sw + 4, 11);
          }
          if (rand() > 0.25) {
            eCtx.fillStyle = '#ffdf9e';
            eCtx.fillRect(sx + 2, sy + 2, sw - 4, sh - 4);
          }
        }
        continue;
      }

      for (let c = 0; c < st.cols; c++) {
        const fx = c * colW;
        const padX = st.isGlass ? 3 : 8;
        const padY = st.isGlass ? 4 : 9;
        const ww = colW - padX * 2;
        const wh = floorH - padY * 2 - (st.balcony ? 6 : 0);
        const wx = fx + padX;
        const wy = fy + padY;

        // Window frame
        ctx.fillStyle = st.trim;
        ctx.fillRect(wx - 2, wy - 2, ww + 4, wh + 4);

        const isLit = rand() > 0.58;
        const hasCurtain = !st.isGlass && rand() > 0.45;
        const gGrad = ctx.createLinearGradient(wx, wy, wx + ww, wy + wh);
        gGrad.addColorStop(0, st.glass);
        gGrad.addColorStop(0.55, '#3b5978');
        gGrad.addColorStop(1, '#141e2b');
        ctx.fillStyle = gGrad;
        ctx.fillRect(wx, wy, ww, wh);

        // Varied interior curtains/blinds so windows don't look identical
        if (hasCurtain) {
          ctx.fillStyle = rand() > 0.5 ? 'rgba(225, 218, 204, 0.34)' : 'rgba(180, 165, 145, 0.28)';
          ctx.fillRect(wx + 2, wy + 2, ww * (0.35 + rand() * 0.3), wh - 4);
        }

        rCtx.fillStyle = 'rgb(22, 22, 22)';
        rCtx.fillRect(wx, wy, ww, wh);

        // Mullion frame
        ctx.fillStyle = st.trim;
        ctx.fillRect(wx + ww * 0.5 - 1, wy, 2, wh);

        if (isLit) {
          eCtx.fillStyle = st.litCol;
          eCtx.fillRect(wx + 1, wy + 1, ww - 2, wh - 2);
        }

        // Recessed balcony parapet + shadow
        if (st.balcony) {
          ctx.fillStyle = 'rgba(18, 24, 32, 0.52)';
          ctx.fillRect(wx - 3, wy + wh + 1, ww + 6, 4);
          ctx.fillStyle = st.wall;
          ctx.fillRect(wx - 3, wy + wh + 5, ww + 6, 5);
        }

        const x0 = Math.max(0, Math.floor(wx));
        const x1 = Math.min(w - 1, Math.ceil(wx + ww));
        const y0 = Math.max(0, Math.floor(wy));
        const y1 = Math.min(h - 1, Math.ceil(wy + wh));
        for (let py = y0; py <= y1; py++) {
          for (let px = x0; px <= x1; px++) {
            heightData[py * w + px] = 85;
          }
        }
      }
    }

    // Subtle weathering & plaster variation
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const n = (rand() - 0.5) * 11;
      d[i] = Math.max(0, Math.min(255, d[i] + n));
      d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
      d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
    }
    ctx.putImageData(img, 0, 0);

    const map = new THREE.CanvasTexture(albedo);
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;

    const roughnessMap = new THREE.CanvasTexture(rough);
    roughnessMap.wrapS = THREE.RepeatWrapping;
    roughnessMap.wrapT = THREE.RepeatWrapping;

    const emissiveMap = new THREE.CanvasTexture(emissive);
    emissiveMap.wrapS = THREE.RepeatWrapping;
    emissiveMap.wrapT = THREE.RepeatWrapping;
    emissiveMap.colorSpace = THREE.SRGBColorSpace;

    const normalMap = heightToNormalTexture(heightData, w, h, 1.4, true, 4);
    return { map, normalMap, roughnessMap, emissiveMap, isGlass: st.isGlass };
  });
}

/**
 * Istanbul terracotta roof tile texture for residential apartments.
 */
export function createTerracottaRoofTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#8b412d';
  ctx.fillRect(0, 0, size, size);

  const rand = createSeededRand(616);
  for (let y = 0; y < size; y += 16) {
    for (let x = 0; x < size; x += 16) {
      const shade = Math.round((rand() - 0.5) * 28);
      ctx.fillStyle = `rgb(${142 + shade}, ${66 + Math.round(shade * 0.6)}, ${46 + Math.round(shade * 0.4)})`;
      ctx.fillRect(x + 1, y + 1, 14, 14);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Ottoman stone & arched window texture for Üsküdar Mihrimah Mosque.
 */
export function createMosqueStoneTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#dfd6c7';
  ctx.fillRect(0, 0, size, size);

  const rand = createSeededRand(404);
  for (let y = 0; y < size; y += 16) {
    ctx.strokeStyle = 'rgba(130, 120, 105, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();
    const off = ((y / 16) % 2) * 16;
    for (let x = off; x < size; x += 32) {
      ctx.fillStyle = `rgba(170, 160, 142, ${0.08 + rand() * 0.14})`;
      ctx.fillRect(x + 1, y + 1, 30, 14);
    }
  }

  // Two rows of arched Ottoman windows
  for (const rowY of [58, 138]) {
    for (let c = 0; c < 4; c++) {
      const cx = 32 + c * 64;
      ctx.fillStyle = '#253342';
      ctx.beginPath();
      ctx.arc(cx, rowY, 12, Math.PI, 0);
      ctx.lineTo(cx + 12, rowY + 28);
      ctx.lineTo(cx - 12, rowY + 28);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#b4aa98';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Tree bark albedo + normal map.
 */
export function createBarkTextures() {
  const w = 128;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#4a3728';
  ctx.fillRect(0, 0, w, h);

  const rand = createSeededRand(555);
  const heightData = new Float32Array(w * h);

  for (let i = 0; i < 160; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const bw = 2 + rand() * 5;
    const bh = 18 + rand() * 50;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(38, 26, 18, 0.55)' : 'rgba(96, 76, 56, 0.35)';
    ctx.fillRect(x, y, bw, bh);
  }

  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    const n = (rand() - 0.5) * 20;
    d[i] = Math.max(0, Math.min(255, d[i] + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
    heightData[p] = 128 + (d[i] - 74) * 2.5;
  }
  ctx.putImageData(img, 0, 0);

  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = heightToNormalTexture(heightData, w, h, 2.0, true, 2);
  return { map, normalMap };
}

/**
 * Alpha-cutout botanical leaf cluster texture so trees look leafy & organic with natural sky gaps.
 */
export function createLeafClusterTextures(style = 'broadleaf') {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  const rand = createSeededRand(style === 'pine' ? 7717 : 8821);

  // Subtle inner branches
  ctx.strokeStyle = '#3d2c1e';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  for (let b = 0; b < 7; b++) {
    const a = (b / 7) * Math.PI * 2 + (rand() - 0.5) * 0.4;
    ctx.beginPath();
    ctx.moveTo(256, 256);
    ctx.lineTo(256 + Math.cos(a) * 145, 256 + Math.sin(a) * 145);
    ctx.stroke();
  }

  // Dense individual leaves clustered inside organic crown radius
  const count = style === 'pine' ? 1400 : 950;
  for (let i = 0; i < count; i++) {
    const rDist = Math.pow(rand(), 0.62) * 225;
    const ang = rand() * Math.PI * 2;
    const lx = 256 + Math.cos(ang) * rDist;
    const ly = 256 + Math.sin(ang) * rDist;
    const shade = rand();

    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(rand() * Math.PI * 2);

    if (style === 'pine') {
      ctx.fillStyle =
        shade > 0.72 ? '#426b32' : shade > 0.35 ? '#2b5026' : '#183318';
      ctx.beginPath();
      ctx.ellipse(0, 0, 14 + rand() * 8, 4 + rand() * 3, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle =
        shade > 0.74 ? '#5c8a3d' : shade > 0.36 ? '#3a662c' : '#20421c';
      ctx.beginPath();
      ctx.ellipse(0, 0, 13 + rand() * 10, 8 + rand() * 6, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

/**
 * Legacy foliage texture export for shrubs/hedges.
 */
export function createFoliageTextures(baseHex = '#2a5429') {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  const rand = createSeededRand(8821);
  const heightData = new Float32Array(size * size).fill(128);

  for (let i = 0; i < 650; i++) {
    const lx = rand() * size;
    const ly = rand() * size;
    const rx = 5 + rand() * 10;
    const ry = 4 + rand() * 8;
    const ang = rand() * Math.PI * 2;
    const bright = rand();
    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(ang);
    ctx.fillStyle =
      bright > 0.68
        ? 'rgba(92, 138, 64, 0.55)'
        : bright > 0.3
          ? 'rgba(42, 86, 40, 0.58)'
          : 'rgba(18, 42, 20, 0.62)';
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    const n = (rand() - 0.5) * 16;
    d[i] = Math.max(0, Math.min(255, d[i] + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
    heightData[p] = 128 + (d[i + 1] - 75) * 2.2;
  }
  ctx.putImageData(img, 0, 0);

  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = heightToNormalTexture(heightData, size, size, 1.8, true, 4);
  return { map, normalMap };
}

/**
 * Seamless multi-frequency ocean wave normal map for Bosphorus & Black Sea.
 */
export function createWaterNormalMap() {
  const size = 256;
  const heightData = new Float32Array(size * size);
  const TWO_PI = Math.PI * 2;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const w1 = Math.sin(TWO_PI * (u * 3 + v * 2)) * 28;
      const w2 = Math.cos(TWO_PI * (u * 5 - v * 4)) * 18;
      const w3 = Math.sin(TWO_PI * (u * 9 + v * 7)) * 10;
      const w4 = Math.cos(TWO_PI * (u * 13 - v * 11)) * 6;
      heightData[y * size + x] = 128 + w1 + w2 + w3 + w4;
    }
  }
  return heightToNormalTexture(heightData, size, size, 1.6, true, 8);
}

/**
 * Soft elliptical ground ambient-occlusion contact shadow texture for vehicles.
 */
export function createContactShadowTexture() {
  const w = 128;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  ctx.clearRect(0, 0, w, h);
  ctx.save();
  ctx.translate(w * 0.5, h * 0.5);
  ctx.scale(1, 2.0);
  const grad = ctx.createRadialGradient(0, 0, 8, 0, 0, 46);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
  grad.addColorStop(0.5, 'rgba(0, 0, 0, 0.40)');
  grad.addColorStop(0.8, 'rgba(0, 0, 0, 0.12)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, 46, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Tire tread bump map & ventilated radial brake rotor texture.
 */
export function createTireTextures() {
  const tw = 128;
  const th = 256;
  const tCanvas = document.createElement('canvas');
  tCanvas.width = tw;
  tCanvas.height = th;
  const tCtx = tCanvas.getContext('2d');
  tCtx.fillStyle = '#505050';
  tCtx.fillRect(0, 0, tw, th);

  tCtx.fillStyle = '#c8c8c8';
  for (let y = 0; y < th; y += 16) {
    tCtx.fillRect(10, y + 2, 26, 10);
    tCtx.fillRect(46, y + 6, 36, 10);
    tCtx.fillRect(92, y + 2, 26, 10);
  }
  const treadBump = new THREE.CanvasTexture(tCanvas);
  treadBump.wrapS = THREE.RepeatWrapping;
  treadBump.wrapT = THREE.RepeatWrapping;

  const dc = document.createElement('canvas');
  dc.width = 256;
  dc.height = 256;
  const dCtx = dc.getContext('2d');
  dCtx.fillStyle = '#7e8896';
  dCtx.fillRect(0, 0, 256, 256);

  for (let r = 52; r < 122; r += 3) {
    dCtx.strokeStyle = r % 6 === 0 ? 'rgba(220,230,242,0.35)' : 'rgba(60,68,80,0.3)';
    dCtx.lineWidth = 1.5;
    dCtx.beginPath();
    dCtx.arc(128, 128, r, 0, Math.PI * 2);
    dCtx.stroke();
  }
  dCtx.fillStyle = '#252c36';
  for (let s = 0; s < 16; s++) {
    const a = (s / 16) * Math.PI * 2;
    for (let k = 0; k < 3; k++) {
      const rr = 66 + k * 18;
      dCtx.beginPath();
      dCtx.arc(128 + Math.cos(a + k * 0.08) * rr, 128 + Math.sin(a + k * 0.08) * rr, 3, 0, Math.PI * 2);
      dCtx.fill();
    }
  }
  const discMap = new THREE.CanvasTexture(dc);
  discMap.colorSpace = THREE.SRGBColorSpace;

  return { treadBump, discMap };
}

/**
 * Signature Mercedes-EQ 3D Helix LED Taillight Bar texture.
 */
export function createHelixTaillightTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 48;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#38050a';
  ctx.fillRect(0, 0, 512, 48);

  ctx.fillStyle = '#ff2838';
  ctx.fillRect(0, 8, 512, 5);
  ctx.fillRect(0, 35, 512, 5);

  ctx.strokeStyle = '#ff5460';
  ctx.lineWidth = 4;
  for (const startX of [16, 360]) {
    for (let i = 0; i < 6; i++) {
      const x = startX + i * 22;
      ctx.beginPath();
      ctx.ellipse(x + 10, 24, 9, 12, 0.35, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Stitched Nappa leather texture & normal map for Mercedes EQE cockpit.
 */
export function createLeatherTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#15181e';
  ctx.fillRect(0, 0, size, size);

  const rand = createSeededRand(909);
  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;
  const heightData = new Float32Array(size * size);
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    const grain = (rand() - 0.5) * 14;
    d[i] = Math.max(0, Math.min(255, d[i] + grain));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + grain));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + grain));
    heightData[p] = 128 + grain * 3.2;
  }
  ctx.putImageData(img, 0, 0);

  // Fine contrast stitching along seams
  ctx.strokeStyle = 'rgba(180, 195, 215, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([5, 4]);
  ctx.strokeRect(8, 8, size - 16, size - 16);

  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const normalMap = heightToNormalTexture(heightData, size, size, 1.3, true, 8);
  return { map, normalMap };
}

/**
 * Brushed anthracite / Mercedes laser-cut star trim texture for dash & console.
 */
export function createCabinTrimTexture() {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, '#222832');
  g.addColorStop(0.5, '#333c4a');
  g.addColorStop(1, '#1c212a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  const rand = createSeededRand(314);
  for (let y = 0; y < h; y += 2) {
    ctx.fillStyle = `rgba(255,255,255,${0.015 + rand() * 0.035})`;
    ctx.fillRect(0, y, w, 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Chrome-on-black trunk badge texture for "EQE 350".
 */
export function createEqeBadgeTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 256, 64);
  ctx.fillStyle = '#e8eef5';
  ctx.font = '700 34px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('EQE 350', 128, 34);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Live dynamic Mercedes EQE Digital Driver Cluster (1024x384 HD) behind the steering wheel.
 */
export function createDynamicClusterRenderer() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 384;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 16;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;

  let lastDraw = 0;
  const update = ({
    speedKmh = 0,
    powerPct = 0,
    batteryPct = 96,
    rangeKm = 550,
    gear = 'D',
    signalLeft = false,
    signalRight = false,
    blinkOn = false,
    force = false,
  }) => {
    const now = performance.now();
    if (!force && now - lastDraw < 40) return;
    lastDraw = now;

    const bg = ctx.createLinearGradient(0, 0, 1024, 384);
    bg.addColorStop(0, '#040914');
    bg.addColorStop(0.5, '#0a1932');
    bg.addColorStop(1, '#040914');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 1024, 384);

    // Subtle Mercedes-EQ radial dial backdrop & ticks
    for (const cx of [210, 814]) {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.16)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, 200, 148, Math.PI * 0.75, Math.PI * 2.25);
      ctx.stroke();

      for (let t = 0; t <= 10; t++) {
        const a = Math.PI * 0.75 + (t / 10) * Math.PI * 1.5;
        ctx.strokeStyle = t % 2 === 0 ? 'rgba(226,232,240,0.65)' : 'rgba(148,163,184,0.35)';
        ctx.lineWidth = t % 2 === 0 ? 3 : 2;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * 116, 200 + Math.sin(a) * 116);
        ctx.lineTo(cx + Math.cos(a) * 130, 200 + Math.sin(a) * 130);
        ctx.stroke();
      }
    }

    // Left Speedometer Arc
    ctx.strokeStyle = '#172d4d';
    ctx.lineWidth = 18;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(210, 200, 134, Math.PI * 0.75, Math.PI * 2.25);
    ctx.stroke();

    const speedAngle = Math.PI * 0.75 + Math.min(1, speedKmh / 220) * Math.PI * 1.5;
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 18;
    ctx.beginPath();
    ctx.arc(210, 200, 134, Math.PI * 0.75, speedAngle);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 82px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(String(Math.round(speedKmh)), 210, 214);
    ctx.fillStyle = '#7dd3fc';
    ctx.font = '600 24px "Segoe UI", sans-serif';
    ctx.fillText('km/sa', 210, 258);

    // Right Power / Charge Arc
    ctx.strokeStyle = '#172d4d';
    ctx.lineWidth = 18;
    ctx.beginPath();
    ctx.arc(814, 200, 134, Math.PI * 0.75, Math.PI * 2.25);
    ctx.stroke();

    const isCharge = powerPct < 0;
    ctx.strokeStyle = isCharge ? '#34d399' : '#60a5fa';
    ctx.lineWidth = 18;
    ctx.beginPath();
    const pFrac = Math.min(1, Math.abs(powerPct) / 100);
    ctx.arc(814, 200, 134, Math.PI * 1.5, Math.PI * 1.5 + (isCharge ? -pFrac : pFrac) * Math.PI * 0.75, isCharge);
    ctx.stroke();

    ctx.fillStyle = isCharge ? '#34d399' : '#f8fafc';
    ctx.font = 'bold 52px "Segoe UI", sans-serif';
    ctx.fillText(isCharge ? 'CHARGE' : `${Math.round(powerPct)}%`, 814, 208);
    ctx.fillStyle = '#93c5fd';
    ctx.font = '600 22px "Segoe UI", sans-serif';
    ctx.fillText('EQ POWER', 814, 250);

    // Center Lane Assistance & Gear Display
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.75)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(440, 316);
    ctx.lineTo(480, 118);
    ctx.moveTo(584, 316);
    ctx.lineTo(544, 118);
    ctx.stroke();

    // Stylized EQE icon in lane assist
    ctx.fillStyle = '#2563eb';
    ctx.fillRect(492, 206, 40, 64);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(496, 202, 32, 6);

    // Gear strip P R N D
    const gears = ['P', 'R', 'N', 'D'];
    gears.forEach((g, idx) => {
      const gx = 452 + idx * 40;
      const active = g === gear;
      if (active) {
        ctx.fillStyle = '#2563eb';
        ctx.fillRect(gx - 15, 28, 30, 34);
      }
      ctx.fillStyle = active ? '#ffffff' : '#64748b';
      ctx.font = active ? 'bold 24px "Segoe UI", sans-serif' : '600 20px "Segoe UI", sans-serif';
      ctx.fillText(g, gx, 53);
    });

    // Battery & Range Bar
    ctx.fillStyle = '#34d399';
    ctx.font = 'bold 26px "Segoe UI", sans-serif';
    ctx.fillText(`${batteryPct.toFixed(0)}%   •   ${rangeKm} km`, 512, 354);

    if (signalLeft && blinkOn) {
      ctx.fillStyle = '#22c55e';
      ctx.font = 'bold 44px sans-serif';
      ctx.fillText('◀', 368, 62);
    }
    if (signalRight && blinkOn) {
      ctx.fillStyle = '#22c55e';
      ctx.font = 'bold 44px sans-serif';
      ctx.fillText('▶', 656, 62);
    }

    texture.needsUpdate = true;
  };

  update({ force: true });
  return { texture, update };
}

/**
 * Live dynamic Portrait 12.8" OLED MBUX Center Navigation Screen (768x960 HD).
 */
export function createDynamicMbuxRenderer() {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 960;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 16;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;

  let lastDraw = 0;
  const update = ({
    roadName = 'Hakimiyeti Milliye Cd.',
    regionName = 'Üsküdar Meydanı',
    remainingKm = 69.2,
    weather = 'Gündüz',
    mediaState = null,
    force = false,
  }) => {
    const now = performance.now();
    if (!force && now - lastDraw < 140) return;
    lastDraw = now;

    ctx.fillStyle = '#070e1b';
    ctx.fillRect(0, 0, 768, 960);

    // Subtle MBUX map grid & arterial streets
    ctx.strokeStyle = '#182438';
    ctx.lineWidth = 6;
    for (let i = 0; i < 9; i++) {
      ctx.beginPath();
      ctx.moveTo(0, 90 + i * 105);
      ctx.lineTo(768, 45 + i * 108);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(75 + i * 95, 0);
      ctx.lineTo(45 + i * 98, 960);
      ctx.stroke();
    }

    // Active blue route ribbon
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.lineWidth = 28;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(384, 700);
    ctx.bezierCurveTo(384, 520, 445, 390, 405, 165);
    ctx.stroke();

    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(384, 700);
    ctx.bezierCurveTo(384, 520, 445, 390, 405, 165);
    ctx.stroke();

    // Vehicle cursor arrow
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(384, 555);
    ctx.lineTo(356, 615);
    ctx.lineTo(384, 599);
    ctx.lineTo(412, 615);
    ctx.closePath();
    ctx.fill();

    // Top Navigation Banner
    ctx.fillStyle = 'rgba(8, 16, 30, 0.94)';
    ctx.fillRect(24, 24, 720, 128);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
    ctx.lineWidth = 3;
    ctx.strokeRect(24, 24, 720, 128);

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 34px "Segoe UI", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(roadName.slice(0, 28), 46, 76);
    ctx.fillStyle = '#7dd3fc';
    ctx.font = '600 25px "Segoe UI", sans-serif';
    ctx.fillText(`${regionName}  •  Şile: ${remainingKm.toFixed(1)} km`, 46, 122);

    // Zero-Layer Interactive Media & Phone Card inside 3D cockpit screen
    const cardY = 668;
    ctx.fillStyle = 'rgba(10, 19, 36, 0.95)';
    ctx.fillRect(24, cardY, 720, 134);
    ctx.strokeStyle = mediaState?.phoneConnected ? 'rgba(52, 211, 153, 0.7)' : 'rgba(56, 189, 248, 0.45)';
    ctx.lineWidth = 3;
    ctx.strokeRect(24, cardY, 720, 134);

    const src = mediaState?.sourceLabel || 'MBUX';
    const title = (mediaState?.title || 'Dokun: YouTube • Telefon QR').slice(0, 28);
    const phoneOk = Boolean(mediaState?.phoneConnected);
    ctx.fillStyle = phoneOk ? '#34d399' : '#38bdf8';
    ctx.font = 'bold 21px "Segoe UI", sans-serif';
    ctx.fillText(phoneOk ? `● ${src} • TELEFON BAĞLI` : `● ${src} • QR HAZIR`, 46, cardY + 38);

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 30px "Segoe UI", sans-serif';
    ctx.fillText(title, 46, cardY + 84);

    const volTxt = mediaState ? (mediaState.muted ? 'Sessiz' : `Ses %${mediaState.volume}`) : 'Açmak için tıkla (U)';
    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 20px "Segoe UI", sans-serif';
    ctx.fillText(volTxt, 46, cardY + 116);

    // Live audio level bars on right side of media card
    const bars = mediaState?.bars || [0.1, 0.15, 0.12, 0.18, 0.14, 0.2, 0.11, 0.09];
    const barBaseX = 560;
    const barBaseY = cardY + 112;
    for (let i = 0; i < 8; i++) {
      const lv = mediaState?.isPlaying
        ? Math.max(0.18, bars[i] || (0.25 + 0.55 * Math.abs(Math.sin(now * 0.008 + i))))
        : 0.1;
      const bh = Math.round(lv * 68);
      ctx.fillStyle = mediaState?.isPlaying ? '#38bdf8' : '#334155';
      ctx.fillRect(barBaseX + i * 20, barBaseY - bh, 12, bh);
    }

    // Bottom Zero-Layer Climate & Media Bar (authentic portrait MBUX footer)
    ctx.fillStyle = '#0d1526';
    ctx.fillRect(0, 820, 768, 140);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 820);
    ctx.lineTo(768, 820);
    ctx.stroke();

    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 28px "Segoe UI", sans-serif';
    ctx.fillText('22.0°C', 36, 882);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '600 24px "Segoe UI", sans-serif';
    ctx.fillText('EQE 350  •  ' + weather, 185, 882);
    ctx.fillStyle = phoneOk ? '#34d399' : '#7dd3fc';
    ctx.font = '600 22px "Segoe UI", sans-serif';
    ctx.fillText(phoneOk ? 'Wi-Fi Telefon • Aktif' : 'MBUX Nav • Medya (U)', 36, 926);
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('22.0°C', 640, 882);

    texture.needsUpdate = true;
  };

  update({ force: true });
  return { texture, update };
}
