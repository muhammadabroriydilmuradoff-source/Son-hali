/**
 * Unified Web Audio speaker engine for the EQE 350 simulator.
 * Routes both WebRTC live phone audio streams and LAN-streamed music files
 * through a master gain stage, cabin EQ presets, and real-time frequency analyser.
 */

const EQ_PRESETS = {
  balanced: { label: 'Dengeli', low: 1.5, mid: 0, high: 1.0 },
  bass: { label: 'Bas Boost', low: 6.5, mid: -1.0, high: 1.5 },
  vocal: { label: 'Vokal Net', low: -1.5, mid: 4.0, high: 2.0 },
  cabin: { label: 'EQE Kabin', low: 3.5, mid: 1.0, high: 2.5 },
};

export const AUDIO_EQ_PRESETS = EQ_PRESETS;

export class CarAudioEngine {
  constructor({ onTrackChange, onError, onAutoplayBlocked } = {}) {
    this.onTrackChange = onTrackChange;
    this.onError = onError;
    this.onAutoplayBlocked = onAutoplayBlocked;

    this.ctx = null;
    this.masterGain = null;
    this.lowFilter = null;
    this.midFilter = null;
    this.highFilter = null;
    this.analyser = null;
    this.freqData = null;

    this.volume = 0.75;
    this.muted = false;
    this.eqPreset = 'cabin';

    // WebRTC live remote audio sink
    this.rtcAudioEl = document.createElement('audio');
    this.rtcAudioEl.autoplay = true;
    this.rtcAudioEl.playsInline = true;
    this.rtcAudioEl.muted = false;
    this.rtcSourceNode = null;
    this.rtcStream = null;
    this.rtcActive = false;

    // LAN uploaded audio file player
    this.trackAudioEl = document.createElement('audio');
    this.trackAudioEl.preload = 'metadata';
    this.trackAudioEl.playsInline = true;
    this.trackAudioEl.crossOrigin = 'anonymous';
    this.trackSourceNode = null;
    this.trackMeta = null;
    this.trackPlaying = false;

    this.autoplayBlocked = false;
    this._bindTrackEvents();
  }

  _bindTrackEvents() {
    this.trackAudioEl.addEventListener('play', () => {
      this.trackPlaying = true;
      this.onTrackChange?.(this.getTrackState());
    });
    this.trackAudioEl.addEventListener('pause', () => {
      this.trackPlaying = false;
      this.onTrackChange?.(this.getTrackState());
    });
    this.trackAudioEl.addEventListener('ended', () => {
      this.trackPlaying = false;
      this.onTrackChange?.(this.getTrackState());
    });
    this.trackAudioEl.addEventListener('loadedmetadata', () => {
      this.onTrackChange?.(this.getTrackState());
    });
    this.trackAudioEl.addEventListener('error', () => {
      this.trackPlaying = false;
      if (this.trackMeta) {
        this.onError?.('Ses dosyası oynatılamadı. Format tarayıcı tarafından desteklenmiyor olabilir.');
      }
      this.onTrackChange?.(this.getTrackState());
    });
  }

  ensureContext() {
    if (this.ctx) return this.ctx;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) {
      this.onError?.('Bu tarayıcı Web Audio API desteklemiyor.');
      return null;
    }

    const ctx = new AudioCtx();
    const low = ctx.createBiquadFilter();
    low.type = 'lowshelf';
    low.frequency.value = 110;

    const mid = ctx.createBiquadFilter();
    mid.type = 'peaking';
    mid.frequency.value = 1200;
    mid.Q.value = 1.0;

    const high = ctx.createBiquadFilter();
    high.type = 'highshelf';
    high.frequency.value = 5200;

    const gain = ctx.createGain();
    gain.gain.value = this.muted ? 0 : this.volume;

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 128;
    analyser.smoothingTimeConstant = 0.78;

    low.connect(mid);
    mid.connect(high);
    high.connect(gain);
    gain.connect(analyser);
    analyser.connect(ctx.destination);

