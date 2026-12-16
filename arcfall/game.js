// ARCFALL — run-and-gun d'exploration, original, rendu 100 % procédural.
'use strict';
(() => {
const W = 400, H = 225, T = 16;
const GRAV = 1400;

// ---------------------------------------------------------------- canvases
const cvs = document.getElementById('game');
const out = cvs.getContext('2d');
const buf = document.createElement('canvas'); buf.width = W; buf.height = H;
const g = buf.getContext('2d');
const glow = document.createElement('canvas'); glow.width = W / 2; glow.height = Math.ceil(H / 2);
const gg = glow.getContext('2d');
let S = 1, OX = 0, OY = 0, DPR = 1, vignette = null;

function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  cvs.width = Math.floor(innerWidth * DPR);
  cvs.height = Math.floor(innerHeight * DPR);
  S = Math.min(cvs.width / W, cvs.height / H);
  if (S >= 2 && !(window.ArcfallNative || matchMedia('(pointer: coarse)').matches)) S = Math.floor(S); // échelle entière au bureau, plein écran sur mobile
  OX = Math.floor((cvs.width - W * S) / 2);
  OY = Math.floor((cvs.height - H * S) / 2);
  vignette = document.createElement('canvas');
  vignette.width = cvs.width; vignette.height = cvs.height;
  const v = vignette.getContext('2d');
  const r = Math.max(cvs.width, cvs.height);
  const grd = v.createRadialGradient(cvs.width / 2, cvs.height / 2, r * 0.3, cvs.width / 2, cvs.height / 2, r * 0.75);
  grd.addColorStop(0, 'rgba(0,0,0,0)'); grd.addColorStop(1, 'rgba(0,0,0,0.55)');
  v.fillStyle = grd; v.fillRect(0, 0, cvs.width, cvs.height);
}
addEventListener('resize', resize); resize();

// ---------------------------------------------------------------- utils
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const R = (a, b) => a + Math.random() * (b - a);
const approach = (v, t, d) => v < t ? Math.min(v + d, t) : Math.max(v - d, t);
const overlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const ptIn = (px, py, b, m = 0) => px > b.x - m && px < b.x + b.w + m && py > b.y - m && py < b.y + b.h + m;
function hash(x, y) { let h = (x * 374761393 + y * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }

// ---------------------------------------------------------------- audio
const AU = (() => {
  let ac = null, master, musicGain, sfxGain, noiseBuf, muted = false;
  let arcOsc = null, arcGain = null;
  function unlock() {
    if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
    ac = new C();
    master = ac.createGain(); master.gain.value = 0.8; master.connect(ac.destination);
    musicGain = ac.createGain(); musicGain.gain.value = 0.32; musicGain.connect(master);
    sfxGain = ac.createGain(); sfxGain.gain.value = 0.55; sfxGain.connect(master);
    noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    arcOsc = ac.createOscillator(); arcOsc.type = 'sawtooth'; arcOsc.frequency.value = 70;
    const lfo = ac.createOscillator(); lfo.frequency.value = 23; const lg = ac.createGain(); lg.gain.value = 40;
    lfo.connect(lg); lg.connect(arcOsc.frequency); lfo.start();
    const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 0.8;
    arcGain = ac.createGain(); arcGain.gain.value = 0;
    arcOsc.connect(f); f.connect(arcGain); arcGain.connect(sfxGain); arcOsc.start();
    Music.start();
  }
  function tone(type, f0, f1, dur, vol, when = 0) {
    if (!ac || muted) return;
    const t = ac.currentTime + when;
    const o = ac.createOscillator(), gn = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    gn.gain.setValueAtTime(vol, t); gn.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(gn); gn.connect(sfxGain); o.start(t); o.stop(t + dur + 0.02);
  }
  function noise(dur, vol, f0, f1, when = 0) {
    if (!ac || muted) return;
    const t = ac.currentTime + when;
    const s = ac.createBufferSource(); s.buffer = noiseBuf;
    const f = ac.createBiquadFilter(); f.type = 'lowpass';
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + dur);
    const gn = ac.createGain(); gn.gain.setValueAtTime(vol, t); gn.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    s.connect(f); f.connect(gn); gn.connect(sfxGain); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
  }
  const sfx = {
    spread() { tone('square', 900, 420, 0.06, 0.05); },
    laser() { tone('sawtooth', 1500, 500, 0.08, 0.05); },
    bounce() { tone('triangle', 500, 900, 0.08, 0.09); },
    jump() { tone('square', 260, 520, 0.09, 0.05); },
    hit() { noise(0.05, 0.12, 3000, 800); },
    tink() { tone('square', 1800, 1700, 0.03, 0.03); },
    boom(big) { noise(big ? 0.9 : 0.4, big ? 0.6 : 0.35, 2400, 60); tone('sine', big ? 120 : 160, 30, big ? 0.6 : 0.3, 0.5); },
    pickup() { [0, 4, 7, 12].forEach((n, i) => tone('square', 660 * 2 ** (n / 12), 660 * 2 ** (n / 12), 0.07, 0.05, i * 0.05)); },
    power() { [0, 7, 12, 16, 19, 24].forEach((n, i) => tone('sawtooth', 330 * 2 ** (n / 12), 330 * 2 ** (n / 12), 0.1, 0.05, i * 0.06)); },
    shard() { tone('sine', 1760, 2640, 0.08, 0.07); },
    hurt() { tone('sawtooth', 240, 70, 0.3, 0.12); noise(0.15, 0.15, 1500, 200); },
    nova() { noise(1.2, 0.5, 8000, 100); tone('sine', 80, 30, 1.0, 0.6); },
    roll() { tone('triangle', 200, 600, 0.12, 0.08); },
    shot() { tone('square', 500, 300, 0.07, 0.03); },
    check() { [0, 5, 9, 12].forEach((n, i) => tone('triangle', 523 * 2 ** (n / 12), 523 * 2 ** (n / 12), 0.12, 0.08, i * 0.07)); },
    warn() { tone('square', 220, 220, 0.12, 0.06); tone('square', 220, 220, 0.12, 0.06, 0.2); },
    slam() { noise(0.6, 0.5, 900, 50); tone('sine', 90, 25, 0.5, 0.6); },
  };
  function arc(on) { if (arcGain) arcGain.gain.setTargetAtTime(on && !muted ? 0.13 : 0, ac.currentTime, 0.03); }
  function toggleMute() { muted = !muted; if (master) master.gain.value = muted ? 0 : 0.8; return muted; }
  return { unlock, sfx, arc, toggleMute, get ac() { return ac; }, get musicGain() { return musicGain; }, get muted() { return muted; } };
})();

// ---------------------------------------------------------------- music (compositions originales)
const Music = (() => {
  const mf = n => 440 * 2 ** ((n - 69) / 12);
  const _ = null;
  const SONGS = {
    stage: {
      bpm: 128,
      roots: [45, 41, 48, 43, 45, 41, 43, 40],
      bass: [0, 12, 0, 7, 0, 12, 10, 7, 0, 12, 0, 7, 12, 10, 7, 3],
      lead: [
        76, _, _, 74, 76, _, 79, _, 77, _, 76, _, 74, _, 72, _,
        72, _, _, 71, 72, _, 74, _, 76, _, _, _, 69, _, _, _,
        67, _, _, 69, 72, _, 74, _, 76, _, 74, _, 72, _, 71, _,
        71, _, _, 72, 74, _, _, _, 79, _, _, _, 78, _, 74, _,
        81, _, _, 79, 76, _, 79, _, 81, _, 83, _, 84, _, 83, _,
        81, _, _, 77, 76, _, 74, _, 72, _, _, _, 74, _, 76, _,
        74, _, _, 72, 71, _, 72, _, 74, _, 76, _, 79, _, 74, _,
        76, _, _, _, 75, _, _, _, 76, _, _, _, _, _, _, _],
      arp: [0, 3, 7, 12],
      drums: 'K.h.S.h.K.hKS.hh',
    },
    boss: {
      bpm: 152,
      roots: [38, 38, 46, 45, 38, 38, 43, 45],
      bass: [0, 0, 12, 0, 0, 12, 0, 13, 0, 0, 12, 0, 10, 12, 7, 6],
      lead: [
        74, _, 77, _, 81, _, 80, _, 81, _, _, _, 74, _, _, _,
        74, _, 77, _, 81, _, 82, _, 81, _, 77, _, 76, _, 74, _,
        77, _, 82, _, 86, _, 84, _, 82, _, 81, _, 79, _, 77, _,
        76, _, 77, _, 79, _, 81, _, 85, _, _, _, 81, _, _, _,
        _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _,
        86, _, 84, 82, 81, _, 77, _, 74, _, _, _, _, _, _, _,
        79, _, 77, 76, 74, _, 79, _, 82, _, 81, _, 79, _, 77, _,
        76, _, _, _, 73, _, _, _, 76, _, _, _, 81, _, _, _],
      arp: [0, 7, 12, 15],
      drums: 'KhSKKhShKhSKKSSS',
    },
    win: {
      bpm: 110,
      roots: [48, 53, 55, 48],
      bass: [0, _, 7, _, 12, _, 7, _, 0, _, 7, _, 12, 11, 12, _],
      lead: [72, _, 76, _, 79, _, 84, _, 83, _, 79, _, 76, _, 79, _,
        77, _, 81, _, 84, _, 81, _, 77, _, 81, _, 84, _, 89, _,
        79, _, 83, _, 86, _, 83, _, 79, _, 77, _, 74, _, 71, _,
        72, _, _, _, 79, _, _, _, 84, _, _, _, _, _, _, _],
      arp: [0, 4, 7, 12],
      drums: 'K...S...K.K.S...',
    },
  };
  let song = null, step = 0, nextT = 0, timer = null, fade = 1;
  function play(name) { if (song === SONGS[name]) return; song = SONGS[name] || null; step = 0; if (AU.ac) nextT = AU.ac.currentTime + 0.08; }
  function voice(type, freq, t, dur, vol, cutoff) {
    const ac = AU.ac; const o = ac.createOscillator(), gn = ac.createGain();
    o.type = type; o.frequency.value = freq;
    let node = o;
    if (cutoff) { const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(cutoff, t); f.frequency.exponentialRampToValueAtTime(cutoff * 0.3, t + dur); o.connect(f); node = f; }
    gn.gain.setValueAtTime(0.0001, t); gn.gain.linearRampToValueAtTime(vol, t + 0.008); gn.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    node.connect(gn); gn.connect(AU.musicGain); o.start(t); o.stop(t + dur + 0.03);
    return o;
  }
  function drum(ch, t) {
    const ac = AU.ac;
    if (ch === 'K') { const o = ac.createOscillator(), gn = ac.createGain(); o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.12); gn.gain.setValueAtTime(0.9, t); gn.gain.exponentialRampToValueAtTime(0.001, t + 0.18); o.connect(gn); gn.connect(AU.musicGain); o.start(t); o.stop(t + 0.2); }
    else if (ch === 'S' || ch === 'h') {
      const s = ac.createBufferSource(); s.buffer = ac.createBuffer(1, 4096, ac.sampleRate);
      const d = s.buffer.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const f = ac.createBiquadFilter(); f.type = ch === 'S' ? 'bandpass' : 'highpass'; f.frequency.value = ch === 'S' ? 1800 : 7000;
      const gn = ac.createGain(); const dur = ch === 'S' ? 0.14 : 0.04;
      gn.gain.setValueAtTime(ch === 'S' ? 0.5 : 0.18, t); gn.gain.exponentialRampToValueAtTime(0.001, t + dur);
      s.connect(f); f.connect(gn); gn.connect(AU.musicGain); s.start(t); s.stop(t + dur + 0.02);
    }
  }
  function tick() {
    const ac = AU.ac; if (!ac || !song) return;
    if (nextT < ac.currentTime - 0.5) nextT = ac.currentTime + 0.05;
    const sd = 60 / song.bpm / 4;
    while (nextT < ac.currentTime + 0.12) {
      const bar = Math.floor(step / 16), s16 = step % 16;
      const root = song.roots[bar % song.roots.length];
      const b = song.bass[s16];
      if (b !== null && b !== undefined) voice('sawtooth', mf(root + b - 12 + 12), nextT, sd * 0.9, 0.22, 1400);
      const L = song.lead[(step) % song.lead.length];
      if (L) { const o = voice('square', mf(L), nextT, sd * 3, 0.07); o.detune.setValueAtTime(0, nextT); o.detune.linearRampToValueAtTime(12, nextT + sd * 3); }
      const minor = song === SONGS.win ? song.arp : song.arp;
      voice('triangle', mf(root + 24 + minor[s16 % 4]), nextT, sd * 0.8, 0.045);
      const dch = song.drums[s16]; if (dch && dch !== '.') drum(dch, nextT);
      nextT += sd; step = (step + 1) % (song.lead.length);
    }
  }
  function start() { if (!timer) timer = setInterval(tick, 25); nextT = AU.ac.currentTime + 0.1; }
  return { play, start };
})();

// ---------------------------------------------------------------- input
const keys = {};
addEventListener('keydown', e => {
  keys[e.code] = true; AU.unlock();
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
  if (e.code === 'KeyM') AU.toggleMute();
  if (e.code === 'KeyF') toggleFullscreen();
});
addEventListener('keyup', e => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; if (state === 'play') state = 'pause'; });
function toggleFullscreen() { if (!document.fullscreenElement) document.documentElement.requestFullscreen?.(); else document.exitFullscreen?.(); }

const mouse = { x: 0, y: 0, active: false, l: false, r: false, t: 0 };
cvs.addEventListener('mousemove', e => { mouse.x = (e.clientX * DPR - OX) / S; mouse.y = (e.clientY * DPR - OY) / S; mouse.active = true; mouse.t = 4; });
cvs.addEventListener('mousedown', e => { AU.unlock(); if (e.button === 0) mouse.l = true; if (e.button === 2) mouse.r = true; mouse.active = true; mouse.t = 4; });
addEventListener('mouseup', e => { if (e.button === 0) mouse.l = false; if (e.button === 2) mouse.r = false; });
cvs.addEventListener('contextmenu', e => e.preventDefault());

