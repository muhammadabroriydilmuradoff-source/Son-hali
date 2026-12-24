import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(__dirname, 'dist');
const USE_DIST = process.env.DEV_MODE !== '1' && fs.existsSync(path.join(DIST_DIR, 'index.html'));
const HOST = process.env.HOST || '0.0.0.0';
const PORT = Number(process.env.PORT) || 5173;
const HTTPS_PORT = Number(process.env.HTTPS_PORT) || 5443;
const MAX_AUDIO_UPLOAD_BYTES = 60 * 1024 * 1024; // 60 MB cap in memory

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.ktx2': 'image/ktx2',
  '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.webm': 'audio/webm',
};

function getLanIpv4Addresses() {
  const result = [];
  const ifaces = os.networkInterfaces();
  for (const [name, list] of Object.entries(ifaces)) {
    if (!list) continue;
    for (const entry of list) {
      if (entry.family === 'IPv4' && !entry.internal && !entry.address.startsWith('169.254.')) {
        result.push({ name, address: entry.address });
      }
    }
  }
  // Prefer Wi-Fi / Ethernet over virtual adapters
  result.sort((a, b) => {
    const score = (n) => {
      const l = n.toLowerCase();
      if (l.includes('wi-fi') || l.includes('wifi') || l.includes('wlan')) return 0;
      if (l.includes('ethernet') || l.includes('eth')) return 1;
      if (l.includes('virtual') || l.includes('vmware') || l.includes('vbox') || l.includes('wsl') || l.includes('hyper-v')) return 9;
      return 4;
    };
    return score(a.name) - score(b.name);
  });
  return result;
}

function generateSessionId() {
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

// =========================================================================
// In-memory Phone <-> Car pairing, SSE signaling & LAN audio relay state
// =========================================================================
const sessions = new Map();
let activeSessionId = generateSessionId();

// Single active uploaded audio track buffer (replaced on each new upload)
let activeAudioTrack = null; // { id, name, mime, size, buffer, uploadedAt, sessionId }

function getOrCreateSession(sessionId) {
  let s = sessions.get(sessionId);
  if (!s) {
    s = {
      id: sessionId,
      carClients: new Set(),
      phoneClients: new Set(),
      phoneInfo: null,
      lastCarState: null,
      createdAt: Date.now(),
    };
    sessions.set(sessionId, s);
  }
  return s;
}

function sendSse(res, event, data) {
  try {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  } catch {
    // Broken pipe handled on close
  }
}

function broadcast(set, event, data) {
  for (const res of set) {
    sendSse(res, event, data);
  }
}

function readJsonBody(req, limitBytes = 512 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > limitBytes) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

function writeJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-File-Name, X-Session-Id',
  });
  res.end(body);
}

let httpsEnabled = false;
let httpsStatusNote = 'TLS sertifikası bulunamadı (certs/cert.pem ve certs/key.pem). HTTP üzerinden QR eşleşme, YouTube kontrolü ve Wi-Fi müzik dosyası aktarımı tam çalışır; mobil tarayıcılarda canlı WebRTC mikrofon/ses yakalama için HTTPS gerekir.';

function buildInfoPayload(sessionOverride = null) {
  const sid = sessionOverride || activeSessionId;
  const s = getOrCreateSession(sid);
  const lanIps = getLanIpv4Addresses();
  const primaryLanIp = lanIps[0]?.address || '127.0.0.1';
  const httpPhoneUrl = `http://${primaryLanIp}:${PORT}/phone?s=${encodeURIComponent(sid)}`;
  const httpsPhoneUrl = httpsEnabled
    ? `https://${primaryLanIp}:${HTTPS_PORT}/phone?s=${encodeURIComponent(sid)}`
    : null;
  return {
    sessionId: sid,
    lanIps,
    primaryLanIp,
    httpPort: PORT,
    httpsPort: httpsEnabled ? HTTPS_PORT : null,
    httpsEnabled,
    httpsStatusNote,
    httpPhoneUrl,
    httpsPhoneUrl,
    preferredPhoneUrl: httpsPhoneUrl || httpPhoneUrl,
    localPhoneUrl: `http://127.0.0.1:${PORT}/phone?s=${encodeURIComponent(sid)}`,
    phoneConnected: s.phoneClients.size > 0,
    phoneCount: s.phoneClients.size,
    phoneInfo: s.phoneInfo,
    carConnected: s.carClients.size > 0,
    hasAudioTrack: Boolean(activeAudioTrack && activeAudioTrack.sessionId === sid),
    audioTrack: activeAudioTrack && activeAudioTrack.sessionId === sid
      ? { id: activeAudioTrack.id, name: activeAudioTrack.name, mime: activeAudioTrack.mime, size: activeAudioTrack.size }
      : null,
  };
}