    this.ctx = ctx;
    this.lowFilter = low;
    this.midFilter = mid;
    this.highFilter = high;
    this.masterGain = gain;
    this.analyser = analyser;
    this.freqData = new Uint8Array(analyser.frequencyBinCount);
    this.setEqPreset(this.eqPreset);
    return ctx;
  }

  async unlock() {
    const ctx = this.ensureContext();
    if (!ctx) return false;
    try {
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      this.autoplayBlocked = false;
      this.onAutoplayBlocked?.(false);
      // Also retry playback of active media elements if previously blocked
      if (this.rtcStream && this.rtcAudioEl.paused) {
        this.rtcAudioEl.play().catch(() => {});
      }
      return true;
    } catch {
      return false;
    }
  }

  setVolume(pct) {
    this.volume = Math.max(0, Math.min(1, pct / 100));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.03);
    }
    this.trackAudioEl.volume = this.muted ? 0 : this.volume;
    this.rtcAudioEl.volume = this.muted ? 0 : this.volume;
  }

  setMuted(muted) {
    this.muted = !!muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.03);
    }
    this.trackAudioEl.muted = this.muted;
    this.rtcAudioEl.muted = this.muted;
  }

  setEqPreset(id) {
    const p = EQ_PRESETS[id] || EQ_PRESETS.balanced;
    this.eqPreset = EQ_PRESETS[id] ? id : 'balanced';
    if (this.lowFilter && this.midFilter && this.highFilter && this.ctx) {
      const t = this.ctx.currentTime;
      this.lowFilter.gain.setTargetAtTime(p.low, t, 0.06);
      this.midFilter.gain.setTargetAtTime(p.mid, t, 0.06);
      this.highFilter.gain.setTargetAtTime(p.high, t, 0.06);
    }
  }

  attachRemoteStream(stream) {
    this.detachRemoteStream();
    const ctx = this.ensureContext();
    this.rtcStream = stream;
    this.rtcActive = true;

    // Chrome bug workaround: keep hidden <audio> bound to stream so WebRTC keeps pulling packets
    this.rtcAudioEl.srcObject = stream;
    if (ctx && this.lowFilter) {
      try {
        this.rtcSourceNode = ctx.createMediaStreamSource(stream);
        this.rtcSourceNode.connect(this.lowFilter);
        // Silence direct element output so we don't double-play (AudioContext handles output + EQ)
        this.rtcAudioEl.muted = true;
      } catch {
        // Fallback: play directly via <audio> element
        this.rtcAudioEl.muted = this.muted;
        this.rtcAudioEl.volume = this.muted ? 0 : this.volume;
      }
    } else {
      this.rtcAudioEl.muted = this.muted;
      this.rtcAudioEl.volume = this.muted ? 0 : this.volume;
    }

    this.rtcAudioEl.play().catch(() => {
      this.autoplayBlocked = true;
      this.onAutoplayBlocked?.(true);
    });
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {
        this.autoplayBlocked = true;
        this.onAutoplayBlocked?.(true);
      });
    }
  }

  detachRemoteStream() {
    if (this.rtcSourceNode) {
      try {
        this.rtcSourceNode.disconnect();
      } catch {}
      this.rtcSourceNode = null;
    }
    this.rtcAudioEl.srcObject = null;
    this.rtcStream = null;
    this.rtcActive = false;
  }

  async loadTrack(meta, autoPlay = true) {
    const ctx = this.ensureContext();
    if (ctx && !this.trackSourceNode) {
      try {
        this.trackSourceNode = ctx.createMediaElementSource(this.trackAudioEl);
        this.trackSourceNode.connect(this.lowFilter);
      } catch {
        // Already connected or unsupported
      }
    }
    this.trackMeta = meta;
    this.trackAudioEl.src = meta.url;
    this.trackAudioEl.volume = this.muted ? 0 : this.volume;
    this.trackAudioEl.muted = this.muted;
    this.onTrackChange?.(this.getTrackState());

    if (autoPlay) {
      await this.playTrack();
    }
  }

  async playTrack() {
    if (!this.trackMeta) return;
    await this.unlock();
    try {
      await this.trackAudioEl.play();
      this.autoplayBlocked = false;
      this.onAutoplayBlocked?.(false);
    } catch {
      this.autoplayBlocked = true;
      this.onAutoplayBlocked?.(true);
    }
  }

  pauseTrack() {
    this.trackAudioEl.pause();
  }

  toggleTrack() {
    if (this.trackPlaying) this.pauseTrack();
    else this.playTrack();
  }

  seekTrack(seconds) {
    if (!this.trackMeta || !Number.isFinite(seconds)) return;
    try {
      this.trackAudioEl.currentTime = Math.max(0, Math.min(this.trackAudioEl.duration || seconds, seconds));
    } catch {}
  }

  clearTrack() {
    this.trackAudioEl.pause();
    this.trackAudioEl.removeAttribute('src');
    this.trackAudioEl.load();
    this.trackMeta = null;
    this.trackPlaying = false;
    this.onTrackChange?.(this.getTrackState());
  }

  getTrackState() {
    return {
      meta: this.trackMeta,
      playing: this.trackPlaying,
      currentTime: this.trackAudioEl.currentTime || 0,
      duration: Number.isFinite(this.trackAudioEl.duration) ? this.trackAudioEl.duration : 0,
    };
  }

  getBars(count = 12) {
    const out = new Array(count).fill(0);
    if (!this.analyser || !this.freqData) return out;
    this.analyser.getByteFrequencyData(this.freqData);
    const binCount = this.freqData.length;
    const step = Math.max(1, Math.floor(binCount / count));
    for (let i = 0; i < count; i++) {
      let sum = 0;
      const start = i * step;
      const end = Math.min(binCount, start + step);
      for (let j = start; j < end; j++) sum += this.freqData[j];
      out[i] = end > start ? sum / (end - start) / 255 : 0;
    }
    return out;
  }

  getLevel() {
    const bars = this.getBars(8);
    let max = 0;
    for (const v of bars) if (v > max) max = v;
    return max;
  }
}