// tactile
const NATIVE = window.ArcfallNative || null; // pont fourni par l'application Android
const native = { btn: {}, aimX: 0, aimY: 0 };
window.__nativeKey = (b, down) => { native.btn[b] = down; AU.unlock(); };
window.__nativeAim = (x, y) => { native.aimX = x; native.aimY = y; };
window.__nativePause = () => { if (state === 'play') { state = 'pause'; AU.arc(false); } };
function vibrate(ms) { try { if (NATIVE) NATIVE.vibrate(ms); else if (touch.on && navigator.vibrate) navigator.vibrate(ms); } catch (e) { /* pas de vibreur */ } }
const touch = { on: !!NATIVE || matchMedia('(pointer: coarse)').matches, stick: null, btn: {}, tap: false, latch: {} };
const TBTN = [
  { id: 'jump', label: 'SAUT', rx: 0.90, ry: 0.80, r: 0.075 },
  { id: 'fire', label: 'TIR', rx: 0.76, ry: 0.86, r: 0.065 },
  { id: 'arc', label: 'ARC', rx: 0.74, ry: 0.64, r: 0.055 },
  { id: 'roll', label: 'GYRO', rx: 0.90, ry: 0.56, r: 0.05 },
  { id: 'nova', label: 'NOVA', rx: 0.62, ry: 0.86, r: 0.045 },
  { id: 'swap', label: 'ARME', rx: 0.62, ry: 0.66, r: 0.04 },
  { id: 'pause', label: 'II', rx: 0.95, ry: 0.08, r: 0.035 },
];
function btnAt(px, py) {
  const m = Math.min(cvs.width, cvs.height);
  for (const b of TBTN) { const dx = px - b.rx * cvs.width, dy = py - b.ry * cvs.height; if (dx * dx + dy * dy < (b.r * m * 1.35) ** 2) return b.id; }
  return null;
}
function handleTouches(e) {
  e.preventDefault(); AU.unlock(); touch.on = true;
  if (e.type === 'touchstart') touch.tap = true;
  const btn = {}; let stillStick = false;
  for (const t of e.touches) {
    const px = t.clientX * DPR, py = t.clientY * DPR;
    if (touch.stick && t.identifier === touch.stick.id) { touch.stick.x = px; touch.stick.y = py; stillStick = true; continue; }
    const b = btnAt(px, py);
    if (b) { btn[b] = true; if (e.type === 'touchstart' && !touch.btn[b]) touch.latch[b] = true; }
    else if (px < cvs.width * 0.5 && !touch.stick) { touch.stick = { id: t.identifier, ox: px, oy: py, x: px, y: py }; stillStick = true; }
  }
  if (!stillStick) touch.stick = null;
  touch.btn = btn;
}
cvs.addEventListener('touchstart', handleTouches, { passive: false });
cvs.addEventListener('touchmove', handleTouches, { passive: false });
cvs.addEventListener('touchend', handleTouches, { passive: false });
cvs.addEventListener('touchcancel', handleTouches, { passive: false });

const inp = { x: 0, up: false, down: false, jump: false, fire: false, arc: false, roll: false, nova: false, pause: false, swap: false, aimX: 1, aimY: 0, free: false };
const prev = {};
const pressed = {};
function readInput() {
  const k = c => !!keys[c];
  let x = (k('ArrowRight') || k('KeyD') ? 1 : 0) - (k('ArrowLeft') || k('KeyA') ? 1 : 0);
  let up = k('ArrowUp') || k('KeyW'), down = k('ArrowDown') || k('KeyS');
  let jump = k('Space') || k('KeyZ'), fire = k('KeyX') || k('KeyJ') || mouse.l, arc = k('KeyC') || k('KeyK') || mouse.r;
  let roll = k('ShiftLeft') || k('ShiftRight') || k('KeyL'), nova = k('KeyV') || k('KeyN');
  let pause = k('Enter') || k('Escape') || k('KeyP'), swap = k('KeyQ') || k('Tab');
  let sx = 0, sy = 0;
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  for (const p of pads) {
    if (!p) continue;
    const bt = i => p.buttons[i] && (p.buttons[i].pressed || p.buttons[i].value > 0.4);
    const ax = p.axes[0] || 0, ay = p.axes[1] || 0;
    if (Math.abs(ax) > 0.35) x = Math.sign(ax);
    if (ay < -0.5) up = true; if (ay > 0.5) down = true;
    if (bt(14)) x = -1; if (bt(15)) x = 1; if (bt(12)) up = true; if (bt(13)) down = true;
    if (bt(0)) jump = true; if (bt(2) || bt(7)) fire = true; if (bt(1)) roll = true; if (bt(3)) nova = true;
    if (bt(4) || bt(6)) arc = true; if (bt(5)) swap = true; if (bt(9)) pause = true;
    const rx = p.axes[2] || 0, ry = p.axes[3] || 0;
    if (rx * rx + ry * ry > 0.25) { sx = rx; sy = ry; fire = fire || !arc; }
    if (p.buttons.some(b => b.pressed)) AU.unlock();
  }
  if (touch.on) {
    const st = touch.stick;
    if (st) {
      const m = Math.min(cvs.width, cvs.height) * 0.06;
      const dx = (st.x - st.ox) / m, dy = (st.y - st.oy) / m;
      if (dx > 0.5) x = 1; if (dx < -0.5) x = -1; if (dy < -0.6) up = true; if (dy > 0.6) down = true;
    }
    const b = Object.assign({}, touch.latch, touch.btn); touch.latch = {};
    if (b.jump) jump = true; if (b.fire) fire = true; if (b.arc) arc = true; if (b.roll) roll = true; if (b.nova) nova = true; if (b.pause) pause = true; if (b.swap) swap = true;
    // dans les menus, toucher n'importe où valide
    if (touch.tap && state !== 'play' && state !== 'pause') jump = true;
    touch.tap = false;
  }
  const nb = native.btn;
  if (nb.left) x = -1; if (nb.right) x = 1; if (nb.up) up = true; if (nb.down) down = true;
  if (nb.jump) jump = true; if (nb.fire) fire = true; if (nb.arc) arc = true; if (nb.roll) roll = true;
  if (nb.nova) nova = true; if (nb.swap) swap = true; if (nb.start) pause = true;
  if (native.aimX * native.aimX + native.aimY * native.aimY > 0.25) { sx = native.aimX; sy = native.aimY; fire = fire || !arc; }
  Object.assign(inp, { x, up, down, jump, fire, arc, roll, nova, pause, swap });
  for (const n of ['jump', 'roll', 'nova', 'pause', 'swap', 'fire']) { pressed[n] = inp[n] && !prev[n]; prev[n] = inp[n]; }
  // visée
  inp.free = false;
  if (sx || sy) { const l = Math.hypot(sx, sy); inp.aimX = sx / l; inp.aimY = sy / l; inp.free = true; }
  else if (mouse.active && mouse.t > 0 && !touch.on && P) {
    const cx = P.x + P.w / 2 - cam.x, cy = P.y + 8 - cam.y;
    const dx = mouse.x - cx, dy = mouse.y - cy, l = Math.hypot(dx, dy) || 1;
    inp.aimX = dx / l; inp.aimY = dy / l; inp.free = true;
  } else if (P) {
    let ax = x, ay = 0;
    if (up) ay = -1;
    else if (down && !P.onGround) ay = 1;
    if (ax === 0 && ay === 0) ax = P.face;
    if (ay === 1 && ax === 0 && x === 0) ax = 0;
    const l = Math.hypot(ax, ay); inp.aimX = ax / l; inp.aimY = ay / l;
  }
}

// ---------------------------------------------------------------- level
const LW = 260, LH = 44;
const EMPTY = 0, ROCK = 1, ONEWAY = 2, SPIKE = 3, BREAK = 4, METAL = 5;
let map, bgmap, breakHP;
const isSolid = t => t === ROCK || t === BREAK || t === METAL;
function tget(x, y) { if (x < 0 || x >= LW) return ROCK; if (y < 0) return EMPTY; if (y >= LH) return ROCK; return map[y * LW + x]; }
function tset(x, y, v) { if (x >= 0 && y >= 0 && x < LW && y < LH) map[y * LW + x] = v; }
function rect(x, y, w, h, v) { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) tset(i, j, v); }
function bgrect(x, y, w, h) { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (i >= 0 && j >= 0 && i < LW && j < LH) bgmap[j * LW + i] = 1; }

const SPAWNS = [];
const SECRETS = [];
const CHECKS = [];
function buildLevel() {
  map = new Uint8Array(LW * LH); bgmap = new Uint8Array(LW * LH); breakHP = new Map();
  SPAWNS.length = 0; SECRETS.length = 0; CHECKS.length = 0;
  const E = (type, tx, ty, extra) => SPAWNS.push(Object.assign({ type, tx, ty }, extra));
  const shards = (tx, ty, n, dx = 1, dy = 0) => { for (let i = 0; i < n; i++) E('shard', tx + i * dx, ty + i * dy); };

  // 1. Zone d'atterrissage
  rect(0, 38, 46, 6, ROCK);
  rect(14, 35, 6, 3, ROCK); rect(16, 33, 3, 2, ROCK);
  rect(24, 32, 5, 1, ONEWAY); rect(32, 28, 5, 1, ONEWAY);
  rect(46, 40, 5, 4, ROCK); rect(46, 39, 5, 1, SPIKE);
  rect(51, 38, 9, 6, ROCK);
  // secret haut-gauche
  rect(9, 29, 4, 1, ONEWAY); rect(2, 25, 5, 1, ONEWAY);
  SECRETS.push({ x: 1, y: 19, w: 8, h: 7, found: false });
  shards(3, 24, 3); E('pod', 5, 21, { content: 'nova' });
  shards(6, 36, 5); shards(25, 30, 3); shards(33, 26, 3);
  E('pod', 34, 24, { content: 'weapon' });
  E('crawler', 23, 37); E('crawler', 39, 37); E('drone', 45, 29); E('crawler', 55, 37);
  CHECKS.push({ tx: 57, ty: 37 });

  // 2. Ascension
  rect(60, 38, 40, 6, ROCK);
  rect(96, 14, 32, 3, ROCK); rect(96, 17, 8, 21, ROCK);
  rect(67, 35, 5, 1, ONEWAY); rect(74, 32, 5, 1, ONEWAY); rect(67, 29, 5, 1, ONEWAY);
  rect(74, 26, 5, 1, ONEWAY); rect(81, 23, 5, 1, ONEWAY); rect(88, 20, 5, 1, ONEWAY); rect(93, 17, 3, 1, ONEWAY);
  // alcôve secrète (mur friable à droite)
  rect(59, 17, 7, 1, ROCK); rect(59, 22, 7, 1, ROCK); rect(59, 18, 1, 4, ROCK); rect(65, 18, 1, 4, BREAK);
  rect(66, 22, 6, 1, ONEWAY); bgrect(60, 18, 5, 4);
  SECRETS.push({ x: 60, y: 18, w: 5, h: 4, found: false });
  E('pod', 62, 20, { content: 'life' }); shards(60, 21, 2, 3);
  shards(68, 34, 3); shards(75, 31, 3); shards(68, 28, 3); shards(75, 25, 3); shards(82, 22, 3); shards(89, 19, 3);
  E('crawler', 72, 37); E('crawler', 86, 37); E('drone', 82, 28); E('drone', 70, 17); E('turret', 91, 19);
  E('pod', 80, 35, { content: 'health' });
  CHECKS.push({ tx: 99, ty: 13 });

  // 3. Crête et caverne
  rect(132, 14, 36, 3, ROCK);
  rect(100, 38, 70, 6, ROCK);
  bgrect(104, 17, 64, 21);
  rect(108, 35, 4, 1, ONEWAY); rect(114, 32, 4, 1, ONEWAY); rect(119, 29, 4, 1, ONEWAY); // balcon gauche
  rect(131, 35, 4, 1, ONEWAY); rect(126, 32, 4, 1, ONEWAY); rect(131, 29, 4, 1, ONEWAY); rect(134, 26, 6, 1, ONEWAY); // sortie
  rect(140, 26, 20, 11, ROCK); // bloc avec tunnel gyro en bas
  SECRETS.push({ x: 140, y: 37, w: 20, h: 1, found: false });
  shards(141, 37, 9, 2); E('pod', 157, 37, { content: 'weapon' });
  shards(109, 34, 3); shards(115, 31, 3); shards(120, 28, 3);
  shards(127, 11, 6, 1); // au-dessus du trou de la crête
  E('crawler', 112, 37); E('hopper', 130, 37); E('drone', 120, 24); E('crawler', 150, 25); E('turret', 155, 25);
  E('hopper', 164, 37); E('pod', 121, 25, { content: 'nova' });
  E('turret', 122, 13); E('turret', 150, 13); E('drone', 115, 9); E('drone', 140, 9); E('drone', 158, 8);
  E('crawler', 140, 13); E('pod', 110, 10, { content: 'weapon' });
  rect(170, 20, 4, 1, ONEWAY); rect(175, 26, 4, 1, ONEWAY);

  // 4. Champ d'aiguilles
  rect(168, 38, 62, 6, ROCK);
  rect(178, 32, 3, 6, ROCK); rect(173, 34, 3, 1, ONEWAY); rect(196, 30, 3, 8, ROCK);
  rect(188, 32, 5, 1, ONEWAY); rect(201, 27, 5, 1, ONEWAY); rect(190, 26, 4, 1, ONEWAY);
  rect(204, 37, 4, 1, SPIKE); rect(183, 35, 3, 1, ONEWAY);
  shards(189, 31, 4); shards(191, 25, 3); shards(202, 26, 4); shards(204, 34, 4);
  E('hopper', 185, 37); E('crawler', 192, 37); E('hopper', 210, 37); E('drone', 188, 22); E('drone', 205, 22); E('turret', 197, 29);
  E('pod', 182, 30, { content: 'health' }); E('pod', 214, 32, { content: 'weapon' });
  CHECKS.push({ tx: 179, ty: 31 });
  CHECKS.push({ tx: 222, ty: 37 });
  E('pod', 225, 34, { content: 'health' });

  // 5. Arène du gardien
  rect(226, 20, 34, 5, ROCK);
  rect(230, 38, 30, 6, METAL);
  rect(255, 0, 5, 44, ROCK);
  bgrect(226, 25, 29, 13);
  rect(233, 33, 4, 1, ONEWAY); rect(248, 33, 4, 1, ONEWAY);
}

