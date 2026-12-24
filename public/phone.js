const params = new URLSearchParams(window.location.search);
let sessionId = (params.get('s') || '').trim().toUpperCase();

const elDot = document.getElementById('conn-dot');
const elConnLabel = document.getElementById('conn-label');
const elSessionLabel = document.getElementById('session-label');
const elAlert = document.getElementById('global-alert');
const elCarSpeed = document.getElementById('car-speed');
const elCarBatt = document.getElementById('car-batt');
const elCarRoad = document.getElementById('car-road');
const elNowPlaying = document.getElementById('now-playing');
const elYtUrl = document.getElementById('yt-url');
const elVolSlider = document.getElementById('vol-slider');
const elVolPct = document.getElementById('vol-pct');
const elMuteBtn = document.getElementById('btn-mute');
const elUploadStatus = document.getElementById('upload-status');
const elTrackControls = document.getElementById('track-controls');
const elTrackName = document.getElementById('track-name');
const elTrackSeek = document.getElementById('track-seek');
const elTrackCur = document.getElementById('track-cur');
const elTrackDur = document.getElementById('track-dur');

const elRtcBadge = document.getElementById('rtc-badge');
const elRtcEnvNote = document.getElementById('rtc-env-note');
const elRtcMicBtn = document.getElementById('btn-rtc-mic');
const elRtcDisplayBtn = document.getElementById('btn-rtc-display');
const elRtcMuteBtn = document.getElementById('btn-rtc-mute');
const elRtcStopBtn = document.getElementById('btn-rtc-stop');
const elRtcMeter = document.getElementById('rtc-meter');
const elRtcStatusText = document.getElementById('rtc-status-text');

let es = null;
let serverInfo = null;
let currentMuted = false;
let currentTrackDuration = 0;
let activeSource = 'none';
let reconnectTimer = null;

// WebRTC sender state
let pc = null;
let localStream = null;
let meterRaf = null;
let meterCtx = null;
let micMuted = false;

const RTC_CONFIG = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

function detectDeviceName() {
  const ua = navigator.userAgent || '';
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/Android/i.test(ua)) {
    const m = /Android[^;]+;\s*([^;)]+)/i.exec(ua);
    return m ? m[1].trim().slice(0, 28) : 'Android Telefon';
  }
  if (/Windows/i.test(ua)) return 'Windows Tarayıcı';
  if (/Mac/i.test(ua)) return 'Mac Tarayıcı';
  return 'Mobil Cihaz';
}

const deviceName = detectDeviceName();

