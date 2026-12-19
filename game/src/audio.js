// Procedural WebAudio: engine hum tied to throttle, wind, chimes, thuds. No assets.
export class SoundBank {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engine = null;
  }

  ensure() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.9;
    this.master.connect(this.ctx.destination);

    // Engine: two detuned saws through a lowpass, plus filtered noise for wind.
    const g = this.ctx.createGain(); g.gain.value = 0.0;
    const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
    this.oscA = this.ctx.createOscillator(); this.oscA.type = 'sawtooth';
    this.oscB = this.ctx.createOscillator(); this.oscB.type = 'square';
    this.oscA.frequency.value = 55; this.oscB.frequency.value = 110.5;
    const gB = this.ctx.createGain(); gB.gain.value = 0.35;
    this.oscA.connect(lp); this.oscB.connect(gB); gB.connect(lp);
    lp.connect(g); g.connect(this.master);
    this.oscA.start(); this.oscB.start();
    this.engineGain = g; this.engineFilter = lp;

    const len = this.ctx.sampleRate * 2;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const noise = this.ctx.createBufferSource(); noise.buffer = buf; noise.loop = true;
    const bp = this.ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 700; bp.Q.value = 0.6;
    const ng = this.ctx.createGain(); ng.gain.value = 0;
    noise.connect(bp); bp.connect(ng); ng.connect(this.master);
    noise.start();
    this.windGain = ng; this.windFilter = bp;
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.9;
  }

  update(throttle, speed, running) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const rpm = running ? 42 + throttle * 78 : 0;
    this.oscA.frequency.setTargetAtTime(Math.max(30, rpm), t, 0.08);
    this.oscB.frequency.setTargetAtTime(Math.max(60, rpm * 2.01), t, 0.08);
    this.engineFilter.frequency.setTargetAtTime(300 + throttle * 900, t, 0.1);
    this.engineGain.gain.setTargetAtTime(running ? 0.05 + throttle * 0.075 : 0, t, 0.12);
    this.windGain.gain.setTargetAtTime(running ? Math.min(0.09, speed * 0.0009) : 0, t, 0.2);
    this.windFilter.frequency.setTargetAtTime(420 + speed * 7, t, 0.2);
  }

  tone(freq, dur, type = 'sine', vol = 0.16, when = 0, slideTo = null) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + when;
    const o = this.ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(this.master);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }

  chime(combo = 1) { // gate cleared: little lantern bell arpeggio, rises with combo
    const base = 660 * Math.pow(2, Math.min(combo, 8) / 12);
    this.tone(base, 0.5, 'sine', 0.16);
    this.tone(base * 1.5, 0.55, 'sine', 0.12, 0.07);
    this.tone(base * 2, 0.7, 'triangle', 0.08, 0.14);
  }
  drop() { this.tone(880, 0.45, 'sine', 0.1, 0, 330); }
  delivered() { this.tone(523, 0.4, 'triangle', 0.16); this.tone(784, 0.6, 'triangle', 0.16, 0.1); this.tone(1046, 0.8, 'sine', 0.12, 0.2); }
  miss() { this.tone(196, 0.4, 'triangle', 0.12, 0, 147); }
  thud(hard = false) {
    this.tone(hard ? 70 : 95, hard ? 0.5 : 0.3, 'sine', 0.3, 0, 38);
    this.tone(160, 0.18, 'square', 0.05, 0, 60);
  }
  stallWarn() { this.tone(1180, 0.12, 'square', 0.045); }
  fanfare() {
    [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.7, 'triangle', 0.15, i * 0.13));
    this.tone(1318, 1.1, 'sine', 0.1, 0.55);
  }
}