// rendu du décor en tuiles (une seule fois)
const levelCvs = document.createElement('canvas');
let lc;
const PAL = {
  rock: ['#2a1d3d', '#33244a', '#3d2b57', '#22172f'],
  rockLight: '#5a3f7c', moss: '#3fe0c5', mossDark: '#1f8f86',
  metal: ['#3a4258', '#4a5470', '#5f6b8c', '#262b3a'],
  bg: ['#150e22', '#1a1129', '#120b1c'],
};
function drawTile(tx, ty) {
  const px = tx * T, py = ty * T, t = tget(tx, ty);
  lc.clearRect(px, py, T, T);
  if (!isSolid(t) && bgmap[ty * LW + tx]) {
    lc.fillStyle = PAL.bg[0]; lc.fillRect(px, py, T, T);
    for (let i = 0; i < 6; i++) { const h = hash(tx * 7 + i, ty * 3); lc.fillStyle = PAL.bg[1 + (i % 2)]; lc.fillRect(px + Math.floor(h * 13), py + Math.floor(hash(ty + i, tx) * 13), 3 + Math.floor(h * 4), 2); }
    if (hash(tx, ty) > 0.96) { lc.fillStyle = '#3d1f50'; lc.fillRect(px + 6, py + 6, 2, 2); }
  }
  if (t === ROCK || t === BREAK) {
    const pal = PAL.rock;
    lc.fillStyle = t === BREAK ? '#4a2a3a' : pal[0]; lc.fillRect(px, py, T, T);
    for (let i = 0; i < 9; i++) {
      const h1 = hash(tx * 13 + i, ty * 17), h2 = hash(ty * 11 + i, tx * 5 + i);
      lc.fillStyle = pal[1 + (i % 3)]; lc.fillRect(px + Math.floor(h1 * 13), py + Math.floor(h2 * 13), 2 + Math.floor(h2 * 3), 2);
    }
    const up = isSolid(tget(tx, ty - 1)), dn = isSolid(tget(tx, ty + 1)), lf = isSolid(tget(tx - 1, ty)), rt = isSolid(tget(tx + 1, ty));
    if (!lf) { lc.fillStyle = PAL.rockLight; lc.fillRect(px, py, 1, T); }
    if (!rt) { lc.fillStyle = '#170f22'; lc.fillRect(px + T - 2, py, 2, T); }
    if (!dn) { lc.fillStyle = '#140c1e'; lc.fillRect(px, py + T - 2, T, 2); }
    if (!up) {
      lc.fillStyle = PAL.rockLight; lc.fillRect(px, py, T, 2);
      if (t === ROCK) {
        lc.fillStyle = PAL.mossDark; lc.fillRect(px, py, T, 3);
        lc.fillStyle = PAL.moss;
        for (let i = 0; i < T; i++) { const hh = hash(tx * 16 + i, ty); lc.fillRect(px + i, py - (hh > 0.7 ? 2 : hh > 0.4 ? 1 : 0), 1, 2); }
        if (hash(tx, ty * 3) > 0.8) { lc.fillStyle = '#ffd36b'; lc.fillRect(px + Math.floor(hash(ty, tx) * 12) + 2, py - 3, 1, 1); }
      }
    }
    if (t === BREAK) {
      lc.strokeStyle = '#ff8a3d'; lc.lineWidth = 1; lc.beginPath();
      lc.moveTo(px + 3, py + 2); lc.lineTo(px + 8, py + 8); lc.lineTo(px + 6, py + 14); lc.moveTo(px + 8, py + 8); lc.lineTo(px + 13, py + 6);
      lc.stroke();
    }
  } else if (t === METAL) {
    const m = PAL.metal;
    lc.fillStyle = m[0]; lc.fillRect(px, py, T, T);
    lc.fillStyle = m[1]; lc.fillRect(px + 1, py + 1, T - 2, T - 2);
    lc.fillStyle = m[2]; lc.fillRect(px + 1, py + 1, T - 2, 2);
    lc.fillStyle = m[3]; lc.fillRect(px + 1, py + T - 3, T - 2, 2);
    lc.fillStyle = '#8a97b8'; lc.fillRect(px + 3, py + 5, 1, 1); lc.fillRect(px + 12, py + 5, 1, 1);
    if (!isSolid(tget(tx, ty - 1))) { lc.fillStyle = '#ff8a3d'; lc.fillRect(px, py, T, 1); }
  } else if (t === ONEWAY) {
    lc.fillStyle = '#4a5470'; lc.fillRect(px, py, T, 4);
    lc.fillStyle = '#8a97b8'; lc.fillRect(px, py, T, 1);
    lc.fillStyle = '#262b3a'; lc.fillRect(px, py + 4, T, 1);
    lc.fillStyle = '#323a50'; lc.fillRect(px + 2, py + 5, 2, 4); lc.fillRect(px + 12, py + 5, 2, 4);
    lc.fillStyle = '#ffb45a'; lc.fillRect(px + 7, py + 1, 2, 2);
  } else if (t === SPIKE) {
    for (let i = 0; i < 4; i++) {
      const sx = px + i * 4;
      lc.fillStyle = '#ff4f8b'; lc.beginPath(); lc.moveTo(sx, py + T); lc.lineTo(sx + 2, py + 5 + (i % 2) * 3); lc.lineTo(sx + 4, py + T); lc.fill();
      lc.fillStyle = '#ffc2d8'; lc.fillRect(sx + 2, py + 7 + (i % 2) * 3, 1, 4);
    }
  }
}
function renderLevel() {
  levelCvs.width = LW * T; levelCvs.height = LH * T; lc = levelCvs.getContext('2d');
  for (let y = 0; y < LH; y++) for (let x = 0; x < LW; x++) drawTile(x, y);
}
function redrawAround(tx, ty) { for (let j = ty - 1; j <= ty + 1; j++) for (let i = tx - 1; i <= tx + 1; i++) if (i >= 0 && j >= 0 && i < LW && j < LH) drawTile(i, j); }

// arrière-plans en parallaxe (pré-rendus)
const sky = document.createElement('canvas'); sky.width = W; sky.height = H;
const far = document.createElement('canvas'); far.width = 800; far.height = H;
const mid = document.createElement('canvas'); mid.width = 800; mid.height = H;
(function renderBackgrounds() {
  let c = sky.getContext('2d');
  const gr = c.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0, '#0b0820'); gr.addColorStop(0.45, '#2b1446'); gr.addColorStop(0.72, '#8e2f5a'); gr.addColorStop(0.82, '#e0704a'); gr.addColorStop(1, '#2a0f2a');
  c.fillStyle = gr; c.fillRect(0, 0, W, H);
  for (let i = 0; i < 90; i++) { c.fillStyle = `rgba(255,240,255,${R(0.2, 0.9)})`; c.fillRect(Math.floor(R(0, W)), Math.floor(R(0, H * 0.55)), 1, 1); }
  // planète annelée
  c.save(); c.translate(300, 52);
  const pg = c.createRadialGradient(-10, -10, 4, 0, 0, 34); pg.addColorStop(0, '#ffd2a0'); pg.addColorStop(0.6, '#d0607a'); pg.addColorStop(1, '#3a1a4a');
  c.fillStyle = pg; c.beginPath(); c.arc(0, 0, 32, 0, 7); c.fill();
  c.strokeStyle = 'rgba(255,200,180,0.55)'; c.lineWidth = 2; c.beginPath(); c.ellipse(0, 0, 56, 9, -0.25, 0, 7); c.stroke();
  c.restore();
  c = far.getContext('2d');
  c.fillStyle = '#3a1a4e'; c.beginPath(); c.moveTo(0, H);
  for (let x = 0; x <= 800; x += 4) { const y = 120 + Math.sin(x * 0.012) * 18 + Math.sin(x * 0.037 + 1) * 10 + Math.sin(x * 0.0079 * 2) * 14; c.lineTo(x, y); }
  c.lineTo(800, H); c.fill();
  c.fillStyle = '#2a1240'; c.fillRect(0, 160, 800, 70);
  c = mid.getContext('2d');
  for (let i = 0; i < 26; i++) {
    const x = (i * 31 + Math.floor(hash(i, 3) * 20)) % 800, hgt = 50 + hash(i, 9) * 90, w = 6 + hash(i, 1) * 12;
    c.fillStyle = '#1d0e2e'; c.beginPath(); c.moveTo(x - w, H); c.lineTo(x - w * 0.3, H - hgt); c.lineTo(x, H - hgt - 14); c.lineTo(x + w * 0.4, H - hgt + 4); c.lineTo(x + w, H); c.fill();
    if (hash(i, 7) > 0.5) { c.fillStyle = '#ff6a8a'; c.fillRect(x - 1, H - hgt + 6, 2, 2); }
  }
  c.fillStyle = '#160a24'; c.fillRect(0, 200, 800, 30);
})();

// ---------------------------------------------------------------- monde
let P, cam, ents, pbul, ebul, parts, pops, mines, boss, checkpoint, banner, flash, shake, hitstop, time, score, shards, shardsTotal, secretsFound, state, stateT, best, bossLocked, novaFx;
best = +(localStorage.getItem('arcfall.best') || 0);

const WEAPONS = {
  spread: { name: 'ÉVENTAIL', col: '#ffb43d', short: 'S' },
  laser: { name: 'LANCE', col: '#4ff0ff', short: 'L' },
  bounce: { name: 'RICOCHET', col: '#a6ff4f', short: 'R' },
};
const WLIST = ['spread', 'laser', 'bounce'];

function newGame() {
  buildLevel(); renderLevel();
  ents = []; pbul = []; ebul = []; parts = []; pops = []; mines = [];
  boss = null; bossLocked = false; banner = null; flash = 0; shake = 0; hitstop = 0; time = 0; score = 0; shards = 0; secretsFound = 0; novaFx = 0;
  shardsTotal = 0;
  for (const s of SPAWNS) {
    const e = makeEnt(s.type, s.tx, s.ty, s); if (e) ents.push(e);
    if (s.type === 'shard') shardsTotal++;
  }
  for (const c of CHECKS) ents.push({ type: 'check', x: c.tx * T + 2, y: (c.ty + 1) * T - 28, w: 12, h: 28, on: false, t: 0 });
  checkpoint = { x: 3 * T, y: 37 * T - 22 + T };
  P = makePlayer(checkpoint.x, checkpoint.y);
  cam = { x: 0, y: P.y - H / 2 };
  snapCam();
  Music.play('stage');
  showBanner('SECTEUR 1 — LES TERRES DE BRAISE', 3);
}
function makePlayer(x, y) {
  return { x, y, w: 12, h: 22, vx: 0, vy: 0, onGround: false, face: 1, hp: 100, maxhp: 100, lives: 3, inv: 2, coyote: 0, jbuf: 0, drop: 0,
    rolled: false, rollE: 100, crouch: false, weapon: 'spread', wl: { spread: 1, laser: 0, bounce: 0 }, fireCd: 0, novas: 2,
    arc: false, arcAng: 0, arcLen: 0, anim: 0, dead: false, deadT: 0, aimX: 1, aimY: 0, mineSpin: 0, landT: 0 };
}

function makeEnt(type, tx, ty, s) {
  const base = (w, h, o) => Object.assign({ type, w, h, x: tx * T + (T - w) / 2, y: (ty + 1) * T - h, vx: 0, vy: 0, hitT: 0, t: Math.random() * 10, alive: true }, o);
  switch (type) {
    case 'crawler': return base(14, 12, { hp: 4, dir: -1, score: 100, dmg: 15 });
    case 'drone': return base(14, 12, { hp: 3, score: 150, dmg: 12, hx: tx * T, hy: ty * T, shootT: R(1, 3) });
    case 'turret': return base(14, 12, { hp: 8, score: 250, dmg: 10, shootT: R(0.5, 2), ang: Math.PI });
    case 'hopper': return base(16, 14, { hp: 6, score: 200, dmg: 18, jt: R(0.5, 1.5), onGround: false });
    case 'pod': return base(16, 16, { hp: 3, score: 100, content: s.content, by: (ty + 1) * T - 16, dmg: 0 });
    case 'shard': return base(8, 8, { hp: 1, by: (ty + 1) * T - 12, dmg: 0 });
  }
  return null;
}

