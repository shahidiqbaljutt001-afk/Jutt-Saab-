import type { RoomMember } from '../shared/types';

type SignalSender = (payload: Record<string, unknown>) => void;

interface PeerEntry {
  pc: RTCPeerConnection;
  audioEl: HTMLAudioElement;
  remoteStream: MediaStream;
  makingOffer: boolean;
  upgradingTrack: boolean;
  isInitiator: boolean;
  isSeated: boolean;
  hasLocalTrack: boolean;
  remoteDescSet: boolean;
  pendingIce: RTCIceCandidateInit[];
  iceRestarts: number;
  disconnectTimer: number | null;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
    {
      urls: 'turn:openrelay.metered.ca:80',
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
    {
      urls: 'turn:openrelay.metered.ca:80?transport=tcp',
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
    {
      urls: 'turn:openrelay.metered.ca:443',
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
    {
      urls: 'turn:openrelay.metered.ca:443?transport=tcp',
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
  ],
  iceCandidatePoolSize: 6,
  iceTransportPolicy: 'all',
};

const MAX_EARLY_ICE = 40;
const MAX_ICE_RESTARTS = 3;

export class VoiceEngine {
  private localStream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private levelInterval: number | null = null;
  private loopbackGain: GainNode | null = null;
  private loopbackActive = false;

  private peers = new Map<string, PeerEntry>();
  private earlyIce = new Map<string, RTCIceCandidateInit[]>();
  private speakerVolume = 0.9;
  private isMuted = true;
  private lastSpeaking = false;
  private gestureUnlocked = false;
  private gestureHandler: (() => void) | null = null;

  private sendSignal: SignalSender;
  private onSpeakingChange: (speaking: boolean, level: number) => void;
  private onRemoteSpeakingChange: (userId: string, speaking: boolean) => void;
  private onError: (message: string) => void;

  private remoteAnalysers = new Map<string, { analyser: AnalyserNode; source: MediaStreamAudioSourceNode }>();

  constructor(opts: {
    sendSignal: SignalSender;
    onSpeakingChange: (speaking: boolean, level: number) => void;
    onRemoteSpeakingChange: (userId: string, speaking: boolean) => void;
    onError: (message: string) => void;
  }) {
    this.sendSignal = opts.sendSignal;
    this.onSpeakingChange = opts.onSpeakingChange;
    this.onRemoteSpeakingChange = opts.onRemoteSpeakingChange;
    this.onError = opts.onError;
    this.bindGestureUnlock();
  }

  private bindGestureUnlock() {
    if (this.gestureHandler || typeof window === 'undefined') return;
    const handler = () => {
      this.gestureUnlocked = true;
      this.unlockAudioPlayback();
    };
    this.gestureHandler = handler;
    window.addEventListener('pointerdown', handler, { passive: true });
    window.addEventListener('touchstart', handler, { passive: true });
    window.addEventListener('click', handler, { passive: true });
  }

  private unbindGestureUnlock() {
    if (!this.gestureHandler || typeof window === 'undefined') return;
    window.removeEventListener('pointerdown', this.gestureHandler);
    window.removeEventListener('touchstart', this.gestureHandler);
    window.removeEventListener('click', this.gestureHandler);
    this.gestureHandler = null;
  }

  private ensureAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.audioCtx) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      try {
        this.audioCtx = new Ctx();
      } catch {
        return null;
      }
    }
    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
    return this.audioCtx;
  }

  public hasMicrophone(): boolean {
    return Boolean(
      this.localStream &&
        this.localStream.getAudioTracks().some((t) => t.readyState === 'live')
    );
  }

  public getIsMuted(): boolean {
    return this.isMuted;
  }

  public getLoopbackActive(): boolean {
    return this.loopbackActive;
  }

  private async requestMicWithFallback(): Promise<MediaStream> {
    const attempts: MediaStreamConstraints[] = [
      {
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      },
      { audio: true, video: false },
      {
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
        video: false,
      },
    ];

    let lastErr: unknown = null;
    for (let i = 0; i < attempts.length; i++) {
      try {
        return await navigator.mediaDevices.getUserMedia(attempts[i]);
      } catch (err) {
        lastErr = err;
      }
    }

    await new Promise((r) => window.setTimeout(r, 250));
    try {
      return await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    } catch {
      throw lastErr;
    }
  }

