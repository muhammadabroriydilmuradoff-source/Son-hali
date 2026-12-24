import './multimedia.css';
import { renderQrToCanvas } from './qrCode.js';
import { CarAudioEngine, AUDIO_EQ_PRESETS } from './audioEngine.js';
import { YouTubePlayerController } from './youtubePlayer.js';
import { PhoneBridge } from './phoneBridge.js';

function formatTime(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export class MultimediaSystem {
  constructor({ onStateChange } = {}) {
    this.onStateChange = onStateChange;

    this.isOpen = false;
    this.isMinimized = false;
    this.isExpanded = false;
    this.activeTab = 'media'; // media | phone | audio
    this.activeSource = 'none'; // none | youtube | track | webrtc

    this.volume = 75;
    this.muted = false;
    this.webrtcNote = 'Canlı ses aktarımı kapalı. Telefon bağlandıktan sonra mikrofon veya ses izni ile başlatılabilir.';
    this.generalError = null;
    this.autoplayBlocked = false;
    this.carTelemetry = { speedKmh: 0, roadName: '', regionName: '', batteryPct: 96, gear: 'P' };
    this._statePushTimer = null;
    this._eqAnimTimer = null;

    this.audio = new CarAudioEngine({
      onTrackChange: () => this._onAudioTrackChange(),
      onError: (msg) => this._setError(msg),
      onAutoplayBlocked: (blocked) => {
        this.autoplayBlocked = blocked;
        this._renderAlerts();
      },
    });

    this._buildDom();
    this.yt = new YouTubePlayerController(this.elYtMount, {
      onStateChange: (st) => this._onYoutubeState(st),
      onError: (err) => this._renderYoutubeError(err),
    });

    this.bridge = new PhoneBridge({
      audioEngine: this.audio,
      onInfo: (info) => this._renderPairingInfo(info),
      onStatus: (st) => this._onBridgeStatus(st),
      onCommand: (type, payload) => this._handlePhoneCommand(type, payload),
      onWebRtcState: (state, note) => this._onWebRtcState(state, note),
    });

    this._bindEvents();
    this._detectBluetoothSupport();
    this.bridge.start();

    this._eqAnimTimer = setInterval(() => this._tickUi(), 120);
    this._statePushTimer = setInterval(() => this._pushCarStateToPhone(), 900);
  }

  _buildDom() {
    const panel = document.createElement('section');
    panel.id = 'mbux-panel';
    panel.className = 'mbux-panel hidden';
    panel.setAttribute('aria-label', 'EQE 350 Araç İçi Multimedya Sistemi');

    panel.innerHTML = `
      <div class="mbux-header">
        <div class="mbux-brand">
          <span class="mbux-star-dot" id="mbux-status-dot"></span>
          <div class="mbux-title-wrap">
            <div class="mbux-title">MBUX MULTİMEDYA</div>
            <div class="mbux-subtitle" id="mbux-head-sub">Telefon bekleniyor • Hazır</div>
          </div>
        </div>
        <div class="mbux-head-actions">
          <button class="mbux-icon-btn" id="mbux-expand-btn" title="Genişlet / Daralt">⤢</button>
          <button class="mbux-icon-btn" id="mbux-min-btn" title="Küçült (Ses devam eder)">−</button>
          <button class="mbux-icon-btn" id="mbux-close-btn" title="Gizle (U)">×</button>
        </div>
      </div>

      <div class="mbux-mini-strip">
        <div class="mbux-mini-meta">
          <div class="mbux-mini-title" id="mbux-mini-title">Medya Hazır</div>
          <div class="mbux-mini-sub" id="mbux-mini-sub">Açmak için sağdaki simgeye dokunun</div>
        </div>
        <button class="mbux-icon-btn" id="mbux-mini-play" title="Oynat / Duraklat">▶</button>
        <button class="mbux-icon-btn" id="mbux-mini-restore" title="Büyüt">□</button>
      </div>

      <div class="mbux-tabs">
        <button class="mbux-tab active" data-tab="media">YouTube & Medya</button>
        <button class="mbux-tab" data-tab="phone">Telefon QR</button>
        <button class="mbux-tab" data-tab="audio">Ses & Bluetooth</button>
      </div>

      <div class="mbux-body">
        <div id="mbux-global-alert" class="hidden"></div>

        <!-- TAB 1: MEDIA & YOUTUBE -->
        <div class="mbux-tab-pane" id="mbux-pane-media">
          <div class="mbux-url-row">
            <input
              type="text"
              id="mbux-yt-input"
              class="mbux-input"
              placeholder="YouTube bağlantısı yapıştır (youtu.be/... veya watch?v=...)"
              autocomplete="off"
              spellcheck="false"
            />
            <button class="mbux-btn mbux-btn-primary" id="mbux-yt-load">Oynat</button>
          </div>

          <div class="mbux-video-wrap" id="mbux-video-wrap">
            <div class="mbux-yt-mount" id="mbux-yt-mount"></div>
            <div class="mbux-video-placeholder" id="mbux-yt-placeholder">
              <strong>YouTube Araç Ekranı</strong>
              <span>Yukarıya bir YouTube linki yapıştırın veya telefonunuzdan QR ile gönderin.</span>
            </div>
          </div>

          <div id="mbux-yt-error" class="mbux-alert hidden"></div>

          <div class="mbux-controls-row">
            <button class="mbux-btn" id="mbux-play-btn">▶ Oynat</button>
            <button class="mbux-btn" id="mbux-mute-btn">🔊 Ses Açık</button>
            <button class="mbux-btn" id="mbux-yt-fs-btn" title="Video Tam Ekran">⛶ Tam Ekran</button>
            <button class="mbux-btn" id="mbux-stop-btn" title="Durdur">■</button>
          </div>

          <div class="mbux-now-card">
            <div class="mbux-now-head">
              <span class="mbux-now-source" id="mbux-now-source">KAYNAK: BEKLEMEDE</span>
              <div class="mbux-eq-bars" id="mbux-eq-bars"></div>
            </div>
            <div class="mbux-now-title" id="mbux-now-title">Oynatılan içerik yok</div>
            <div class="mbux-seek-row hidden" id="mbux-track-seek-row">
              <span id="mbux-time-cur">0:00</span>
              <input type="range" id="mbux-seek-slider" class="mbux-slider" min="0" max="100" value="0" />
              <span id="mbux-time-dur">0:00</span>
            </div>
          </div>
        </div>

        <!-- TAB 2: PHONE QR PAIRING -->
        <div class="mbux-tab-pane hidden-pane" id="mbux-pane-phone">
          <div class="mbux-qr-card">
            <div class="mbux-qr-box">
              <canvas id="mbux-qr-canvas" width="220" height="220"></canvas>
            </div>
            <div class="mbux-qr-meta">
              <span class="mbux-status-badge" id="mbux-phone-badge">● Bağlantı Bekleniyor</span>
              <div class="mbux-pair-code">Eşleşme Kodu: <strong id="mbux-pair-code">------</strong></div>
              <div class="mbux-url-text" id="mbux-pair-url">Adres yükleniyor...</div>
              <div id="mbux-phone-device" class="mbux-pair-code"></div>
            </div>
          </div>

          <div class="mbux-btn-row">
            <button class="mbux-btn mbux-btn-primary" id="mbux-copy-url-btn">Bağlantıyı Kopyala</button>
            <button class="mbux-btn" id="mbux-reconnect-btn">Yeniden Bağlan</button>
            <button class="mbux-btn" id="mbux-rotate-btn">Yeni QR</button>
            <button class="mbux-btn mbux-btn-danger" id="mbux-disconnect-btn">Bağlantıyı Kes</button>
          </div>

          <div class="mbux-alert info" id="mbux-phone-howto">
            <div><strong>Aynı Wi-Fi Ağında Eşleşme:</strong> Telefon kamerasıyla QR kodu okutun. Açılan sayfadan YouTube kontrolü yapabilir, müzik dosyası gönderebilir veya (HTTPS ile) canlı ses aktarabilirsiniz.</div>
          </div>

          <div class="mbux-alert warn hidden" id="mbux-https-note"></div>
        </div>

        <!-- TAB 3: AUDIO & BLUETOOTH -->
        <div class="mbux-tab-pane hidden-pane" id="mbux-pane-audio">
          <div class="mbux-now-card">
            <div class="mbux-now-source">KABİN SES PROFİLİ (WEB AUDIO)</div>
            <div class="mbux-eq-grid" id="mbux-eq-grid"></div>
          </div>

          <div class="mbux-now-card">
            <div class="mbux-now-head">
              <span class="mbux-now-source">CANLI SES AKTARIMI (WEBRTC)</span>
              <span class="mbux-status-badge" id="mbux-rtc-badge">Kapalı</span>
            </div>
            <div id="mbux-rtc-note" style="font-size:11.5px;color:#cbd5e1;line-height:1.4;"></div>
          </div>

          <div class="mbux-bt-card">
            <div class="mbux-bt-head">
              <span>Bluetooth Ses Durumu</span>
              <span class="mbux-status-badge warn" id="mbux-bt-badge">Kontrol ediliyor</span>
            </div>
            <div id="mbux-bt-text"></div>
            <div class="mbux-btn-row">
              <button class="mbux-btn mbux-btn-primary" id="mbux-goto-qr-btn">Wi-Fi QR Eşleşmeye Git</button>
            </div>
          </div>
        </div>
      </div>

      <div class="mbux-footer-vol">
        <button class="mbux-icon-btn" id="mbux-vol-icon" title="Sessize Al">🔊</button>
        <input type="range" id="mbux-vol-slider" class="mbux-slider" min="0" max="100" value="75" aria-label="Araç ses seviyesi" />
        <span class="mbux-vol-pct" id="mbux-vol-pct">75%</span>
      </div>
    `;

    document.body.appendChild(panel);
    this.panel = panel;

    this.elDot = panel.querySelector('#mbux-status-dot');
    this.elHeadSub = panel.querySelector('#mbux-head-sub');
    this.elMiniTitle = panel.querySelector('#mbux-mini-title');
    this.elMiniSub = panel.querySelector('#mbux-mini-sub');
    this.elMiniPlay = panel.querySelector('#mbux-mini-play');
    this.elGlobalAlert = panel.querySelector('#mbux-global-alert');

    this.elYtInput = panel.querySelector('#mbux-yt-input');
    this.elYtMount = panel.querySelector('#mbux-yt-mount');
    this.elYtWrap = panel.querySelector('#mbux-video-wrap');
    this.elYtPlaceholder = panel.querySelector('#mbux-yt-placeholder');
    this.elYtError = panel.querySelector('#mbux-yt-error');

    this.elPlayBtn = panel.querySelector('#mbux-play-btn');
    this.elMuteBtn = panel.querySelector('#mbux-mute-btn');
    this.elNowSource = panel.querySelector('#mbux-now-source');
    this.elNowTitle = panel.querySelector('#mbux-now-title');
    this.elTrackSeekRow = panel.querySelector('#mbux-track-seek-row');
    this.elSeekSlider = panel.querySelector('#mbux-seek-slider');
    this.elTimeCur = panel.querySelector('#mbux-time-cur');
    this.elTimeDur = panel.querySelector('#mbux-time-dur');

    this.elQrCanvas = panel.querySelector('#mbux-qr-canvas');
    this.elPhoneBadge = panel.querySelector('#mbux-phone-badge');
    this.elPairCode = panel.querySelector('#mbux-pair-code');
    this.elPairUrl = panel.querySelector('#mbux-pair-url');
    this.elPhoneDevice = panel.querySelector('#mbux-phone-device');
    this.elHttpsNote = panel.querySelector('#mbux-https-note');

    this.elRtcBadge = panel.querySelector('#mbux-rtc-badge');
    this.elRtcNote = panel.querySelector('#mbux-rtc-note');
    this.elBtBadge = panel.querySelector('#mbux-bt-badge');
    this.elBtText = panel.querySelector('#mbux-bt-text');

    this.elVolSlider = panel.querySelector('#mbux-vol-slider');
    this.elVolPct = panel.querySelector('#mbux-vol-pct');
    this.elVolIcon = panel.querySelector('#mbux-vol-icon');
    this.elHudBtn = document.getElementById('hud-mbux-btn');

    // Build EQ bars
    const eqBarsEl = panel.querySelector('#mbux-eq-bars');
    this.eqBarEls = [];
    for (let i = 0; i < 10; i++) {
      const b = document.createElement('span');
      b.className = 'mbux-eq-bar';
      eqBarsEl.appendChild(b);
      this.eqBarEls.push(b);
    }

    // Build EQ preset buttons
    const eqGrid = panel.querySelector('#mbux-eq-grid');
    for (const [id, preset] of Object.entries(AUDIO_EQ_PRESETS)) {
      const btn = document.createElement('button');
      btn.className = `mbux-eq-btn${id === this.audio.eqPreset ? ' active' : ''}`;
      btn.dataset.eq = id;
      btn.textContent = preset.label;
      btn.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.setEqPreset(id);
        for (const el of eqGrid.querySelectorAll('.mbux-eq-btn')) {
          el.classList.toggle('active', el.dataset.eq === id);
        }
      });
      eqGrid.appendChild(btn);
    }

    this.elRtcNote.textContent = this.webrtcNote;
  }

  _bindEvents() {
    this.elHudBtn?.addEventListener('click', () => this.toggle());

    this.panel.querySelector('#mbux-close-btn').addEventListener('click', () => this.setOpen(false));
    this.panel.querySelector('#mbux-min-btn').addEventListener('click', () => this.setMinimized(true));
    this.panel.querySelector('#mbux-mini-restore').addEventListener('click', () => this.setMinimized(false));
    this.panel.querySelector('#mbux-expand-btn').addEventListener('click', () => {
      this.isExpanded = !this.isExpanded;
      this.panel.classList.toggle('expanded', this.isExpanded);
    });

    for (const btn of this.panel.querySelectorAll('.mbux-tab')) {
      btn.addEventListener('click', () => this.setTab(btn.dataset.tab));
    }

    // YouTube load
    const loadFromInput = async () => {
      this.audio.unlock();
      const val = this.elYtInput.value.trim();
      if (!val) {
        this._renderYoutubeError({ message: 'Lütfen bir YouTube bağlantısı yapıştırın.' });
        return;
      }
      await this.loadYouTube(val);
    };
    this.panel.querySelector('#mbux-yt-load').addEventListener('click', loadFromInput);
    this.elYtInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        loadFromInput();
      }
    });

    // Transport
    this.elPlayBtn.addEventListener('click', () => this.togglePlayPause());
    this.elMiniPlay.addEventListener('click', () => this.togglePlayPause());
    this.elMuteBtn.addEventListener('click', () => this.setMuted(!this.muted));
    this.elVolIcon.addEventListener('click', () => this.setMuted(!this.muted));
    this.panel.querySelector('#mbux-stop-btn').addEventListener('click', () => this.stopAll());

    this.panel.querySelector('#mbux-yt-fs-btn').addEventListener('click', () => this.requestVideoFullscreen());

    this.elVolSlider.addEventListener('input', () => {
      this.audio.unlock();
      this.setVolume(Number(this.elVolSlider.value));
    });

    this.elSeekSlider.addEventListener('input', () => {
      const st = this.audio.getTrackState();
      if (st.duration > 0) {
        this.audio.seekTrack((Number(this.elSeekSlider.value) / 100) * st.duration);
      }
    });

    // Phone controls
    this.panel.querySelector('#mbux-copy-url-btn').addEventListener('click', async () => {
      const url = this.bridge.info?.preferredPhoneUrl;
      if (!url) return;
      try {
        await navigator.clipboard.writeText(url);
        this._flashAlert('Bağlantı adresi panoya kopyalandı.', 'ok');
      } catch {
        this._flashAlert(`Adres: ${url}`, 'info');
      }
    });

    this.panel.querySelector('#mbux-reconnect-btn').addEventListener('click', async () => {
      this._flashAlert('Eşleşme sunucusuna yeniden bağlanılıyor...', 'info');
      await this.bridge.reconnect();
    });

    this.panel.querySelector('#mbux-rotate-btn').addEventListener('click', async () => {
      const info = await this.bridge.rotateSession();
      if (info) this._flashAlert(`Yeni eşleşme kodu oluşturuldu: ${info.sessionId}`, 'ok');
    });

    this.panel.querySelector('#mbux-disconnect-btn').addEventListener('click', async () => {
      await this.bridge.disconnectPhone();
      this._flashAlert('Telefon bağlantısı kesildi.', 'warn');
    });

    this.panel.querySelector('#mbux-goto-qr-btn').addEventListener('click', () => {
      this.setTab('phone');
    });
  }

  _detectBluetoothSupport() {
    const hasWebBt = typeof navigator !== 'undefined' && 'bluetooth' in navigator;
    if (hasWebBt) {
      this.elBtBadge.textContent = 'Ses Desteklenmiyor';
      this.elBtBadge.className = 'mbux-status-badge warn';
      this.elBtText.innerHTML =
        'Tarayıcıda <strong>Web Bluetooth API</strong> mevcut, ancak bu standart yalnızca düşük enerjili sensör/BLE cihazları içindir. ' +
        'Telefon müziğini araç hoparlörüne aktarmak için gereken <strong>A2DP / HFP ses profillerini tarayıcılar desteklemez</strong>. ' +
        'Gerçek Bluetooth ses aktarımı için yerel Android/iOS uygulaması veya Windows/macOS işletim sistemi Bluetooth ses alıcısı gerekir. ' +
        'Web sürümünde çalışan en iyi alternatif olarak <strong>Wi-Fi QR Eşleşme + Müzik Aktarımı / WebRTC</strong> uygulanmıştır.';
    } else {
      this.elBtBadge.textContent = 'Tarayıcıda Yok';
      this.elBtBadge.className = 'mbux-status-badge err';
      this.elBtText.innerHTML =
        'Bu tarayıcı Web Bluetooth API sunmuyor ve web platformu zaten <strong>Bluetooth telefon sesi aktarımını (A2DP)</strong> desteklemez. ' +
        'Gerçek Bluetooth için yerel Android/iOS uygulaması veya işletim sistemi Bluetooth alıcısı gereklidir. ' +
        'Aynı Wi-Fi üzerinden çalışan <strong>QR Eşleşme + WebRTC / Müzik Aktarımı</strong> seçeneğini kullanabilirsiniz.';
    }
  }

  setOpen(open) {
    this.isOpen = !!open;
    this.panel.classList.toggle('hidden', !this.isOpen);
    if (this.isOpen) {
      this.audio.unlock();
      this.isMinimized = false;
      this.panel.classList.remove('minimized');
    }
    this.elHudBtn?.classList.toggle('active-btn', this.isOpen);
  }

  toggle() {
    if (!this.isOpen) this.setOpen(true);
    else if (this.isMinimized) this.setMinimized(false);
    else this.setOpen(false);
  }

  setMinimized(min) {
    this.isMinimized = !!min;
    this.panel.classList.toggle('minimized', this.isMinimized);
    // Keep YouTube iframe alive offscreen if minimized while active
    const mediaPane = this.panel.querySelector('#mbux-pane-media');
    if (this.isMinimized) {
      mediaPane.classList.remove('hidden-pane');
      mediaPane.classList.add('yt-inactive');
    } else if (this.activeTab === 'media') {
      mediaPane.classList.remove('yt-inactive', 'hidden-pane');
    }
  }

  setTab(tab) {
    this.activeTab = tab;
    for (const btn of this.panel.querySelectorAll('.mbux-tab')) {
      btn.classList.toggle('active', btn.dataset.tab === tab);
    }
    const panes = {
      media: this.panel.querySelector('#mbux-pane-media'),
      phone: this.panel.querySelector('#mbux-pane-phone'),
      audio: this.panel.querySelector('#mbux-pane-audio'),
    };
    for (const [k, el] of Object.entries(panes)) {
      if (k === 'media') {
        // Never display:none the YouTube iframe when a video is loaded (keeps audio alive)
        if (tab === 'media') {
          el.classList.remove('yt-inactive', 'hidden-pane');
        } else {
          el.classList.remove('hidden-pane');
          el.classList.add('yt-inactive');
        }
      } else {
        el.classList.toggle('hidden-pane', k !== tab);
      }
    }
  }

  async loadYouTube(urlOrId) {
    // Pause local track if switching to YouTube
    this.audio.pauseTrack();
    this.activeSource = 'youtube';
    this.elYtPlaceholder.classList.add('hidden');
    this.elYtError.classList.add('hidden');
    this.elYtInput.value = urlOrId;
    await this.yt.load(urlOrId);
    this._syncTransportUi();
    this._pushCarStateToPhone();
  }

  togglePlayPause() {
    this.audio.unlock();
    if (this.activeSource === 'youtube') {
      this.yt.toggle();
    } else if (this.activeSource === 'track' || this.audio.trackMeta) {
      this.activeSource = 'track';
      this.audio.toggleTrack();
    } else if (this.yt.currentVideoId) {
      this.activeSource = 'youtube';
      this.yt.toggle();
    }
    this._syncTransportUi();
  }

  stopAll() {
    this.yt.stop();
    this.audio.pauseTrack();
    this.audio.seekTrack(0);
    if (this.bridge.webrtcState === 'connected') {
      this.bridge.closeWebRtc();
    }
    this.activeSource = 'none';
    this._syncTransportUi();
    this._pushCarStateToPhone();
  }

  setVolume(pct) {
    this.volume = Math.max(0, Math.min(100, Math.round(pct)));
    this.elVolSlider.value = String(this.volume);
    this.elVolPct.textContent = `${this.volume}%`;
    this.audio.setVolume(this.volume);
    this.yt.setVolume(this.volume);
    this._syncMuteIcon();
    this._pushCarStateToPhone();
  }

  setMuted(muted) {
    this.muted = !!muted;
    this.audio.setMuted(this.muted);
    this.yt.setMuted(this.muted);
    this._syncMuteIcon();
    this._pushCarStateToPhone();
  }

  _syncMuteIcon() {
    const icon = this.muted || this.volume === 0 ? '🔇' : this.volume < 45 ? '🔉' : '🔊';
    this.elVolIcon.textContent = icon;
    this.elMuteBtn.textContent = this.muted ? '🔇 Sessiz' : '🔊 Ses Açık';
  }

  requestVideoFullscreen() {
    if (!document.fullscreenElement) {
      this.elYtWrap.requestFullscreen?.().catch(() => {
        // Fallback: expand the panel itself
        this.isExpanded = true;
        this.panel.classList.add('expanded');
      });
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }

  _onYoutubeState(st) {
    if (st.videoId) {
      this.elYtPlaceholder.classList.add('hidden');
      if (st.isPlaying || this.activeSource === 'none') {
        this.activeSource = 'youtube';
      }
    }
    if (!st.error) {
      this.elYtError.classList.add('hidden');
    }
    this._syncTransportUi();
    this._pushCarStateToPhone();
  }

  _renderYoutubeError(err) {
    if (!err) {
      this.elYtError.classList.add('hidden');
      return;
    }
    const extUrl = err.videoId ? `https://www.youtube.com/watch?v=${err.videoId}` : null;
    this.elYtError.className = 'mbux-alert';
    this.elYtError.innerHTML =
      `<div><strong>YouTube Hatası:</strong> ${err.message}</div>` +
      (extUrl ? `<a href="${extUrl}" target="_blank" rel="noopener noreferrer">Videoyu YouTube'da Aç ↗</a>` : '');
    this.elYtError.classList.remove('hidden');
    this._syncTransportUi();
  }

  _onAudioTrackChange() {
    const tr = this.audio.getTrackState();
    if (tr.meta && tr.playing) {
      this.yt.pause();
      this.activeSource = 'track';
    }
    this._syncTransportUi();
    this._pushCarStateToPhone();
  }

  _onWebRtcState(state, note) {
    this.webrtcNote = note || '';
    this.elRtcNote.textContent = this.webrtcNote;
    const labels = {
      idle: ['Kapalı', 'mbux-status-badge'],
      connecting: ['Bağlanıyor...', 'mbux-status-badge warn'],
      connected: ['Canlı Ses Aktif', 'mbux-status-badge ok'],
      disconnected: ['Bağlantı Koptu', 'mbux-status-badge err'],
      failed: ['Hata', 'mbux-status-badge err'],
    };
    const [txt, cls] = labels[state] || labels.idle;
    this.elRtcBadge.textContent = txt;
    this.elRtcBadge.className = cls;

    if (state === 'connected') {
      this.activeSource = 'webrtc';
    } else if (state === 'disconnected' || state === 'failed') {
      this._setError(this.webrtcNote);
    }
    this._syncTransportUi();
    this._pushCarStateToPhone();
  }

  _renderPairingInfo(info) {
    if (!info) return;
    this.elPairCode.textContent = info.sessionId || '------';
    const url = info.preferredPhoneUrl || info.httpPhoneUrl;
    this.elPairUrl.textContent = url || '';

    try {
      renderQrToCanvas(this.elQrCanvas, url, { scale: 6, margin: 2 });
    } catch (err) {
      this.elPairUrl.textContent = `QR oluşturulamadı: ${err.message}`;
    }

    if (!info.httpsEnabled) {
      this.elHttpsNote.innerHTML =
        `<strong>Canlı Mikrofon (WebRTC) Notu:</strong> ${info.httpsStatusNote}`;
      this.elHttpsNote.classList.remove('hidden');
    } else {
      this.elHttpsNote.classList.add('hidden');
    }
  }

  _onBridgeStatus(st) {
    const connected = st.phoneConnected;
    this.elDot.className = `mbux-star-dot${connected ? ' connected' : st.sseState === 'error' ? ' error' : ''}`;
    this.elHudBtn?.classList.toggle('phone-linked', connected);

    if (connected) {
      const name = st.phoneInfo?.name || 'Telefon';
      this.elHeadSub.textContent = `${name} bağlı • Wi-Fi`;
      this.elPhoneBadge.textContent = '● Bağlandı';
      this.elPhoneBadge.className = 'mbux-status-badge ok';
      this.elPhoneDevice.innerHTML = `Cihaz: <strong>${name}</strong>`;
      this.generalError = null;
    } else if (st.sseState === 'reconnecting') {
      this.elHeadSub.textContent = 'Yeniden bağlanılıyor...';
      this.elPhoneBadge.textContent = '● Yeniden Bağlanıyor';
      this.elPhoneBadge.className = 'mbux-status-badge warn';
      this.elPhoneDevice.textContent = '';
    } else if (st.sseState === 'static') {
      this.elHeadSub.textContent = 'YouTube & EQ hazır • QR sunucusuz';
      this.elPhoneBadge.textContent = '● Statik Sürüm';
      this.elPhoneBadge.className = 'mbux-status-badge warn';
      this.elPairUrl.textContent = 'Telefon QR eşleşmesi için Node.js sunucusu (npm start) gereklidir.';
      this.elPhoneDevice.textContent = '';
    } else if (st.sseState === 'error') {
      this.elHeadSub.textContent = 'Sunucu hatası';
      this.elPhoneBadge.textContent = '● Bağlantı Hatası';
      this.elPhoneBadge.className = 'mbux-status-badge err';
      this.elPhoneDevice.textContent = '';
    } else {
      this.elHeadSub.textContent = 'Telefon bekleniyor • QR hazır';
      this.elPhoneBadge.textContent = '● Bekleniyor';
      this.elPhoneBadge.className = 'mbux-status-badge';
      this.elPhoneDevice.textContent = '';
    }

    if (st.lastError) this._setError(st.lastError);
    else this._renderAlerts();
  }

  async _handlePhoneCommand(type, payload) {
    this.audio.unlock();
    switch (type) {
      case 'youtube:load':
        if (payload?.url) {
          if (!this.isOpen) this.setOpen(true);
          this.setTab('media');
          await this.loadYouTube(payload.url);
          this._flashAlert('Telefondan YouTube bağlantısı alındı.', 'ok');
        }
        break;
      case 'media:play':
        if (this.activeSource === 'youtube') this.yt.play();
        else if (this.audio.trackMeta) this.audio.playTrack();
        break;
      case 'media:pause':
        if (this.activeSource === 'youtube') this.yt.pause();
        else this.audio.pauseTrack();
        break;
      case 'media:toggle':
        this.togglePlayPause();
        break;
      case 'media:volume':
        if (typeof payload?.volume === 'number') this.setVolume(payload.volume);
        break;
      case 'media:mute':
        this.setMuted(Boolean(payload?.muted));
        break;
      case 'media:seek':
        if (typeof payload?.seconds === 'number') {
          if (this.activeSource === 'track') this.audio.seekTrack(payload.seconds);
          else if (this.activeSource === 'youtube') this.yt.seekTo(payload.seconds);
        }
        break;
      case 'media:openFullscreen':
        if (!this.isOpen) this.setOpen(true);
        this.setTab('media');
        this.requestVideoFullscreen();
        break;
      case 'audio:trackReady':
        if (payload?.url) {
          this.yt.pause();
          this.activeSource = 'track';
          await this.audio.loadTrack(payload, true);
          this._flashAlert(`Telefondan ses alındı: ${payload.name}`, 'ok');
          this._syncTransportUi();
        }
        break;
      case 'audio:trackClear':
        this.audio.clearTrack();
        if (this.activeSource === 'track') this.activeSource = 'none';
        this._syncTransportUi();
        break;
      default:
        break;
    }
  }

  _setError(msg) {
    this.generalError = msg;
    this._renderAlerts();
  }

  _flashAlert(msg, kind = 'info') {
    this.elGlobalAlert.className = `mbux-alert ${kind}`;
    this.elGlobalAlert.innerHTML = `<div>${msg}</div>`;
    this.elGlobalAlert.classList.remove('hidden');
    clearTimeout(this._alertTimer);
    this._alertTimer = setTimeout(() => {
      if (!this.generalError && !this.autoplayBlocked) {
        this.elGlobalAlert.classList.add('hidden');
      } else {
        this._renderAlerts();
      }
    }, 4500);
  }

  _renderAlerts() {
    if (this.autoplayBlocked) {
      this.elGlobalAlert.className = 'mbux-alert warn';
      this.elGlobalAlert.innerHTML =
        '<div>Tarayıcı otomatik sesi engelledi. Araç hoparlörlerini açmak için tıklayın:</div>' +
        '<button class="mbux-btn mbux-btn-primary" id="mbux-unlock-audio-btn">Sesi Etkinleştir</button>';
      this.elGlobalAlert.classList.remove('hidden');
      this.elGlobalAlert.querySelector('#mbux-unlock-audio-btn')?.addEventListener('click', () => {
        this.audio.unlock();
        if (this.audio.trackMeta) this.audio.playTrack();
      });
      return;
    }
    if (this.generalError) {
      this.elGlobalAlert.className = 'mbux-alert';
      this.elGlobalAlert.innerHTML = `<div>${this.generalError}</div>`;
      this.elGlobalAlert.classList.remove('hidden');
      return;
    }
    this.elGlobalAlert.classList.add('hidden');
  }

  _syncTransportUi() {
    const tr = this.audio.getTrackState();
    let srcLabel = 'BEKLEMEDE';
    let title = 'Oynatılan içerik yok';
    let playing = false;

    if (this.activeSource === 'webrtc' || this.bridge.webrtcState === 'connected') {
      srcLabel = 'CANLI WEBRTC SES';
      title = this.bridge.phoneInfo?.name ? `${this.bridge.phoneInfo.name} (Canlı)` : 'Telefon Canlı Ses';
      playing = this.bridge.webrtcState === 'connected';
    } else if (this.activeSource === 'youtube' && this.yt.currentVideoId) {
      srcLabel = 'YOUTUBE';
      title = this.yt.title || `YouTube (${this.yt.currentVideoId})`;
      playing = this.yt.isPlaying;
    } else if (tr.meta) {
      srcLabel = 'WI-FI MÜZİK';
      title = tr.meta.name;
      playing = tr.playing;
    }

    this.elNowSource.textContent = `KAYNAK: ${srcLabel}`;
    this.elNowTitle.textContent = title;
    this.elPlayBtn.textContent = playing ? '⏸ Duraklat' : '▶ Oynat';
    this.elMiniPlay.textContent = playing ? '⏸' : '▶';
    this.elMiniTitle.textContent = title;
    this.elMiniSub.textContent = `${srcLabel} • ${this.muted ? 'Sessiz' : '%' + this.volume}`;

    const showSeek = this.activeSource === 'track' && tr.meta;
    this.elTrackSeekRow.classList.toggle('hidden', !showSeek);
  }

  _tickUi() {
    if (this.activeSource === 'youtube') this.yt.pollTime();

    const tr = this.audio.getTrackState();
    if (this.activeSource === 'track' && tr.duration > 0) {
      this.elTimeCur.textContent = formatTime(tr.currentTime);
      this.elTimeDur.textContent = formatTime(tr.duration);
      this.elSeekSlider.value = String(Math.round((tr.currentTime / tr.duration) * 100));
    }

    // Update live EQ analyser bars (or subtle rhythmic indicator when YouTube is active since YT is cross-origin)
    const bars = this.audio.getBars(10);
    const hasLiveAudio = this.audio.trackPlaying || this.bridge.webrtcState === 'connected';
    const ytPlaying = this.activeSource === 'youtube' && this.yt.isPlaying;
    const t = performance.now() * 0.006;

    for (let i = 0; i < this.eqBarEls.length; i++) {
      let v = 0.08;
      if (hasLiveAudio) {
        v = Math.max(0.12, bars[i]);
      } else if (ytPlaying) {
        v = 0.22 + 0.55 * Math.abs(Math.sin(t + i * 0.65) * Math.cos(t * 0.43 + i * 0.3));
      }
      this.eqBarEls[i].style.height = `${Math.round(4 + v * 14)}px`;
    }
  }

  updateTelemetry(info) {
    this.carTelemetry = info;
  }

  _pushCarStateToPhone() {
    if (!this.bridge.phoneConnected) return;
    const tr = this.audio.getTrackState();
    this.bridge.sendToPhone('car:state', {
      activeSource: this.activeSource,
      youtube: {
        videoId: this.yt.currentVideoId,
        title: this.yt.title,
        isPlaying: this.yt.isPlaying,
        currentTime: this.yt.currentTime,
        duration: this.yt.duration,
        error: this.yt.error?.message || null,
      },
      track: tr.meta
        ? {
            name: tr.meta.name,
            playing: tr.playing,
            currentTime: tr.currentTime,
            duration: tr.duration,
          }
        : null,
      webrtcState: this.bridge.webrtcState,
      volume: this.volume,
      muted: this.muted,
      car: this.carTelemetry,
    });
  }

  /** State fed into the 3D cockpit MBUX screen canvas texture. */
  getCockpitState() {
    const tr = this.audio.getTrackState();
    let title = 'Medya Hazır';
    let sourceLabel = 'MBUX';
    let isPlaying = false;

    if (this.bridge.webrtcState === 'connected') {
      sourceLabel = 'WEBRTC';
      title = this.bridge.phoneInfo?.name || 'Telefon Canlı Ses';
      isPlaying = true;
    } else if (this.activeSource === 'youtube' && this.yt.currentVideoId) {
      sourceLabel = 'YOUTUBE';
      title = this.yt.title || 'YouTube Video';
      isPlaying = this.yt.isPlaying;
    } else if (tr.meta) {
      sourceLabel = 'WI-FI SES';
      title = tr.meta.name;
      isPlaying = tr.playing;
    }

    const level = this.audio.trackPlaying || this.bridge.webrtcState === 'connected'
      ? this.audio.getLevel()
      : (this.yt.isPlaying ? 0.45 : 0);

    return {
      phoneConnected: this.bridge.phoneConnected,
      phoneName: this.bridge.phoneInfo?.name || '',
      sourceLabel,
      title,
      isPlaying,
      volume: this.volume,
      muted: this.muted,
      audioLevel: level,
      bars: this.audio.getBars(8),
    };
  }
}
