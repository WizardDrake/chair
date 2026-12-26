window.FF = window.FF || {};

/**
 * FF.Sound — Crisp Procedural 2D Web Audio Synthesizer (Restored from 2D JS Edition)
 */
(function () {
  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.noiseBuf = null;
      this.sprayGain = null;
      this.sprayFilter = null;
    }

    unlock() {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        this.ctx = new AudioCtx();
        this._buildNoiseBuffer();
        this._initSprayLoop();
      }
      if (this.ctx && this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
    }

    _buildNoiseBuffer() {
      const sr = this.ctx.sampleRate;
      const len = Math.floor(sr * 1.2);
      const buf = this.ctx.createBuffer(1, len, sr);
      const ch = buf.getChannelData(0);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        lp = lp * 0.72 + w * 0.28;
        ch[i] = Math.max(-1, Math.min(1, (w - lp * 0.6) * 0.95));
      }
      this.noiseBuf = buf;
    }

    _initSprayLoop() {
      if (!this.ctx || !this.noiseBuf) return;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      src.loop = true;

      const filter = this.ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = 1400;
      filter.Q.value = 0.85;

      const gain = this.ctx.createGain();
      gain.gain.value = 0.0001;

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);
      src.start();

      this.sprayFilter = filter;
      this.sprayGain = gain;
    }

    setSpray(intensity, pitch = 1.0) {
      const S = window.FF.State;
      if (!this.ctx || !this.sprayGain || S.muted || S.masterVolume <= 0.001) {
        if (this.sprayGain && this.ctx) {
          this.sprayGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.04);
        }
        return;
      }
      const now = this.ctx.currentTime;
      const g = Math.max(0.0001, Math.min(1, intensity) * 0.22 * S.masterVolume);
      this.sprayGain.gain.setTargetAtTime(g, now, intensity > 0.01 ? 0.025 : 0.05);
      this.sprayFilter.frequency.setTargetAtTime(950 + pitch * 780, now, 0.04);
    }

    stopSpray() {
      if (this.sprayGain && this.ctx) {
        this.sprayGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.02);
      }
    }

    play(name, vol = 0.5, pitch = 1.0) {
      const S = window.FF.State;
      if (S.muted || S.masterVolume <= 0.001) return;
      if (!this.ctx) this.unlock();
      if (!this.ctx || this.ctx.state !== "running") return;

      const v = Math.min(1, vol * S.masterVolume);
      switch (name) {
        case "bump_hard":
          this._tone(110 * pitch, 44, 0.16, "triangle", v * 0.45);
          this._noiseShot(0.11, 550, v * 0.22);
          break;
        case "bump_soft":
          this._tone(155 * pitch, 72, 0.11, "sine", v * 0.28);
          break;
        case "boost":
          this._arpeggio([440, 659.25, 987.77], 0.045, 0.18, v * 0.26, pitch);
          break;
        case "countdown_tick":
          this._tone(440 * pitch, 440 * pitch, 0.13, "sine", v * 0.32);
          break;
        case "countdown_go":
          this._tone(880, 880, 0.3, "triangle", v * 0.3);
          this._tone(1318.5, 1318.5, 0.3, "sine", v * 0.22);
          break;
        case "lap_chime":
          this._arpeggio([659.25, 880, 1174.66], 0.07, 0.24, v * 0.34, pitch);
          break;
        case "checkpoint":
          this._tone(740 * pitch, 880 * pitch, 0.11, "sine", v * 0.22);
          break;
        case "victory":
          this._arpeggio([523.25, 659.25, 783.99, 1046.5, 1318.5], 0.085, 0.34, v * 0.36, 1);
          break;
        case "ui_click":
          this._tone(680 * pitch, 640 * pitch, 0.045, "sine", v * 0.22);
          break;
      }
    }

    _tone(f0, f1, dur, type, amp) {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(f0, now);
      if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), now + dur);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(amp, now + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0008, now + dur);
      osc.connect(g).connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + dur + 0.02);
    }

    _noiseShot(dur, freq, amp) {
      if (!this.noiseBuf) return;
      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const filt = this.ctx.createBiquadFilter();
      filt.type = "bandpass";
      filt.frequency.value = freq;
      filt.Q.value = 0.9;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(amp, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + dur);
      src.connect(filt).connect(g).connect(this.ctx.destination);
      src.start(now);
      src.stop(now + dur + 0.02);
    }

    _arpeggio(notes, step, dur, amp, pitch = 1) {
      const now = this.ctx.currentTime;
      notes.forEach((f, idx) => {
        const t0 = now + idx * step;
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(f * pitch, t0);
        g.gain.setValueAtTime(0.001, t0);
        g.gain.linearRampToValueAtTime(amp, t0 + 0.01);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
        osc.connect(g).connect(this.ctx.destination);
        osc.start(t0);
        osc.stop(t0 + dur + 0.02);
      });
    }
  }

  window.FF.Sound = new SoundEngine();
})();