// ---------------------------------------------------------------- physique
function moveBody(b, dt, oneway = true) {
  const res = { hx: false, hy: false, ceil: false };
  b.x += b.vx * dt;
  const y0 = Math.floor(b.y / T), y1 = Math.floor((b.y + b.h - 0.01) / T);
  if (b.vx > 0) {
    const tx = Math.floor((b.x + b.w - 0.01) / T);
    for (let ty = y0; ty <= y1; ty++) if (isSolid(tget(tx, ty))) { b.x = tx * T - b.w; res.hx = true; break; }
  } else if (b.vx < 0) {
    const tx = Math.floor(b.x / T);
    for (let ty = y0; ty <= y1; ty++) if (isSolid(tget(tx, ty))) { b.x = (tx + 1) * T; res.hx = true; break; }
  }
  const prevBottom = b.y + b.h;
  b.y += b.vy * dt;
  b.onGround = false;
  const x0 = Math.floor(b.x / T), x1 = Math.floor((b.x + b.w - 0.01) / T);
  if (b.vy > 0) {
    const ty = Math.floor((b.y + b.h - 0.01) / T);
    for (let tx = x0; tx <= x1; tx++) {
      const t = tget(tx, ty);
      if (isSolid(t) || (oneway && t === ONEWAY && prevBottom <= ty * T + 0.5 && !(b.drop > 0))) { b.y = ty * T - b.h; b.vy = 0; b.onGround = true; res.hy = true; break; }
    }
  } else if (b.vy < 0) {
    const ty = Math.floor(b.y / T);
    for (let tx = x0; tx <= x1; tx++) if (isSolid(tget(tx, ty))) { b.y = (ty + 1) * T; b.vy = 0; res.hy = true; res.ceil = true; break; }
  }
  return res;
}
function rectFree(x, y, w, h) {
  for (let ty = Math.floor(y / T); ty <= Math.floor((y + h - 0.01) / T); ty++)
    for (let tx = Math.floor(x / T); tx <= Math.floor((x + w - 0.01) / T); tx++) if (isSolid(tget(tx, ty))) return false;
  return true;
}
function solidPt(x, y) { return isSolid(tget(Math.floor(x / T), Math.floor(y / T))); }
function damageTile(tx, ty, d) {
  if (tget(tx, ty) !== BREAK) return false;
  const k = ty * LW + tx; const hp = (breakHP.get(k) ?? 6) - d; breakHP.set(k, hp);
  if (hp <= 0) {
    tset(tx, ty, EMPTY); redrawAround(tx, ty);
    for (let i = 0; i < 10; i++) part(tx * T + 8, ty * T + 8, R(-120, 120), R(-200, 40), R(0.4, 0.8), '#7a4a5a', 2, false, 600);
    AU.sfx.boom(false); addShake(3);
  }
  return true;
}

// ---------------------------------------------------------------- effets
function part(x, y, vx, vy, life, col, size = 2, glowy = false, grav = 0) { if (parts.length < 900) parts.push({ x, y, vx, vy, life, max: life, col, size, glowy, grav }); }
function explode(x, y, n = 18, big = false) {
  for (let i = 0; i < n; i++) { const a = R(0, 6.28), s = R(30, big ? 260 : 160); part(x, y, Math.cos(a) * s, Math.sin(a) * s, R(0.25, 0.7), ['#fff2b0', '#ffb43d', '#ff6a3d', '#ff3d6a'][i % 4], R(2, 4), true, 0); }
  for (let i = 0; i < n / 2; i++) part(x, y, R(-100, 100), R(-220, -40), R(0.5, 1.1), '#3a2a4a', 2, false, 700);
  parts.push({ x, y, vx: 0, vy: 0, life: 0.25, max: 0.25, col: '#ffffff', size: big ? 40 : 18, glowy: true, ring: true, grav: 0 });
  AU.sfx.boom(big); addShake(big ? 8 : 3);
}
function spark(x, y, col = '#fff2b0', n = 5) { for (let i = 0; i < n; i++) { const a = R(0, 6.28), s = R(40, 140); part(x, y, Math.cos(a) * s, Math.sin(a) * s, R(0.1, 0.25), col, 1.5, true); } }
function popup(x, y, txt, col = '#fff') { pops.push({ x, y, txt, col, t: 1 }); }
function addShake(v) { shake = Math.min(14, shake + v); }
function showBanner(text, t = 2.5, sub = '') { banner = { text, sub, t, max: t }; }

// ---------------------------------------------------------------- joueur
function setHeight(p, h) {
  if (h === p.h) return true;
  const ny = p.y + p.h - h;
  if (h > p.h && !rectFree(p.x, ny, p.w, h)) return false;
  p.y = ny; p.h = h; return true;
}
function hurtPlayer(dmg, fromX) {
  const p = P; if (p.inv > 0 || p.dead || state !== 'play') return;
  if (p.rolled) dmg = Math.ceil(dmg * 0.5);
  p.hp -= dmg; p.inv = 1.2; AU.sfx.hurt(); vibrate(60); addShake(5); hitstop = 0.06; flash = 0.15;
  p.vx = (p.x + p.w / 2 < fromX ? -1 : 1) * 170; p.vy = -280;
  for (let i = 0; i < 8; i++) part(p.x + 6, p.y + 10, R(-120, 120), R(-160, 20), 0.4, '#ff3d6a', 2, true);
  if (p.hp <= 0) killPlayer();
}
function killPlayer() {
  const p = P; p.dead = true; p.deadT = 2.2; p.hp = 0; AU.arc(false); vibrate(300);
  explode(p.x + 6, p.y + 10, 40, true);
  for (let i = 0; i < 24; i++) { const a = i / 24 * 6.28; part(p.x + 6, p.y + 10, Math.cos(a) * 180, Math.sin(a) * 180, 1, '#4ff0ff', 3, true); }
}
function respawn() {
  const p = P;
  p.lives--;
  if (p.lives < 0) { state = 'over'; stateT = 0; Music.play(null); return; }
  Object.assign(p, { x: checkpoint.x, y: checkpoint.y, vx: 0, vy: 0, hp: p.maxhp, dead: false, inv: 2.5, rolled: false, w: 12, h: 22, rollE: 100, arc: false });
  ebul.length = 0;
  if (boss && boss.alive) { boss.hp = Math.min(boss.max, boss.hp + boss.max * 0.15); }
  snapCam();
}
function aimAngleFor(p) { return Math.atan2(inp.aimY, inp.aimX); }

function updatePlayer(dt) {
  const p = P;
  if (p.dead) { p.deadT -= dt; if (p.deadT <= 0) respawn(); return; }
  p.inv = Math.max(0, p.inv - dt); p.fireCd -= dt; p.drop -= dt; p.landT -= dt;

  // gyro (boule)
  if (pressed.roll) {
    if (!p.rolled && p.rollE > 15) { p.rolled = true; p.crouch = false; setHeight(p, 12); p.w = 12; AU.sfx.roll(); }
    else if (p.rolled) { if (setHeight(p, 22)) p.rolled = false; }
  }
  if (p.rolled) { p.rollE -= 18 * dt; if (p.rollE <= 0) { p.rollE = 0; if (setHeight(p, 22)) p.rolled = false; } }
  else p.rollE = Math.min(100, p.rollE + 16 * dt);

  // accroupi
  const wantCrouch = !p.rolled && p.onGround && inp.down && !inp.up;
  if (wantCrouch && !p.crouch) { setHeight(p, 15); p.crouch = true; }
  else if (!wantCrouch && p.crouch) { if (setHeight(p, 22)) p.crouch = false; }

  // arc électrique
  const wasArc = p.arc;
  p.arc = inp.arc && !p.rolled;
  const ta = aimAngleFor(p);
  if (p.arc) {
    if (!wasArc) { p.arcAng = ta; p.arcLen = 0; }
    let d = ta - p.arcAng; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
    const sp = (inp.free ? 14 : 4.5) * dt;
    p.arcAng += clamp(d, -sp, sp);
    p.arcLen = Math.min(150, p.arcLen + 900 * dt);
  }
  AU.arc(p.arc);

  // déplacement
  const maxSp = p.rolled ? 205 : 140;
  let target = inp.x * maxSp;
  if (p.crouch || (p.arc && p.onGround)) target = 0;
  const acc = p.onGround ? 1500 : 950;
  p.vx = approach(p.vx, target, acc * dt);
  if (inp.free) { if (Math.abs(inp.aimX) > 0.15) p.face = Math.sign(inp.aimX); }
  else if (inp.x !== 0 && !p.arc) p.face = inp.x;

  // saut
  p.coyote = p.onGround ? 0.1 : p.coyote - dt;
  p.jbuf = pressed.jump ? 0.13 : p.jbuf - dt;
  if (p.jbuf > 0 && p.coyote > 0) {
    const under = tget(Math.floor((p.x + p.w / 2) / T), Math.floor((p.y + p.h + 1) / T));
    if ((inp.down || p.crouch) && under === ONEWAY) { p.drop = 0.25; p.y += 2; if (p.crouch && setHeight(p, 22)) p.crouch = false; }
    else {
      if (p.crouch && setHeight(p, 22)) p.crouch = false;
      p.vy = p.rolled ? -380 : -475; AU.sfx.jump();
      for (let i = 0; i < 5; i++) part(p.x + 6, p.y + p.h, R(-60, 60), R(-30, 0), 0.3, '#9f8fbf', 2);
    }
    p.coyote = 0; p.jbuf = 0;
  }
  if (!inp.jump && p.vy < 0) p.vy += GRAV * 1.6 * dt;
  p.vy = Math.min(p.vy + GRAV * dt, 620);
  const wasGround = p.onGround, vyBefore = p.vy;
  moveBody(p, dt);
  if (p.onGround && !wasGround && vyBefore > 300) { p.landT = 0.12; for (let i = 0; i < 6; i++) part(p.x + 6, p.y + p.h, R(-80, 80), R(-40, 0), 0.3, '#9f8fbf', 2); }
  p.x = clamp(p.x, 0, LW * T - p.w);
  if (p.y > LH * T) { killPlayer(); return; }
  p.anim += Math.abs(p.vx) * dt * 0.09;
  if (p.rolled) p.mineSpin += p.vx * dt * 0.15;

  // pics
  const fx0 = Math.floor((p.x + 2) / T), fx1 = Math.floor((p.x + p.w - 2) / T), fy = Math.floor((p.y + p.h - 4) / T);
  for (let tx = fx0; tx <= fx1; tx++) if (tget(tx, fy) === SPIKE && p.inv <= 0) { hurtPlayer(20, p.x + 6 - p.face); p.vy = -430; break; }

  // tir
  p.aimX = inp.aimX; p.aimY = inp.aimY;
  if (inp.fire && !p.arc && p.fireCd <= 0) {
    if (p.rolled) {
      if (pressed.fire || p.fireCd < -0.25) { if (mines.length < 3) { mines.push({ x: p.x + 6, y: p.y + 6, vx: 0, vy: -60, t: 1.1, w: 6, h: 6 }); AU.sfx.shot(); } p.fireCd = 0.35; }
    } else fireWeapon(p);
  }
  if (pressed.swap) {
    const owned = WLIST.filter(w => p.wl[w] > 0);
    const i = owned.indexOf(p.weapon); p.weapon = owned[(i + 1) % owned.length];
    popup(p.x + 6, p.y - 6, WEAPONS[p.weapon].name, WEAPONS[p.weapon].col);
  }
  if (pressed.nova && p.novas > 0) doNova();
}
function gunOrigin(p) {
  const cx = p.x + p.w / 2, cy = p.y + (p.crouch ? 6 : 9);
  return [cx + p.aimX * 9, cy + p.aimY * 9];
}
function fireWeapon(p) {
  const lv = p.wl[p.weapon];
  const [ox, oy] = gunOrigin(p);
  const a = Math.atan2(p.aimY, p.aimX);
  const shot = (ang, sp, o) => pbul.push(Object.assign({ x: ox, y: oy, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, life: 0.9, r: 2, dmg: 1, kind: p.weapon, hit: null }, o));
  if (p.weapon === 'spread') {
    const n = [3, 3, 5, 7][lv], spr = [0, 0.13, 0.2, 0.26][lv];
    for (let i = 0; i < n; i++) shot(a + (n === 1 ? 0 : (i / (n - 1) - 0.5) * 2 * spr), 400, { dmg: 1, life: 0.55 });
    p.fireCd = 0.15; AU.sfx.spread();
  } else if (p.weapon === 'laser') {
    const len = [0, 18, 26, 34][lv], dmg = [0, 3, 4, 5][lv];
    if (lv >= 3) { const nx = -Math.sin(a) * 4, ny = Math.cos(a) * 4; for (const s of [-1, 1]) pbul.push({ x: ox + nx * s, y: oy + ny * s, vx: Math.cos(a) * 580, vy: Math.sin(a) * 580, life: 0.7, r: 2, dmg, kind: 'laser', len, hit: new Set(), pierce: true }); }
    else shot(a, 580, { dmg, len, hit: new Set(), pierce: true, life: 0.7, r: lv >= 2 ? 3 : 2 });
    p.fireCd = 0.13; AU.sfx.laser();
  } else {
    const n = lv; for (let i = 0; i < n; i++) shot(a + (i - (n - 1) / 2) * 0.18, 320, { dmg: 3, bounces: 4, life: 2.2, r: 3 + (lv >= 3 ? 1 : 0), grav: 300 });
    p.fireCd = 0.24; AU.sfx.bounce();
  }
  for (let i = 0; i < 2; i++) part(ox, oy, Math.cos(a) * 60 + R(-30, 30), Math.sin(a) * 60 + R(-30, 30), 0.08, WEAPONS[p.weapon].col, 2, true);
}
function doNova() {
  P.novas--; AU.sfx.nova(); vibrate(200); flash = 0.5; addShake(12); novaFx = 1; hitstop = 0.1;
  ebul.length = 0;
  for (const e of ents) if (e.alive && isEnemy(e) && onScreen(e, 20)) damageEnt(e, 30);
  if (boss && boss.alive && boss.state !== 'intro') damageBoss(40);
}

