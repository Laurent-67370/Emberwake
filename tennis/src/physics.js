// Ball flight, bounce, net, and the solver that turns "land there" into a launch.
// Axes: x across the court, y up, z along it. Units: metres, seconds, radians.
export const R = 0.0335;
export const COURT = { L: 11.885, W: 4.115, WD: 5.485, S: 6.40, NET: 0.914, POST: 1.07, POSTX: 5.03 };
export const DT = 1 / 120;
const G = 9.81, KD = 0.0202, KL = 0.0368, ALPHA = 0.55;

export const SURFACES = {
  hard:   { e: 0.76, mu: 0.62, name: 'Dur' },
  clay:   { e: 0.80, mu: 0.78, name: 'Terre battue' },
  grass:  { e: 0.69, mu: 0.42, name: 'Gazon' },
  indoor: { e: 0.73, mu: 0.52, name: 'Moquette rapide' },
};

export const netHeight = x => COURT.NET + (COURT.POST - COURT.NET) * Math.min(1, Math.abs(x) / COURT.POSTX);

export const newBall = () => ({ x: 0, y: 1, z: 0, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0 });

// Advance one step. Returns null, 'bounce', 'net' (stopped) or 'cord' (clipped the tape).
export function stepBall(b, surf, dt = DT) {
  const v = Math.hypot(b.vx, b.vy, b.vz) + 1e-9, w = Math.hypot(b.wx, b.wy, b.wz);
  let ax = -KD * v * b.vx, ay = -G - KD * v * b.vy, az = -KD * v * b.vz;
  if (w > 1) {
    const cl = 1 / (2 + v / (R * w)), k = KL * cl * v / w;
    ax += k * (b.wy * b.vz - b.wz * b.vy);
    ay += k * (b.wz * b.vx - b.wx * b.vz);
    az += k * (b.wx * b.vy - b.wy * b.vx);
  }
  b.vx += ax * dt; b.vy += ay * dt; b.vz += az * dt;
  const z0 = b.z;
  b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
  let ev = null;
  if (z0 * b.z <= 0 && z0 !== 0 && Math.abs(b.x) < COURT.POSTX) {
    const h = netHeight(b.x) + R;
    if (b.y < h - 0.07) {
      b.z = Math.sign(z0) * 0.06; b.vz *= -0.08; b.vx *= 0.25; b.vy *= 0.3; b.wx = b.wy = b.wz = 0; ev = 'net';
    } else if (b.y < h) {
      b.y = h; b.vy = Math.abs(b.vy) * 0.35 + 1.1; b.vz *= 0.55; b.vx *= 0.7; b.wx *= 0.4; b.wz *= 0.4; ev = 'cord';
    }
  }
  if (b.y < R && b.vy < 0) {
    b.y = R;
    const jn = (1 + surf.e) * -b.vy;
    b.vy = -b.vy * surf.e; if (b.vy < 0.35) b.vy = 0;
    const sx = b.vx + b.wz * R, sz = b.vz - b.wx * R, s = Math.hypot(sx, sz) + 1e-9; // slip at the contact point
    const d = Math.min(surf.mu * jn, s / (1 + 1 / ALPHA)), dx = -sx / s * d, dz = -sz / s * d;
    b.vx += dx; b.vz += dz;
    b.wx -= dz / (ALPHA * R); b.wz += dx / (ALPHA * R);
    b.wy *= 0.7;
    ev = 'bounce';
  }
  return ev;
}

// Sampled future of the ball up to its second bounce. s: {t,x,y,z,b,vy}
export function predict(ball, surf, max = 5) {
  const b = { ...ball }, out = [{ t: 0, x: b.x, y: b.y, z: b.z, b: 0, vy: b.vy }];
  let n = 0;
  for (let i = 1; i * DT < max; i++) {
    const ev = stepBall(b, surf);
    if (ev === 'bounce') n++;
    if (i % 2 === 0 || ev) out.push({ t: i * DT, x: b.x, y: b.y, z: b.z, b: n, vy: b.vy, ev });
    if (n >= 2) break;
  }
  return out;
}

function launch(p, dx, dz, speed, el, top, side) {
  const c = Math.cos(el);
  return { x: p.x, y: p.y, z: p.z, vx: dx * speed * c, vy: speed * Math.sin(el), vz: dz * speed * c,
    wx: dz * top, wy: side, wz: -dx * top };
}
const AIR = { e: 0, mu: 0 };
// Fly without a net: landing distance along the aim, sideways drift, height over the net.
function fly(b, dx, dz) {
  const p = { ...b }; let net = 99;
  for (let i = 0; i < 700; i++) {
    const z0 = p.z, y0 = p.y;
    // The net must not stop the search: step on one side of a shifted plane.
    stepFree(p);
    if (z0 * p.z <= 0 && z0 !== 0) net = (y0 + p.y) / 2 - netHeight(p.x);
    if (p.y <= R) break;
  }
  const rx = p.x - b.x, rz = p.z - b.z;
  return { d: rx * dx + rz * dz, off: -rx * dz + rz * dx, net };
}
function stepFree(b) { const z = b.z, off = z >= 0 ? 1000 : -1000; b.z = z + off; stepBall(b, AIR); b.z -= off; }

/**
 * Launch from p so the ball lands on (tx,tz).
 * mode 'drive': given speed, lowest arc that clears the net by `clear` (slows down if it must).
 * mode 'arc': given elevation, finds the speed.
 */
export function solveShot(p, tx, tz, o) {
  const ax = tx - p.x, az = tz - p.z; const D = Math.hypot(ax, az);
  const ux = ax / D, uz = az / D; let dx = ux, dz = uz, last = 0, speed = o.speed, el = o.el || 0, res, b;
  const top = o.top || 0, side = o.side || 0;
  for (let pass = 0; pass < 3; pass++) {
    if (o.mode === 'arc') {
      let lo = 3, hi = 45;
      for (let i = 0; i < 16; i++) { speed = (lo + hi) / 2; res = fly(launch(p, dx, dz, speed, el, top, side), dx, dz); res.d < D ? lo = speed : hi = speed; }
    } else {
      for (let k = 0; k < 24; k++) {
        let lo = -0.45, hi = 0.6;
        for (let i = 0; i < 13; i++) { el = (lo + hi) / 2; res = fly(launch(p, dx, dz, speed, el, top, side), dx, dz); res.d < D ? lo = el : hi = el; }
        if (el > 0.58) { speed *= 1.08; continue; }
        if (res.net < (o.clear || 0.2) && speed > 9) { speed *= 0.95; continue; }
        break;
      }
    }
    b = launch(p, dx, dz, speed, el, top, side);
    const a = Math.atan2(res.off, D); // turn the aim back against the drift
    if (Math.abs(a - last) < 0.002) break;
    last = a; dx = ux * Math.cos(a) + uz * Math.sin(a); dz = uz * Math.cos(a) - ux * Math.sin(a);
  }
  b.speed = speed; b.el = el; b.clear = res.net;
  return b;
}
