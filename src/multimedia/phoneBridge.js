/**
 * Car-side companion phone bridge: SSE pairing + message relay + WebRTC audio receiver.
 */

const RTC_CONFIG = {
  iceServers: [
    // On same Wi-Fi LAN, host candidates connect directly with minimal latency.
    // Public STUN is optional fallback if devices sit on bridged subnets.
    { urls: 'stun:stun.l.google.com:19302' },
  ],
};

export class PhoneBridge {
  constructor({ audioEngine, onInfo, onStatus, onCommand, onWebRtcState } = {}) {
    this.audioEngine = audioEngine;
    this.onInfo = onInfo;
    this.onStatus = onStatus;
    this.onCommand = onCommand;
    this.onWebRtcState = onWebRtcState;

    this.info = null;
    this.sessionId = null;
    this.es = null;
    this.sseState = 'connecting'; // connecting | ready | reconnecting | error
    this.phoneConnected = false;
    this.phoneInfo = null;
    this.lastError = null;

    this.pc = null;
    this.webrtcState = 'idle'; // idle | connecting | connected | disconnected | failed
    this._reconnectTimer = null;
    this._disposed = false;
  }

  async start() {
    const info = await this.refreshInfo();
    if (info) {
      this._openSse();
    }
  }

  async refreshInfo() {
    try {
      const resp = await fetch('/api/info', { cache: 'no-store' });
      const contentType = resp.headers.get('content-type') || '';
      if (!resp.ok || !contentType.includes('application/json')) {
        // Static hosting (GitHub Pages / Netlify / Vercel / Cloudflare Pages) has no /api/* server
        this.sseState = 'static';
        this.lastError = null;
        this._emitStatus();
        return null;
      }
      const data = await resp.json();
      if (!data?.sessionId) {
        this.sseState = 'static';
        this.lastError = null;
        this._emitStatus();
        return null;
      }
      this.info = data;
      this.sessionId = this.info.sessionId;
      this.phoneConnected = Boolean(this.info.phoneConnected);
      this.phoneInfo = this.info.phoneInfo || null;
      this.lastError = null;
      this.onInfo?.(this.info);
      this._emitStatus();
      return this.info;
    } catch {
      this.sseState = 'static';
      this.lastError = null;
      this._emitStatus();
      return null;
    }
  }

  _emitStatus() {
    this.onStatus?.({
      sseState: this.sseState,
      sessionId: this.sessionId,
      phoneConnected: this.phoneConnected,
      phoneInfo: this.phoneInfo,
      lastError: this.lastError,
      webrtcState: this.webrtcState,
    });
  }

