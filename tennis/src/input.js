// One command set from touch, keyboard, gamepad (browser) and the Android shell.
// The gamepad follows the usual sim layout: hold A/B/X/Y, then pull RT.
export const inp = { x: 0, y: 0, ax: 0, ay: 0, sprint: false, touch: matchMedia('(pointer: coarse)').matches, pad: false, lt: 0, rt: 0 };
const H = { press() { }, release() { }, ui() { } }; export const handlers = H;
const keys = new Set(), touch = { x: 0, y: 0, on: false, run: false };
const STROKE = { KeyJ: 'top', KeyK: 'flat', KeyL: 'slice', KeyI: 'lob', KeyU: 'drop', Space: 'top' };
const UIK = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Enter: 'ok', Escape: 'back', KeyC: 'cam', KeyP: 'pause', KeyR: 'replay', KeyV: 'close' };
addEventListener('keydown', e => {
  if (e.repeat) return; keys.add(e.code); if (UIK[e.code] && H.ui(UIK[e.code])) e.preventDefault();
  if (STROKE[e.code]) { e.preventDefault(); H.press(STROKE[e.code]); }
});
addEventListener('keyup', e => { keys.delete(e.code); if (STROKE[e.code]) H.release(null); });
addEventListener('blur', () => { keys.clear(); padState.clear(); np = null; });

// ---- gamepad: a = {lx,ly,rx,ry,lt,rt}, buttons by name
const FACE = { a: 'flat', x: 'top', b: 'slice', y: 'lob' }; const padState = new Map(); let np = null, held = null, rtT = 0, rtArm = false, dir = '';
export function padButton(n, down) {
  if (!!padState.get(n) === down) return; padState.set(n, down); inp.pad = true;
  if (down) {
    const u = { a: 'ok', b: 'back', start: 'pause', up: 'up', down: 'down', left: 'left', right: 'right', l3: 'replay', r3: 'slow', lb: 'lb', rb: 'rb' }[n];
    if (u && H.ui(u, true)) return;
    if (FACE[n]) { held = n; H.press(FACE[n]); }
    if (n === 'rb') { H.press('drop'); }
  } else if (n === 'rb') H.release(.5); else if (n === held) { held = null; H.release(null); }
}
export function padAxes(a) {
  const r = np || { rt: 0, lt: 0 }; np = a; const m = Math.hypot(a.lx, a.ly); if (m > .3) inp.pad = true;
  // The speed of the pull sets the power: a snap is hard, a squeeze is soft.
  const t = performance.now(); if (a.rt > .12 && r.rt <= .12) { rtT = t; rtArm = true; }
  if (rtArm && a.rt > .75) { rtArm = false; const dt = t - rtT; if (held) H.release(Math.max(.25, Math.min(1, 1.12 - dt / 260))); else H.press('smash?'); }
  if (a.rt < .1) rtArm = false;
  const d = m < .55 ? '' : Math.abs(a.lx) > Math.abs(a.ly) ? (a.lx > 0 ? 'right' : 'left') : a.ly > 0 ? 'down' : 'up'; if (d !== dir) { dir = d; if (d) H.ui(d, true, true); }
}
window.__nativePad = (lx, ly, rx, ry, lt, rt) => padAxes({ lx, ly, rx, ry, lt, rt }); window.__nativeKey = (n, d) => padButton(n, d);
const BM = ['a', 'b', 'x', 'y', 'lb', 'rb', null, null, 'select', 'start', 'l3', 'r3', 'up', 'down', 'left', 'right'];
export function poll() {
  if (!window.LigneNative) for (const g of navigator.getGamepads?.() || []) if (g && g.mapping === 'standard') { padAxes({ lx: g.axes[0], ly: g.axes[1], rx: g.axes[2], ry: g.axes[3], lt: g.buttons[6].value, rt: g.buttons[7].value }); BM.forEach((n, i) => n && padButton(n, g.buttons[i].pressed)); break; }
  const k = c => keys.has(c) ? 1 : 0; let x = Math.max(k('ArrowRight'), k('KeyD')) - Math.max(k('ArrowLeft'), k('KeyA'), k('KeyQ')), y = Math.max(k('ArrowUp'), k('KeyW'), k('KeyZ')) - Math.max(k('ArrowDown'), k('KeyS')); const n = Math.hypot(x, y); if (n > 1) { x /= n; y /= n; }
  inp.sprint = keys.has('ShiftLeft') || touch.run; if (touch.on) { x = touch.x; y = touch.y; }
  if (np) { const dz = v => Math.abs(v) < .16 ? 0 : v; if (np.lx || np.ly) if (Math.hypot(np.lx, np.ly) > .16) { x = np.lx; y = -np.ly; } inp.lt = np.lt; inp.rt = np.rt; inp.ax = dz(np.rx); inp.ay = -dz(np.ry); if (np.lt > .3) inp.sprint = true; }
  inp.x = x; inp.y = y;
}

// ---- touch
export function bindTouch(root) {
  const zone = root.querySelector('#stickzone'), base = root.querySelector('#stick'), knob = base.firstElementChild; let id = null, ox = 0, oy = 0;
  const RAD = () => Math.min(innerHeight * .15, 66);
  zone.addEventListener('pointerdown', e => { if (id !== null) return; id = e.pointerId; zone.setPointerCapture(id); ox = e.clientX; oy = e.clientY; base.style.cssText = `left:${ox}px;top:${oy}px;opacity:1`; touch.on = true; touch.x = touch.y = 0; e.preventDefault(); });
  zone.addEventListener('pointermove', e => {
    if (e.pointerId !== id) return; const R = RAD(); let dx = e.clientX - ox, dy = e.clientY - oy, d = Math.hypot(dx, dy);
    if (d > R * 1.7) { ox += dx * (1 - R * 1.7 / d); oy += dy * (1 - R * 1.7 / d); base.style.left = ox + 'px'; base.style.top = oy + 'px'; dx = e.clientX - ox; dy = e.clientY - oy; d = R * 1.7; }
    const k = Math.min(1, d / R) / (d || 1); touch.x = dx * k; touch.y = -dy * k; touch.run = d > R * 1.28; base.classList.toggle('run', touch.run); knob.style.transform = `translate(${dx * Math.min(1, R / (d || 1))}px,${dy * Math.min(1, R / (d || 1))}px)`;
  });
  const up = e => { if (e.pointerId !== id) return; id = null; touch.on = touch.run = false; touch.x = touch.y = 0; base.style.cssText = ''; base.classList.remove('run'); knob.style.transform = ''; };
  zone.addEventListener('pointerup', up); zone.addEventListener('pointercancel', up);
  let act = null; root.querySelectorAll('[data-shot]').forEach(b => {
    b.addEventListener('pointerdown', e => { e.preventDefault(); b.setPointerCapture(e.pointerId); act = b; b.classList.add('on'); H.press(b.dataset.shot); });
    const u = () => { b.classList.remove('on'); if (act === b) { act = null; H.release(null); } }; b.addEventListener('pointerup', u); b.addEventListener('pointercancel', u);
  });
}