// ---------------------------------------------------------------- ennemis
const isEnemy = e => ['crawler', 'drone', 'turret', 'hopper', 'wave'].includes(e.type);
function onScreen(e, m = 0) { return e.x + e.w > cam.x - m && e.x < cam.x + W + m && e.y + e.h > cam.y - m && e.y < cam.y + H + m; }
function damageEnt(e, d) {
  if (!e.alive) return;
  if (e.type === 'wave') return;
  e.hp -= d; e.hitT = 0.08;
  if (e.hp <= 0) {
    e.alive = false;
    if (e.type === 'pod') { openPod(e); return; }
    score += e.score; popup(e.x + e.w / 2, e.y, '' + e.score, '#ffd36b');
    explode(e.x + e.w / 2, e.y + e.h / 2, 16); hitstop = Math.max(hitstop, 0.03);
    if (Math.random() < 0.25) dropPickup(e.x + e.w / 2, e.y, 'shard');
  }
}
function openPod(e) {
  explode(e.x + 8, e.y + 8, 10); score += 100;
  dropPickup(e.x + 8, e.y + 4, e.content);
}
function dropPickup(x, y, kind) { ents.push({ type: 'pickup', kind, x: x - 6, y: y - 6, w: 12, h: 12, vx: R(-30, 30), vy: -180, t: 0, alive: true, cyc: 0, life: kind === 'shard' ? 8 : 9999 }); }
function shootAt(x, y, sp, spreadA = 0, dmg = 10) {
  const a = Math.atan2(P.y + 10 - y, P.x + 6 - x) + spreadA;
  ebul.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r: 3, dmg, life: 4 });
}
function updateEnt(e, dt) {
  e.t += dt; e.hitT = Math.max(0, e.hitT - dt);
  const px = P.x + 6, py = P.y + P.h / 2, ex = e.x + e.w / 2, ey = e.y + e.h / 2;
  const dist = Math.hypot(px - ex, py - ey);
  switch (e.type) {
    case 'crawler': {
      e.vx = e.dir * 42; e.vy = Math.min(e.vy + GRAV * dt, 600);
      const r = moveBody(e, dt);
      if (r.hx) e.dir *= -1;
      else if (e.onGround) { const ahead = e.dir > 0 ? e.x + e.w + 1 : e.x - 1; const t = tget(Math.floor(ahead / T), Math.floor((e.y + e.h + 2) / T)); if (!isSolid(t) && t !== ONEWAY) e.dir *= -1; }
      break;
    }
    case 'drone': {
      if (dist < 280) {
        const tx = px + Math.sin(e.t * 1.3) * 50, ty = py - 40 + Math.cos(e.t * 2.1) * 20;
        e.vx = approach(e.vx, clamp((tx - ex) * 1.2, -80, 80), 160 * dt); e.vy = approach(e.vy, clamp((ty - ey) * 1.2, -70, 70), 160 * dt);
        e.shootT -= dt; if (e.shootT <= 0 && dist < 200) { e.shootT = R(2.2, 3.4); shootAt(ex, ey, 110); AU.sfx.shot(); }
      } else { e.vx *= 0.95; e.vy = Math.sin(e.t * 2) * 15; }
      moveBody(e, dt, false);
      break;
    }
    case 'turret': {
      const ta = Math.atan2(py - ey, px - ex); e.ang = ta;
      if (dist < 230) { e.shootT -= dt; if (e.shootT <= 0) { e.shootT = 1.7; shootAt(ex, ey - 2, 140); AU.sfx.shot(); } }
      break;
    }
    case 'hopper': {
      e.vy = Math.min(e.vy + GRAV * dt, 600);
      if (e.onGround) { e.vx = approach(e.vx, 0, 600 * dt); e.jt -= dt; if (e.jt <= 0 && dist < 260) { e.jt = R(0.9, 1.6); e.vy = -R(330, 430); e.vx = Math.sign(px - ex) * R(70, 120); } }
      const r = moveBody(e, dt); if (r.hx) e.vx *= -1;
      break;
    }
    case 'wave': {
      e.x += e.vx * dt; e.life -= dt;
      if (Math.random() < 0.6) part(e.x + R(0, e.w), e.y + e.h, R(-20, 20), R(-140, -40), 0.35, '#ff8a3d', 2, true, 300);
      if (e.life <= 0 || solidPt(e.x + (e.vx > 0 ? e.w : 0), e.y + 4)) e.alive = false;
      break;
    }
    case 'pod': { e.y = e.by + Math.sin(e.t * 2) * 3; break; }
    case 'shard': {
      e.y = e.by + Math.sin(e.t * 3 + e.x) * 2;
      if (Math.hypot(px - ex, py - ey) < 18) { e.alive = false; collectShard(ex, ey); }
      break;
    }
    case 'pickup': {
      e.t += dt; e.life -= dt; if (e.life <= 0) e.alive = false;
      e.vy = Math.min(e.vy + 700 * dt, 300); e.vx *= 0.97; moveBody(e, dt);
      if (e.kind === 'weapon') e.cyc = Math.floor(e.t / 1.4) % 3;
      if (e.kind === 'shard') { if (dist < 50) { e.x += (px - ex) * 6 * dt; e.y += (py - ey) * 6 * dt; } if (dist < 14) { e.alive = false; collectShard(ex, ey); } }
      else if (overlap(e, P) && !P.dead) { e.alive = false; applyPickup(e); }
      break;
    }
    case 'check': {
      if (!e.on && overlap(e, P)) {
        e.on = true; checkpoint = { x: e.x, y: e.y + e.h - 22 }; AU.sfx.check(); popup(e.x + 6, e.y - 4, 'BALISE ACTIVÉE', '#4ff0ff');
        P.hp = Math.min(P.maxhp, P.hp + 25);
        for (let i = 0; i < 20; i++) part(e.x + 6, e.y + 4, R(-80, 80), R(-160, -20), 0.6, '#4ff0ff', 2, true);
      }
      break;
    }
  }
  if (isEnemy(e) && !P.dead && overlap(e, P)) {
    if (P.rolled && e.type !== 'wave') { if (!e.rollHit || e.rollHit < e.t) { damageEnt(e, 3); e.rollHit = e.t + 0.25; spark(ex, ey); } if (e.type !== 'turret') hurtPlayer(Math.ceil(e.dmg * 0.5), ex); }
    else hurtPlayer(e.dmg, ex);
  }
}
function collectShard(x, y) {
  shards++; score += 50; AU.sfx.shard();
  for (let i = 0; i < 6; i++) part(x, y, R(-60, 60), R(-60, 60), 0.3, '#7ff6ff', 2, true);
  if (shards % 50 === 0) { P.lives++; popup(P.x + 6, P.y - 10, '+1 VIE !', '#ff8a3d'); AU.sfx.power(); }
}
function applyPickup(e) {
  const p = P;
  switch (e.kind) {
    case 'weapon': {
      const w = WLIST[e.cyc];
      if (p.weapon === w || p.wl[w] === 0) p.wl[w] = Math.min(3, p.wl[w] + 1);
      p.weapon = w; AU.sfx.power(); flash = 0.12;
      popup(p.x + 6, p.y - 8, `${WEAPONS[w].name} NIV ${p.wl[w]}`, WEAPONS[w].col);
      break;
    }
    case 'health': p.hp = Math.min(p.maxhp, p.hp + 50); AU.sfx.pickup(); popup(p.x + 6, p.y - 8, '+50 PV', '#7dff8a'); break;
    case 'nova': p.novas = Math.min(5, p.novas + 1); AU.sfx.pickup(); popup(p.x + 6, p.y - 8, '+1 NOVA', '#ffffff'); break;
    case 'life': p.lives++; AU.sfx.power(); popup(p.x + 6, p.y - 8, '+1 VIE !', '#ff8a3d'); break;
  }
  score += 250;
}

// ---------------------------------------------------------------- boss : le Gardien Hexacœur
function spawnBoss() {
  boss = { x: 242 * T - 30, y: 18 * T, w: 60, h: 44, hp: 440, max: 440, t: 0, state: 'intro', st: 0, phase: 1, hitT: 0, alive: true, atk: 2, eyeA: 0, homeY: 27 * T, deathT: 0, vy: 0, nextAtk: 0 };
  Music.play('boss');
  showBanner('GARDIEN HEXACŒUR', 3, 'Détruisez le noyau !');
}
function damageBoss(d) {
  const b = boss; if (!b.alive || b.state === 'intro' || b.state === 'dying') return;
  b.hp -= d; b.hitT = 0.06;
  if (b.phase === 1 && b.hp < b.max * 0.5) { b.phase = 2; showBanner('LE NOYAU SURCHAUFFE !', 1.6); AU.sfx.warn(); for (let i = 0; i < 3; i++) setTimeout(() => boss && explode(boss.x + R(0, 60), boss.y + R(0, 40), 10), i * 150); }
  if (b.hp <= 0) { b.hp = 0; b.state = 'dying'; b.st = 0; ebul.length = 0; for (const e of ents) if (e.type === 'drone' || e.type === 'wave') e.alive = false; Music.play(null); }
}
function updateBoss(dt) {
  const b = boss; b.t += dt; b.st += dt; b.hitT = Math.max(0, b.hitT - dt);
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  const px = P.x + 6, py = P.y + 10;
  b.eyeA = Math.atan2(py - cy, px - cx);
  const arenaL = 230 * T, arenaR = 255 * T;
  const fast = b.phase === 2 ? 1.35 : 1;
  switch (b.state) {
    case 'intro':
      b.y += (b.homeY - b.y) * 2 * dt;
      if (b.st > 2.4) { b.state = 'float'; b.st = 0; }
      break;
    case 'float': {
      const tx = (arenaL + arenaR) / 2 + Math.sin(b.t * 0.7 * fast) * 120 - b.w / 2;
      const ty = b.homeY + Math.sin(b.t * 1.6) * 14;
      b.x += (tx - b.x) * 2.5 * dt; b.y += (ty - b.y) * 3 * dt;
      if (b.st > (b.phase === 2 ? 1.1 : 1.6)) {
        b.st = 0; b.atk++;
        const list = b.phase === 2 ? ['volley', 'slam', 'ring', 'drones', 'volley', 'slam'] : ['volley', 'ring', 'drones', 'volley', 'slam'];
        b.state = list[b.atk % list.length]; b.n = 0; b.sub = 0;
        if (b.state === 'drones' && ents.filter(e => e.alive && e.type === 'drone').length >= 3) b.state = 'ring';
        if (b.state === 'slam') { b.tx = clamp(px - b.w / 2, arenaL + 4, arenaR - b.w - 4); AU.sfx.warn(); }
      }
      break;
    }
    case 'volley':
      b.sub -= dt;
      if (b.sub <= 0) {
        b.sub = 0.35 / fast; b.n++;
        for (const s of [-0.22, 0, 0.22]) shootAt(cx + Math.cos(b.eyeA) * 16, cy + Math.sin(b.eyeA) * 12, 150 * fast, s, 12);
        AU.sfx.shot();
        if (b.n >= (b.phase === 2 ? 4 : 3)) { b.state = 'float'; b.st = 0; }
      }
      break;
    case 'ring':
      b.sub -= dt;
      if (b.sub <= 0) {
        b.sub = 0.45; b.n++;
        const k = b.phase === 2 ? 16 : 12;
        for (let i = 0; i < k; i++) { const a = i / k * Math.PI * 2 + b.n * 0.2; ebul.push({ x: cx, y: cy, vx: Math.cos(a) * 105, vy: Math.sin(a) * 105, r: 3, dmg: 12, life: 4 }); }
        AU.sfx.laser();
        if (b.n >= 2) { b.state = 'float'; b.st = 0; }
      }
      break;
    case 'drones':
      if (b.st > 0.4 && b.n < 2) {
        b.n++; const d = makeEnt('drone', 0, 0, {}); d.x = cx - 7 + (b.n === 1 ? -20 : 20); d.y = cy; d.hp = 2; d.score = 50; d.shootT = 3; ents.push(d);
        spark(d.x + 7, d.y + 6, '#ff3d6a', 10);
      }
      if (b.st > 1.2) { b.state = 'float'; b.st = 0; }
      break;
    case 'slam':
      if (b.sub === 0) {
        b.x += (b.tx - b.x) * 5 * dt; b.y += (b.homeY - 30 - b.y) * 4 * dt;
        if (b.st > 0.8) { b.sub = 1; b.vy = 0; }
      } else if (b.sub === 1) {
        b.vy += 1800 * dt; b.y += b.vy * dt;
        const floor = 38 * T - b.h;
        if (b.y >= floor) {
          b.y = floor; b.sub = 2; b.st = 0; AU.sfx.slam(); addShake(10); vibrate(120);
          for (const d of [-1, 1]) ents.push({ type: 'wave', x: cx - 9 + d * 30, y: 38 * T - 14, w: 18, h: 14, vx: d * 190 * fast, life: 3, alive: true, t: 0, hitT: 0, dmg: 20, hp: 1 });
          for (let i = 0; i < 20; i++) part(cx + R(-30, 30), 38 * T, R(-200, 200), R(-200, -40), 0.6, '#9f8fbf', 3, false, 600);
        }
      } else if (b.st > 0.7) { b.y += (b.homeY - b.y) * 3 * dt; if (b.st > 1.4) { b.state = 'float'; b.st = 0; } }
      break;
    case 'dying':
      if (Math.random() < 0.3) explode(b.x + R(0, b.w), b.y + R(0, b.h), 8);
      b.y += 15 * dt; flash = Math.max(flash, 0.05);
      if (b.st > 2.6) {
        explode(cx, cy, 80, true); flash = 1; addShake(14); b.alive = false;
        score += 10000; popup(cx, cy, '10000', '#ffd36b');
        setTimeout(() => { state = 'win'; stateT = 0; Music.play('win'); finishRun(); }, 1800);
      }
      break;
  }
  if (b.alive && b.state !== 'dying' && b.state !== 'intro' && !P.dead && overlap({ x: b.x + 6, y: b.y + 6, w: b.w - 12, h: b.h - 10 }, P)) hurtPlayer(20, cx);
}
function finishRun() {
  const bonus = Math.max(0, Math.floor((600 - time) * 20)) + P.lives * 2000 + secretsFound * 3000;
  score += bonus; P.bonus = bonus;
  if (score > best) { best = score; localStorage.setItem('arcfall.best', best); P.record = true; }
}

