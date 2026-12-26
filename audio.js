'use strict';

// Pure Web Audio synthesizer with soft-limited safety rail and zero silent keep-alive audio.
const ToneAudio = (() => {
  let ctx = null;
  let masterGain = null;
  let envGain = null;
  let pulseGain = null;
  let panner = null;
  let limiter = null;
  let analyser = null;
  let osc = null;
  let pulseOsc = null;
  let pulseScale = null;
  let suspendTimer = null;
  let noiseBuffer = null;

  let playing = false;
  let currentFreq = 440;
  let currentVol = 0.25;
  let currentPan = 0;
  let currentWave = 'sine';
  let softSquareWave = null;
  let lastClickAt = 0;

  function isSupported() {
    return typeof window !== 'undefined' &&
      Boolean(window.AudioContext || window.webkitAudioContext);
  }

  function safeGainFor(volume01) {
    const v = Math.max(0, Math.min(1, Number(volume01) || 0));
    // Gentle perceptual curve capped at 0.38 linear amplitude before the soft limiter.
    return Math.pow(v, 1.55) * 0.38;
  }

  function ensureContext() {
    if (ctx) return ctx;
    if (!isSupported()) return null;
    const Ctor = window.AudioContext || window.webkitAudioContext;
    ctx = new Ctor();

    envGain = ctx.createGain();
    envGain.gain.value = 0;

    pulseGain = ctx.createGain();
    pulseGain.gain.value = 1;

    masterGain = ctx.createGain();
    masterGain.gain.value = safeGainFor(currentVol);

    limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.knee.value = 12;
    limiter.ratio.value = 10;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.12;

    analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.78;

    envGain.connect(pulseGain);
    if (typeof ctx.createStereoPanner === 'function') {
      panner = ctx.createStereoPanner();
      panner.pan.value = currentPan;
      pulseGain.connect(panner);
      panner.connect(masterGain);
    } else {
      pulseGain.connect(masterGain);
    }
    masterGain.connect(limiter);
    limiter.connect(analyser);
    analyser.connect(ctx.destination);

    // Band-limited warm square wave (harmonics 1, 3, 5, 7) to avoid harsh aliasing.
    if (typeof ctx.createPeriodicWave === 'function') {
      const real = new Float32Array(9);
      const imag = new Float32Array(9);
      imag[1] = 1.0;
      imag[3] = 0.28;
      imag[5] = 0.14;
      imag[7] = 0.07;
      softSquareWave = ctx.createPeriodicWave(real, imag, { disableNormalization: false });
    }

    // Short filtered impulse buffer for flywheel mechanical detent click.
    const len = Math.max(32, Math.floor(ctx.sampleRate * 0.004));
    noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const decay = Math.exp(-i / (len * 0.24));
      ch[i] = (Math.random() * 2 - 1) * decay;
    }

    return ctx;
  }

  function applyWave(node, waveName) {
    if (!node) return;
    if (waveName === 'softSquare' && softSquareWave) {
      node.setPeriodicWave(softSquareWave);
    } else if (waveName === 'triangle') {
      node.type = 'triangle';
    } else {
      node.type = 'sine';
    }
  }

  function clearOscillator() {
    if (osc) {
      try { osc.stop(); } catch {}
      try { osc.disconnect(); } catch {}
      osc = null;
    }
    if (pulseOsc) {
      try { pulseOsc.stop(); } catch {}
      try { pulseOsc.disconnect(); } catch {}
      pulseOsc = null;
    }
    if (pulseScale) {
      try { pulseScale.disconnect(); } catch {}
      pulseScale = null;
    }
    if (pulseGain && ctx) {
      pulseGain.gain.cancelScheduledValues(ctx.currentTime);
      pulseGain.gain.setValueAtTime(1, ctx.currentTime);
    }
  }

  async function start(options = {}) {
    if (suspendTimer) {
      clearTimeout(suspendTimer);
      suspendTimer = null;
    }
    currentFreq = Math.max(20, Math.min(20000, Number(options.freq) || currentFreq));
    currentVol = options.volume !== undefined ? options.volume : currentVol;
    currentPan = options.pan !== undefined ? options.pan : currentPan;
    currentWave = options.wave || currentWave;
    const mode = options.mode || 'sweep';
    const forkStyle = options.forkStyle || 'strike';

    let ac;
    try {
      ac = ensureContext();
    } catch {
      return { ok: false, reason: 'unavailable' };
    }
    if (!ac) return { ok: false, reason: 'unavailable' };

    try {
      if (ac.state === 'suspended') {
        await ac.resume();
      }
    } catch {
      return { ok: false, reason: 'blocked' };
    }

    clearOscillator();

    const now = ac.currentTime;
    masterGain.gain.cancelScheduledValues(now);
    masterGain.gain.setValueAtTime(safeGainFor(currentVol), now);
    if (panner) {
      panner.pan.cancelScheduledValues(now);
      panner.pan.setValueAtTime(currentPan, now);
    }

    osc = ac.createOscillator();
    osc.frequency.setValueAtTime(currentFreq, now);
    applyWave(osc, mode === 'eject' ? 'sine' : currentWave);
    osc.connect(envGain);

    // Low-frequency pulsing modulation for speaker water ejection.
    if (mode === 'eject') {
      pulseGain.gain.cancelScheduledValues(now);
      pulseGain.gain.setValueAtTime(0.65, now);
      pulseOsc = ac.createOscillator();
      pulseOsc.type = 'sine';
      pulseOsc.frequency.setValueAtTime(2.6, now);
      pulseScale = ac.createGain();
      pulseScale.gain.setValueAtTime(0.35, now);
      pulseOsc.connect(pulseScale);
      pulseScale.connect(pulseGain.gain);
      pulseOsc.start(now);
    }

    envGain.gain.cancelScheduledValues(now);
    envGain.gain.setValueAtTime(0.0001, now);

    if (mode === 'fork' && forkStyle === 'strike') {
      // Smooth metallic strike with natural ~3.4s exponential decay.
      envGain.gain.linearRampToValueAtTime(1.0, now + 0.014);
      envGain.gain.exponentialRampToValueAtTime(0.0005, now + 3.4);
    } else {
      envGain.gain.linearRampToValueAtTime(1.0, now + 0.04);
    }

    osc.start(now);
    playing = true;
    return { ok: true };
  }

  function stop() {
    playing = false;
    if (suspendTimer) {
      clearTimeout(suspendTimer);
      suspendTimer = null;
    }
    if (!ctx) return;
    const now = ctx.currentTime;
    try {
      envGain.gain.cancelScheduledValues(now);
      envGain.gain.setValueAtTime(Math.max(0.0001, envGain.gain.value), now);
      envGain.gain.linearRampToValueAtTime(0, now + 0.045);
    } catch {}
    suspendTimer = setTimeout(() => {
      clearOscillator();
      if (ctx && ctx.state === 'running') {
        ctx.suspend().catch(() => {});
      }
      suspendTimer = null;
    }, 65);
  }

  function setFrequency(freq) {
    currentFreq = Math.max(20, Math.min(20000, Number(freq) || 440));
    if (osc && ctx) {
      try {
        osc.frequency.setTargetAtTime(currentFreq, ctx.currentTime, 0.012);
      } catch {}
    }
  }

  function setVolume(vol01) {
    currentVol = Math.max(0, Math.min(1, Number(vol01) || 0));
    if (masterGain && ctx) {
      try {
        masterGain.gain.setTargetAtTime(safeGainFor(currentVol), ctx.currentTime, 0.018);
      } catch {}
    }
  }

  function setPan(pan) {
    currentPan = Math.max(-1, Math.min(1, Number(pan) || 0));
    if (panner && ctx) {
      try {
        panner.pan.setTargetAtTime(currentPan, ctx.currentTime, 0.025);
      } catch {}
    }
  }

  function setWave(waveName) {
    currentWave = waveName || 'sine';
    if (osc) {
      try { applyWave(osc, currentWave); } catch {}
    }
  }

  function unlockForDetent() {
    if (suspendTimer) {
      clearTimeout(suspendTimer);
      suspendTimer = null;
    }
    let ac;
    try { ac = ensureContext(); } catch { return; }
    if (!ac) return;
    if (ac.state === 'suspended') {
      ac.resume().catch(() => {});
    }
  }

  function scheduleIdleSuspend(delayMs = 350) {
    if (playing || !ctx) return;
    if (suspendTimer) {
      clearTimeout(suspendTimer);
      suspendTimer = null;
    }
    suspendTimer = setTimeout(() => {
      if (!playing && ctx && ctx.state === 'running') {
        ctx.suspend().catch(() => {});
      }
      suspendTimer = null;
    }, delayMs);
  }

  function clickDetent(intensity = 0.5) {
    if (!ctx || ctx.state === 'suspended') unlockForDetent();
    if (!ctx || ctx.state !== 'running' || !noiseBuffer) return;
    const nowMs = performance.now();
    if (nowMs - lastClickAt < 22) return;
    lastClickAt = nowMs;

    try {
      const tickSource = ctx.createBufferSource();
      tickSource.buffer = noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1900;
      filter.Q.value = 2.6;
      const gain = ctx.createGain();
      const base = playing ? 0.028 : 0.042;
      const level = Math.max(0.018, Math.min(0.085, base + intensity * 0.036));
      gain.gain.value = level;
      tickSource.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      tickSource.start();
    } catch {}
    if (!playing) scheduleIdleSuspend(350);
  }

  function getTimeDomain(buf) {
    if (!analyser || !playing) return false;
    try {
      analyser.getByteTimeDomainData(buf);
      return true;
    } catch {
      return false;
    }
  }

  function getFrequencyData(buf) {
    if (!analyser || !playing) return false;
    try {
      analyser.getByteFrequencyData(buf);
      return true;
    } catch {
      return false;
    }
  }

  function dispose() {
    playing = false;
    if (suspendTimer) {
      clearTimeout(suspendTimer);
      suspendTimer = null;
    }
    clearOscillator();
    if (ctx) {
      try { ctx.close().catch(() => {}); } catch {}
      ctx = null;
    }
  }

  return {
    isSupported,
    start,
    stop,
    setFrequency,
    setVolume,
    setPan,
    setWave,
    unlockForDetent,
    scheduleIdleSuspend,
    clickDetent,
    getTimeDomain,
    getFrequencyData,
    dispose,
    isPlaying: () => playing
  };
})();