function handleApi(req, res, parsedUrl) {
  const pathname = parsedUrl.pathname;

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, X-File-Name, X-Session-Id',
    });
    res.end();
    return true;
  }

  // GET /api/info
  if (pathname === '/api/info' && req.method === 'GET') {
    const reqSid = (parsedUrl.searchParams.get('session') || '').trim().toUpperCase();
    writeJson(res, 200, buildInfoPayload(reqSid || null));
    return true;
  }

  // POST /api/session/rotate -> new pairing session code
  if (pathname === '/api/session/rotate' && req.method === 'POST') {
    const oldSession = sessions.get(activeSessionId);
    if (oldSession) {
      broadcast(oldSession.phoneClients, 'session_closed', { reason: 'Araç ekranından yeni QR kodu oluşturuldu.' });
      for (const client of oldSession.phoneClients) {
        try { client.end(); } catch {}
      }
      oldSession.phoneClients.clear();
      oldSession.phoneInfo = null;
    }
    activeSessionId = generateSessionId();
    if (activeAudioTrack) activeAudioTrack = null;
    writeJson(res, 200, buildInfoPayload(activeSessionId));
    return true;
  }

  // GET /api/events?role=car|phone&session=XXXX
  if (pathname === '/api/events' && req.method === 'GET') {
    const role = parsedUrl.searchParams.get('role') === 'phone' ? 'phone' : 'car';
    const rawSid = (parsedUrl.searchParams.get('session') || '').trim().toUpperCase();
    const sid = rawSid || activeSessionId;

    if (role === 'phone' && rawSid && rawSid !== activeSessionId) {
      writeJson(res, 409, { error: 'Eşleşme kodu geçersiz veya süresi dolmuş. Araç ekranındaki güncel QR kodu okutun.' });
      return true;
    }

    const s = getOrCreateSession(sid);
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'Access-Control-Allow-Origin': '*',
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders?.();

    const targetSet = role === 'phone' ? s.phoneClients : s.carClients;
    targetSet.add(res);

    sendSse(res, 'connected', {
      role,
      sessionId: sid,
      phoneConnected: s.phoneClients.size > 0,
      phoneInfo: s.phoneInfo,
      carConnected: s.carClients.size > 0,
      lastCarState: s.lastCarState,
      timestamp: Date.now(),
    });

    if (role === 'phone') {
      const device = parsedUrl.searchParams.get('device') || 'Telefon';
      s.phoneInfo = {
        name: String(device).slice(0, 64),
        ip: req.socket.remoteAddress || '',
        connectedAt: Date.now(),
      };
      broadcast(s.carClients, 'peer_status', {
        phoneConnected: true,
        phoneCount: s.phoneClients.size,
        phoneInfo: s.phoneInfo,
      });
    } else if (role === 'car') {
      broadcast(s.phoneClients, 'peer_status', {
        carConnected: true,
      });
      // Immediately inform car if a phone is already connected
      sendSse(res, 'peer_status', {
        phoneConnected: s.phoneClients.size > 0,
        phoneCount: s.phoneClients.size,
        phoneInfo: s.phoneInfo,
      });
    }

    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
      }
    }, 15000);

    req.on('close', () => {
      clearInterval(keepAlive);
      targetSet.delete(res);
      if (role === 'phone') {
        if (s.phoneClients.size === 0) {
          s.phoneInfo = null;
        }
        broadcast(s.carClients, 'peer_status', {
          phoneConnected: s.phoneClients.size > 0,
          phoneCount: s.phoneClients.size,
          phoneInfo: s.phoneInfo,
        });
      } else {
        broadcast(s.phoneClients, 'peer_status', {
          carConnected: s.carClients.size > 0,
        });
      }
    });
    return true;
  }

  // POST /api/msg -> relay JSON messages between car and phone
  if (pathname === '/api/msg' && req.method === 'POST') {
    readJsonBody(req)
      .then((body) => {
        const sid = String(body.sessionId || activeSessionId).trim().toUpperCase();
        if (sid !== activeSessionId && body.from === 'phone') {
          writeJson(res, 409, { error: 'Oturum kodu geçersiz.' });
          return;
        }
        const s = getOrCreateSession(sid);
        const from = body.from === 'phone' ? 'phone' : 'car';
        const type = String(body.type || '');
        const payload = body.payload ?? null;

        if (!type) {
          writeJson(res, 400, { error: 'Mesaj tipi gerekli.' });
          return;
        }

        if (from === 'car' && type === 'car:state') {
          s.lastCarState = payload;
        }
        if (from === 'phone' && type === 'phone:hello' && payload?.name) {
          s.phoneInfo = {
            name: String(payload.name).slice(0, 64),
            ip: req.socket.remoteAddress || '',
            userAgent: String(payload.ua || '').slice(0, 120),
            secureContext: Boolean(payload.secureContext),
            connectedAt: s.phoneInfo?.connectedAt || Date.now(),
          };
          broadcast(s.carClients, 'peer_status', {
            phoneConnected: s.phoneClients.size > 0,
            phoneCount: s.phoneClients.size,
            phoneInfo: s.phoneInfo,
          });
        }

        const targets = from === 'phone' ? s.carClients : s.phoneClients;
        broadcast(targets, 'message', { from, type, payload, ts: Date.now() });
        writeJson(res, 200, { ok: true, delivered: targets.size });
      })
      .catch((err) => {
        if (err.message === 'PAYLOAD_TOO_LARGE') {
          writeJson(res, 413, { error: 'İstek boyutu çok büyük.' });
        } else {
          writeJson(res, 400, { error: 'Geçersiz JSON verisi.' });
        }
      });
    return true;
  }

  // POST /api/disconnect -> cleanly drop phone pairing
  if (pathname === '/api/disconnect' && req.method === 'POST') {
    readJsonBody(req)
      .then((body) => {
        const sid = String(body.sessionId || activeSessionId).trim().toUpperCase();
        const s = sessions.get(sid);
        if (s) {
          broadcast(s.phoneClients, 'session_closed', { reason: body.reason || 'Bağlantı kesildi.' });
          for (const client of s.phoneClients) {
            try { client.end(); } catch {}
          }
          s.phoneClients.clear();
          s.phoneInfo = null;
          broadcast(s.carClients, 'peer_status', {
            phoneConnected: false,
            phoneCount: 0,
            phoneInfo: null,
          });
        }
        writeJson(res, 200, { ok: true });
      })
      .catch(() => writeJson(res, 400, { error: 'Geçersiz istek.' }));
    return true;
  }

  // POST /api/audio/upload -> raw audio file bytes from phone for LAN Wi-Fi speaker playback
  if (pathname === '/api/audio/upload' && req.method === 'POST') {
    const rawSid = String(req.headers['x-session-id'] || parsedUrl.searchParams.get('session') || activeSessionId)
      .trim()
      .toUpperCase();
    if (rawSid !== activeSessionId) {
      writeJson(res, 409, { error: 'Eşleşme kodu geçersiz.' });
      return true;
    }

    const rawName = String(req.headers['x-file-name'] || parsedUrl.searchParams.get('name') || 'telefon-ses.mp3');
    let fileName = 'telefon-ses.mp3';
    try {
      fileName = decodeURIComponent(rawName).slice(0, 140);
    } catch {
      fileName = rawName.slice(0, 140);
    }
    const contentType = String(req.headers['content-type'] || 'audio/mpeg').split(';')[0].trim();
    const safeMime = contentType.startsWith('audio/') || contentType === 'application/octet-stream'
      ? (contentType === 'application/octet-stream' ? MIME_TYPES[path.extname(fileName).toLowerCase()] || 'audio/mpeg' : contentType)
      : null;

    if (!safeMime) {
      writeJson(res, 415, { error: 'Yalnızca ses dosyaları (MP3, M4A, WAV, OGG, AAC, FLAC) desteklenir.' });
      return true;
    }

    const chunks = [];
    let total = 0;
    let aborted = false;
    req.on('data', (chunk) => {
      if (aborted) return;
      total += chunk.length;
      if (total > MAX_AUDIO_UPLOAD_BYTES) {
        aborted = true;
        writeJson(res, 413, { error: 'Ses dosyası en fazla 60 MB olabilir.' });
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (aborted) return;
      if (total === 0) {
        writeJson(res, 400, { error: 'Boş dosya gönderildi.' });
        return;
      }
      const buffer = Buffer.concat(chunks);
      const id = crypto.randomBytes(6).toString('hex');
      activeAudioTrack = {
        id,
        name: fileName,
        mime: safeMime,
        size: buffer.length,
        buffer,
        uploadedAt: Date.now(),
        sessionId: rawSid,
      };
      const meta = {
        id,
        name: fileName,
        mime: safeMime,
        size: buffer.length,
        url: `/api/audio/${id}`,
      };
      const s = getOrCreateSession(rawSid);
      broadcast(s.carClients, 'message', { from: 'phone', type: 'audio:trackReady', payload: meta, ts: Date.now() });
      writeJson(res, 200, { ok: true, track: meta });
    });
    req.on('error', () => {
      if (!aborted) writeJson(res, 500, { error: 'Ses yükleme sırasında ağ hatası oluştu.' });
    });
    return true;
  }

  // GET /api/audio/:id -> serve uploaded audio with HTTP Range support for seeking
  if (pathname.startsWith('/api/audio/') && req.method === 'GET') {
    const id = pathname.slice('/api/audio/'.length);
    if (!activeAudioTrack || activeAudioTrack.id !== id) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Ses dosyası bulunamadı.');
      return true;
    }
    const { buffer, mime } = activeAudioTrack;
    const total = buffer.length;
    const range = req.headers.range;
    if (range) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (m) {
        const start = m[1] ? parseInt(m[1], 10) : 0;
        const end = m[2] ? Math.min(total - 1, parseInt(m[2], 10)) : total - 1;
        if (start >= total || start > end) {
          res.writeHead(416, { 'Content-Range': `bytes */${total}` });
          res.end();
          return true;
        }
        res.writeHead(206, {
          'Content-Type': mime,
          'Content-Range': `bytes ${start}-${end}/${total}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': end - start + 1,
          'Cache-Control': 'no-store',
        });
        res.end(buffer.subarray(start, end + 1));
        return true;
      }
    }
    res.writeHead(200, {
      'Content-Type': mime,
      'Accept-Ranges': 'bytes',
      'Content-Length': total,
      'Cache-Control': 'no-store',
    });
    res.end(buffer);
    return true;
  }

  // DELETE /api/audio -> clear uploaded track
  if (pathname === '/api/audio' && req.method === 'DELETE') {
    activeAudioTrack = null;
    const s = getOrCreateSession(activeSessionId);
    broadcast(s.carClients, 'message', { from: 'phone', type: 'audio:trackClear', payload: null, ts: Date.now() });
    writeJson(res, 200, { ok: true });
    return true;
  }

  return false;
}

const COMPRESSIBLE_EXTS = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.gltf']);

function createRequestHandler() {
  return (req, res) => {
    const parsedUrl = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
    if (parsedUrl.pathname === '/healthz') {
      writeJson(res, 200, { ok: true, mode: USE_DIST ? 'production' : 'dev' });
      return;
    }
    if (parsedUrl.pathname.startsWith('/api/')) {
      if (handleApi(req, res, parsedUrl)) return;
    }

    const urlPath = decodeURIComponent(parsedUrl.pathname);
    let filePath;
    const baseDir = USE_DIST ? DIST_DIR : __dirname;

    if (USE_DIST) {
      let relPath;
      if (urlPath === '/') relPath = 'index.html';
      else if (urlPath === '/phone' || urlPath === '/phone/') relPath = 'phone.html';
      else relPath = urlPath.replace(/^\/+/, '');
      filePath = path.join(DIST_DIR, relPath);
    } else {
      let relPath;
      if (urlPath === '/') {
        relPath = 'index.html';
      } else if (urlPath === '/phone' || urlPath === '/phone/') {
        relPath = path.join('public', 'phone.html');
      } else if (urlPath === '/phone.js') {
        relPath = path.join('public', 'phone.js');
      } else if (urlPath === '/phone.css') {
        relPath = path.join('public', 'phone.css');
      } else {
        relPath = urlPath.replace(/^\/+/, '');
      }
      filePath = path.join(__dirname, relPath);
      if (relPath.startsWith('data/')) {
        filePath = path.join(__dirname, 'public', relPath);
      }
    }

    // Prevent directory traversal
    const normalized = path.normalize(filePath);
    if (!normalized.startsWith(baseDir)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }

    fs.stat(normalized, (err, stat) => {
      if (err || !stat.isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
      }
      const ext = path.extname(normalized).toLowerCase();
      const cacheControl =
        USE_DIST && urlPath.startsWith('/assets/')
          ? 'public, max-age=31536000, immutable'
          : USE_DIST && urlPath.startsWith('/data/')
            ? 'public, max-age=86400'
            : 'no-cache';
      const headers = {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Cache-Control': cacheControl,
        Vary: 'Accept-Encoding',
      };
      const acceptEnc = String(req.headers['accept-encoding'] || '');
      const shouldCompress = COMPRESSIBLE_EXTS.has(ext) && stat.size >= 1024;
      if (shouldCompress && acceptEnc.includes('br')) {
        headers['Content-Encoding'] = 'br';
        res.writeHead(200, headers);
        fs.createReadStream(normalized)
          .pipe(zlib.createBrotliCompress({ params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } }))
          .pipe(res);
        return;
      }
      if (shouldCompress && acceptEnc.includes('gzip')) {
        headers['Content-Encoding'] = 'gzip';
        res.writeHead(200, headers);
        fs.createReadStream(normalized).pipe(zlib.createGzip({ level: 6 })).pipe(res);
        return;
      }
      headers['Content-Length'] = stat.size;
      res.writeHead(200, headers);
      fs.createReadStream(normalized).pipe(res);
    });
  };
}

const handler = createRequestHandler();
const server = http.createServer(handler);

server.listen(PORT, HOST, () => {
  const lanIps = getLanIpv4Addresses();
  const primary = lanIps[0]?.address || '127.0.0.1';
  console.log(`AGY Uskudar-Sile EQE 350 Simulasyonu calisiyor:`);
  console.log(`  PC (Yerel):     http://127.0.0.1:${PORT}`);
  console.log(`  Telefon (Wi-Fi): http://${primary}:${PORT}/phone?s=${activeSessionId}`);
});

// Optional HTTPS server for mobile WebRTC getUserMedia (Secure Context) when user provides certs
const certPath = path.join(__dirname, 'certs', 'cert.pem');
const keyPath = path.join(__dirname, 'certs', 'key.pem');
if (fs.existsSync(certPath) && fs.existsSync(keyPath)) {
  try {
    const tlsOptions = {
      key: fs.readFileSync(keyPath),
      cert: fs.readFileSync(certPath),
    };
    const httpsServer = https.createServer(tlsOptions, handler);
    httpsServer.listen(HTTPS_PORT, HOST, () => {
      httpsEnabled = true;
      httpsStatusNote = `HTTPS aktif (port ${HTTPS_PORT}). Telefonlarda canlı WebRTC ses aktarımı kullanılabilir.`;
      const lanIps = getLanIpv4Addresses();
      const primary = lanIps[0]?.address || '127.0.0.1';
      console.log(`  Telefon (HTTPS): https://${primary}:${HTTPS_PORT}/phone?s=${activeSessionId}`);
    });
  } catch (err) {
    httpsEnabled = false;
    httpsStatusNote = `HTTPS sertifikası yüklenemedi: ${err.message}`;
    console.warn('HTTPS baslatilamadi:', err.message);
  }
}
