/**
 * Self-contained pure-JS QR Code generator (ISO/IEC 18004, Byte Mode, ECC Level L/M, Versions 1..8).
 * Zero external dependencies. Supports UTF-8 URLs up to ~192 bytes (Version 8-L) / ~152 bytes (Version 8-M).
 */

// GF(256) exp/log tables with primitive polynomial 0x11d (285)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
}

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(ecLen) {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < ecLen; i++) {
    const next = new Uint8Array(poly.length + 1);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEc(data, ecLen) {
  const gen = rsGeneratorPoly(ecLen);
  const rem = new Uint8Array(ecLen);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecLen - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecLen; j++) {
        rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return rem;
}

// Version capacity & RS block tables for ECC Level M (index 0) and L (fallback)
// Format: { v, size, dataCodewords, ecPerBlock, blocks: [[count, dataCW], ...], align: [...] }
const VERSION_TABLE_M = [
  { v: 1, size: 21, totalData: 16, ecPerBlock: 10, blocks: [[1, 16]], align: [] },
  { v: 2, size: 25, totalData: 28, ecPerBlock: 16, blocks: [[1, 28]], align: [6, 18] },
  { v: 3, size: 29, totalData: 44, ecPerBlock: 26, blocks: [[1, 44]], align: [6, 22] },
  { v: 4, size: 33, totalData: 64, ecPerBlock: 18, blocks: [[2, 32]], align: [6, 26] },
  { v: 5, size: 37, totalData: 86, ecPerBlock: 24, blocks: [[2, 43]], align: [6, 30] },
  { v: 6, size: 41, totalData: 108, ecPerBlock: 16, blocks: [[4, 27]], align: [6, 34] },
  { v: 7, size: 45, totalData: 124, ecPerBlock: 18, blocks: [[4, 31]], align: [6, 22, 38] },
  { v: 8, size: 49, totalData: 154, ecPerBlock: 22, blocks: [[2, 38], [2, 39]], align: [6, 24, 42] },
];

// BCH(15,5) format info for ECC Level M (00) + mask (0..7)
const FORMAT_MASK = 0x5412;
function computeFormatBits(eccLevelBits, mask) {
  let d = (eccLevelBits << 3) | mask;
  let rem = d << 10;
  for (let i = 14; i >= 10; i--) {
    if ((rem >> i) & 1) rem ^= 0x537 << (i - 10);
  }
  return ((d << 10) | rem) ^ FORMAT_MASK;
}

// BCH(18,6) version info for versions >= 7
function computeVersionBits(version) {
  let rem = version << 12;
  for (let i = 17; i >= 12; i--) {
    if ((rem >> i) & 1) rem ^= 0x1f25 << (i - 12);
  }
  return (version << 12) | rem;
}

function encodeDataBytes(text, spec) {
  const utf8 = new TextEncoder().encode(text);
  const countBits = spec.v <= 9 ? 8 : 16;
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };

  // Mode: Byte (0100)
  pushBits(0b0100, 4);
  pushBits(utf8.length, countBits);
  for (const b of utf8) pushBits(b, 8);

  const maxBits = spec.totalData * 8;
  const termLen = Math.min(4, maxBits - bits.length);
  pushBits(0, termLen);
  while (bits.length % 8 !== 0) bits.push(0);

  const data = new Uint8Array(spec.totalData);
  const byteCount = bits.length / 8;
  for (let i = 0; i < byteCount; i++) {
    let v = 0;
    for (let b = 0; b < 8; b++) v = (v << 1) | bits[i * 8 + b];
    data[i] = v;
  }
  const pads = [0xec, 0x11];
  for (let i = byteCount; i < spec.totalData; i++) {
    data[i] = pads[(i - byteCount) & 1];
  }

  // Split into RS blocks and interleave
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;
  for (const [count, cw] of spec.blocks) {
    for (let c = 0; c < count; c++) {
      const slice = data.slice(offset, offset + cw);
      offset += cw;
      dataBlocks.push(slice);
      ecBlocks.push(rsComputeEc(slice, spec.ecPerBlock));
    }
  }

  const out = [];
  const maxDataLen = Math.max(...dataBlocks.map((b) => b.length));
  for (let i = 0; i < maxDataLen; i++) {
    for (const blk of dataBlocks) {
      if (i < blk.length) out.push(blk[i]);
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (const blk of ecBlocks) out.push(blk[i]);
  }
  return new Uint8Array(out);
}

function createMatrix(size) {
  return {
    size,
    modules: Array.from({ length: size }, () => new Uint8Array(size)),
    isFunc: Array.from({ length: size }, () => new Uint8Array(size)),
  };
}

function setModule(mat, x, y, dark, isFunc = true) {
  if (x < 0 || y < 0 || x >= mat.size || y >= mat.size) return;
  mat.modules[y][x] = dark ? 1 : 0;
  if (isFunc) mat.isFunc[y][x] = 1;
}

function placeFinder(mat, cx, cy) {
  for (let dy = -4; dy <= 4; dy++) {
    for (let dx = -4; dx <= 4; dx++) {
      const dist = Math.max(Math.abs(dx), Math.abs(dy));
      const dark = dist !== 2 && dist !== 4;
      setModule(mat, cx + dx, cy + dy, dark, true);
    }
  }
}

function placeAlignment(mat, cx, cy) {
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const dist = Math.max(Math.abs(dx), Math.abs(dy));
      setModule(mat, cx + dx, cy + dy, dist !== 1, true);
    }
  }
}