  public async enableMicrophone(): Promise<boolean> {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.onError('Microphone capture is unavailable in this browser view.');
      return false;
    }

    try {
      if (this.localStream && !this.hasMicrophone()) {
        this.localStream.getTracks().forEach((t) => t.stop());
        this.localStream = null;
        this.analyser = null;
        this.loopbackGain = null;
        this.loopbackActive = false;
      }

      if (!this.localStream) {
        this.localStream = await this.requestMicWithFallback();
      }

      this.isMuted = false;
      this.localStream.getAudioTracks().forEach((track) => {
        track.enabled = true;
      });

      this.setupLocalAnalyser();
      this.unlockAudioPlayback();
      return true;
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      const rawMsg = err instanceof Error ? err.message : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        this.onError('Allow Microphone permission in phone settings, then tap the Mic button.');
      } else if (name === 'NotReadableError' || rawMsg.toLowerCase().includes('audio source')) {
        this.onError('Phone mic is busy or blocked — close other audio apps and tap Mic to retry.');
      } else {
        this.onError(rawMsg ? `Microphone paused: ${rawMsg}` : 'Tap the Mic button to retry audio.');
      }
      return false;
    }
  }

  public setMuted(muted: boolean) {
    this.isMuted = muted;
    if (this.localStream) {
      this.localStream.getAudioTracks().forEach((track) => {
        track.enabled = !muted;
      });
    }
    if (muted && this.lastSpeaking) {
      this.lastSpeaking = false;
      this.onSpeakingChange(false, 0);
    }
  }

  public setSpeakerVolume(vol: number) {
    this.speakerVolume = Math.max(0, Math.min(1, vol));
    for (const entry of this.peers.values()) {
      entry.audioEl.volume = this.speakerVolume;
    }
  }

  public toggleLoopback(): boolean {
    const ctx = this.ensureAudioContext();
    if (!this.localStream || !ctx) return false;
    if (!this.loopbackGain) {
      const src = ctx.createMediaStreamSource(this.localStream);
      this.loopbackGain = ctx.createGain();
      this.loopbackGain.gain.value = 0;
      src.connect(this.loopbackGain);
      this.loopbackGain.connect(ctx.destination);
    }
    this.loopbackActive = !this.loopbackActive;
    this.loopbackGain.gain.value = this.loopbackActive ? 0.65 : 0;
    return this.loopbackActive;
  }

  public unlockAudioPlayback() {
    this.ensureAudioContext();
    for (const entry of this.peers.values()) {
      entry.audioEl.muted = false;
      entry.audioEl.volume = this.speakerVolume;
      if (entry.remoteStream.getAudioTracks().length > 0 && entry.audioEl.paused) {
        entry.audioEl.play().catch(() => {});
      }
    }
  }

  private startLevelMonitor() {
    if (this.levelInterval !== null) return;
    this.levelInterval = window.setInterval(() => {
      if (this.analyser && !this.isMuted) {
        const buf = new Uint8Array(this.analyser.frequencyBinCount);
        this.analyser.getByteFrequencyData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) sum += buf[i];
        const avg = sum / buf.length;
        const level = Math.min(100, Math.round((avg / 64) * 100));
        const speaking = avg > 10;
        if (speaking !== this.lastSpeaking || speaking) {
          this.lastSpeaking = speaking;
          this.onSpeakingChange(speaking, level);
        }
      } else if (this.lastSpeaking) {
        this.lastSpeaking = false;
        this.onSpeakingChange(false, 0);
      }

      for (const [uid, rem] of this.remoteAnalysers.entries()) {
        const rbuf = new Uint8Array(rem.analyser.frequencyBinCount);
        rem.analyser.getByteFrequencyData(rbuf);
        let rsum = 0;
        for (let i = 0; i < rbuf.length; i++) rsum += rbuf[i];
        const ravg = rsum / rbuf.length;
        this.onRemoteSpeakingChange(uid, ravg > 8);
      }
    }, 140);
  }

  private setupLocalAnalyser() {
    if (!this.localStream) return;
    const ctx = this.ensureAudioContext();
    if (!ctx) return;

    if (!this.analyser) {
      try {
        const source = ctx.createMediaStreamSource(this.localStream);
        this.analyser = ctx.createAnalyser();
        this.analyser.fftSize = 256;
        source.connect(this.analyser);
      } catch {
        // ignore duplicate source error
      }
    }

    this.startLevelMonitor();
  }

  private attachRemoteAnalyser(peerId: string, remoteStream: MediaStream) {
    if (this.remoteAnalysers.has(peerId)) return;
    const ctx = this.audioCtx || (this.gestureUnlocked ? this.ensureAudioContext() : null);
    if (!ctx) return;
    try {
      const src = ctx.createMediaStreamSource(remoteStream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      src.connect(analyser);
      this.remoteAnalysers.set(peerId, { analyser, source: src });
      this.startLevelMonitor();
    } catch {
      // ignore duplicate source errors
    }
  }

  public syncPeers(members: RoomMember[], myUserId: string, mySeated: boolean) {
    const activeIds = new Set<string>();
    const shouldHaveLocalTrack = Boolean(mySeated && this.localStream && this.hasMicrophone());

    for (const member of members) {
      if (member.userId === myUserId) continue;
      const peerSeated = member.seatIndex !== null;
      if (!mySeated && !peerSeated) continue;

      activeIds.add(member.userId);
      const existing = this.peers.get(member.userId);
      if (!existing) {
        this.createPeer(member.userId, myUserId, mySeated, peerSeated, true, false);
      } else if (shouldHaveLocalTrack && !existing.hasLocalTrack && !existing.upgradingTrack) {
        void this.upgradePeerWithLocalTrack(member.userId, existing, myUserId, peerSeated);
      }
    }

    for (const [peerId] of this.peers.entries()) {
      if (!activeIds.has(peerId)) {
        this.closePeer(peerId);
      }
    }
  }

  private async upgradePeerWithLocalTrack(
    peerId: string,
    entry: PeerEntry,
    myUserId: string,
    peerSeated: boolean
  ) {
    if (!this.localStream || !this.hasMicrophone()) return;
    const track = this.localStream.getAudioTracks()[0];
    if (!track) return;

    entry.upgradingTrack = true;
    try {
      const audioTransceiver = entry.pc
        .getTransceivers()
        .find((t) => t.receiver.track?.kind === 'audio' || t.sender.track?.kind === 'audio');
      if (audioTransceiver && entry.pc.signalingState !== 'closed') {
        audioTransceiver.direction = 'sendrecv';
        await audioTransceiver.sender.replaceTrack(track);
        entry.hasLocalTrack = true;
        if (entry.isInitiator) {
          await this.sendOffer(peerId, entry, false);
        } else {
          this.sendSignal({
            type: 'rtc:renegotiate',
            targetUserId: peerId,
          });
        }
      } else {
        this.resetPeerConnection(peerId, myUserId, true, peerSeated);
      }
    } catch {
      this.resetPeerConnection(peerId, myUserId, true, peerSeated);
    } finally {
      entry.upgradingTrack = false;
    }
  }

  public resetPeerConnection(peerId: string, myUserId: string, mySeated: boolean, peerSeated: boolean) {
    this.closePeer(peerId);
    if (mySeated || peerSeated) {
      this.createPeer(peerId, myUserId, mySeated, peerSeated, true, true);
    }
  }

  public resetAllPeers(members: RoomMember[], myUserId: string, mySeated: boolean) {
    for (const peerId of Array.from(this.peers.keys())) {
      this.closePeer(peerId);
    }
    for (const member of members) {
      if (member.userId === myUserId) continue;
      const peerSeated = member.seatIndex !== null;
      if (!mySeated && !peerSeated) continue;
      this.createPeer(member.userId, myUserId, mySeated, peerSeated, true, true);
    }
  }

  private scheduleIceRestart(peerId: string, entry: PeerEntry) {
    if (entry.iceRestarts >= MAX_ICE_RESTARTS) return;
    if (entry.pc.signalingState === 'closed') return;
    entry.iceRestarts += 1;
    if (entry.isInitiator) {
      void this.sendOffer(peerId, entry, true);
    } else {
      this.sendSignal({
        type: 'rtc:renegotiate',
        targetUserId: peerId,
      });
    }
  }

  private createPeer(
    peerId: string,
    myUserId: string,
    mySeated: boolean,
    peerSeated: boolean,
    initiateIfPolite: boolean,
    requestRenegotiate = false
  ): PeerEntry {
    const pc = new RTCPeerConnection(RTC_CONFIG);
    const remoteStream = new MediaStream();
    const audioEl = document.createElement('audio');
    audioEl.autoplay = true;
    audioEl.muted = false;
    audioEl.setAttribute('playsinline', 'true');
    audioEl.setAttribute('webkit-playsinline', 'true');
    audioEl.style.display = 'none';
    audioEl.volume = this.speakerVolume;
    audioEl.srcObject = remoteStream;
    document.body.appendChild(audioEl);

    let hasLocalTrack = false;
    if (mySeated && this.localStream && this.hasMicrophone()) {
      for (const track of this.localStream.getAudioTracks()) {
        pc.addTrack(track, this.localStream);
        hasLocalTrack = true;
      }
    } else {
      pc.addTransceiver('audio', { direction: 'recvonly' });
    }

    const isInitiator = myUserId.localeCompare(peerId) < 0;
    const queuedEarly = this.earlyIce.get(peerId) || [];
    this.earlyIce.delete(peerId);

    const entry: PeerEntry = {
      pc,
      audioEl,
      remoteStream,
      makingOffer: false,
      upgradingTrack: false,
      isInitiator,
      isSeated: peerSeated,
      hasLocalTrack,
      remoteDescSet: false,
      pendingIce: [...queuedEarly],
      iceRestarts: 0,
      disconnectTimer: null,
    };
    this.peers.set(peerId, entry);

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        this.sendSignal({
          type: 'rtc:ice',
          targetUserId: peerId,
          candidate: ev.candidate.toJSON(),
        });
      }
    };

    pc.ontrack = (ev) => {
      let added = false;
      if (ev.streams[0]) {
        ev.streams[0].getTracks().forEach((t) => {
          if (!remoteStream.getTracks().some((x) => x.id === t.id)) {
            remoteStream.addTrack(t);
            added = true;
          }
        });
      } else if (!remoteStream.getTracks().some((x) => x.id === ev.track.id)) {
        remoteStream.addTrack(ev.track);
        added = true;
      }

      if (added || audioEl.srcObject !== remoteStream) {
        audioEl.srcObject = remoteStream;
      }
      audioEl.muted = false;
      audioEl.volume = this.speakerVolume;
      audioEl.play().catch(() => {});

      ev.track.onunmute = () => {
        audioEl.muted = false;
        audioEl.volume = this.speakerVolume;
        audioEl.play().catch(() => {});
      };

      this.attachRemoteAnalyser(peerId, remoteStream);
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        entry.iceRestarts = 0;
        if (entry.disconnectTimer !== null) {
          clearTimeout(entry.disconnectTimer);
          entry.disconnectTimer = null;
        }
        this.unlockAudioPlayback();
      } else if (pc.connectionState === 'failed') {
        this.scheduleIceRestart(peerId, entry);
      } else if (pc.connectionState === 'disconnected') {
        if (entry.disconnectTimer !== null) clearTimeout(entry.disconnectTimer);
        entry.disconnectTimer = window.setTimeout(() => {
          entry.disconnectTimer = null;
          if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed') {
            this.scheduleIceRestart(peerId, entry);
          }
        }, 3000);
      }
    };

    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
        entry.iceRestarts = 0;
        this.unlockAudioPlayback();
      } else if (pc.iceConnectionState === 'failed') {
        this.scheduleIceRestart(peerId, entry);
      }
    };

    if (initiateIfPolite) {
      if (isInitiator) {
        void this.sendOffer(peerId, entry, false);
      } else if (requestRenegotiate) {
        this.sendSignal({
          type: 'rtc:renegotiate',
          targetUserId: peerId,
        });
      }
    }

    return entry;
  }

  private async sendOffer(peerId: string, entry: PeerEntry, iceRestart: boolean) {
    if (entry.pc.signalingState === 'closed' || entry.makingOffer) return;
    try {
      entry.makingOffer = true;
      const offer = await entry.pc.createOffer({
        offerToReceiveAudio: true,
        iceRestart,
      });
      if (entry.pc.signalingState === 'closed') return;
      await entry.pc.setLocalDescription(offer);
      this.sendSignal({
        type: 'rtc:offer',
        targetUserId: peerId,
        sdp: entry.pc.localDescription,
      });
    } catch {
      // ignore negotiation race
    } finally {
      entry.makingOffer = false;
    }
  }

  private async flushPendingIce(entry: PeerEntry) {
    if (entry.pc.signalingState === 'closed') return;
    while (entry.pendingIce.length > 0) {
      const cand = entry.pendingIce.shift();
      if (!cand) continue;
      try {
        await entry.pc.addIceCandidate(new RTCIceCandidate(cand));
      } catch {
        // ignore stale candidate
      }
    }
  }

  public async handleOffer(fromUserId: string, sdp: RTCSessionDescriptionInit, myUserId: string, mySeated: boolean) {
    let entry = this.peers.get(fromUserId);
    if (!entry) {
      entry = this.createPeer(fromUserId, myUserId, mySeated, true, false, false);
    }
    if (entry.pc.signalingState === 'closed') return;

    try {
      if (entry.pc.signalingState !== 'stable') {
        const polite = !entry.isInitiator;
        if (!polite && entry.makingOffer) return;
        await entry.pc.setLocalDescription({ type: 'rollback' });
      }

      if (mySeated && this.localStream && this.hasMicrophone() && !entry.hasLocalTrack) {
        const track = this.localStream.getAudioTracks()[0];
        if (track) {
          const audioTransceiver = entry.pc
            .getTransceivers()
            .find((t) => t.receiver.track?.kind === 'audio' || t.sender.track?.kind === 'audio');
          if (audioTransceiver) {
            audioTransceiver.direction = 'sendrecv';
            await audioTransceiver.sender.replaceTrack(track);
          } else {
            entry.pc.addTrack(track, this.localStream);
          }
          entry.hasLocalTrack = true;
        }
      }

      await entry.pc.setRemoteDescription(new RTCSessionDescription(sdp));
      entry.remoteDescSet = true;
      await this.flushPendingIce(entry);

      const answer = await entry.pc.createAnswer();
      await entry.pc.setLocalDescription(answer);
      this.sendSignal({
        type: 'rtc:answer',
        targetUserId: fromUserId,
        sdp: entry.pc.localDescription,
      });
    } catch {
      // ignore negotiation conflict
    }
  }

  public async handleAnswer(fromUserId: string, sdp: RTCSessionDescriptionInit) {
    const entry = this.peers.get(fromUserId);
    if (!entry || entry.pc.signalingState !== 'have-local-offer') return;
    try {
      await entry.pc.setRemoteDescription(new RTCSessionDescription(sdp));
      entry.remoteDescSet = true;
      await this.flushPendingIce(entry);
    } catch {
      // ignore
    }
  }

  public async handleIce(fromUserId: string, candidate: RTCIceCandidateInit) {
    const entry = this.peers.get(fromUserId);
    if (!entry) {
      const list = this.earlyIce.get(fromUserId) || [];
      if (list.length < MAX_EARLY_ICE) {
        list.push(candidate);
        this.earlyIce.set(fromUserId, list);
      }
      return;
    }
    if (!entry.remoteDescSet || !entry.pc.remoteDescription) {
      if (entry.pendingIce.length < MAX_EARLY_ICE) {
        entry.pendingIce.push(candidate);
      }
      return;
    }
    try {
      await entry.pc.addIceCandidate(new RTCIceCandidate(candidate));
    } catch {
      // ignore
    }
  }

  public closePeer(peerId: string) {
    const entry = this.peers.get(peerId);
    if (!entry) return;
    if (entry.disconnectTimer !== null) {
      clearTimeout(entry.disconnectTimer);
      entry.disconnectTimer = null;
    }
    const rem = this.remoteAnalysers.get(peerId);
    if (rem) {
      try {
        rem.source.disconnect();
      } catch {
        // ignore
      }
      this.remoteAnalysers.delete(peerId);
    }
    entry.pc.close();
    entry.audioEl.srcObject = null;
    entry.audioEl.remove();
    this.peers.delete(peerId);
  }

  public destroy() {
    this.unbindGestureUnlock();
    if (this.levelInterval !== null) {
      clearInterval(this.levelInterval);
      this.levelInterval = null;
    }
    for (const peerId of Array.from(this.peers.keys())) {
      this.closePeer(peerId);
    }
    this.earlyIce.clear();
    if (this.localStream) {
      this.localStream.getTracks().forEach((t) => t.stop());
      this.localStream = null;
    }
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
  }
}
