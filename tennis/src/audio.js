// Everything heard is synthesised: strings, bounces, crowd, menus.
let ctx, master, crowdG, ambG, noise, rev, revG; export const vol = { fx: .9, crowd: .7 };
const now = () => ctx.currentTime;
export function unlock() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; ctx = new AC({ latencyHint: 'interactive' });
  master = ctx.createDynamicsCompressor(); master.connect(ctx.destination);
  noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  rev = ctx.createConvolver(); revG = ctx.createGain(); revG.gain.value = .25; rev.connect(revG).connect(master);
  const n = ctx.sampleRate * 1.4 | 0, ir = ctx.createBuffer(2, n, ctx.sampleRate); for (let c = 0; c < 2; c++) { const q = ir.getChannelData(c); for (let i = 0; i < n; i++) q[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3.2); } rev.buffer = ir;
  ambG = ctx.createGain(); ambG.gain.value = 0; ambG.connect(master);
  const s = ctx.createBufferSource(); s.buffer = noise; s.loop = true; const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 420; f.Q.value = .5; s.connect(f).connect(ambG); s.start();
}
export const suspend = () => ctx?.suspend(), resume = () => ctx?.resume();
export function venue(room, people) { if (!ctx) return; revG.gain.value = room; ambG.gain.setTargetAtTime(Math.min(.05, people / 60000 + .006) * vol.crowd, now(), .6); }
const quiet = () => !ctx || ctx.state !== 'running';
function burst(t, len, freq, q, g, type = 'bandpass', pan = 0) {
  const s = ctx.createBufferSource(); s.buffer = noise; const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; const a = ctx.createGain(); a.gain.setValueAtTime(g, t); a.gain.exponentialRampToValueAtTime(.0001, t + len);
  const p = ctx.createStereoPanner(); p.pan.value = pan; s.connect(f).connect(a).connect(p); p.connect(master); p.connect(rev); s.start(t, Math.random() * 2, len + .02);
}
function tone(t, len, f0, f1, g, type = 'sine', pan = 0) {
  const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + len); const a = ctx.createGain(); a.gain.setValueAtTime(g, t); a.gain.exponentialRampToValueAtTime(.0001, t + len);
  const p = ctx.createStereoPanner(); p.pan.value = pan; o.connect(a).connect(p); p.connect(master); p.connect(rev); o.start(t); o.stop(t + len + .02);
}
export function hit(power, type, x, far) {
  if (quiet()) return; const t = now(), g = (.35 + power * .75) * (far ? .55 : 1) * vol.fx, pan = Math.max(-.6, Math.min(.6, x / 7)), sl = type === 'slice' || type === 'drop';
  tone(t, .085, sl ? 330 : 300 + power * 90, 120, g * .9, 'triangle', pan); burst(t, sl ? .09 : .045, sl ? 2600 : 1500 + power * 900, .8, g * (sl ? .5 : .85), 'bandpass', pan); tone(t, .13, 620 + power * 120, 540, g * .16, 'sine', pan);
}
export function bounce(speed, surf, x, far) { if (quiet()) return; const t = now(), g = Math.min(.5, .1 + speed / 70) * (far ? .6 : 1) * vol.fx, p = x / 8; tone(t, .06, surf === 'grass' ? 140 : surf === 'clay' ? 170 : 230, 80, g, 'sine', p); burst(t, surf === 'clay' ? .07 : .03, surf === 'clay' ? 700 : 1100, .7, g * .45, 'bandpass', p); }
export function net() { if (quiet()) return; burst(now(), .16, 380, .8, .4 * vol.fx); tone(now(), .1, 130, 70, .3 * vol.fx); }
export function step(surf, g = .05) { if (quiet()) return; surf === 'hard' && Math.random() < .12 ? tone(now(), .07, 1500 + Math.random() * 500, 1900, g * .25 * vol.fx, 'triangle') : burst(now(), surf === 'clay' ? .08 : .035, surf === 'clay' ? 1900 : 600, .7, g * vol.fx); }
export function applause(k = 1) { // many tiny claps
  if (quiet() || vol.crowd < .01) return; const t = now(), L = 1.4 + k * 1.6, n = 60 + k * 170 | 0;
  for (let i = 0; i < n; i++) { const u = Math.random(), at = t + .12 + u * L; burst(at, .022, 900 + Math.random() * 1500, 1.4, .16 * k * vol.crowd * (1 - u * .8), 'bandpass', Math.random() * 1.6 - .8); }
  if (k > .7) for (let i = 0; i < 5; i++) { const s = ctx.createBufferSource(); s.buffer = noise; const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 3; f.frequency.setValueAtTime(500 + i * 170, t); f.frequency.linearRampToValueAtTime(760 + i * 190, t + .5); f.frequency.linearRampToValueAtTime(480 + i * 150, t + 1.7); const a = ctx.createGain(); a.gain.setValueAtTime(.0001, t); a.gain.linearRampToValueAtTime(.09 * k * vol.crowd, t + .3); a.gain.linearRampToValueAtTime(.0001, t + 1.8); s.connect(f).connect(a).connect(master); s.start(t, i * .3, 1.9); }
}
export function ooh() { if (quiet()) return; const t = now(); for (const f0 of [260, 330, 410]) { const s = ctx.createBufferSource(); s.buffer = noise; const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 6; f.frequency.setValueAtTime(f0 * 1.3, t); f.frequency.linearRampToValueAtTime(f0, t + .9); const a = ctx.createGain(); a.gain.setValueAtTime(.0001, t); a.gain.linearRampToValueAtTime(.16 * vol.crowd, t + .2); a.gain.linearRampToValueAtTime(.0001, t + 1.1); s.connect(f).connect(a).connect(master); s.start(t, Math.random(), 1.2); } }
export function ui(ok) { if (quiet()) return; const t = now(); tone(t, .06, ok ? 520 : 390, ok ? 780 : 380, .13 * vol.fx, 'triangle'); if (ok) tone(t + .05, .09, 780, 790, .1 * vol.fx, 'triangle'); }