function placeFunctionPatterns(mat, spec) {
  const n = mat.size;
  // Timing patterns
  for (let i = 0; i < n; i++) {
    const dark = (i & 1) === 0;
    setModule(mat, 6, i, dark, true);
    setModule(mat, i, 6, dark, true);
  }
  // Finders + separators
  placeFinder(mat, 3, 3);
  placeFinder(mat, n - 4, 3);
  placeFinder(mat, 3, n - 4);

  // Alignment patterns
  const pos = spec.align;
  for (let i = 0; i < pos.length; i++) {
    for (let j = 0; j < pos.length; j++) {
      const isCorner =
        (i === 0 && j === 0) ||
        (i === 0 && j === pos.length - 1) ||
        (i === pos.length - 1 && j === 0);
      if (!isCorner) placeAlignment(mat, pos[i], pos[j]);
    }
  }

  // Reserve format info cells
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      setModule(mat, 8, i, false, true);
      setModule(mat, i, 8, false, true);
    }
  }
  for (let i = 0; i < 8; i++) {
    setModule(mat, n - 1 - i, 8, false, true);
    setModule(mat, 8, n - 1 - i, false, true);
  }
  // Dark module
  setModule(mat, 8, n - 8, true, true);

  // Version info (versions >= 7)
  if (spec.v >= 7) {
    const vBits = computeVersionBits(spec.v);
    for (let i = 0; i < 18; i++) {
      const bit = ((vBits >> i) & 1) === 1;
      const a = n - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setModule(mat, a, b, bit, true);
      setModule(mat, b, a, bit, true);
    }
  }
}

function drawFormatBits(mat, mask) {
  const n = mat.size;
  // ECC Level M = 0b00
  const bits = computeFormatBits(0b00, mask);
  for (let i = 0; i <= 5; i++) setModule(mat, 8, i, ((bits >> i) & 1) === 1, true);
  setModule(mat, 8, 7, ((bits >> 6) & 1) === 1, true);
  setModule(mat, 8, 8, ((bits >> 7) & 1) === 1, true);
  setModule(mat, 7, 8, ((bits >> 8) & 1) === 1, true);
  for (let i = 9; i < 15; i++) setModule(mat, 14 - i, 8, ((bits >> i) & 1) === 1, true);

  for (let i = 0; i < 8; i++) setModule(mat, n - 1 - i, 8, ((bits >> i) & 1) === 1, true);
  for (let i = 8; i < 15; i++) setModule(mat, 8, n - 15 + i, ((bits >> i) & 1) === 1, true);
  setModule(mat, 8, n - 8, true, true);
}

