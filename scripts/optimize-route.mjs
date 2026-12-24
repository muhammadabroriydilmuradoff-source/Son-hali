import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const routePath = path.join(rootDir, 'public', 'data', 'route.json');

const rawBuf = fs.readFileSync(routePath);
const parsed = JSON.parse(rawBuf.toString('utf8'));

if (parsed.v === 1 && Array.isArray(parsed.pts) && parsed.dict) {
  console.log('route.json is already in compact v1 format:', rawBuf.length, 'bytes');
  process.exit(0);
}

const names = [...new Set(parsed.points.map((p) => p.name))];
const regions = [...new Set(parsed.points.map((p) => p.region))];
const hws = [...new Set(parsed.points.map((p) => p.hw))];

const nameIdx = new Map(names.map((v, i) => [v, i]));
const regionIdx = new Map(regions.map((v, i) => [v, i]));
const hwIdx = new Map(hws.map((v, i) => [v, i]));

const compact = {
  v: 1,
  meta: parsed.meta,
  checkpoints: parsed.checkpoints,
  signals: parsed.signals,
  crossings: parsed.crossings,
  waters: parsed.waters || [],
  dict: { n: names, r: regions, h: hws },
  pts: parsed.points.map((p) => [
    p.s,
    p.x,
    p.y,
    p.z,
    nameIdx.get(p.name),
    regionIdx.get(p.region),
    hwIdx.get(p.hw),
    (p.oneway ? 1 : 0) |
      (p.bridge ? 2 : 0) |
      (p.tunnel ? 4 : 0) |
      (p.lit ? 8 : 0) |
      (p.forest ? 16 : 0),
    p.lanes,
    p.width,
    p.maxspeed,
  ]),
};

// Verify lossless round-trip before writing
const roundTrip = compact.pts.map((a) => ({
  s: a[0],
  x: a[1],
  y: a[2],
  z: a[3],
  name: compact.dict.n[a[4]],
  region: compact.dict.r[a[5]],
  hw: compact.dict.h[a[6]],
  oneway: Boolean(a[7] & 1),
  lanes: a[8],
  width: a[9],
  maxspeed: a[10],
  bridge: Boolean(a[7] & 2),
  tunnel: Boolean(a[7] & 4),
  lit: Boolean(a[7] & 8),
  forest: Boolean(a[7] & 16),
}));
assert.deepEqual(roundTrip, parsed.points, 'Lossless round-trip check failed!');

const outBuf = Buffer.from(JSON.stringify(compact), 'utf8');
fs.writeFileSync(routePath, outBuf);

const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
console.log('route.json optimized losslessly:');
console.log(`  Before: ${kb(rawBuf.length)} raw | ${kb(zlib.gzipSync(rawBuf, { level: 9 }).length)} gzip | ${kb(zlib.brotliCompressSync(rawBuf).length)} br`);
console.log(`  After:  ${kb(outBuf.length)} raw | ${kb(zlib.gzipSync(outBuf, { level: 9 }).length)} gzip | ${kb(zlib.brotliCompressSync(outBuf).length)} br`);
console.log(`  Saved:  ${((1 - outBuf.length / rawBuf.length) * 100).toFixed(1)}% raw`);