// ---------------------------------------------------------------- projectiles & mines
function updateBullets(dt) {
  for (const b of pbul) {
    b.life -= dt;
    if (b.grav) b.vy += b.grav * dt;
    const nx = b.x + b.vx * dt, ny = b.y + b.vy * dt;
    if (b.kind === 'bounce') {
      if (solidPt(nx, b.y)) { damageTile(Math.floor(nx / T), Math.floor(b.y / T), 2); b.vx *= -1; b.bounces--; AU.sfx.tink(); } else b.x = nx;
      if (solidPt(b.x, ny)) { damageTile(Math.floor(b.x / T), Math.floor(ny / T), 2); b.vy = b.vy > 0 ? -Math.max(200, Math.abs(b.vy) * 0.8) : -b.vy; b.bounces--; } else b.y = ny;
      if (b.bounces < 0) { b.life = 0; spark(b.x, b.y, '#a6ff4f'); }
    } else {
      b.x = nx; b.y = ny;
      if (solidPt(b.x, b.y)) { damageTile(Math.floor(b.x / T), Math.floor(b.y / T), b.dmg); b.life = 0; spark(b.x, b.y, WEAPONS[b.kind].col, 3); }
    }
    if (b.life <= 0) continue;
    for (const e of ents) {
      if (!e.alive || !(isEnemy(e) || e.type === 'pod') || e.type === 'wave') continue;
      if (ptIn(b.x, b.y, e, b.r)) {
        if (b.hit) { if (b.hit.has(e)) continue; b.hit.add(e); }
        damageEnt(e, b.dmg); spark(b.x, b.y, '#fff', 3); AU.sfx.hit();
        if (!b.pierce) { b.life = 0; break; }
      }
    }
    if (b.life > 0 && boss && boss.alive && ptIn(b.x, b.y, { x: boss.x + 4, y: boss.y + 4, w: boss.w - 8, h: boss.h - 8 }, b.r)) {
      if (!b.hit || !b.hit.has(boss)) {
        if (b.hit) b.hit.add(boss);
        if (boss.state === 'intro') { spark(b.x, b.y, '#888', 2); AU.sfx.tink(); } else { damageBoss(b.dmg); spark(b.x, b.y, '#fff', 3); AU.sfx.hit(); }
        if (!b.pierce) b.life = 0;
      }
    }
  }
  pbul = pbul.filter(b => b.life > 0);
  for (const b of ebul) {
    b.life -= dt; b.x += b.vx * dt; b.y += b.vy * dt;
    if (solidPt(b.x, b.y)) { b.life = 0; spark(b.x, b.y, '#ff3d6a', 3); }
    else if (!P.dead && ptIn(b.x, b.y, { x: P.x + 2, y: P.y + 2, w: P.w - 4, h: P.h - 3 }, b.r - 1)) { b.life = 0; hurtPlayer(b.dmg, b.x); }
  }
  ebul = ebul.filter(b => b.life > 0);
  for (const m of mines) {
    m.t -= dt; m.vy = Math.min(m.vy + 900 * dt, 400); m.vx = 0; moveBody(m, dt);
    let boom = m.t <= 0;
    for (const e of ents) if (e.alive && isEnemy(e) && overlap(m, e)) boom = true;
    if (boom) {
      m.t = -1; explode(m.x + 3, m.y + 3, 14);
      for (const e of ents) if (e.alive && (isEnemy(e) || e.type === 'pod') && Math.hypot(e.x + e.w / 2 - m.x, e.y + e.h / 2 - m.y) < 34) damageEnt(e, 12);
      if (boss && boss.alive && Math.hypot(boss.x + 30 - m.x, boss.y + 22 - m.y) < 50) damageBoss(12);
      const tx = Math.floor((m.x + 3) / T), ty = Math.floor((m.y + 3) / T);
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) damageTile(tx + i, ty + j, 12);
    }
  }
  mines = mines.filter(m => m.t !== -1);
}
function arcPoints() {
  const p = P; const [ox, oy] = gunOrigin({ ...p, aimX: Math.cos(p.arcAng), aimY: Math.sin(p.arcAng) });
  const dx = Math.cos(p.arcAng), dy = Math.sin(p.arcAng);
  let len = 0;
  while (len < p.arcLen) { len += 4; if (solidPt(ox + dx * len, oy + dy * len)) break; }
  return { ox, oy, dx, dy, len };
}
function updateArc(dt) {
  if (!P.arc || P.dead) return;
  const a = arcPoints();
  for (let l = 0; l <= a.len; l += 6) {
    const x = a.ox + a.dx * l, y = a.oy + a.dy * l;
    for (const e of ents) if (e.alive && (isEnemy(e) || e.type === 'pod') && ptIn(x, y, e, 3)) { e.arcAcc = (e.arcAcc || 0) + 40 * dt / Math.max(1, a.len / 30); }
    if (boss && boss.alive && ptIn(x, y, boss)) boss.arcAcc = (boss.arcAcc || 0) + 42 * dt / Math.max(1, a.len / 30);
  }
  for (const e of ents) if (e.arcAcc >= 1) { const d = Math.floor(e.arcAcc); e.arcAcc -= d; damageEnt(e, d); if (Math.random() < 0.5) spark(e.x + e.w / 2, e.y + e.h / 2, '#bff8ff', 2); }
  if (boss && boss.arcAcc >= 1) { const d = Math.floor(boss.arcAcc); boss.arcAcc -= d; if (boss.state === 'intro') { /* bouclier */ } else damageBoss(d); }
  const ex = a.ox + a.dx * a.len, ey = a.oy + a.dy * a.len;
  if (a.len < P.arcLen - 2) { if (Math.random() < 0.15) damageTile(Math.floor((ex + a.dx * 3) / T), Math.floor((ey + a.dy * 3) / T), 1); if (Math.random() < 0.5) spark(ex, ey, '#bff8ff', 1); }
}

// ---------------------------------------------------------------- caméra
function snapCam() { cam.x = clamp(P.x + 6 - W / 2, 0, LW * T - W); cam.y = clamp(P.y + 10 - H * 0.55, 0, LH * T - H); }
function updateCam(dt) {
  if (bossLocked) { cam.x += (230 * T - cam.x) * 4 * dt; cam.y += (38 * T + 26 - H - cam.y) * 4 * dt; return; }
  const look = P.face * 40 + (inp.free ? inp.aimX * 30 : 0);
  const tx = clamp(P.x + 6 - W / 2 + look, 0, LW * T - W);
  const ty = clamp(P.y + 10 - H * 0.55 + (inp.down && P.onGround && !P.rolled ? 40 : 0) + (inp.up && !inp.free ? -30 : 0), 0, LH * T - H);
  cam.x += (tx - cam.x) * Math.min(1, 5 * dt);
  cam.y += (ty - cam.y) * Math.min(1, 4 * dt);
}

// ---------------------------------------------------------------- mise à jour principale
function update(dt) {
  mouse.t -= dt;
  if (state === 'title') { stateT += dt; if (pressed.pause || pressed.jump || pressed.fire) { newGame(); state = 'play'; } return; }
  if (state === 'pause') { if (pressed.pause) state = 'play'; return; }
  if (state === 'over') { stateT += dt; if (stateT > 1 && (pressed.jump || pressed.pause || pressed.fire)) { P.lives = 4; P.dead = true; P.deadT = 0; score = Math.floor(score / 2); state = 'play'; respawn(); Music.play(bossLocked ? 'boss' : 'stage'); } return; }
  if (state === 'win') { stateT += dt; if (stateT > 3 && (pressed.jump || pressed.pause)) { state = 'title'; stateT = 0; Music.play('stage'); } updateFx(dt); return; }
  if (pressed.pause) { state = 'pause'; AU.arc(false); return; }

  if (hitstop > 0) { hitstop -= dt; updateFx(dt * 0.3); return; }
  time += dt;
  updatePlayer(dt);
  updateArc(dt);
  for (const e of ents) if (e.alive && (e.type === 'pickup' || e.type === 'wave' || e.type === 'check' || onScreen(e, 140))) updateEnt(e, dt);
  ents = ents.filter(e => e.alive);
  if (boss) { if (boss.alive) updateBoss(dt); }
  updateBullets(dt);
  // secrets
  for (const s of SECRETS) if (!s.found && overlap({ x: s.x * T, y: s.y * T, w: s.w * T, h: s.h * T }, P)) {
    s.found = true; secretsFound++; score += 1000; AU.sfx.power(); showBanner('ZONE SECRÈTE !', 2, `${secretsFound} / ${SECRETS.length}`);
  }
  // déclenchement du boss
  if (!bossLocked && P.x > 232 * T && !P.dead) {
    bossLocked = true; rect(229, 25, 1, 13, METAL); redrawAround(229, 30); for (let y = 25; y < 38; y++) drawTile(229, y), drawTile(228, y), drawTile(230, y);
    addShake(6); AU.sfx.slam(); spawnBoss();
  }
  updateCam(dt);
  updateFx(dt);
}
function updateFx(dt) {
  for (const p of parts) { p.life -= dt; p.vy += p.grav * dt; p.x += p.vx * dt; p.y += p.vy * dt; if (!p.ring) { p.vx *= 0.985; } }
  parts = parts.filter(p => p.life > 0);
  for (const p of pops) { p.t -= dt * 0.8; p.y -= 20 * dt; }
  pops = pops.filter(p => p.t > 0);
  if (banner) { banner.t -= dt; if (banner.t <= 0) banner = null; }
  flash = Math.max(0, flash - dt * 2.5); shake = Math.max(0, shake - dt * 30); novaFx = Math.max(0, novaFx - dt * 1.5);
}