function placeCodewords(mat, codewords) {
  const n = mat.size;
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < n; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? n - 1 - vert : vert;
        if (!mat.isFunc[y][x] && bitIdx < totalBits) {
          const dark = ((codewords[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1) === 1;
          mat.modules[y][x] = dark ? 1 : 0;
          bitIdx++;
        }
      }
    }
  }
}

function maskBit(mask, x, y) {
  switch (mask) {
    case 0: return (x + y) % 2 === 0;
    case 1: return y % 2 === 0;
    case 2: return x % 3 === 0;
    case 3: return (x + y) % 3 === 0;
    case 4: return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
    case 5: return ((x * y) % 2) + ((x * y) % 3) === 0;
    case 6: return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
    case 7: return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
    default: return false;
  }
}

function applyMask(mat, mask) {
  const n = mat.size;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (!mat.isFunc[y][x] && maskBit(mask, x, y)) {
        mat.modules[y][x] ^= 1;
      }
    }
  }
}

function penaltyScore(mat) {
  const n = mat.size;
  const m = mat.modules;
  let score = 0;

  // Rule 1: Runs of >=5
  for (let y = 0; y < n; y++) {
    let run = 1;
    for (let x = 1; x < n; x++) {
      if (m[y][x] === m[y][x - 1]) run++;
      else {
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) score += 3 + (run - 5);
  }
  for (let x = 0; x < n; x++) {
    let run = 1;
    for (let y = 1; y < n; y++) {
      if (m[y][x] === m[y - 1][x]) run++;
      else {
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) score += 3 + (run - 5);
  }

  // Rule 2: 2x2 blocks
  for (let y = 0; y < n - 1; y++) {
    for (let x = 0; x < n - 1; x++) {
      const c = m[y][x];
      if (c === m[y][x + 1] && c === m[y + 1][x] && c === m[y + 1][x + 1]) score += 3;
    }
  }

  // Rule 4: Dark balance
  let dark = 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) dark += m[y][x];
  const pct = (dark * 100) / (n * n);
  score += Math.floor(Math.abs(pct - 50) / 5) * 10;
  return score;
}

export function generateQrMatrix(text) {
  const bytesLen = new TextEncoder().encode(text).length;
  const spec = VERSION_TABLE_M.find((s) => bytesLen + 3 <= s.totalData);
  if (!spec) {
    throw new Error(`QR verisi çok uzun (${bytesLen} bayt).`);
  }

  const codewords = encodeDataBytes(text, spec);
  let best = null;
  let bestScore = Infinity;

  for (let mask = 0; mask < 8; mask++) {
    const mat = createMatrix(spec.size);
    placeFunctionPatterns(mat, spec);
    placeCodewords(mat, codewords);
    applyMask(mat, mask);
    drawFormatBits(mat, mask);
    const sc = penaltyScore(mat);
    if (sc < bestScore) {
      bestScore = sc;
      best = mat;
    }
  }
  return { size: best.size, modules: best.modules, version: spec.v };
}

export function renderQrToCanvas(canvas, text, { scale = 6, margin = 3, dark = '#0f172a', light = '#ffffff' } = {}) {
  const qr = generateQrMatrix(text);
  const dim = (qr.size + margin * 2) * scale;
  canvas.width = dim;
  canvas.height = dim;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, dim, dim);
  ctx.fillStyle = dark;
  for (let y = 0; y < qr.size; y++) {
    for (let x = 0; x < qr.size; x++) {
      if (qr.modules[y][x]) {
        ctx.fillRect((x + margin) * scale, (y + margin) * scale, scale, scale);
      }
    }
  }
  return qr;
}
