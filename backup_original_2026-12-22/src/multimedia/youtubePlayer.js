/**
 * Official YouTube IFrame Player API wrapper for the EQE 350 MBUX multimedia screen.
 * Respects YouTube embedding rules and surfaces clear Turkish errors when videos are restricted.
 */

const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;

export function parseYouTubeVideoId(raw) {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  if (YOUTUBE_ID_RE.test(trimmed)) return trimmed;

  let url;
  try {
    url = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }

  const host = url.hostname.replace(/^(www\.|m\.|music\.)/, '').toLowerCase();
  if (host === 'youtu.be') {
    const seg = url.pathname.split('/').filter(Boolean)[0];
    return seg && YOUTUBE_ID_RE.test(seg) ? seg : null;
  }
  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const v = url.searchParams.get('v');
    if (v && YOUTUBE_ID_RE.test(v)) return v;
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts.length >= 2 && ['embed', 'shorts', 'live', 'v'].includes(parts[0])) {
      return YOUTUBE_ID_RE.test(parts[1]) ? parts[1] : null;
    }
  }
  return null;
}

const YT_ERROR_MESSAGES = {
  2: 'Geçersiz YouTube bağlantısı veya video kimliği.',
  5: 'Bu video HTML5 oynatıcısında oynatılamadı. Başka bir video deneyin.',
  100: 'Video bulunamadı. Silinmiş, gizli veya erişime kapatılmış olabilir.',
  101: 'Video sahibi bu içeriğin gömülü (uygulama içi) oynatılmasına izin vermiyor.',
  150: 'Video sahibi bu içeriğin gömülü (uygulama içi) oynatılmasına izin vermiyor.',
  153: 'YouTube oynatıcı kimlik doğrulaması reddedildi. Videoyu YouTube üzerinde açabilirsiniz.',
};

let apiLoadPromise = null;

function loadYouTubeApi() {
  if (window.YT && typeof window.YT.Player === 'function') {
    return Promise.resolve(window.YT);
  }
  if (apiLoadPromise) return apiLoadPromise;

  apiLoadPromise = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      apiLoadPromise = null;
      reject(new Error('YouTube API zaman aşımına uğradı. İnternet bağlantısını veya reklam engelleyiciyi kontrol edin.'));
    }, 12000);

    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      clearTimeout(timeout);
      if (typeof prevReady === 'function') prevReady();
      resolve(window.YT);
    };

    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.async = true;
    script.onerror = () => {
      clearTimeout(timeout);
      apiLoadPromise = null;
      reject(new Error('YouTube oynatıcısı yüklenemedi. İnternet bağlantısını kontrol edin.'));
    };
    document.head.appendChild(script);
  });

  return apiLoadPromise;
}

export class YouTubePlayerController {
  constructor(mountEl, { onStateChange, onError } = {}) {
    this.mountEl = mountEl;
    this.onStateChange = onStateChange;
    this.onError = onError;

    this.player = null;
    this.currentVideoId = null;
    this.title = '';
    this.isPlaying = false;
    this.volume = 75;
    this.muted = false;
    this.duration = 0;
    this.currentTime = 0;
    this.error = null;
    this.ready = false;
    this._playerHostId = `mbux-yt-host-${Math.random().toString(36).slice(2, 8)}`;
  }

  _emitState() {
    this.onStateChange?.({
      videoId: this.currentVideoId,
      title: this.title,
      isPlaying: this.isPlaying,
      volume: this.volume,
      muted: this.muted,
      duration: this.duration,
      currentTime: this.currentTime,
      ready: this.ready,
      error: this.error,
    });
  }

  _emitError(msg, code = null) {
    this.error = { message: msg, code, videoId: this.currentVideoId };
    this.isPlaying = false;
    this.onError?.(this.error);
    this._emitState();
  }

