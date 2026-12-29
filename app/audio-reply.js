// Shared PCM16 24 kHz reply playback and echo-guard helpers.
// Loaded both as a browser script (bar.html) and via require() in tests.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.SarathiAudio = api;
})(typeof globalThis !== "undefined" ? globalThis : this, () => {
  const DEFAULT_SAMPLE_RATE = 24000;
  const DEFAULT_ECHO_GUARD_MS = 300;

  function decodeBase64(base64) {
    if (typeof base64 !== "string" || !base64.length) return new Uint8Array(0);
    if (typeof Buffer === "function")
      return new Uint8Array(Buffer.from(base64, "base64"));
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  // Convert little-endian signed 16-bit PCM (base64) to WebAudio Float32 [-1, 1].
  function pcm16Base64ToFloat32(base64) {
    const bytes = decodeBase64(base64);
    const count = Math.floor(bytes.byteLength / 2);
    const out = new Float32Array(count);
    const view = new DataView(bytes.buffer, bytes.byteOffset, count * 2);
    for (let i = 0; i < count; i++) out[i] = view.getInt16(i * 2, true) / 32768;
    return out;
  }

  // Drop microphone chunks while the reply is playing and briefly after so the
  // assistant never triggers itself through speaker echo.
  function shouldSendMicAudio({
    speaking = false,
    lastAudioEndAt = 0,
    now = Date.now(),
    guardMs = DEFAULT_ECHO_GUARD_MS,
  } = {}) {
    if (speaking) return false;
    if (lastAudioEndAt > 0 && now - lastAudioEndAt < guardMs) return false;
    return true;
  }

  // Compute normalized RMS loudness (0..1) from Float32 PCM samples.
  function pcmRms(samples) {
    if (!samples || !samples.length) return 0;
    let sum = 0;
    for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
    return Math.min(1, Math.sqrt(sum / samples.length) * 4.5);
  }

  class ReplyPlayer {
    constructor({
      sampleRate = DEFAULT_SAMPLE_RATE,
      guardMs = DEFAULT_ECHO_GUARD_MS,
      now = () => Date.now(),
      onLevel = () => {},
      createContext,
    } = {}) {
      this.sampleRate = sampleRate;
      this.guardMs = guardMs;
      this.now = now;
      this.onLevel = typeof onLevel === "function" ? onLevel : () => {};
      this.createContext =
        createContext ||
        (() => {
          const Ctor = globalThis.AudioContext || globalThis.webkitAudioContext;
          if (!Ctor) return null;
          try {
            return new Ctor({ sampleRate });
          } catch {
            return new Ctor();
          }
        });
      this.ctx = null;
      this.nextTime = 0;
      this.active = new Set();
      this.lastAudioEndAt = 0;
      this.ttsSpeaking = false;
      this.ttsPulse = null;
      this.ttsPhase = 0;
    }

    emitLevel(value) {
      const clamped = Math.max(0, Math.min(1, Number(value) || 0));
      try {
        this.onLevel(clamped);
      } catch {
        // UI meter listeners must never disrupt audio playback.
      }
    }

    clearTtsPulse() {
      if (this.ttsPulse != null) {
        clearInterval(this.ttsPulse);
        this.ttsPulse = null;
      }
    }

    ensureContext() {
      if (!this.ctx || this.ctx.state === "closed") {
        this.ctx = this.createContext();
        this.nextTime = 0;
      }
      if (this.ctx?.state === "suspended") this.ctx.resume?.().catch(() => {});
      return this.ctx;
    }

    isSpeaking(now = this.now()) {
      const playing = this.active.size > 0 || this.ttsSpeaking;
      return !shouldSendMicAudio({
        speaking: playing,
        lastAudioEndAt: this.lastAudioEndAt,
        now,
        guardMs: this.guardMs,
      });
    }

    enqueue(base64) {
      const samples = pcm16Base64ToFloat32(base64);
      if (!samples.length) return false;
      this.emitLevel(Math.max(0.18, pcmRms(samples)));
      const ctx = this.ensureContext();
      if (!ctx) return false;
      const buffer = ctx.createBuffer(1, samples.length, this.sampleRate);
      buffer.copyToChannel(samples, 0);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      const startAt = Math.max(ctx.currentTime, this.nextTime);
      this.nextTime = startAt + buffer.duration;
      this.active.add(source);
      source.onended = () => {
        this.active.delete(source);
        if (!this.active.size) {
          this.lastAudioEndAt = this.now();
          if (!this.ttsSpeaking) this.emitLevel(0);
        }
      };
      source.start(startAt);
      return true;
    }

    markTts(speaking) {
      const was = this.ttsSpeaking;
      this.ttsSpeaking = !!speaking;
      this.clearTtsPulse();
      if (this.ttsSpeaking) {
        this.ttsPhase = 0;
        this.emitLevel(0.45);
        this.ttsPulse = setInterval(() => {
          this.ttsPhase += 0.65;
          const level = 0.22 + 0.63 * Math.abs(Math.sin(this.ttsPhase));
          this.emitLevel(level);
        }, 95);
        this.ttsPulse.unref?.();
      } else {
        if (was) this.lastAudioEndAt = this.now();
        if (!this.active.size) this.emitLevel(0);
      }
    }

    stop() {
      const hadActive = this.active.size > 0 || this.ttsSpeaking;
      this.clearTtsPulse();
      for (const source of this.active) {
        try {
          source.onended = null;
          source.stop();
        } catch {
          // Source may have already finished.
        }
      }
      this.active.clear();
      this.ttsSpeaking = false;
      this.nextTime = this.ctx ? this.ctx.currentTime : 0;
      if (hadActive) this.lastAudioEndAt = this.now();
      this.emitLevel(0);
    }

    close() {
      this.stop();
      if (this.ctx && this.ctx.state !== "closed") {
        this.ctx.close?.().catch?.(() => {});
      }
      this.ctx = null;
    }
  }

  return {
    DEFAULT_SAMPLE_RATE,
    DEFAULT_ECHO_GUARD_MS,
    pcm16Base64ToFloat32,
    pcmRms,
    shouldSendMicAudio,
    ReplyPlayer,
  };
});
