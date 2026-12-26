'use strict';

(() => {
  const el = id => document.getElementById(id);
  const STORAGE_KEY = 'tone-wheel.state';
  const LANG_KEY = 'tone-wheel.language';
  const SCHEMA_VERSION = 1;
  const MIN_FREQ = 20;
  const MAX_FREQ = 20000;
  const LOG_MIN = Math.log(MIN_FREQ);
  const LOG_MAX = Math.log(MAX_FREQ);
  const LOG_SPAN = LOG_MAX - LOG_MIN;
  const RAD_PER_FULL_SWEEP = Math.PI * 6; // 3 full turns across 20 Hz - 20 kHz
  const EJECT_DURATION_SEC = 30;
  const RING_CIRCUMFERENCE = 2 * Math.PI * 133;
  const PUBLIC_ORIGIN = 'https://peterkuo.github.io/tone-wheel/';
  const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const DEFAULT_STATE = Object.freeze({
    schemaVersion: SCHEMA_VERSION,
    mode: 'sweep',
    freq: 440,
    volume: 25,
    pan: 0,
    wave: 'sine',
    detent: true,
    meter: 'wave',
    forkStyle: 'strike',
    refA4: 440
  });

  // Global error escape hatch (no blank dead screen).
  const errorBar = el('errorBar');
  function showFatalError() {
    if (errorBar) errorBar.hidden = false;
  }
  window.addEventListener('error', () => showFatalError());
  window.addEventListener('unhandledrejection', () => showFatalError());
  el('errorReset').onclick = () => {
    try { localStorage.removeItem(STORAGE_KEY); } catch {}
    try { localStorage.removeItem(LANG_KEY); } catch {}
    if (errorBar) errorBar.hidden = true;
    stopPlayback();
    state = { ...DEFAULT_STATE };
    ToneAudio.setVolume(state.volume / 100);
    ToneAudio.setPan(0);
    ToneAudio.setWave(state.wave);
    wheelAngle = freqToNorm(state.freq) * RAD_PER_FULL_SWEEP;
    lastTickBucket = Math.floor(wheelAngle / (Math.PI / 18));
    updateRotorDOM();
    updatePrefsDOM();
    updateVolumeDOM();
    updatePanDOM();
    updateMeterDOM();
    updateModeDOM();
    showToast(t('resetDone'));
  };

  // Safe storage helpers (only getItem / setItem / removeItem for archive isolation).
  function readState() {
    let raw = null;
    try { raw = localStorage.getItem(STORAGE_KEY); } catch { return { ...DEFAULT_STATE }; }
    if (!raw) return { ...DEFAULT_STATE };
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_STATE };
      return sanitizeState(parsed);
    } catch {
      return { ...DEFAULT_STATE };
    }
  }

  function sanitizeState(obj) {
    const modes = ['sweep', 'balance', 'eject', 'fork'];
    const waves = ['sine', 'triangle', 'softSquare'];
    const meters = ['wave', 'spec', 'off'];
    const forkStyles = ['strike', 'hold'];
    const refs = [440, 432, 442];
    const mode = modes.includes(obj.mode) ? obj.mode : DEFAULT_STATE.mode;
    const freqNum = Number(obj.freq);
    const freq = Number.isFinite(freqNum) ? clampFreq(freqNum) : DEFAULT_STATE.freq;
    const volNum = Number(obj.volume);
    const volume = Number.isFinite(volNum) ? Math.max(0, Math.min(100, Math.round(volNum))) : DEFAULT_STATE.volume;
    const panNum = Number(obj.pan);
    const pan = [-1, 0, 1].includes(panNum) ? panNum : DEFAULT_STATE.pan;
    const wave = waves.includes(obj.wave) ? obj.wave : DEFAULT_STATE.wave;
    const meter = meters.includes(obj.meter) ? obj.meter : DEFAULT_STATE.meter;
    const forkStyle = forkStyles.includes(obj.forkStyle) ? obj.forkStyle : DEFAULT_STATE.forkStyle;
    const refNum = Number(obj.refA4);
    const refA4 = refs.includes(refNum) ? refNum : DEFAULT_STATE.refA4;
    const detent = typeof obj.detent === 'boolean' ? obj.detent : DEFAULT_STATE.detent;
    return { schemaVersion: SCHEMA_VERSION, mode, freq, volume, pan, wave, detent, meter, forkStyle, refA4 };
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...state, schemaVersion: SCHEMA_VERSION }));
    } catch {}
  }

  function clampFreq(f) {
    return Math.max(MIN_FREQ, Math.min(MAX_FREQ, Math.round(f * 100) / 100));
  }

  function freqToNorm(f) {
    const c = Math.max(MIN_FREQ, Math.min(MAX_FREQ, f));
    return (Math.log(c) - LOG_MIN) / LOG_SPAN;
  }

  function normToFreq(n) {
    const clamped = Math.max(0, Math.min(1, n));
    return Math.exp(LOG_MIN + clamped * LOG_SPAN);
  }

  function formatFreq(f) {
    if (f >= 1000) return f.toFixed(0);
    return f.toFixed(1);
  }

  function freqToNote(freq, refA4) {
    const midi = 69 + 12 * Math.log2(freq / refA4);
    const nearest = Math.round(midi);
    const cents = Math.round((midi - nearest) * 100);
    const name = NOTE_NAMES[((nearest % 12) + 12) % 12];
    const octave = Math.floor(nearest / 12) - 1;
    const sign = cents === 0 ? '±' : cents > 0 ? '+' : '−';
    return { label: `${name}${octave}`, text: `${name}${octave} ${sign}${Math.abs(cents)}¢` };
  }

  function bandKeyFor(freq) {
    if (freq < 60) return 'bandSub';
    if (freq < 250) return 'bandLow';
    if (freq < 2000) return 'bandMid';
    if (freq < 8000) return 'bandHigh';
    return 'bandAir';
  }

  function stepForFreq(freq, coarse) {
    if (freq < 100) return coarse ? 5 : 0.5;
    if (freq < 500) return coarse ? 10 : 1;
    if (freq < 2000) return coarse ? 50 : 5;
    if (freq < 8000) return coarse ? 200 : 20;
    return coarse ? 500 : 50;
  }

  // Parse optional URL hash parameters (#mode=fork&freq=440&pan=0&wave=sine).
  function parseHashOverrides() {
    if (!location.hash || location.hash.length < 2) return null;
    const params = new URLSearchParams(location.hash.slice(1));
    const patch = {};
    if (params.has('mode')) patch.mode = params.get('mode');
    if (params.has('freq')) patch.freq = Number(params.get('freq'));
    if (params.has('pan')) patch.pan = Number(params.get('pan'));
    if (params.has('wave')) patch.wave = params.get('wave');
    if (params.has('a4')) patch.refA4 = Number(params.get('a4'));
    return Object.keys(patch).length ? patch : null;
  }

  let state = readState();
  const hashPatch = parseHashOverrides();
  if (hashPatch) {
    state = sanitizeState({ ...state, ...hashPatch });
  }

  // Language setup (shared with webapp-kit convention).
  const language = el('language');
  const dialog = document.querySelector('dialog');
  let choice = matchLanguage(new URLSearchParams(location.search).get('lang'));
  if (!choice) {
    try { choice = matchLanguage(localStorage.getItem(LANG_KEY)); } catch {}
  }

  const versionText = typeof RELEASE === 'string' ? RELEASE + ' · Beta' : 'v002 · Beta';
  el('version').textContent = versionText;
  language.add(new Option('', 'auto'));
  for (const [code, text] of Object.entries(messages)) language.add(new Option(text.name, code));

  function activeLang() {
    return choice || detectLanguage(navigator.languages, navigator.language);
  }

  function t(key) {
    const code = activeLang();
    return messages[code]?.[key] ?? messages.en[key] ?? key;
  }

  // Render guide paragraphs using safe DOM parsing (only <strong> tags allowed).
  function setRichText(node, html) {
    node.replaceChildren();
    const parts = String(html || '').split(/(<strong>[\s\S]*?<\/strong>)/g);
    for (const part of parts) {
      if (part.startsWith('<strong>') && part.endsWith('</strong>')) {
        const strong = document.createElement('strong');
        strong.textContent = part.slice(8, -9);
        node.append(strong);
      } else if (part) {
        node.append(document.createTextNode(part));
      }
    }
  }

  // Runtime status & animation state.
  let playing = false;
  let audioErrorKey = '';
  let autoSweep = false;
  let autoSweepDir = 1;
  let autoPan = false;
  let autoPanTimer = null;
  let ejectTimerId = null;
  let ejectEndAt = 0;
  let forkStopTimer = null;
  let toastTimer = null;
  let toastUndoHandler = null;

  // Flywheel physics state.
  let wheelAngle = freqToNorm(state.freq) * RAD_PER_FULL_SWEEP;
  let wheelVelocity = 0;
  let lastTickBucket = Math.floor(wheelAngle / (Math.PI / 18));
  let dragging = false;
  let dragPointerId = null;
  let lastPointerAngle = 0;
  let lastPointerTime = 0;
  let rafId = null;
  let lastFrameTime = 0;

  const prefersReducedMotion = () => {
    try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
  };

  function syncBusyFlag() {
    window.__toneWheelBusy = playing || autoSweep || autoPan || Boolean(ejectTimerId);
  }

  function hideToast() {
    const toast = el('toast');
    const undoBtn = el('toastUndo');
    toastUndoHandler = null;
    if (toastTimer) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    if (undoBtn) undoBtn.hidden = true;
    toast.classList.remove('has-action');
    try {
      if (typeof toast.hidePopover === 'function' && toast.matches(':popover-open')) {
        toast.hidePopover();
      }
    } catch {}
    toast.hidden = true;
  }

  function showToast(msg, opts = {}) {
    const toast = el('toast');
    const textNode = el('toastText');
    const undoBtn = el('toastUndo');
    if (textNode) textNode.textContent = msg;
    else toast.textContent = msg;
    const hasUndo = typeof opts.onUndo === 'function';
    toastUndoHandler = hasUndo ? opts.onUndo : null;
    if (undoBtn) {
      undoBtn.hidden = !hasUndo;
      undoBtn.textContent = opts.undoLabel || t('undo');
    }
    toast.classList.toggle('has-action', hasUndo);
    toast.hidden = false;
    try {
      if (typeof toast.showPopover === 'function') {
        if (toast.matches(':popover-open')) toast.hidePopover();
        toast.showPopover();
      }
    } catch {}
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => hideToast(), opts.durationMs || (hasUndo ? 4500 : 1850));
  }

  el('toastUndo').onclick = () => {
    const fn = toastUndoHandler;
    hideToast();
    if (fn) fn();
  };

  // Generate precision SVG radial dial ticks around the flywheel.
  function buildDialTicks() {
    const svg = el('dialTicks');
    const ns = 'http://www.w3.org/2000/svg';
    svg.replaceChildren();
    const cx = 140;
    const cy = 140;
    const total = 72;
    for (let i = 0; i < total; i++) {
      const deg = (i / total) * 360 - 90;
      const rad = (deg * Math.PI) / 180;
      const major = i % 6 === 0;
      const rOut = 136;
      const rIn = major ? 123 : 129;
      const line = document.createElementNS(ns, 'line');
      line.setAttribute('x1', (cx + Math.cos(rad) * rIn).toFixed(2));
      line.setAttribute('y1', (cy + Math.sin(rad) * rIn).toFixed(2));
      line.setAttribute('x2', (cx + Math.cos(rad) * rOut).toFixed(2));
      line.setAttribute('y2', (cy + Math.sin(rad) * rOut).toFixed(2));
      line.setAttribute('stroke', i === 0 ? '#a63d25' : major ? '#4b504c' : '#9c988e');
      line.setAttribute('stroke-width', i === 0 ? '2.4' : major ? '1.6' : '1');
      line.setAttribute('stroke-linecap', 'round');
      svg.append(line);
    }
  }

  // Analog sliding vernier scale canvas.
  const scaleCanvas = el('scaleCanvas');
  const scaleCtx = scaleCanvas.getContext('2d');
  const SCALE_MARKS = [20, 30, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 3150, 4000, 6300, 8000, 10000, 16000, 20000];

  function drawScale() {
    if (!scaleCtx) return;
    const w = scaleCanvas.width;
    const h = scaleCanvas.height;
    scaleCtx.clearRect(0, 0, w, h);

    const centerNorm = freqToNorm(state.freq);
    const windowSpan = 0.34; // Fraction of full log spectrum visible at once.
    const xOfNorm = n => ((n - centerNorm) / windowSpan + 0.5) * w;

    // Fine background ticks every 0.01 log-unit.
    scaleCtx.strokeStyle = '#c8c3b8';
    scaleCtx.lineWidth = 1;
    scaleCtx.beginPath();
    const startN = Math.max(0, Math.floor((centerNorm - windowSpan * 0.55) * 100) / 100);
    const endN = Math.min(1, centerNorm + windowSpan * 0.55);
    for (let n = startN; n <= endN; n += 0.01) {
      const x = Math.round(xOfNorm(n)) + 0.5;
      scaleCtx.moveTo(x, h - 10);
      scaleCtx.lineTo(x, h);
    }
    scaleCtx.stroke();

    // Labeled octave-ish marks.
    scaleCtx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    scaleCtx.textAlign = 'center';
    scaleCtx.textBaseline = 'top';
    for (const hz of SCALE_MARKS) {
      const x = xOfNorm(freqToNorm(hz));
      if (x < -20 || x > w + 20) continue;
      scaleCtx.strokeStyle = '#5a5f5b';
      scaleCtx.lineWidth = 1.4;
      scaleCtx.beginPath();
      scaleCtx.moveTo(x, h - 18);
      scaleCtx.lineTo(x, h);
      scaleCtx.stroke();

      scaleCtx.fillStyle = '#4d524e';
      const label = hz >= 1000 ? (hz % 1000 === 0 ? (hz / 1000) + 'k' : (hz / 1000).toFixed(1) + 'k') : String(hz);
      scaleCtx.fillText(label, x, 6);
    }

    // Center needle indicator.
    const cx = Math.round(w / 2) + 0.5;
    scaleCtx.strokeStyle = '#a63d25';
    scaleCtx.lineWidth = 2.2;
    scaleCtx.beginPath();
    scaleCtx.moveTo(cx, 0);
    scaleCtx.lineTo(cx, h);
    scaleCtx.stroke();

    scaleCtx.fillStyle = '#a63d25';
    scaleCtx.beginPath();
    scaleCtx.moveTo(cx - 5, 0);
    scaleCtx.lineTo(cx + 5, 0);
    scaleCtx.lineTo(cx, 7);
    scaleCtx.closePath();
    scaleCtx.fill();
  }

  // Real-time oscilloscope / spectrum trace.
  const scopeCanvas = el('scopeCanvas');
  const scopeCtx = scopeCanvas.getContext('2d');
  const timeBuf = new Uint8Array(512);
  const freqBuf = new Uint8Array(512);
  let simPhase = 0;

  function drawScope(dt) {
    if (!scopeCtx) return;
    const w = scopeCanvas.width;
    const h = scopeCanvas.height;
    scopeCtx.clearRect(0, 0, w, h);

    // Subtle center baseline.
    scopeCtx.strokeStyle = '#d3cec2';
    scopeCtx.lineWidth = 1;
    scopeCtx.beginPath();
    scopeCtx.moveTo(0, h / 2);
    scopeCtx.lineTo(w, h / 2);
    scopeCtx.stroke();

    scopeCanvas.classList.toggle('is-off', state.meter === 'off');
    if (state.meter === 'off' || !playing) return;

    if (state.meter === 'spec') {
      const hasData = ToneAudio.getFrequencyData(freqBuf);
      const bars = 40;
      const step = w / bars;
      scopeCtx.fillStyle = state.mode === 'eject' ? '#a63d25' : '#2e5d47';
      if (hasData) {
        for (let i = 0; i < bars; i++) {
          const idx = Math.min(freqBuf.length - 1, Math.floor(Math.pow(i / bars, 1.8) * 180));
          const mag = (freqBuf[idx] / 255) * (h - 10);
          scopeCtx.fillRect(i * step + 2, h - 4 - mag, Math.max(2, step - 4), Math.max(2, mag));
        }
      } else {
        const target = Math.floor(freqToNorm(state.freq) * (bars - 1));
        for (let i = 0; i < bars; i++) {
          const dist = Math.abs(i - target);
          const mag = Math.max(2, Math.exp(-dist * dist * 0.25) * (h - 14) * (0.35 + state.volume / 160));
          scopeCtx.fillRect(i * step + 2, h - 4 - mag, Math.max(2, step - 4), mag);
        }
      }
      return;
    }

    const hasWave = ToneAudio.getTimeDomain(timeBuf);
    scopeCtx.strokeStyle = state.mode === 'eject' ? '#a63d25' : '#222624';
    scopeCtx.lineWidth = 1.8;
    scopeCtx.beginPath();

    if (hasWave) {
      let maxDev = 0;
      for (let i = 0; i < timeBuf.length; i++) maxDev = Math.max(maxDev, Math.abs(timeBuf[i] - 128));
      if (maxDev > 1) {
        for (let i = 0; i < timeBuf.length; i++) {
          const x = (i / (timeBuf.length - 1)) * w;
          const y = h / 2 + ((timeBuf[i] - 128) / 128) * (h * 0.42);
          if (i === 0) scopeCtx.moveTo(x, y);
          else scopeCtx.lineTo(x, y);
        }
        scopeCtx.stroke();
        return;
      }
    }

    // Fallback smooth mathematical waveform when browser AudioContext is muted in headless tests.
    simPhase += dt * Math.min(24, 3 + freqToNorm(state.freq) * 18);
    const amp = (h * 0.34) * Math.max(0.18, state.volume / 100);
    const cycles = 2 + freqToNorm(state.freq) * 8;
    const effectiveWave = state.mode === 'eject' ? 'sine' : state.wave;
    for (let x = 0; x <= w; x += 2) {
      const p = (x / w) * cycles * Math.PI * 2 + simPhase;
      let yNorm = Math.sin(p);
      if (effectiveWave === 'triangle') yNorm = (2 / Math.PI) * Math.asin(Math.sin(p));
      else if (effectiveWave === 'softSquare') yNorm = Math.sin(p) * 0.8 + Math.sin(3 * p) * 0.25;
      const y = h / 2 + yNorm * amp;
      if (x === 0) scopeCtx.moveTo(x, y);
      else scopeCtx.lineTo(x, y);
    }
    scopeCtx.stroke();
  }

  function updateRotorDOM() {
    el('flywheelRotor').style.transform = `rotate(${((wheelAngle * 180) / Math.PI).toFixed(2)}deg)`;
  }

  function updateReadoutDOM() {
    const fStr = formatFreq(state.freq);
    el('freqValue').textContent = fStr;
    el('bandTag').textContent = t(bandKeyFor(state.freq));
    el('noteReadout').textContent = freqToNote(state.freq, state.refA4).text;

    const slider = el('flywheel');
    slider.setAttribute('aria-valuenow', String(Math.round(state.freq)));
    slider.setAttribute('aria-valuetext', `${fStr} Hz`);

    const modeNameKey = {
      sweep: 'modeSweep',
      balance: 'modeBalance',
      eject: 'modeEject',
      fork: 'modeFork'
    }[state.mode];
    el('sharePreview').textContent = `${fStr} Hz · ${t(modeNameKey)}`;

    for (const btn of document.querySelectorAll('#forkGrid button, .quick-bands button')) {
      const bf = Number(btn.dataset.freq);
      btn.setAttribute('aria-pressed', String(Math.abs(state.freq - bf) < 0.6));
    }
    drawScale();
  }

  function updateStatusDOM() {
    const badge = el('statusBadge');
    const txt = el('statusText');
    if (audioErrorKey) {
      badge.dataset.state = 'error';
      txt.textContent = t(audioErrorKey);
    } else if (playing && state.mode === 'eject') {
      badge.dataset.state = 'draining';
      txt.textContent = t('statusDraining');
    } else if (playing) {
      badge.dataset.state = 'playing';
      txt.textContent = t('statusPlaying');
    } else {
      badge.dataset.state = 'idle';
      txt.textContent = t('statusIdle');
    }

    const playBtn = el('playBtn');
    playBtn.setAttribute('aria-pressed', String(playing));
    el('playGlyphPlay').hidden = playing;
    el('playGlyphStop').hidden = !playing;
    if (state.mode === 'eject') {
      el('playLabel').textContent = t(playing ? 'ejectStop' : 'ejectStart');
    } else {
      el('playLabel').textContent = t(playing ? 'stop' : 'play');
    }

    el('autoSweepBtn').setAttribute('aria-pressed', String(autoSweep));
    el('autoSweepBtn').textContent = t(autoSweep ? 'autoSweepStop' : 'autoSweep');
    el('panAutoBtn').setAttribute('aria-pressed', String(autoPan));
    el('panAutoBtn').textContent = t(autoPan ? 'panAutoStop' : 'panAuto');
    syncBusyFlag();
  }

  function updateModeDOM() {
    const modeMap = {
      sweep: 'modeSweep',
      balance: 'modeBalance',
      eject: 'modeEject',
      fork: 'modeFork'
    };
    for (const [m, id] of Object.entries(modeMap)) {
      el(id).setAttribute('aria-pressed', String(m === state.mode));
    }
    el('panelSweep').hidden = state.mode !== 'sweep';
    el('panelBalance').hidden = state.mode !== 'balance';
    el('panelEject').hidden = state.mode !== 'eject';
    el('panelFork').hidden = state.mode !== 'fork';
    el('ejectRing').hidden = state.mode !== 'eject';
    el('ejectTimer').hidden = state.mode !== 'eject';
    updateStatusDOM();
    updateReadoutDOM();
  }

  function updatePanDOM() {
    for (const btn of document.querySelectorAll('.pan-group button')) {
      btn.setAttribute('aria-pressed', String(Number(btn.dataset.pan) === state.pan));
    }
  }

  function updateMeterDOM() {
    el('meterWave').setAttribute('aria-pressed', String(state.meter === 'wave'));
    el('meterSpec').setAttribute('aria-pressed', String(state.meter === 'spec'));
    el('meterOff').setAttribute('aria-pressed', String(state.meter === 'off'));
    drawScope(0.016);
  }

  function updateVolumeDOM() {
    el('volumeSlider').value = String(state.volume);
    el('volumePct').textContent = `${state.volume}%`;
    const warn = el('volumeWarn');
    const high = state.volume >= 70;
    warn.classList.toggle('is-high', high);
    warn.textContent = t(high ? 'volumeHigh' : 'volumeSafe');
  }

  function updateForkButtonsDOM() {
    for (const btn of document.querySelectorAll('#forkGrid button[data-semitone]')) {
      const semi = Number(btn.dataset.semitone);
      const note = btn.dataset.note || '';
      const hz = Math.round(state.refA4 * Math.pow(2, semi / 12) * 100) / 100;
      btn.dataset.freq = String(hz);
      btn.textContent = `${note} ${hz.toFixed(1)}`;
    }
  }

  function updatePrefsDOM() {
    el('prefDetent').checked = state.detent;
    el('prefWave').value = state.wave;
    el('prefForkStyle').value = state.forkStyle;
    el('prefRefA4').value = String(state.refA4);
    updateForkButtonsDOM();
  }

  function updateEjectProgress(remainingSec) {
    const pct = Math.max(0, Math.min(1, 1 - remainingSec / EJECT_DURATION_SEC));
    el('ejectRingArc').style.strokeDashoffset = (RING_CIRCUMFERENCE * (1 - pct)).toFixed(2);
    const s = Math.max(0, Math.ceil(remainingSec));
    el('ejectTimer').textContent = t('ejectLeft').replace('{s}', String(s));
  }

  function setFreq(nextFreq, opts = {}) {
    state.freq = clampFreq(nextFreq);
    if (!opts.keepAngle) {
      wheelAngle = freqToNorm(state.freq) * RAD_PER_FULL_SWEEP;
      lastTickBucket = Math.floor(wheelAngle / (Math.PI / 18));
      updateRotorDOM();
    }
    ToneAudio.setFrequency(state.freq);
    updateReadoutDOM();
    if (!opts.skipSave) saveState();
  }

  function stopAutoSweep() {
    autoSweep = false;
  }

  function stopAutoPan() {
    autoPan = false;
    if (autoPanTimer) {
      clearInterval(autoPanTimer);
      autoPanTimer = null;
    }
  }

  function stopEjectTimer() {
    if (ejectTimerId) {
      clearInterval(ejectTimerId);
      ejectTimerId = null;
    }
    el('ejectRingArc').style.strokeDashoffset = String(RING_CIRCUMFERENCE);
    el('ejectTimer').textContent = `${EJECT_DURATION_SEC}s`;
  }

  function clearForkTimer() {
    if (forkStopTimer) {
      clearTimeout(forkStopTimer);
      forkStopTimer = null;
    }
  }

  function stopPlayback() {
    playing = false;
    audioErrorKey = '';
    clearForkTimer();
    stopAutoSweep();
    stopAutoPan();
    stopEjectTimer();
    ToneAudio.stop();
    updateStatusDOM();
    drawScope(0.016);
  }

  async function startPlayback() {
    clearForkTimer();
    stopEjectTimer();
    audioErrorKey = '';
    const effectivePan = state.mode === 'balance' ? state.pan : 0;
    const res = await ToneAudio.start({
      freq: state.freq,
      volume: state.volume / 100,
      pan: effectivePan,
      wave: state.wave,
      mode: state.mode,
      forkStyle: state.forkStyle
    });
    if (!res.ok) {
      playing = false;
      audioErrorKey = res.reason === 'unavailable' ? 'statusNoAudio' : 'statusAudioErr';
      updateStatusDOM();
      return;
    }
    playing = true;
    if (state.mode === 'eject') {
      ejectEndAt = Date.now() + EJECT_DURATION_SEC * 1000;
      updateEjectProgress(EJECT_DURATION_SEC);
      ejectTimerId = setInterval(() => {
        const left = (ejectEndAt - Date.now()) / 1000;
        if (left <= 0) {
          stopPlayback();
          showToast(t('ejectDone'));
          return;
        }
        updateEjectProgress(left);
      }, 100);
    } else if (state.mode === 'fork' && state.forkStyle === 'strike') {
      forkStopTimer = setTimeout(() => {
        if (playing && state.mode === 'fork' && state.forkStyle === 'strike') {
          stopPlayback();
        }
      }, 3450);
    }
    updateStatusDOM();
    ensureLoop();
  }

  function togglePlayback() {
    if (playing) stopPlayback();
    else startPlayback();
  }

  // Animation loop: flywheel inertia + auto-sweep + live oscilloscope.
  function ensureLoop() {
    if (rafId !== null || document.hidden) return;
    lastFrameTime = performance.now();
    rafId = requestAnimationFrame(tick);
  }

  function tick(now) {
    const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000));
    lastFrameTime = now;
    let keepRunning = false;

    if (!dragging && Math.abs(wheelVelocity) > 0.015 && !prefersReducedMotion()) {
      wheelAngle += wheelVelocity * dt;
      wheelVelocity *= Math.pow(0.08, dt); // Smooth weighted brass flywheel damping.
      const norm = wheelAngle / RAD_PER_FULL_SWEEP;
      if (norm <= 0) {
        wheelAngle = 0;
        wheelVelocity = 0;
      } else if (norm >= 1) {
        wheelAngle = RAD_PER_FULL_SWEEP;
        wheelVelocity = 0;
      }
      applyAngleChange(wheelAngle, Math.min(1, Math.abs(wheelVelocity) / 8), true);
      keepRunning = true;
    } else if (!dragging && Math.abs(wheelVelocity) > 0) {
      wheelVelocity = 0;
      saveState();
      if (!playing) ToneAudio.scheduleIdleSuspend(300);
    }

    if (autoSweep && playing) {
      let norm = freqToNorm(state.freq) + autoSweepDir * dt * 0.055;
      if (norm >= 1) { norm = 1; autoSweepDir = -1; }
      else if (norm <= 0) { norm = 0; autoSweepDir = 1; }
      setFreq(normToFreq(norm), { skipSave: true });
      keepRunning = true;
    }

    if (playing && state.meter !== 'off') {
      drawScope(dt);
      keepRunning = true;
    }

    if (keepRunning && !document.hidden) {
      rafId = requestAnimationFrame(tick);
    } else {
      rafId = null;
      if (!dragging && Math.abs(wheelVelocity) <= 0.015) saveState();
    }
  }

  function applyAngleChange(angle, speedNorm, skipSave) {
    const clampedAngle = Math.max(0, Math.min(RAD_PER_FULL_SWEEP, angle));
    wheelAngle = clampedAngle;
    const bucket = Math.floor(clampedAngle / (Math.PI / 18));
    if (bucket !== lastTickBucket) {
      lastTickBucket = bucket;
      if (state.detent) ToneAudio.clickDetent(speedNorm);
    }
    updateRotorDOM();
    setFreq(normToFreq(clampedAngle / RAD_PER_FULL_SWEEP), { keepAngle: true, skipSave });
  }

  function isEjectLocked() {
    return state.mode === 'eject';
  }

  // Direct frequency editing by clicking the frequency readout.
  const freqValueEl = el('freqValue');
  const freqInputEl = el('freqInput');
  let editingFreq = false;

  function openFreqEditor() {
    if (editingFreq) return;
    if (isEjectLocked()) {
      showToast(t('ejectLocked'));
      return;
    }
    editingFreq = true;
    stopAutoSweep();
    freqInputEl.value = formatFreq(state.freq);
    freqValueEl.hidden = true;
    freqInputEl.hidden = false;
    freqInputEl.focus();
    freqInputEl.select();
  }

  function closeFreqEditor(commit) {
    if (!editingFreq) return;
    editingFreq = false;
    if (commit) {
      const parsed = Number(freqInputEl.value);
      if (Number.isFinite(parsed) && parsed > 0) {
        setFreq(parsed);
      }
    }
    freqInputEl.hidden = true;
    freqValueEl.hidden = false;
  }

  freqValueEl.addEventListener('click', () => openFreqEditor());
  freqValueEl.addEventListener('keydown', ev => {
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      openFreqEditor();
    }
  });
  freqInputEl.addEventListener('keydown', ev => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      closeFreqEditor(true);
      freqValueEl.focus();
    } else if (ev.key === 'Escape') {
      ev.preventDefault();
      closeFreqEditor(false);
      freqValueEl.focus();
    }
  });
  freqInputEl.addEventListener('blur', () => closeFreqEditor(true));

  // Flywheel pointer drag physics with center deadzone (< 16px) and standby detent unlock.
  const flywheel = el('flywheel');
  const CENTER_DEADZONE_PX = 16;

  function pointerPolar(ev) {
    const rect = flywheel.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = ev.clientX - cx;
    const dy = ev.clientY - cy;
    return { angle: Math.atan2(dy, dx), dist: Math.hypot(dx, dy) };
  }

  flywheel.addEventListener('pointerdown', ev => {
    if (ev.button !== 0 && ev.pointerType === 'mouse') return;
    if (isEjectLocked()) {
      showToast(t('ejectLocked'));
      return;
    }
    if (state.detent) ToneAudio.unlockForDetent();
    dragging = true;
    dragPointerId = ev.pointerId;
    wheelVelocity = 0;
    const polar = pointerPolar(ev);
    lastPointerAngle = polar.dist >= CENTER_DEADZONE_PX ? polar.angle : null;
    lastPointerTime = performance.now();
    flywheel.classList.add('is-dragging');
    try { flywheel.setPointerCapture(ev.pointerId); } catch {}
    if (autoSweep) stopAutoSweep();
    ev.preventDefault();
  });

  flywheel.addEventListener('pointermove', ev => {
    if (!dragging || ev.pointerId !== dragPointerId) return;
    const polar = pointerPolar(ev);
    if (polar.dist < CENTER_DEADZONE_PX) return;
    const now = performance.now();
    if (lastPointerAngle === null) {
      lastPointerAngle = polar.angle;
      lastPointerTime = now;
      return;
    }
    let delta = polar.angle - lastPointerAngle;
    if (delta > Math.PI) delta -= Math.PI * 2;
    if (delta < -Math.PI) delta += Math.PI * 2;
    const dt = Math.max(0.008, (now - lastPointerTime) / 1000);
    lastPointerAngle = polar.angle;
    lastPointerTime = now;

    if (!prefersReducedMotion()) {
      const instVel = delta / dt;
      wheelVelocity = wheelVelocity * 0.4 + Math.max(-14, Math.min(14, instVel)) * 0.6;
    }
    applyAngleChange(wheelAngle + delta, Math.min(1, Math.abs(delta) * 4), true);
  });

  function endDrag(ev) {
    if (!dragging || (ev && ev.pointerId !== dragPointerId)) return;
    dragging = false;
    dragPointerId = null;
    flywheel.classList.remove('is-dragging');
    if (Math.abs(wheelVelocity) > 0.12 && !prefersReducedMotion()) {
      ensureLoop();
    } else {
      wheelVelocity = 0;
      saveState();
      if (!playing) ToneAudio.scheduleIdleSuspend(300);
    }
  }
  flywheel.addEventListener('pointerup', endDrag);
  flywheel.addEventListener('pointercancel', endDrag);

  flywheel.addEventListener('wheel', ev => {
    ev.preventDefault();
    if (isEjectLocked()) {
      showToast(t('ejectLocked'));
      return;
    }
    if (state.detent) ToneAudio.unlockForDetent();
    const delta = (-ev.deltaY * 0.0022);
    applyAngleChange(wheelAngle + delta, 0.45, false);
  }, { passive: false });

  flywheel.addEventListener('keydown', ev => {
    if (ev.key === 'ArrowRight' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      if (isEjectLocked()) { showToast(t('ejectLocked')); return; }
      setFreq(state.freq + stepForFreq(state.freq, ev.shiftKey));
    } else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowDown') {
      ev.preventDefault();
      if (isEjectLocked()) { showToast(t('ejectLocked')); return; }
      setFreq(state.freq - stepForFreq(state.freq, ev.shiftKey));
    }
  });

  // Control bindings.
  el('fineDown').onclick = ev => {
    if (isEjectLocked()) { showToast(t('ejectLocked')); return; }
    stopAutoSweep();
    setFreq(state.freq - stepForFreq(state.freq, ev.shiftKey));
    if (state.detent) ToneAudio.clickDetent(0.5);
  };
  el('fineUp').onclick = ev => {
    if (isEjectLocked()) { showToast(t('ejectLocked')); return; }
    stopAutoSweep();
    setFreq(state.freq + stepForFreq(state.freq, ev.shiftKey));
    if (state.detent) ToneAudio.clickDetent(0.5);
  };

  el('playBtn').onclick = () => togglePlayback();

  el('volumeSlider').oninput = () => {
    state.volume = Math.max(0, Math.min(100, Number(el('volumeSlider').value) || 0));
    ToneAudio.setVolume(state.volume / 100);
    updateVolumeDOM();
    saveState();
  };

  for (const btn of document.querySelectorAll('.mode-btn')) {
    btn.onclick = () => {
      const next = btn.dataset.mode;
      if (state.mode === next) return;
      stopPlayback();
      state.mode = next;
      if (next === 'eject') setFreq(165, { skipSave: true });
      else if (next === 'balance' && (state.freq < 100 || state.freq > 4000)) setFreq(440, { skipSave: true });
      else if (next === 'fork') setFreq(state.refA4, { skipSave: true });
      ToneAudio.setPan(next === 'balance' ? state.pan : 0);
      saveState();
      updateModeDOM();
    };
  }

  el('autoSweepBtn').onclick = () => {
    if (autoSweep) {
      stopAutoSweep();
      updateStatusDOM();
    } else {
      autoSweep = true;
      autoSweepDir = state.freq >= 18000 ? -1 : 1;
      if (!playing) startPlayback();
      else { updateStatusDOM(); ensureLoop(); }
    }
  };

  for (const btn of document.querySelectorAll('.quick-bands button')) {
    btn.onclick = () => {
      stopAutoSweep();
      setFreq(Number(btn.dataset.freq));
      if (state.detent) ToneAudio.clickDetent(0.6);
    };
  }

  for (const btn of document.querySelectorAll('.pan-group button')) {
    btn.onclick = () => {
      stopAutoPan();
      state.pan = Number(btn.dataset.pan);
      ToneAudio.setPan(state.pan);
      updatePanDOM();
      saveState();
      updateStatusDOM();
    };
  }

  el('panAutoBtn').onclick = () => {
    if (autoPan) {
      stopAutoPan();
      updateStatusDOM();
      return;
    }
    autoPan = true;
    state.pan = -1;
    ToneAudio.setPan(-1);
    updatePanDOM();
    if (!playing) startPlayback();
    autoPanTimer = setInterval(() => {
      state.pan = state.pan < 0 ? 1 : -1;
      ToneAudio.setPan(state.pan);
      updatePanDOM();
    }, 1800);
    updateStatusDOM();
  };

  for (const btn of document.querySelectorAll('#forkGrid button')) {
    btn.onclick = () => {
      const f = Number(btn.dataset.freq);
      setFreq(f);
      if (state.mode === 'fork') startPlayback();
    };
  }

  el('meterWave').onclick = () => { state.meter = 'wave'; saveState(); updateMeterDOM(); ensureLoop(); };
  el('meterSpec').onclick = () => { state.meter = 'spec'; saveState(); updateMeterDOM(); ensureLoop(); };
  el('meterOff').onclick = () => { state.meter = 'off'; saveState(); updateMeterDOM(); };

  // Preferences inside Help dialog.
  el('prefDetent').onchange = () => { state.detent = el('prefDetent').checked; saveState(); };
  el('prefWave').onchange = () => {
    state.wave = el('prefWave').value;
    ToneAudio.setWave(state.wave);
    saveState();
  };
  el('prefForkStyle').onchange = () => { state.forkStyle = el('prefForkStyle').value; saveState(); };
  el('prefRefA4').onchange = () => {
    state.refA4 = Number(el('prefRefA4').value) || 440;
    updateForkButtonsDOM();
    el('forkA440').setAttribute('aria-pressed', String(Math.abs(state.freq - 440) < 0.6));
    updateReadoutDOM();
    saveState();
  };

  function applyFullState(nextState) {
    stopPlayback();
    state = sanitizeState(nextState);
    ToneAudio.setVolume(state.volume / 100);
    ToneAudio.setPan(state.mode === 'balance' ? state.pan : 0);
    ToneAudio.setWave(state.wave);
    wheelAngle = freqToNorm(state.freq) * RAD_PER_FULL_SWEEP;
    lastTickBucket = Math.floor(wheelAngle / (Math.PI / 18));
    updateRotorDOM();
    updatePrefsDOM();
    updateVolumeDOM();
    updatePanDOM();
    updateMeterDOM();
    updateModeDOM();
    saveState();
  }

  el('resetDefaults').onclick = () => {
    const prevSnapshot = { ...state };
    applyFullState(DEFAULT_STATE);
    showToast(t('resetDone'), {
      durationMs: 4500,
      onUndo: () => {
        applyFullState(prevSnapshot);
        showToast(t('resetUndone'));
      }
    });
  };

  // R053 Share button inside Help dialog top.
  function buildShareUrl() {
    const base = location.protocol === 'file:' ? PUBLIC_ORIGIN : (location.origin + location.pathname);
    const params = new URLSearchParams();
    params.set('mode', state.mode);
    params.set('freq', String(Math.round(state.freq * 10) / 10));
    if (state.mode === 'balance') params.set('pan', String(state.pan));
    if (state.wave !== 'sine') params.set('wave', state.wave);
    if (state.refA4 !== 440) params.set('a4', String(state.refA4));
    return base + '#' + params.toString();
  }

  el('shareBtn').onclick = async () => {
    const url = buildShareUrl();
    const fallback = el('shareFallback');
    fallback.value = url;
    if (navigator.share && location.protocol !== 'file:') {
      try {
        await navigator.share({ title: t('appTitle'), text: `${formatFreq(state.freq)} Hz`, url });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(url);
        fallback.hidden = true;
        showToast(t('shareCopied'));
        return;
      }
    } catch {}
    fallback.hidden = false;
    fallback.select();
    showToast(t('shareFailed'));
  };

  // Help dialog & global shortcuts.
  el('help').onclick = () => {
    el('shareFallback').hidden = true;
    dialog.showModal();
  };
  el('close').onclick = () => dialog.close();
  dialog.addEventListener('click', ev => {
    if (ev.target === dialog) dialog.close();
  });

  document.addEventListener('keydown', ev => {
    if (ev.defaultPrevented || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const tag = (ev.target && ev.target.tagName) || '';
    const typing = tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA';
    if (ev.key === 'Escape' && dialog.open) {
      dialog.close();
      return;
    }
    if (typing) return;
    if (ev.key === '?' || (ev.key === '/' && ev.shiftKey)) {
      ev.preventDefault();
      if (!dialog.open) dialog.showModal();
    } else if (ev.key === ' ' && !dialog.open) {
      if (tag === 'A' || (ev.target && ev.target.id === 'help') || ev.target === freqValueEl) return;
      ev.preventDefault();
      togglePlayback();
    } else if ((ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') && !dialog.open && ev.target !== flywheel) {
      ev.preventDefault();
      if (isEjectLocked()) { showToast(t('ejectLocked')); return; }
      const sign = ev.key === 'ArrowRight' ? 1 : -1;
      setFreq(state.freq + sign * stepForFreq(state.freq, ev.shiftKey));
    }
  });

  // Translation & dynamic meta/title updates.
  function translate() {
    const code = activeLang();
    const dict = messages[code];
    document.documentElement.lang = code;
    document.documentElement.dir = code === 'ar' ? 'rtl' : 'ltr';
    document.title = dict.appTitle;
    const metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc && dict.appDesc) metaDesc.setAttribute('content', dict.appDesc);
    language.options[0].textContent = dict.auto;
    language.value = choice || 'auto';
    el('language').setAttribute('aria-label', dict.language);
    el('help').setAttribute('aria-label', dict.help);
    el('close').setAttribute('aria-label', dict.close);
    el('fineDown').setAttribute('aria-label', dict.fineDown);
    el('fineUp').setAttribute('aria-label', dict.fineUp);
    el('flywheel').setAttribute('aria-label', dict.dialLabel);
    el('otherApps').setAttribute('aria-label', dict.otherAppsAria);
    for (const node of document.querySelectorAll('[data-aria]')) {
      const k = node.dataset.aria;
      if (dict[k]) node.setAttribute('aria-label', dict[k]);
    }
    for (const node of document.querySelectorAll('[data-text]')) {
      const k = node.dataset.text;
      if (dict[k] !== undefined) node.textContent = dict[k];
    }
    for (const node of document.querySelectorAll('[data-html]')) {
      const k = node.dataset.html;
      if (dict[k] !== undefined) setRichText(node, dict[k]);
    }
    updateModeDOM();
    updateVolumeDOM();
  }

  language.onchange = () => {
    choice = matchLanguage(language.value);
    try {
      if (choice) localStorage.setItem(LANG_KEY, choice);
      else localStorage.removeItem(LANG_KEY);
    } catch {}
    if (location.protocol !== 'file:') {
      const url = new URL(location.href);
      url.searchParams.delete('lang');
      history.replaceState(null, '', url);
    }
    translate();
  };
  window.addEventListener('languagechange', () => { if (!choice) translate(); });

  // Apply deep-link hash updates even when navigating within the same document.
  window.addEventListener('hashchange', () => {
    const patch = parseHashOverrides();
    if (!patch) return;
    stopPlayback();
    state = sanitizeState({ ...state, ...patch });
    ToneAudio.setPan(state.mode === 'balance' ? state.pan : 0);
    ToneAudio.setWave(state.wave);
    wheelAngle = freqToNorm(state.freq) * RAD_PER_FULL_SWEEP;
    lastTickBucket = Math.floor(wheelAngle / (Math.PI / 18));
    updateRotorDOM();
    updatePrefsDOM();
    updatePanDOM();
    updateModeDOM();
  });

  // Pause animation loops in background and stop active drain cycle safely.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (state.mode === 'eject' && playing) stopPlayback();
    } else if (playing) {
      ensureLoop();
    }
  });

  window.addEventListener('pagehide', () => {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    ToneAudio.dispose();
  });

  // Initial render.
  buildDialTicks();
  updateRotorDOM();
  updatePrefsDOM();
  updatePanDOM();
  updateMeterDOM();
  translate();
  drawScope(0.016);
})();