// ---------------------------------------------------------------- rendu
function glowAt(x, y, r, col, a = 1) {
  const gx = (x - cam.x) / 2, gy = (y - cam.y) / 2, gr = r / 2;
  if (gx < -gr || gy < -gr || gx > W / 2 + gr || gy > H / 2 + gr) return;
  const grd = gg.createRadialGradient(gx, gy, 0, gx, gy, gr);
  grd.addColorStop(0, col); grd.addColorStop(1, 'rgba(0,0,0,0)');
  gg.globalAlpha = a; gg.fillStyle = grd; gg.fillRect(gx - gr, gy - gr, gr * 2, gr * 2); gg.globalAlpha = 1;
}
function drawBackground(cx, cy) {
  g.drawImage(sky, 0, 0);
  const fx = -Math.floor(cx * 0.12) % 800, fy = Math.floor(-cy * 0.04) + 10;
  g.drawImage(far, fx, fy); g.drawImage(far, fx + 800, fy);
  const mx = -Math.floor(cx * 0.3) % 800, my = Math.floor(-cy * 0.12) + 50;
  g.drawImage(mid, mx, my); g.drawImage(mid, mx + 800, my);
  // braises flottantes
  for (let i = 0; i < 40; i++) {
    const sx = (hash(i, 1) * 900 - cx * (0.4 + hash(i, 2) * 0.4) + clock * (8 + hash(i, 4) * 14)) % 440;
    const sy = (hash(i, 3) * 400 - cy * 0.5 - clock * (10 + hash(i, 5) * 20)) % 260;
    const x = (sx + 440) % 440 - 20, y = (sy + 260) % 260 - 20;
    g.fillStyle = i % 3 ? '#ff8a3d' : '#ffd36b'; g.globalAlpha = 0.5 + 0.5 * Math.sin(clock * 3 + i); g.fillRect(x | 0, y | 0, 1, 1);
  }
  g.globalAlpha = 1;
}
function drawPlayer(cx, cy) {
  const p = P; if (p.dead) return;
  if (p.inv > 0 && Math.floor(p.inv * 20) % 2 === 0) return;
  const x = Math.round(p.x - cx), y = Math.round(p.y - cy), f = p.face;
  if (p.rolled) {
    const ccx = x + 6, ccy = y + 6;
    g.fillStyle = '#2a2f45'; g.beginPath(); g.arc(ccx, ccy, 6.5, 0, 7); g.fill();
    for (let i = 0; i < 4; i++) { const a = p.mineSpin + i * Math.PI / 2; g.fillStyle = i % 2 ? '#d9e3f0' : '#8a97b8'; g.beginPath(); g.moveTo(ccx, ccy); g.arc(ccx, ccy, 6, a, a + Math.PI / 2.6); g.fill(); }
    g.fillStyle = '#ff8a3d'; g.fillRect(ccx - 2, ccy - 2, 4, 4); g.fillStyle = '#fff2b0'; g.fillRect(ccx - 1, ccy - 1, 2, 2);
    glowAt(p.x + 6, p.y + 6, 26, 'rgba(255,138,61,0.9)');
    return;
  }
  const run = p.onGround && Math.abs(p.vx) > 10;
  const ph = Math.sin(p.anim * 2.2);
  const legH = p.crouch ? 3 : 7;
  const bodyY = y + (p.crouch ? 0 : 0);
  const sq = p.landT > 0 ? 1 : 0;
  // jambes
  g.fillStyle = '#3a4258';
  if (!p.onGround) { g.fillRect(x + 2, y + p.h - legH - 1, 3, legH - 1); g.fillRect(x + 7, y + p.h - legH, 3, legH - 2); }
  else if (run) { g.fillRect(x + 3 + Math.round(ph * 2), y + p.h - legH, 3, legH); g.fillRect(x + 6 - Math.round(ph * 2), y + p.h - legH, 3, legH); }
  else { g.fillRect(x + 2, y + p.h - legH, 3, legH); g.fillRect(x + 7, y + p.h - legH, 3, legH); }
  g.fillStyle = '#d9e3f0'; // bottes
  const bootY = y + p.h - 2;
  if (run) { g.fillRect(x + 2 + Math.round(ph * 2), bootY, 4, 2); g.fillRect(x + 5 - Math.round(ph * 2), bootY, 4, 2); }
  else { g.fillRect(x + 1, bootY, 4, 2); g.fillRect(x + 7, bootY, 4, 2); }
  // sac dorsal
  const ty = bodyY + 7 + sq;
  g.fillStyle = '#ff8a3d'; g.fillRect(f > 0 ? x : x + 9, ty + 1, 3, 6);
  // torse
  g.fillStyle = '#8a97b8'; g.fillRect(x + 2, ty, 8, p.crouch ? 6 : 8);
  g.fillStyle = '#d9e3f0'; g.fillRect(x + 3, ty, 6, 3);
  g.fillStyle = '#ff8a3d'; g.fillRect(x + 3, ty + 4, 6, 1);
  // casque
  const hy = bodyY + sq + (p.crouch ? -0 : 0);
  g.fillStyle = '#d9e3f0'; g.fillRect(x + 2, hy, 8, 7);
  g.fillStyle = '#8a97b8'; g.fillRect(x + 2, hy + 5, 8, 2);
  g.fillStyle = '#4ff0ff'; g.fillRect(f > 0 ? x + 6 : x + 2, hy + 2, 4, 2);
  g.fillStyle = '#ff8a3d'; g.fillRect(f > 0 ? x + 2 : x + 9, hy, 1, 3);
  glowAt(p.x + (f > 0 ? 9 : 4), p.y + 3, 14, 'rgba(79,240,255,0.9)', 0.7);
  // canon (suit la visée)
  const ang = p.arc ? p.arcAng : Math.atan2(p.aimY, p.aimX);
  const sx = x + 6, sy = ty + 2;
  g.strokeStyle = '#2a2f45'; g.lineWidth = 4; g.beginPath(); g.moveTo(sx, sy); g.lineTo(sx + Math.cos(ang) * 9, sy + Math.sin(ang) * 9); g.stroke();
  g.strokeStyle = '#d9e3f0'; g.lineWidth = 2; g.beginPath(); g.moveTo(sx, sy); g.lineTo(sx + Math.cos(ang) * 8, sy + Math.sin(ang) * 8); g.stroke();
  g.fillStyle = WEAPONS[p.weapon].col; g.fillRect(Math.round(sx + Math.cos(ang) * 9) - 1, Math.round(sy + Math.sin(ang) * 9) - 1, 2, 2);
}
function drawArc(cx, cy) {
  if (!P.arc || P.dead) return;
  const a = arcPoints(); const nx = -a.dy, ny = a.dx;
  for (let pass = 0; pass < 2; pass++) {
    g.strokeStyle = pass ? '#ffffff' : '#4ff0ff'; g.lineWidth = pass ? 1 : 3; g.globalAlpha = pass ? 1 : 0.7;
    g.beginPath(); g.moveTo(a.ox - cx, a.oy - cy);
    for (let l = 8; l < a.len; l += 8) { const o = R(-5, 5) * Math.min(1, l / 20); g.lineTo(a.ox + a.dx * l + nx * o - cx, a.oy + a.dy * l + ny * o - cy); }
    g.lineTo(a.ox + a.dx * a.len - cx, a.oy + a.dy * a.len - cy); g.stroke();
  }
  g.globalAlpha = 1;
  for (let l = 0; l < a.len; l += 20) glowAt(a.ox + a.dx * l, a.oy + a.dy * l, 36, 'rgba(79,240,255,0.8)', 0.6);
  glowAt(a.ox + a.dx * a.len, a.oy + a.dy * a.len, 30, 'rgba(200,255,255,1)');
}
function drawEnt(e, cx, cy) {
  const x = Math.round(e.x - cx), y = Math.round(e.y - cy);
  if (x < -40 || x > W + 40 || y < -40 || y > H + 40) return;
  const white = e.hitT > 0;
  const C = c => white ? '#ffffff' : c;
  switch (e.type) {
    case 'crawler': {
      const l = Math.sin(e.t * 14) > 0 ? 1 : 0;
      g.fillStyle = C('#1d1030'); for (let i = 0; i < 3; i++) g.fillRect(x + 2 + i * 4 + l, y + 10, 2, 2);
      g.fillStyle = C('#6a2f8e'); g.beginPath(); g.ellipse(x + 7, y + 7, 7, 5, 0, Math.PI, 0); g.fill(); g.fillRect(x, y + 7, 14, 3);
      g.fillStyle = C('#9a4fc0'); g.fillRect(x + 4, y + 3, 5, 1);
      g.fillStyle = C('#ff3d6a'); g.fillRect(e.dir > 0 ? x + 10 : x + 2, y + 6, 2, 2);
      glowAt(e.x + (e.dir > 0 ? 11 : 3), e.y + 7, 10, 'rgba(255,61,106,1)', 0.8);
      break;
    }
    case 'drone': {
      g.fillStyle = C('#3a4258'); g.fillRect(x + 1, y + 3, 12, 7);
      g.fillStyle = C('#5f6b8c'); g.fillRect(x + 3, y + 1, 8, 2); g.fillRect(x + 3, y + 10, 8, 2);
      const r = Math.abs(Math.sin(e.t * 30)) * 8; g.fillStyle = C('#bfc8e0'); g.fillRect(x + 7 - r, y - 1, r * 2, 1);
      g.fillStyle = C('#ff3d6a'); g.fillRect(x + 5, y + 5, 4, 3);
      glowAt(e.x + 7, e.y + 6, 14, 'rgba(255,61,106,1)', 0.8);
      break;
    }
    case 'turret': {
      g.fillStyle = C('#3a4258'); g.fillRect(x, y + 6, 14, 6);
      g.fillStyle = C('#5f6b8c'); g.beginPath(); g.arc(x + 7, y + 7, 6, Math.PI, 0); g.fill();
      g.strokeStyle = C('#d9e3f0'); g.lineWidth = 3; g.beginPath(); g.moveTo(x + 7, y + 5); g.lineTo(x + 7 + Math.cos(e.ang) * 9, y + 5 + Math.sin(e.ang) * 9); g.stroke();
      g.fillStyle = C('#ffb43d'); g.fillRect(x + 6, y + 4, 2, 2);
      if (e.shootT < 0.4) glowAt(e.x + 7, e.y + 5, 20, 'rgba(255,180,61,1)', 1 - e.shootT / 0.4);
      break;
    }
    case 'hopper': {
      const sq = e.onGround ? (e.jt < 0.25 ? 3 : 0) : -2;
      g.fillStyle = C('#2f8e5a'); g.beginPath(); g.ellipse(x + 8, y + 9 + sq / 2, 8 + sq / 2, 6 - sq / 2, 0, 0, 7); g.fill();
      g.fillStyle = C('#a6ff4f'); g.fillRect(x + 3, y + 5 + sq, 3, 3); g.fillRect(x + 10, y + 5 + sq, 3, 3);
      g.fillStyle = '#111'; g.fillRect(x + 4, y + 6 + sq, 1, 1); g.fillRect(x + 11, y + 6 + sq, 1, 1);
      break;
    }
    case 'wave': {
      g.fillStyle = '#ff8a3d'; g.globalAlpha = 0.8; g.beginPath(); g.moveTo(x, y + 14); g.lineTo(x + 9, y + R(0, 3)); g.lineTo(x + 18, y + 14); g.fill(); g.globalAlpha = 1;
      glowAt(e.x + 9, e.y + 8, 34, 'rgba(255,138,61,1)');
      break;
    }
    case 'pod': {
      g.fillStyle = C('#3a4258'); g.beginPath(); g.ellipse(x + 8, y + 8, 7, 8, 0, 0, 7); g.fill();
      g.fillStyle = C('#8a97b8'); g.fillRect(x + 3, y + 2, 10, 2);
      const col = { weapon: '#ffb43d', health: '#7dff8a', nova: '#ffffff', life: '#ff8a3d' }[e.content];
      g.fillStyle = C(col); g.fillRect(x + 2, y + 7, 12, 3);
      glowAt(e.x + 8, e.y + 8, 22, col, 0.5 + 0.3 * Math.sin(e.t * 4));
      break;
    }
    case 'shard': drawShard(x + 4, y + 4, e.t); glowAt(e.x + 4, e.y + 4, 14, 'rgba(79,240,255,1)', 0.6); break;
    case 'pickup': {
      if (e.kind === 'shard') { drawShard(x + 6, y + 6, e.t); glowAt(e.x + 6, e.y + 6, 14, 'rgba(79,240,255,1)', 0.6); break; }
      if (e.life < 2 && Math.floor(e.life * 10) % 2) break;
      let col, ch;
      if (e.kind === 'weapon') { const w = WEAPONS[WLIST[e.cyc]]; col = w.col; ch = w.short; }
      else if (e.kind === 'health') { col = '#7dff8a'; ch = '+'; }
      else if (e.kind === 'nova') { col = '#ffffff'; ch = '*'; }
      else { col = '#ff8a3d'; ch = '1'; }
      g.fillStyle = '#1a1129'; g.fillRect(x, y, 12, 12);
      g.fillStyle = col; g.fillRect(x + 1, y + 1, 10, 10);
      g.fillStyle = '#1a1129'; g.font = 'bold 9px monospace'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(ch, x + 6, y + 7);
      glowAt(e.x + 6, e.y + 6, 26, col, 0.8);
      break;
    }
    case 'check': {
      g.fillStyle = '#3a4258'; g.fillRect(x + 4, y + 6, 4, 22);
      g.fillStyle = '#5f6b8c'; g.fillRect(x + 1, y + 24, 10, 4);
      const c = e.on ? '#4ff0ff' : '#5a3f7c';
      g.fillStyle = c; g.fillRect(x + 2, y, 8, 6);
      if (e.on) glowAt(e.x + 6, e.y + 3, 30, 'rgba(79,240,255,1)', 0.7 + 0.3 * Math.sin(time * 4));
      break;
    }
  }
}
function drawShard(x, y, t) {
  const w = Math.abs(Math.cos(t * 3)) * 3 + 1;
  g.fillStyle = '#4ff0ff'; g.beginPath(); g.moveTo(x, y - 4); g.lineTo(x + w, y); g.lineTo(x, y + 4); g.lineTo(x - w, y); g.fill();
  g.fillStyle = '#ffffff'; g.fillRect(x - 0.5, y - 2, 1, 2);
}
function drawBoss(cx, cy) {
  const b = boss; if (!b || !b.alive) return;
  const x = Math.round(b.x - cx), y = Math.round(b.y - cy);
  const white = b.hitT > 0.035, hot = b.phase === 2;
  const C = c => white ? '#ffffff' : c;
  // propulseurs
  for (const s of [-1, 1]) {
    const tx = x + 30 + s * 30, ty = y + 26;
    g.fillStyle = C('#3a4258'); g.fillRect(tx - 5, ty - 8, 10, 16);
    const fl = 6 + Math.random() * 6;
    g.fillStyle = hot ? '#ff3d6a' : '#ffb43d'; g.beginPath(); g.moveTo(tx - 4, ty + 8); g.lineTo(tx, ty + 8 + fl); g.lineTo(tx + 4, ty + 8); g.fill();
    glowAt(b.x + 30 + s * 30, b.y + 36, 26, hot ? 'rgba(255,61,106,1)' : 'rgba(255,180,61,1)');
  }
  // coque hexagonale
  g.fillStyle = C('#2a2f45'); g.beginPath();
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2 + Math.PI / 6; g.lineTo(x + 30 + Math.cos(a) * 30, y + 22 + Math.sin(a) * 24); }
  g.fill();
  g.fillStyle = C(hot ? '#6a2f4e' : '#4a5470'); g.beginPath();
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2 + Math.PI / 6 + Math.sin(b.t) * 0.05; g.lineTo(x + 30 + Math.cos(a) * 24, y + 22 + Math.sin(a) * 19); }
  g.fill();
  g.fillStyle = C('#8a97b8'); g.fillRect(x + 14, y + 4, 32, 2);
  // œil
  g.fillStyle = '#120b1c'; g.beginPath(); g.arc(x + 30, y + 22, 11, 0, 7); g.fill();
  const ex = x + 30 + Math.cos(b.eyeA) * 4, ey = y + 22 + Math.sin(b.eyeA) * 4;
  g.fillStyle = C(hot ? '#ff3d6a' : '#ff8a3d'); g.beginPath(); g.arc(ex, ey, 6, 0, 7); g.fill();
  g.fillStyle = '#fff2b0'; g.beginPath(); g.arc(ex, ey, 2.5, 0, 7); g.fill();
  glowAt(b.x + 30 + Math.cos(b.eyeA) * 4, b.y + 22 + Math.sin(b.eyeA) * 4, 50, hot ? 'rgba(255,61,106,1)' : 'rgba(255,138,61,1)', 0.9);
  if (b.state === 'slam' && b.sub === 0 && Math.floor(b.st * 10) % 2) { g.strokeStyle = '#ff3d6a'; g.lineWidth = 1; g.strokeRect(x + 2, y + 2, 56, 40); g.fillStyle = 'rgba(255,61,106,0.25)'; g.fillRect(x, y + 44, 60, 38 * T - b.y - 44); }
}
function render() {
  if (state === 'title') { renderTitle(); return; }
  const sx = shake > 0 ? R(-shake, shake) * 0.5 : 0, sy = shake > 0 ? R(-shake, shake) * 0.5 : 0;
  const cx = Math.round(cam.x + sx), cy = Math.round(cam.y + sy);
  gg.clearRect(0, 0, glow.width, glow.height);
  drawBackground(cx, cy);
  g.drawImage(levelCvs, cx, cy, W, H, 0, 0, W, H);
  for (const e of ents) drawEnt(e, cx, cy);
  drawBoss(cx, cy);
  for (const m of mines) { const x = m.x - cx, y = m.y - cy; g.fillStyle = Math.floor(m.t * 8) % 2 ? '#ff3d6a' : '#ffd36b'; g.fillRect(x, y, 6, 6); glowAt(m.x + 3, m.y + 3, 16, 'rgba(255,61,106,1)'); }
  drawPlayer(cx, cy);
  drawArc(cx, cy);
  for (const b of pbul) {
    const x = b.x - cx, y = b.y - cy, col = WEAPONS[b.kind].col;
    if (b.kind === 'laser') {
      const l = Math.hypot(b.vx, b.vy), dx = b.vx / l, dy = b.vy / l;
      g.strokeStyle = col; g.lineWidth = b.r; g.beginPath(); g.moveTo(x, y); g.lineTo(x - dx * b.len, y - dy * b.len); g.stroke();
      g.strokeStyle = '#fff'; g.lineWidth = 1; g.beginPath(); g.moveTo(x, y); g.lineTo(x - dx * b.len * 0.7, y - dy * b.len * 0.7); g.stroke();
      glowAt(b.x - dx * b.len / 2, b.y - dy * b.len / 2, 22, col, 0.6);
    } else {
      g.fillStyle = col; g.beginPath(); g.arc(x, y, b.r, 0, 7); g.fill();
      g.fillStyle = '#fff'; g.fillRect(x - 1, y - 1, 2, 2);
      glowAt(b.x, b.y, b.r * 6, col, 0.6);
    }
  }
  for (const b of ebul) {
    const x = b.x - cx, y = b.y - cy;
    g.fillStyle = '#ff3d6a'; g.beginPath(); g.arc(x, y, b.r + 1, 0, 7); g.fill();
    g.fillStyle = '#ffe0ea'; g.beginPath(); g.arc(x, y, b.r - 1, 0, 7); g.fill();
    glowAt(b.x, b.y, 18, 'rgba(255,61,106,1)', 0.9);
  }
  for (const p of parts) {
    const a = p.life / p.max, x = p.x - cx, y = p.y - cy;
    if (p.ring) { g.strokeStyle = p.col; g.globalAlpha = a; g.lineWidth = 2; g.beginPath(); g.arc(x, y, p.size * (1 - a) + 2, 0, 7); g.stroke(); g.globalAlpha = 1; glowAt(p.x, p.y, p.size * 3, 'rgba(255,220,150,1)', a); continue; }
    g.globalAlpha = Math.min(1, a * 1.5); g.fillStyle = p.col; const s = p.size * (p.glowy ? a + 0.3 : 1); g.fillRect(x - s / 2, y - s / 2, s, s);
    if (p.glowy && a > 0.5 && parts.length < 300) glowAt(p.x, p.y, 8, p.col, a * 0.5);
  }
  g.globalAlpha = 1;
  if (novaFx > 0) { g.strokeStyle = '#ffffff'; g.globalAlpha = novaFx; g.lineWidth = 6 * novaFx; g.beginPath(); g.arc(P.x + 6 - cx, P.y + 10 - cy, (1 - novaFx) * 420, 0, 7); g.stroke(); g.globalAlpha = 1; }

  // composition
  out.setTransform(1, 0, 0, 1, 0, 0);
  out.fillStyle = '#05030c'; out.fillRect(0, 0, cvs.width, cvs.height);
  out.imageSmoothingEnabled = false;
  out.drawImage(buf, OX, OY, W * S, H * S);
  out.globalCompositeOperation = 'lighter';
  out.imageSmoothingEnabled = true;
  out.drawImage(glow, OX, OY, W * S, glow.height * 2 * S);
  out.globalCompositeOperation = 'source-over';
  if (flash > 0) { out.fillStyle = `rgba(255,255,255,${Math.min(0.8, flash)})`; out.fillRect(OX, OY, W * S, H * S); }
  if (P.hp < 30 && !P.dead) { out.fillStyle = `rgba(255,0,60,${0.08 + 0.06 * Math.sin(time * 8)})`; out.fillRect(OX, OY, W * S, H * S); }
  out.drawImage(vignette, 0, 0);
  renderHUD(cx, cy);
}