  _openSse() {
    if (this._disposed) return;
    if (this.es) {
      this.es.close();
      this.es = null;
    }
    if (this._reconnectTimer) {
      clearTimeout(this._reconnectTimer);
      this._reconnectTimer = null;
    }

    const sid = this.sessionId || '';
    this.sseState = 'connecting';
    this._emitStatus();

    const es = new EventSource(`/api/events?role=car&session=${encodeURIComponent(sid)}`);
    this.es = es;

    es.addEventListener('connected', (ev) => {
      try {
        const d = JSON.parse(ev.data);
        this.sessionId = d.sessionId || this.sessionId;
        this.phoneConnected = Boolean(d.phoneConnected);
        this.phoneInfo = d.phoneInfo || null;
      } catch {}
      this.sseState = 'ready';
      this.lastError = null;
      this._emitStatus();
    });

    es.addEventListener('peer_status', (ev) => {
      try {
        const d = JSON.parse(ev.data);
        const wasConnected = this.phoneConnected;
        this.phoneConnected = Boolean(d.phoneConnected);
        this.phoneInfo = d.phoneInfo || null;
        if (wasConnected && !this.phoneConnected) {
          this.closeWebRtc('Telefon bağlantısı kesildi.');
          this.lastError = 'Telefon bağlantısı kesildi. Yeniden bağlanmak için QR kodu okutun.';
        } else if (this.phoneConnected) {
          this.lastError = null;
        }
        this._emitStatus();
      } catch {}
    });

    es.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        this._handleIncoming(msg);
      } catch {}
    });

    es.onerror = () => {
      this.sseState = 'reconnecting';
      this._emitStatus();
      if (this.es) {
        this.es.close();
        this.es = null;
      }
      if (!this._disposed) {
        this._reconnectTimer = setTimeout(() => this._openSse(), 2500);
      }
    };
  }

  async _handleIncoming(msg) {
    const { type, payload } = msg;
    if (type === 'webrtc:offer' && payload?.sdp) {
      await this._handleWebRtcOffer(payload);
      return;
    }
    if (type === 'webrtc:ice' && payload?.candidate) {
      if (this.pc) {
        try {
          await this.pc.addIceCandidate(new RTCIceCandidate(payload.candidate));
        } catch {}
      }
      return;
    }
    if (type === 'webrtc:hangup') {
      this.closeWebRtc();
      return;
    }
    this.onCommand?.(type, payload);
  }

  async _handleWebRtcOffer(offerPayload) {
    this.closeWebRtc();
    if (typeof RTCPeerConnection === 'undefined') {
      this.webrtcState = 'failed';
      this.onWebRtcState?.('failed', 'Bu tarayıcı WebRTC ses aktarımını desteklemiyor.');
      return;
    }

    this.webrtcState = 'connecting';
    this.onWebRtcState?.('connecting', 'Telefon ile canlı WebRTC ses bağlantısı kuruluyor...');
    this._emitStatus();

    const pc = new RTCPeerConnection(RTC_CONFIG);
    this.pc = pc;

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        this.sendToPhone('webrtc:ice', { candidate: ev.candidate });
      }
    };

    pc.ontrack = (ev) => {
      const stream = ev.streams?.[0] || new MediaStream([ev.track]);
      this.audioEngine.attachRemoteStream(stream);
      this.webrtcState = 'connected';
      this.onWebRtcState?.('connected', 'Telefondan canlı ses alınıyor (WebRTC).');
      this._emitStatus();
    };

    pc.onconnectionstatechange = () => {
      const st = pc.connectionState;
      if (st === 'connected') {
        this.webrtcState = 'connected';
        this.onWebRtcState?.('connected', 'Telefondan canlı ses alınıyor (WebRTC).');
      } else if (st === 'disconnected') {
        this.webrtcState = 'disconnected';
        this.onWebRtcState?.('disconnected', 'Canlı ses bağlantısı koptu. Telefondan yeniden bağlanmayı deneyin.');
      } else if (st === 'failed') {
        this.webrtcState = 'failed';
        this.audioEngine.detachRemoteStream();
        this.onWebRtcState?.('failed', 'WebRTC ses bağlantısı kurulamadı (aynı Wi-Fi ağında olduğunuzdan ve güvenlik duvarının izin verdiğinden emin olun).');
      } else if (st === 'closed') {
        this.webrtcState = 'idle';
        this.audioEngine.detachRemoteStream();
        this.onWebRtcState?.('idle', 'Canlı ses aktarımı kapalı.');
      }
      this._emitStatus();
    };

    try {
      await pc.setRemoteDescription(new RTCSessionDescription(offerPayload));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await this.sendToPhone('webrtc:answer', { type: answer.type, sdp: answer.sdp });
    } catch (err) {
      this.webrtcState = 'failed';
      this.onWebRtcState?.('failed', `WebRTC yanıtı oluşturulamadı: ${err.message}`);
      this._emitStatus();
    }
  }

  closeWebRtc(note = 'Canlı ses aktarımı sonlandırıldı.') {
    if (this.pc) {
      try {
        this.pc.close();
      } catch {}
      this.pc = null;
    }
    this.audioEngine.detachRemoteStream();
    this.webrtcState = 'idle';
    this.onWebRtcState?.('idle', note);
    this._emitStatus();
  }

  async sendToPhone(type, payload = null) {
    if (!this.sessionId) return;
    try {
      await fetch('/api/msg', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: 'car',
          sessionId: this.sessionId,
          type,
          payload,
        }),
      });
    } catch {
      // Transient LAN hiccup
    }
  }

  async disconnectPhone() {
    this.closeWebRtc('Telefon bağlantısı kesildi.');
    try {
      await fetch('/api/disconnect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: this.sessionId, reason: 'Araç ekranından bağlantı kesildi.' }),
      });
    } catch {}
    this.phoneConnected = false;
    this.phoneInfo = null;
    this._emitStatus();
  }

  async reconnect() {
    const info = await this.refreshInfo();
    if (info) this._openSse();
  }

  async rotateSession() {
    this.closeWebRtc('Yeni eşleşme kodu oluşturuldu.');
    try {
      const resp = await fetch('/api/session/rotate', { method: 'POST' });
      if (resp.ok) {
        this.info = await resp.json();
        this.sessionId = this.info.sessionId;
        this.phoneConnected = false;
        this.phoneInfo = null;
        this.onInfo?.(this.info);
        this._openSse();
        return this.info;
      }
    } catch {}
    return null;
  }

  dispose() {
    this._disposed = true;
    this.closeWebRtc();
    if (this._reconnectTimer) clearTimeout(this._reconnectTimer);
    if (this.es) this.es.close();
  }
}