function fmtTime(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  return `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
}

function showAlert(msg, kind = 'err') {
  elAlert.textContent = msg;
  elAlert.className = `ph-alert${kind === 'ok' ? ' ph-ok' : kind === 'warn' ? ' ph-warn' : ''}`;
  elAlert.classList.remove('hidden');
}

function clearAlert() {
  elAlert.classList.add('hidden');
}

function setConnUi(state, text) {
  elDot.className = `ph-dot${state === 'ok' ? ' ok' : state === 'err' ? ' err' : ''}`;
  elConnLabel.textContent = text;
}

async function sendToCar(type, payload = null) {
  if (!sessionId) return;
  try {
    const resp = await fetch('/api/msg', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: 'phone', sessionId, type, payload }),
    });
    if (resp.status === 409) {
      showAlert('Eşleşme kodu geçersiz veya yenilenmiş. Araç ekranındaki güncel QR kodu okutun.', 'err');
    }
  } catch {
    showAlert('Sunucuya mesaj gönderilemedi. Aynı Wi-Fi ağında olduğunuzdan emin olun.', 'err');
  }
}

async function fetchInfo() {
  try {
    const resp = await fetch(`/api/info${sessionId ? `?session=${encodeURIComponent(sessionId)}` : ''}`, { cache: 'no-store' });
    if (resp.ok) {
      serverInfo = await resp.json();
      if (!sessionId) sessionId = serverInfo.sessionId;
      elSessionLabel.textContent = `Kod: ${sessionId}`;
      checkWebRtcEnvironment();
    }
  } catch {
    setConnUi('err', 'Sunucuya ulaşılamıyor');
  }
}

function connectSse() {
  if (es) {
    es.close();
    es = null;
  }
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  setConnUi('warn', 'Bağlanıyor...');
  const url = `/api/events?role=phone&session=${encodeURIComponent(sessionId)}&device=${encodeURIComponent(deviceName)}`;
  es = new EventSource(url);

  es.addEventListener('connected', (ev) => {
    try {
      const d = JSON.parse(ev.data);
      sessionId = d.sessionId || sessionId;
      elSessionLabel.textContent = `Kod: ${sessionId}`;
      if (d.lastCarState) applyCarState(d.lastCarState);
    } catch {}
    clearAlert();
    setConnUi('ok', `${deviceName} • Araçla eşleşti`);
    sendToCar('phone:hello', {
      name: deviceName,
      ua: navigator.userAgent,
      secureContext: window.isSecureContext,
    });
  });

  es.addEventListener('peer_status', (ev) => {
    try {
      const d = JSON.parse(ev.data);
      if (d.carConnected === false) {
        setConnUi('warn', 'Araç ekranı bekleniyor...');
      } else {
        setConnUi('ok', `${deviceName} • Araçla eşleşti`);
      }
    } catch {}
  });

  es.addEventListener('session_closed', (ev) => {
    let reason = 'Bağlantı sonlandırıldı.';
    try { reason = JSON.parse(ev.data).reason || reason; } catch {}
    stopWebRtc();
    es?.close();
    es = null;
    setConnUi('err', 'Bağlantı kesildi');
    showAlert(`${reason} Araç ekranındaki QR kodu yeniden okutabilirsiniz.`, 'warn');
  });

  es.addEventListener('message', async (ev) => {
    try {
      const msg = JSON.parse(ev.data);
      if (msg.type === 'car:state' && msg.payload) {
        applyCarState(msg.payload);
      } else if (msg.type === 'webrtc:answer' && msg.payload && pc) {
        await pc.setRemoteDescription(new RTCSessionDescription(msg.payload));
      } else if (msg.type === 'webrtc:ice' && msg.payload?.candidate && pc) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(msg.payload.candidate));
        } catch {}
      }
    } catch {}
  });

  es.onerror = () => {
    setConnUi('err', 'Bağlantı koptu, yeniden deneniyor...');
    es?.close();
    es = null;
    reconnectTimer = setTimeout(() => connectSse(), 3000);
  };
}

function applyCarState(st) {
  activeSource = st.activeSource || 'none';
  if (st.car) {
    elCarSpeed.textContent = `${Math.round(st.car.speedKmh || 0)} km/sa`;
    elCarBatt.textContent = `${Math.round(st.car.batteryPct ?? 96)}%`;
    elCarRoad.textContent = st.car.roadName || st.car.regionName || 'İstanbul';
  }
  if (typeof st.volume === 'number' && document.activeElement !== elVolSlider) {
    elVolSlider.value = String(st.volume);
    elVolPct.textContent = `${st.volume}%`;
  }
  currentMuted = Boolean(st.muted);
  elMuteBtn.textContent = currentMuted ? '🔇 Ses Kapalı' : '🔊 Sessiz';

  if (st.activeSource === 'youtube' && st.youtube?.videoId) {
    elNowPlaying.textContent = `${st.youtube.isPlaying ? '▶' : '⏸'} YouTube: ${st.youtube.title || st.youtube.videoId}`;
    if (st.youtube.error) showAlert(`YouTube: ${st.youtube.error}`, 'warn');
  } else if (st.track?.name) {
    elNowPlaying.textContent = `${st.track.playing ? '▶' : '⏸'} ${st.track.name}`;
    elTrackControls.classList.remove('hidden');
    elTrackName.textContent = st.track.name;
    currentTrackDuration = st.track.duration || 0;
    elTrackCur.textContent = fmtTime(st.track.currentTime);
    elTrackDur.textContent = fmtTime(currentTrackDuration);
    if (currentTrackDuration > 0 && document.activeElement !== elTrackSeek) {
      elTrackSeek.value = String(Math.round((st.track.currentTime / currentTrackDuration) * 100));
    }
  } else if (st.webrtcState === 'connected') {
    elNowPlaying.textContent = '🎙 Canlı WebRTC ses aktarılıyor';
  } else {
    elNowPlaying.textContent = 'Oynatılan içerik yok';
  }
}

// =========================================================================
// WebRTC Live Audio Environment Check & Sender
// =========================================================================
function checkWebRtcEnvironment() {
  const canMic = Boolean(window.isSecureContext && navigator.mediaDevices?.getUserMedia);
  const canDisplay = Boolean(window.isSecureContext && navigator.mediaDevices?.getDisplayMedia);

  elRtcDisplayBtn.classList.toggle('hidden', !canDisplay);

  if (!window.isSecureContext) {
    let msg =
      'Mobil tarayıcılar HTTP üzerinden mikrofon/ses erişimini engeller (Secure Context / HTTPS gerekir). ';
    if (serverInfo?.httpsPhoneUrl) {
      msg += `Canlı ses aktarımı için güvenli bağlantıyı açın: ${serverInfo.httpsPhoneUrl}`;
      elRtcEnvNote.innerHTML =
        `Mobil tarayıcılar HTTP üzerinden mikrofon iznini engeller. ` +
        `<a href="${serverInfo.httpsPhoneUrl}">HTTPS ile aç ↗</a>`;
    } else {
      elRtcEnvNote.innerHTML =
        `<strong>Bilgi:</strong> ${msg}Yukarıdaki <strong>Müzik Dosyası Aktar (Wi-Fi)</strong> özelliği HTTP üzerinde sorunsuz çalışır. ` +
        `Canlı WebRTC mikrofon aktarımı için sunucuya TLS sertifikası (<code>certs/cert.pem</code> ve <code>certs/key.pem</code>) eklenmelidir.`;
    }
    elRtcEnvNote.classList.remove('hidden');
    elRtcMicBtn.disabled = true;
    elRtcMicBtn.style.opacity = '0.55';
  } else if (!canMic) {
    elRtcEnvNote.textContent = 'Bu tarayıcı WebRTC mikrofon yakalama (getUserMedia) desteklemiyor.';
    elRtcEnvNote.classList.remove('hidden');
    elRtcMicBtn.disabled = true;
  } else {
    elRtcEnvNote.classList.add('hidden');
    elRtcMicBtn.disabled = false;
    elRtcMicBtn.style.opacity = '1';
  }
}

function setRtcUi(state, text) {
  const map = {
    idle: ['Kapalı', 'ph-badge'],
    connecting: ['Bağlanıyor', 'ph-badge warn'],
    connected: ['Canlı', 'ph-badge ok'],
    error: ['Hata', 'ph-badge err'],
  };
  const [lbl, cls] = map[state] || map.idle;
  elRtcBadge.textContent = lbl;
  elRtcBadge.className = cls;
  elRtcStatusText.textContent = text;

  const active = state === 'connecting' || state === 'connected';
  elRtcMicBtn.classList.toggle('hidden', active);
  elRtcMuteBtn.classList.toggle('hidden', !active);
  elRtcStopBtn.classList.toggle('hidden', !active);
  if (active) elRtcDisplayBtn.classList.add('hidden');
  else checkWebRtcEnvironment();
}

function startMeter(stream) {
  stopMeter();
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    meterCtx = new AudioCtx();
    const src = meterCtx.createMediaStreamSource(stream);
    const analyser = meterCtx.createAnalyser();
    analyser.fftSize = 64;
    src.connect(analyser);
    const data = new Uint8Array(analyser.frequencyBinCount);
    const tick = () => {
      analyser.getByteFrequencyData(data);
      let max = 0;
      for (const v of data) if (v > max) max = v;
      elRtcMeter.style.width = `${Math.round((max / 255) * 100)}%`;
      meterRaf = requestAnimationFrame(tick);
    };
    tick();
  } catch {}
}

function stopMeter() {
  if (meterRaf) cancelAnimationFrame(meterRaf);
  meterRaf = null;
  if (meterCtx) {
    meterCtx.close().catch(() => {});
    meterCtx = null;
  }
  elRtcMeter.style.width = '0%';
}

async function startWebRtc(mode = 'mic') {
  if (!window.isSecureContext) {
    showAlert('Canlı WebRTC ses aktarımı için HTTPS bağlantısı gereklidir.', 'warn');
    return;
  }
  stopWebRtc();

  const confirmed = window.confirm(
    mode === 'mic'
      ? 'Telefon mikrofonu izni istenecek ve ses doğrudan araç hoparlörlerine aktarılacak. Devam edilsin mi?'
      : 'Ekran/sekme sesi izni istenecek ve ses doğrudan araç hoparlörlerine aktarılacak. Devam edilsin mi?'
  );
  if (!confirmed) return;

  setRtcUi('connecting', 'İzin bekleniyor...');
  try {
    if (mode === 'display') {
      localStream = await navigator.mediaDevices.getDisplayMedia({ audio: true, video: true });
      // Drop video tracks; we only want audio
      for (const vt of localStream.getVideoTracks()) {
        vt.stop();
        localStream.removeTrack(vt);
      }
      if (localStream.getAudioTracks().length === 0) {
        throw new Error('Seçilen paylaşımda ses kaynağı bulunamadı.');
      }
    } else {
      localStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
    }
  } catch (err) {
    const msg =
      err?.name === 'NotAllowedError'
        ? 'Mikrofon/ses izni reddedildi. Tarayıcı ayarlarından izin verip tekrar deneyin.'
        : `Ses kaynağı başlatılamadı: ${err?.message || err}`;
    setRtcUi('error', msg);
    showAlert(msg, 'err');
    return;
  }

  for (const track of localStream.getAudioTracks()) {
    track.onended = () => {
      stopWebRtc('Ses kaynağı sona erdi.');
    };
  }

  startMeter(localStream);
  micMuted = false;
  elRtcMuteBtn.textContent = 'Sessize Al';

  pc = new RTCPeerConnection(RTC_CONFIG);
  for (const track of localStream.getAudioTracks()) {
    pc.addTrack(track, localStream);
  }
  pc.onicecandidate = (ev) => {
    if (ev.candidate) sendToCar('webrtc:ice', { candidate: ev.candidate });
  };
  pc.onconnectionstatechange = () => {
    const st = pc?.connectionState;
    if (st === 'connected') {
      setRtcUi('connected', 'Canlı ses araç hoparlörlerine aktarılıyor.');
      clearAlert();
    } else if (st === 'disconnected') {
      setRtcUi('error', 'WebRTC bağlantısı koptu. Durdurup yeniden başlatabilirsiniz.');
      showAlert('Canlı ses bağlantısı koptu. Yeniden bağlanmak için tekrar başlatın.', 'warn');
    } else if (st === 'failed') {
      setRtcUi('error', 'WebRTC bağlantısı kurulamadı. Aynı Wi-Fi ağında olduğunuzdan emin olun.');
    }
  };

  try {
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    setRtcUi('connecting', 'Araç ekranıyla bağlantı kuruluyor...');
    await sendToCar('webrtc:offer', { type: offer.type, sdp: offer.sdp });
  } catch (err) {
    setRtcUi('error', `WebRTC teklifi oluşturulamadı: ${err.message}`);
    stopWebRtc();
  }
}

function stopWebRtc(note = 'Canlı ses aktarımı kapalı.') {
  stopMeter();
  if (localStream) {
    for (const t of localStream.getTracks()) t.stop();
    localStream = null;
  }
  if (pc) {
    try { pc.close(); } catch {}
    pc = null;
    sendToCar('webrtc:hangup', null);
  }
  setRtcUi('idle', note);
}

// =========================================================================
// Event listeners
// =========================================================================
document.getElementById('btn-yt-send').addEventListener('click', () => {
  const url = elYtUrl.value.trim();
  if (!url) {
    showAlert('Lütfen geçerli bir YouTube bağlantısı yapıştırın.', 'warn');
    return;
  }
  clearAlert();
  sendToCar('youtube:load', { url });
});

document.getElementById('btn-toggle').addEventListener('click', () => sendToCar('media:toggle'));
document.getElementById('btn-fs').addEventListener('click', () => sendToCar('media:openFullscreen'));
elMuteBtn.addEventListener('click', () => {
  currentMuted = !currentMuted;
  sendToCar('media:mute', { muted: currentMuted });
});

elVolSlider.addEventListener('input', () => {
  const v = Number(elVolSlider.value);
  elVolPct.textContent = `${v}%`;
  sendToCar('media:volume', { volume: v });
});

elTrackSeek.addEventListener('input', () => {
  if (currentTrackDuration > 0) {
    sendToCar('media:seek', { seconds: (Number(elTrackSeek.value) / 100) * currentTrackDuration });
  }
});

document.getElementById('btn-track-clear').addEventListener('click', async () => {
  await fetch('/api/audio', { method: 'DELETE' }).catch(() => {});
  elTrackControls.classList.add('hidden');
  elUploadStatus.textContent = 'Ses dosyası kaldırıldı.';
});

document.getElementById('audio-file').addEventListener('change', async (ev) => {
  const file = ev.target.files?.[0];
  if (!file) return;
  if (file.size > 60 * 1024 * 1024) {
    showAlert('Ses dosyası en fazla 60 MB olabilir.', 'warn');
    return;
  }
  elUploadStatus.textContent = `Yükleniyor: ${file.name}...`;
  try {
    const resp = await fetch('/api/audio/upload', {
      method: 'POST',
      headers: {
        'Content-Type': file.type || 'audio/mpeg',
        'X-File-Name': encodeURIComponent(file.name),
        'X-Session-Id': sessionId,
      },
      body: file,
    });
    const data = await resp.json();
    if (!resp.ok) throw new Error(data.error || 'Yükleme başarısız.');
    elUploadStatus.textContent = `Araç hoparlörlerine gönderildi: ${file.name}`;
    elTrackName.textContent = file.name;
    elTrackControls.classList.remove('hidden');
    clearAlert();
  } catch (err) {
    elUploadStatus.textContent = '';
    showAlert(`Ses dosyası gönderilemedi: ${err.message}`, 'err');
  } finally {
    ev.target.value = '';
  }
});

document.getElementById('btn-reconnect').addEventListener('click', async () => {
  await fetchInfo();
  connectSse();
});

document.getElementById('btn-disconnect').addEventListener('click', async () => {
  stopWebRtc();
  if (es) {
    es.close();
    es = null;
  }
  setConnUi('err', 'Bağlantı kesildi');
  showAlert('Bağlantı kesildi. Tekrar bağlanmak için "Yeniden Bağlan" butonuna dokunun.', 'warn');
});

elRtcMicBtn.addEventListener('click', () => startWebRtc('mic'));
elRtcDisplayBtn.addEventListener('click', () => startWebRtc('display'));
elRtcStopBtn.addEventListener('click', () => stopWebRtc('Canlı ses aktarımı durduruldu.'));
elRtcMuteBtn.addEventListener('click', () => {
  if (!localStream) return;
  micMuted = !micMuted;
  for (const t of localStream.getAudioTracks()) t.enabled = !micMuted;
  elRtcMuteBtn.textContent = micMuted ? 'Sesi Aç' : 'Sessize Al';
});

// Boot
(async () => {
  await fetchInfo();
  connectSse();
})();