  async load(input) {
    const id = parseYouTubeVideoId(input);
    if (!id) {
      this._emitError('Geçerli bir YouTube bağlantısı girin (ör. youtube.com/watch?v=... veya youtu.be/...).', 'INVALID_URL');
      return false;
    }

    this.currentVideoId = id;
    this.error = null;
    this.title = `YouTube Video (${id})`;
    this._emitState();

    let YT;
    try {
      YT = await loadYouTubeApi();
    } catch (err) {
      this._emitError(err.message || 'YouTube API yüklenemedi.', 'API_LOAD_FAILED');
      return false;
    }

    // Ensure host div exists for YT.Player
    if (!this.player) {
      this.mountEl.innerHTML = `<div id="${this._playerHostId}"></div>`;
      try {
        this.player = new YT.Player(this._playerHostId, {
          width: '100%',
          height: '100%',
          videoId: id,
          playerVars: {
            autoplay: 1,
            playsinline: 1,
            rel: 0,
            modestbranding: 1,
            fs: 1,
            iv_load_policy: 3,
            origin: window.location.origin,
          },
          events: {
            onReady: (e) => {
              this.ready = true;
              this.error = null;
              e.target.setVolume(this.volume);
              if (this.muted) e.target.mute();
              else e.target.unMute();
              const data = e.target.getVideoData?.();
              if (data?.title) this.title = data.title;
              this.duration = e.target.getDuration?.() || 0;
              e.target.playVideo?.();
              this._emitState();
            },
            onStateChange: (e) => {
              const st = e.data;
              this.isPlaying = st === YT.PlayerState.PLAYING;
              const data = e.target.getVideoData?.();
              if (data?.title) this.title = data.title;
              this.duration = e.target.getDuration?.() || this.duration;
              this.currentTime = e.target.getCurrentTime?.() || this.currentTime;
              if (st === YT.PlayerState.PLAYING) this.error = null;
              this._emitState();
            },
            onError: (e) => {
              const code = e.data;
              const msg = YT_ERROR_MESSAGES[code] || `Video oynatılamadı (YouTube hata kodu: ${code}).`;
              this._emitError(msg, code);
            },
          },
        });
      } catch (err) {
        this._emitError(`Oynatıcı başlatılamadı: ${err.message}`, 'INIT_FAILED');
        return false;
      }
    } else if (this.ready && typeof this.player.loadVideoById === 'function') {
      this.error = null;
      this.player.loadVideoById(id);
      this.player.setVolume(this.volume);
      if (this.muted) this.player.mute();
      else this.player.unMute();
    }
    return true;
  }

  pollTime() {
    if (!this.player || !this.ready) return;
    try {
      this.currentTime = this.player.getCurrentTime?.() || 0;
      this.duration = this.player.getDuration?.() || 0;
      const data = this.player.getVideoData?.();
      if (data?.title && data.title !== this.title) this.title = data.title;
    } catch {
      // Ignore transient iframe state errors
    }
  }

  play() {
    if (this.player && this.ready) {
      this.player.playVideo?.();
    }
  }

  pause() {
    if (this.player && this.ready) {
      this.player.pauseVideo?.();
    }
  }

  toggle() {
    if (this.isPlaying) this.pause();
    else this.play();
  }

  seekTo(seconds) {
    if (this.player && this.ready && Number.isFinite(seconds)) {
      this.player.seekTo?.(Math.max(0, seconds), true);
      this.currentTime = Math.max(0, seconds);
      this._emitState();
    }
  }

  setVolume(pct) {
    this.volume = Math.max(0, Math.min(100, Math.round(pct)));
    if (this.player && this.ready) {
      this.player.setVolume?.(this.volume);
      if (this.volume > 0 && !this.muted) this.player.unMute?.();
    }
    this._emitState();
  }

  setMuted(muted) {
    this.muted = !!muted;
    if (this.player && this.ready) {
      if (this.muted) this.player.mute?.();
      else this.player.unMute?.();
    }
    this._emitState();
  }

  getExternalUrl() {
    return this.currentVideoId ? `https://www.youtube.com/watch?v=${this.currentVideoId}` : null;
  }

  stop() {
    if (this.player && this.ready) {
      try {
        this.player.stopVideo?.();
      } catch {}
    }
    this.isPlaying = false;
    this._emitState();
  }

  destroy() {
    if (this.player && typeof this.player.destroy === 'function') {
      try {
        this.player.destroy();
      } catch {}
    }
    this.player = null;
    this.ready = false;
    this.currentVideoId = null;
    this.isPlaying = false;
  }
}
