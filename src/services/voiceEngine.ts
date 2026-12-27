import type { RoomMember } from '../shared/types';

type SignalSender = (payload: Record<string, unknown>) => void;

interface PeerEntry {
  pc: RTCPeerConnection;
  audioEl: HTMLAudioElement;
  remoteStream: MediaStream;
  makingOffer: boolean;
  isSeated: boolean;
  hasLocalTrack: boolean;
  remoteDescSet: boolean;
  pendingIce: RTCIceCandidateInit[];
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
    {
      urls: 'turn:openrelay.metered.ca:80',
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
  iceCandidatePoolSize: 4,
};

export class VoiceEngine {
  private localStream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private levelInterval: number | null = null;
  private loopbackGain: GainNode | null = null;
  private loopbackActive = false;

  private peers = new Map<string, PeerEntry>();
  private speakerVolume = 0.9;
  private isMuted = true;
  private lastSpeaking = false;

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
    if (!this.localStream || !this.audioCtx) return false;
    if (!this.loopbackGain) {
      const src = this.audioCtx.createMediaStreamSource(this.localStream);
      this.loopbackGain = this.audioCtx.createGain();
      this.loopbackGain.gain.value = 0;
      src.connect(this.loopbackGain);
      this.loopbackGain.connect(this.audioCtx.destination);
    }
    this.loopbackActive = !this.loopbackActive;
    this.loopbackGain.gain.value = this.loopbackActive ? 0.65 : 0;
    return this.loopbackActive;
  }

  public unlockAudioPlayback() {
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
    for (const entry of this.peers.values()) {
      if (entry.audioEl.paused && entry.remoteStream.getAudioTracks().length > 0) {
        entry.audioEl.play().catch(() => {});
      }
    }
  }

  private setupLocalAnalyser() {
    if (!this.localStream) return;
    if (!this.audioCtx) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.audioCtx = new Ctx();
    }
    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }

    if (!this.analyser) {
      const source = this.audioCtx.createMediaStreamSource(this.localStream);
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 256;
      source.connect(this.analyser);
    }

    if (this.levelInterval === null) {
      const buf = new Uint8Array(this.analyser.frequencyBinCount);
      this.levelInterval = window.setInterval(() => {
        if (this.analyser && !this.isMuted) {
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
      } else if (shouldHaveLocalTrack && !existing.hasLocalTrack) {
        this.resetPeerConnection(member.userId, myUserId, mySeated, peerSeated);
      }
    }

    for (const [peerId] of this.peers.entries()) {
      if (!activeIds.has(peerId)) {
        this.closePeer(peerId);
      }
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

    const entry: PeerEntry = {
      pc,
      audioEl,
      remoteStream,
      makingOffer: false,
      isSeated: peerSeated,
      hasLocalTrack,
      remoteDescSet: false,
      pendingIce: [],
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
      if (ev.streams[0]) {
        ev.streams[0].getTracks().forEach((t) => {
          if (!remoteStream.getTracks().some((x) => x.id === t.id)) {
            remoteStream.addTrack(t);
          }
        });
      } else if (!remoteStream.getTracks().some((x) => x.id === ev.track.id)) {
        remoteStream.addTrack(ev.track);
      }
      audioEl.play().catch(() => {});

      if (this.audioCtx) {
        try {
          const src = this.audioCtx.createMediaStreamSource(remoteStream);
          const analyser = this.audioCtx.createAnalyser();
          analyser.fftSize = 128;
          src.connect(analyser);
          this.remoteAnalysers.set(peerId, { analyser, source: src });
        } catch {
          // ignore duplicate source errors
        }
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') {
        pc.restartIce();
      }
    };

    const isInitiator = myUserId.localeCompare(peerId) < 0;
    if (initiateIfPolite) {
      if (isInitiator) {
        void this.sendOffer(peerId, entry);
      } else if (requestRenegotiate) {
        this.sendSignal({
          type: 'rtc:renegotiate',
          targetUserId: peerId,
        });
      }
    }

    return entry;
  }

  private async sendOffer(peerId: string, entry: PeerEntry) {
    try {
      entry.makingOffer = true;
      const offer = await entry.pc.createOffer({ offerToReceiveAudio: true });
      await entry.pc.setLocalDescription(offer);
      this.sendSignal({
        type: 'rtc:offer',
        targetUserId: peerId,
        sdp: entry.pc.localDescription,
      });
    } catch {
      // ignore race
    } finally {
      entry.makingOffer = false;
    }
  }

  private async flushPendingIce(entry: PeerEntry) {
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

    try {
      if (entry.pc.signalingState !== 'stable') {
        const polite = myUserId.localeCompare(fromUserId) > 0;
        if (!polite) return;
        await entry.pc.setLocalDescription({ type: 'rollback' });
      }

      if (mySeated && this.localStream && this.hasMicrophone() && !entry.hasLocalTrack) {
        const track = this.localStream.getAudioTracks()[0];
        if (track) {
          const audioTransceiver = entry.pc.getTransceivers().find((t) => t.receiver.track?.kind === 'audio');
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
    if (!entry) return;
    if (!entry.remoteDescSet || !entry.pc.remoteDescription) {
      entry.pendingIce.push(candidate);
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
    entry.pc.close();
    entry.audioEl.srcObject = null;
    entry.audioEl.remove();
    this.peers.delete(peerId);
    this.remoteAnalysers.delete(peerId);
  }

  public destroy() {
    if (this.levelInterval !== null) {
      clearInterval(this.levelInterval);
      this.levelInterval = null;
    }
    for (const peerId of Array.from(this.peers.keys())) {
      this.closePeer(peerId);
    }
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