// ---------------------------------------------------------------- HUD (haute résolution)
function txt(s, x, y, size, col = '#fff', align = 'left', glowCol = null) {
  out.font = `bold ${Math.round(size * S)}px "Trebuchet MS", "Segoe UI", sans-serif`;
  out.textAlign = align; out.textBaseline = 'middle';
  if (glowCol) { out.shadowColor = glowCol; out.shadowBlur = 8 * S; }
  out.fillStyle = 'rgba(0,0,0,0.6)'; out.fillText(s, OX + x * S + S * 0.6, OY + y * S + S * 0.6);
  out.fillStyle = col; out.fillText(s, OX + x * S, OY + y * S);
  out.shadowBlur = 0;
}
function bar(x, y, w, h, v, col, back = 'rgba(0,0,0,0.5)') {
  out.fillStyle = back; out.fillRect(OX + x * S, OY + y * S, w * S, h * S);
  out.fillStyle = col; out.fillRect(OX + x * S, OY + y * S, w * S * clamp(v, 0, 1), h * S);
  out.strokeStyle = 'rgba(255,255,255,0.35)'; out.lineWidth = Math.max(1, S * 0.4); out.strokeRect(OX + x * S, OY + y * S, w * S, h * S);
}
function fmtTime(t) { const m = Math.floor(t / 60), s = Math.floor(t % 60); return `${m}:${String(s).padStart(2, '0')}`; }
function renderHUD(cx, cy) {
  for (const p of pops) txt(p.txt, p.x - cx, p.y - cy, 6, p.col, 'center');
  if (state === 'over') return renderOver();
  if (state === 'win') return renderWin();
  const p = P;
  // PV
  txt('PV', 8, 10, 6, '#9fb0d0');
  bar(20, 7, 70, 6, p.hp / p.maxhp, p.hp < 30 ? '#ff3d6a' : '#4ff0ff');
  txt(`× ${Math.max(0, p.lives)}`, 96, 10, 7, '#ff8a3d');
  // gyro
  txt('GYRO', 8, 19, 5, '#9fb0d0'); bar(26, 17, 40, 3, p.rollE / 100, p.rolled ? '#ff8a3d' : '#8a97b8');
  // score
  txt(String(score).padStart(7, '0'), W / 2, 10, 9, '#fff', 'center', '#ff8a3d');
  txt(`◆ ${shards}/${shardsTotal}`, W - 8, 9, 7, '#7ff6ff', 'right');
  txt(fmtTime(time), W - 8, 19, 6, '#9fb0d0', 'right');
  // arme
  const w = WEAPONS[p.weapon];
  txt(w.name, 8, H - 12, 7, w.col, 'left', w.col);
  for (let i = 0; i < 3; i++) { out.fillStyle = i < p.wl[p.weapon] ? w.col : 'rgba(255,255,255,0.2)'; out.fillRect(OX + (8 + i * 7) * S, OY + (H - 6) * S, 5 * S, 2 * S); }
  txt(`NOVA ${'✦'.repeat(p.novas)}`, 70, H - 12, 6, '#fff');
  if (boss && boss.alive && boss.state !== 'intro') {
    txt('HEXACŒUR', W / 2, H - 16, 6, '#ff8a3d', 'center');
    bar(W / 2 - 80, H - 11, 160, 5, boss.hp / boss.max, boss.phase === 2 ? '#ff3d6a' : '#ff8a3d');
  }
  if (banner) {
    const a = Math.min(1, banner.t * 2, (banner.max - banner.t) * 4);
    out.globalAlpha = a;
    out.fillStyle = 'rgba(10,5,20,0.6)'; out.fillRect(OX, OY + (H * 0.32) * S, W * S, (banner.sub ? 30 : 20) * S);
    txt(banner.text, W / 2, H * 0.32 + 10, 11, '#ffffff', 'center', '#ff8a3d');
    if (banner.sub) txt(banner.sub, W / 2, H * 0.32 + 23, 6, '#ffd36b', 'center');
    out.globalAlpha = 1;
  }
  if (state === 'pause') {
    out.fillStyle = 'rgba(5,3,12,0.7)'; out.fillRect(OX, OY, W * S, H * S);
    txt('PAUSE', W / 2, 60, 18, '#fff', 'center', '#4ff0ff');
    controlsHelp(95);
  }
  if (touch.on) drawTouch();
}
function controlsHelp(y0) {
  if (touch.on) {
    const L = [
      ['Stick (moitié gauche)', 'bouger · viser haut / bas · accroupi'],
      ['SAUT', 'sauter (stick bas + SAUT : traverser)'],
      ['TIR · ARC', 'tirer · arc électrique (maintenir)'],
      ['GYRO', 'boule, puis TIR pour poser des mines'],
      ['NOVA · ARME', 'smart bomb · changer d\'arme'],
      ['Manette Bluetooth', 'A saut · X/RT tir · LB arc · B gyro · Y nova · stick droit = visée'],
    ];
    L.forEach(([a, b], i) => { txt(a, W / 2 - 8, y0 + i * 12, 6, '#ffd36b', 'right'); txt(b, W / 2 + 8, y0 + i * 12, 6, '#d9e3f0', 'left'); });
    return;
  }
  const L = [
    ['Bouger / viser', 'Flèches ou WASD · souris'],
    ['Sauter', 'Espace / Z  (Bas+Saut : traverser)'],
    ['Tirer', 'X / J / clic gauche'],
    ['Arc électrique (maintenir)', 'C / K / clic droit'],
    ['Gyro (boule) · mines', 'Maj / L  puis Tirer'],
    ['Nova (smart bomb)', 'V / N'],
    ['Changer d\'arme', 'Q / Tab'],
    ['Pause · Son · Plein écran', 'Entrée · M · F'],
  ];
  L.forEach(([a, b], i) => { txt(a, W / 2 - 8, y0 + i * 11, 6, '#ffd36b', 'right'); txt(b, W / 2 + 8, y0 + i * 11, 6, '#d9e3f0', 'left'); });
  txt('Manette : A saut · X/RT tir · LB/LT arc · B gyro · Y nova · RB arme · stick droit = visée 360°', W / 2, y0 + L.length * 11 + 4, 5, '#9fb0d0', 'center');
}
function drawTouch() {
  const m = Math.min(cvs.width, cvs.height);
  out.lineWidth = 2;
  for (const b of TBTN) {
    const x = b.rx * cvs.width, y = b.ry * cvs.height, r = b.r * m;
    out.globalAlpha = touch.btn[b.id] ? 0.55 : 0.25;
    out.fillStyle = '#1a1129'; out.beginPath(); out.arc(x, y, r, 0, 7); out.fill();
    out.strokeStyle = '#4ff0ff'; out.stroke();
    out.globalAlpha = 0.8; out.fillStyle = '#fff'; out.font = `bold ${Math.round(r * 0.45)}px sans-serif`; out.textAlign = 'center'; out.textBaseline = 'middle'; out.fillText(b.label, x, y);
  }
  const st = touch.stick;
  if (st) {
    out.globalAlpha = 0.3; out.strokeStyle = '#4ff0ff'; out.beginPath(); out.arc(st.ox, st.oy, m * 0.08, 0, 7); out.stroke();
    out.fillStyle = '#4ff0ff'; out.beginPath(); out.arc(st.x, st.y, m * 0.035, 0, 7); out.fill();
  }
  out.globalAlpha = 1;
}
function renderTitle() {
  // décor animé
  cam = cam || { x: 0, y: 0 };
  const cx = (stateT * 20) % 3000;
  drawBackground(cx, 200);
  out.setTransform(1, 0, 0, 1, 0, 0);
  out.fillStyle = '#05030c'; out.fillRect(0, 0, cvs.width, cvs.height);
  out.imageSmoothingEnabled = false; out.drawImage(buf, OX, OY, W * S, H * S);
  out.drawImage(vignette, 0, 0);
  out.fillStyle = 'rgba(5,3,12,0.45)'; out.fillRect(OX, OY, W * S, H * S);
  const pulse = 0.5 + 0.5 * Math.sin(stateT * 3);
  txt('ARCFALL', W / 2, 42, 34, '#ffffff', 'center', '#ff8a3d');
  txt('— le Gardien des Terres de Braise —', W / 2, 66, 7, '#ffd36b', 'center');
  out.globalAlpha = 0.5 + pulse * 0.5;
  txt(touch.on ? 'TOUCHEZ POUR JOUER' : 'ENTRÉE / ESPACE / A POUR JOUER', W / 2, 84, 8, '#4ff0ff', 'center', '#4ff0ff');
  out.globalAlpha = 1;
  controlsHelp(104);
  if (best) txt(`Record : ${best}`, W / 2, H - 8, 6, '#9fb0d0', 'center');
}
function renderOver() {
  out.fillStyle = 'rgba(5,3,12,0.75)'; out.fillRect(OX, OY, W * S, H * S);
  txt('MISSION ÉCHOUÉE', W / 2, 80, 18, '#ff3d6a', 'center', '#ff3d6a');
  txt(`Score : ${score}`, W / 2, 110, 8, '#fff', 'center');
  if (stateT > 1) txt('Saut / Entrée : continuer depuis la dernière balise (score ÷ 2)', W / 2, 140, 6, '#4ff0ff', 'center');
}
function renderWin() {
  out.fillStyle = 'rgba(5,3,12,0.7)'; out.fillRect(OX, OY, W * S, H * S);
  txt('SECTEUR LIBÉRÉ !', W / 2, 46, 20, '#ffffff', 'center', '#ff8a3d');
  const lines = [
    ['Temps', fmtTime(time)], ['Éclats', `${shards} / ${shardsTotal}`], ['Secrets', `${secretsFound} / ${SECRETS.length}`],
    ['Bonus', `${P.bonus || 0}`], ['Score final', `${score}`],
  ];
  lines.forEach(([a, b], i) => { txt(a, W / 2 - 6, 80 + i * 14, 8, '#ffd36b', 'right'); txt(b, W / 2 + 6, 80 + i * 14, 8, '#fff', 'left'); });
  if (P.record) txt('NOUVEAU RECORD !', W / 2, 160, 9, '#4ff0ff', 'center', '#4ff0ff');
  if (stateT > 3) txt('Saut / Entrée : retour au titre', W / 2, 185, 6, '#9fb0d0', 'center');
}

// ---------------------------------------------------------------- boucle
state = 'title'; stateT = 0; cam = { x: 0, y: 0 }; time = 0;
let clock = 0;
let last = performance.now(), acc = 0;
const STEP = 1 / 60;
function frame(now) {
  acc += Math.min(0.1, (now - last) / 1000); clock += Math.min(0.1, (now - last) / 1000); last = now;
  while (acc >= STEP) { readInput(); update(STEP); acc -= STEP; }
  render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// accès pour les tests automatisés
window.__arcfall = {
  get state() { return state; }, get P() { return P; }, get boss() { return boss; }, get score() { return score; },
  start() { newGame(); state = 'play'; },
  warp(tx, ty) { P.x = tx * T; P.y = ty * T - P.h; snapCam(); },
  god() { P.maxhp = P.hp = 99999; P.inv = 1e9; },
  keys,
};
})();
