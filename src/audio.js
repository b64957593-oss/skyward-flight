/* Skyward: synthesized sound. No audio files: engine, wind, stall horn, chimes and crash are all generated. */
(function (S) {
  'use strict';

  function Audio() {
    this.ctx = null;
    this.muted = false;
  }

  /** Browsers only allow audio after a user gesture, so this runs on the first key or click. */
  Audio.prototype.start = function () {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    var ctx = this.ctx = new AC();
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.5;
    this.master.connect(ctx.destination);

    // Engine: two detuned saws through a low-pass, for that buzzy little piston engine.
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 400;
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.master);
    this.osc1 = ctx.createOscillator(); this.osc1.type = 'sawtooth';
    this.osc2 = ctx.createOscillator(); this.osc2.type = 'square';
    this.osc1.connect(this.engineFilter); this.osc2.connect(this.engineFilter);
    this.osc1.start(); this.osc2.start();

    // Wind: filtered noise that rises with airspeed.
    var len = ctx.sampleRate * 2;
    var buf = ctx.createBuffer(1, len, ctx.sampleRate);
    var d = buf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
    var noise = ctx.createBufferSource();
    noise.buffer = buf; noise.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.Q.value = 0.6;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    noise.connect(this.windFilter); this.windFilter.connect(this.windGain); this.windGain.connect(this.master);
    noise.start();

    // Stall horn.
    this.horn = ctx.createOscillator(); this.horn.type = 'square'; this.horn.frequency.value = 720;
    this.hornGain = ctx.createGain(); this.hornGain.gain.value = 0;
    this.horn.connect(this.hornGain); this.hornGain.connect(this.master);
    this.horn.start();
  };

  Audio.prototype.setMuted = function (m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.5, this.ctx.currentTime, 0.05);
  };

  Audio.prototype.update = function (plane, paused) {
    if (!this.ctx) return;
    var t = this.ctx.currentTime;
    var s = plane.speed();
    var on = !plane.crashed && !paused;
    var rpm = 38 + plane.throttle * 70 + Math.min(s, 120) * 0.25 + (plane.boosting ? 25 : 0);
    this.osc1.frequency.setTargetAtTime(rpm, t, 0.1);
    this.osc2.frequency.setTargetAtTime(rpm * 0.5 + 1.5, t, 0.1);
    this.engineFilter.frequency.setTargetAtTime(260 + plane.throttle * 900 + (plane.boosting ? 900 : 0), t, 0.1);
    this.engineGain.gain.setTargetAtTime(on ? 0.1 + plane.throttle * 0.16 : 0, t, 0.15);
    this.windFilter.frequency.setTargetAtTime(300 + s * 12, t, 0.2);
    this.windGain.gain.setTargetAtTime(on ? Math.min(s / 120, 1) * 0.35 : 0, t, 0.2);
    var horn = on && plane.stalled && Math.floor(t * 4) % 2 === 0;
    this.hornGain.gain.setTargetAtTime(horn ? 0.05 : 0, t, 0.01);
  };

  Audio.prototype.blip = function (freqs, dur, type, vol) {
    if (!this.ctx) return;
    var ctx = this.ctx, t = ctx.currentTime;
    var self = this;
    freqs.forEach(function (f, i) {
      var o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type || 'triangle';
      o.frequency.value = f;
      g.gain.setValueAtTime(0, t + i * dur * 0.6);
      g.gain.linearRampToValueAtTime(vol || 0.18, t + i * dur * 0.6 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + i * dur * 0.6 + dur);
      o.connect(g); g.connect(self.master);
      o.start(t + i * dur * 0.6); o.stop(t + i * dur * 0.6 + dur + 0.05);
    });
  };

  Audio.prototype.ring = function (combo) {
    var base = 660 * Math.pow(1.06, Math.min(combo, 8));
    this.blip([base, base * 1.25, base * 1.5], 0.16, 'triangle', 0.16);
  };
  Audio.prototype.click = function () { this.blip([420], 0.05, 'square', 0.06); };
  Audio.prototype.landing = function () { this.blip([523, 659, 784, 1046], 0.14, 'triangle', 0.14); };

  Audio.prototype.crash = function () {
    if (!this.ctx) return;
    var ctx = this.ctx, t = ctx.currentTime;
    var src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    var f = ctx.createBiquadFilter(); f.type = 'lowpass';
    f.frequency.setValueAtTime(1800, t); f.frequency.exponentialRampToValueAtTime(80, t + 1.6);
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.7, t); g.gain.exponentialRampToValueAtTime(0.001, t + 1.8);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t); src.stop(t + 1.9);
  };

  S.Audio = Audio;
})(window.Skyward = window.Skyward || {});
