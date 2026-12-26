// The match itself: no rendering here, so it also runs headless in Node (tools/sim.mjs).
import { COURT, DT, R, SURFACES, newBall, stepBall, predict, solveShot } from './physics.js';
import { Score } from './rules.js';

const LEAD = 0.2;          // the forward swing starts this long before contact
const OFFX = 0.78, OFFZ = 0.38; // where the ball should be met, relative to the player
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const rpm = n => n * 2 * Math.PI / 60;

export class Match {
  /** o: { players:[data,data], human:[bool,bool], level, court, format, practice, assist, timing, rnd, on } */
  constructor(o) {
    this.o = { assist: true, timing: false, ...o };
    this.rnd = o.rnd || Math.random;
    this.surf = SURFACES[o.court.surf];
    this.level = o.level;
    this.on = o.on || (() => {});
    this.score = new Score(o.format, o.practice ? 1 : this.rnd() < .5 ? 0 : 1);
    this.ball = newBall(); this.t = 0; this.path = []; this.pathT = 0;
    this.p = [0, 1].map(i => this.#newPlayer(i));
    this.stats = [0, 1].map(() => ({ aces: 0, df: 0, winners: 0, errors: 0, points: 0, top: 0, first: 0, serves: 0 }));
    this.longest = 0; this.count = 0;
    this.#setupPoint();
  }
  #newPlayer(i) {
    const d = this.o.players[i], side = i ? -1 : 1, ai = !this.o.human[i], L = this.level;
    return { i, side, d, ai, x: 0, z: side * 12.4, vx: 0, vz: 0, ph: 0, prep: 0, arm: null, swing: null, plan: null, planT: 0,
      stick: { x: 0, y: 0 }, sprint: false, max: (3.45 + d.spd * 1.3) * (ai ? L.spd : .97), home: { x: 0, z: side * 12.4 }, split: 0 };
  }
  gauss() { return (this.rnd() + this.rnd() + this.rnd() + this.rnd() - 2) * 1.0; }

  // ---------------------------------------------------------------- point set-up
  #setupPoint(second = false) {
    const s = this.score; this.second = second; this.rally = 0; this.last = -1; this.bounces = 0; this.mark = null; this.cord = false;
    this.path = []; this.wait = 0;
    for (const p of this.p) { p.arm = p.swing = p.plan = null; p.prep = 0; p.net = p.leave = false; }
    if (this.o.practice) return this.#setupFeed();
    const sv = this.p[s.server], rc = this.p[1 - s.server];
    this.boxSide = -sv.side * (s.even ? 1 : -1);             // sign of x in the target box
    this.serveX = -this.boxSide;
    if (!second) { sv.x = this.serveX * 1.1; sv.z = sv.side * 12.15; rc.x = this.boxSide * 3.3; rc.z = rc.side * (12.7 + (rc.ai ? 0 : 0)); }
    sv.vx = sv.vz = rc.vx = rc.vz = 0;
    rc.home = { x: this.boxSide * 3.3, z: rc.side * 12.7 }; sv.home = { x: 0, z: sv.side * 12.4 };
    this.phase = 'serve'; this.phaseT = 0; this.toss = null;
    this.#holdBall(sv); this.on('ready', { server: s.server, second });
  }
  #holdBall(sv) { Object.assign(this.ball, newBall(), { x: sv.x - .25 * sv.side, y: 1.0, z: sv.z - .45 * sv.side }); }
  #setupFeed() {
    this.phase = 'feed'; this.phaseT = 0; const m = this.p[1];
    m.x = 0; m.z = -11.5; m.vx = m.vz = 0; Object.assign(this.ball, newBall(), { x: 0, y: 1, z: -11.2 });
  }

  // ---------------------------------------------------------------- human commands
  press(i, type) {
    const p = this.p[i];
    if (this.phase === 'serve' && this.score.server === i && !this.toss && this.phaseT > .25) return this.#startToss(p, type);
    if (this.phase === 'rally' || this.phase === 'feed' || this.phase === 'serve') {
      if (p.swing && !p.swing.done) return;
      p.arm = { type, t: this.t, power: null, released: false };
    }
  }
  release(i, power = null) {
    const p = this.p[i];
    if (this.toss && this.score.server === i && this.toss.hit === undefined) { this.toss.rel = this.phaseT; if (power != null) this.toss.pow = power; return; }
    if (p.arm && !p.arm.released) { p.arm.released = true; p.arm.rel = this.t; p.arm.power = power ?? clamp((this.t - p.arm.t) / .75, .12, 1); }
  }
  cancel(i) { this.p[i].arm = null; }
  gauge(i) {
    if (this.toss && this.score.server === i) return { v: clamp(this.phaseT / 1.0, 0, 1), sweet: .78, serve: true };
    const a = this.p[i].arm; return a ? { v: a.power ?? clamp((this.t - a.t) / .75, .12, 1) } : null;
  }

  // ---------------------------------------------------------------- serve
  #startToss(p, type) {
    this.toss = { type: ['lob', 'drop'].includes(type) ? 'slice' : type, x: p.x + .22 * p.side, z: p.z - .4 * p.side };
    this.phaseT = 0; p.vx = p.vz = 0; this.on('toss');
  }
  #tickServe() {
    const sv = this.p[this.score.server], T = this.toss;
    if (!T) {
      if (sv.ai) { if (this.phaseT > 1.1 + this.rnd() * .01) { const r = this.rnd(); this.#startToss(sv, this.second ? (r < .7 ? 'top' : 'slice') : r < .55 ? 'flat' : r < .8 ? 'slice' : 'top'); this.toss.ai = true; } }
      else {
        const lim = this.serveX > 0 ? [.15, 3.6] : [-3.6, -.15];
        sv.vx = sv.stick.x * 2.2 * sv.side; sv.x = clamp(sv.x + sv.vx * DT, ...lim); sv.vz = 0; sv.ph += Math.abs(sv.vx) * DT * 2;
      }
      return this.#holdBall(sv);
    }
    const t = this.phaseT, HIT = .98;                         // seconds from toss to racquet
    const u = t / HIT;                                        // the ball rises, then drops a little onto the strings
    this.ball.x = T.x; this.ball.z = T.z; this.ball.y = 1.2 + 1.98 * Math.sin(Math.min(u, 1) * 2.27) * 1.0;
    sv.prep = clamp(t / .55, 0, 1);
    const cy = 1.2 + 1.98 * Math.sin(2.27);
    if (!sv.swing && t >= HIT - LEAD) sv.swing = this.#swing('serve', this.t + HIT - t, .22, cy, -.4);
    if (t >= HIT) {
      this.ball.y = cy;
      let err, pow;
      if (T.ai) { err = Math.abs(this.gauss()) * .35 * this.level.err; pow = (this.second ? .55 : .9) * this.level.pow; }
      else {
        const rel = T.rel ?? 1.05; err = clamp(Math.abs(rel - .78) - (this.o.timing ? .03 : .07), 0, .4) * 2.2;
        pow = T.pow ?? clamp(1 - Math.abs(rel - .78) * 1.7, .35, 1); if (this.second) pow *= .82;
      }
      this.#serveHit(sv, T, err, pow);
    }
  }
  #serveHit(sv, T, err, pow) {
    const s = sv.d.srv, type = T.type;
    let ax, az;
    if (T.ai) { ax = [-.85, .0, .85][Math.floor(this.rnd() * 3)] * this.level.aim; az = this.second ? .3 : .6; }
    else { ax = sv.stick.x * sv.side * this.boxSide; az = .5 + sv.stick.y * .35; } // +1 = away from the centre line
    const e = 2.1 * (.22 + err * 1.3 + pow * .28) * (1.35 - sv.d.prec * .6) * (this.second ? .6 : 1) * (sv.ai ? this.level.err ** .5 : 1);
    const tx = this.boxSide * clamp(2.05 + ax * 1.72 + this.gauss() * e * .8, -.6, 5);
    const tz = -sv.side * (4.6 + az * 1.35 + this.gauss() * e * 1.15);
    const V = { flat: 41 + s * 19, slice: 35 + s * 14, top: 31 + s * 13 }[type] * (.55 + pow * .45);
    const b = solveShot(this.ball, tx, tz, { mode: 'drive', speed: V, clear: type === 'flat' ? .06 : .14,
      top: rpm({ flat: 900, slice: 700, top: 3000 }[type]), side: rpm({ flat: 0, slice: 2100, top: 900 }[type]) * sv.side });
    const st = this.stats[sv.i]; st.serves += this.second ? 0 : 1; st.top = Math.max(st.top, b.speed * 3.6);
    this.toss = null; this.isServe = true; this.phase = 'rally';
    this.#fire(sv, b, type, 'serve');
  }

  // ---------------------------------------------------------------- strokes
  #swing(kind, tc, bx, by, bz) { return { kind, tc, bx, by, bz, done: false }; }
  #fire(p, b, type, kind) {
    const keep = this.ball; for (const k of ['vx', 'vy', 'vz', 'wx', 'wy', 'wz']) keep[k] = b[k];
    this.last = p.i; this.bounces = 0; this.rally++; this.cord = false; this.lastKind = kind;
    this.path = predict(keep, this.surf); this.pathT = this.t;
    if (kind !== 'serve') this.isServe = false;
    p.arm = null; p.plan = null; if (p.swing) p.swing.done = true;
    const o = this.p[1 - p.i]; o.plan = null; o.leave = p.leave = false; o.planT = this.t + (o.ai ? (.1 + this.level.react) * (.8 + this.rnd() * .5) : .2); o.split = this.t;
    if (o.ai) o.arm = null;
    this.on('hit', { who: p.i, type, kind, speed: b.speed * 3.6, power: b.speed / 45 });
  }
  // Index of the first future sample where the ball gets to the player's hitting plane.
  #contact(p) {
    const now = this.t - this.pathT, pz = p.z * p.side - OFFZ;
    for (const s of this.path) {
      if (s.t < now) continue;
      if (s.z * p.side < .15) continue;
      if (s.b >= 2) return null;
      if (this.isServe && s.b < 1) continue;
      if (s.z * p.side >= pz) return { ...s, at: this.pathT + s.t };
    }
    return null;
  }
  // Best place to meet the incoming ball.
  #plan(p) {
    const now = this.t - this.pathT; let best = null, bc = 1e9;
    const vmax = p.max * .92, pzNow = p.z * p.side;
    for (const s of this.path) {
      const av = s.t - now; if (av < .05 || s.z * p.side < .5 || s.b >= 2) continue;
      if (this.isServe && s.b < 1) continue;
      if (s.y > 2.65 || s.y < .18) continue;
      const over = s.y > 1.75;
      if (over && (s.vy > 0 && s.b === 0)) continue;
      for (const h of [1, -1]) {                              // forehand, backhand
        if (over && h < 0) continue;
        const X = s.x - p.side * h * (over ? .22 : OFFX), Z = s.z + p.side * OFFZ;
        const dist = Math.hypot(X - p.x, Z - p.z), need = dist / vmax + .16;
        let c = dist * .2 + (h < 0 ? .25 : 0) + (over ? .9 : Math.abs(s.y - 1.0) * 1.3);
        if (s.b === 0) c += pzNow < 7 ? -.2 : 2.2;
        if (s.b === 0 && s.z * p.side > 9.5) c += 2;
        if (need > av) c += 5 + (need - av) * 12;
        if (Z * p.side < .6) c += 3;
        if (c < bc) { bc = c; best = { x: X, z: Z, at: this.pathT + s.t, h, over, late: need - av }; }
      }
    }
    return best;
  }
  #incoming(p) { return this.phase === 'rally' && this.last === 1 - p.i && this.path.length > 0; }

  #tickPlayer(p) {
    const inc = this.#incoming(p), feeder = this.o.practice && p.i === 1;
    if (feeder) { p.vx = p.vz = 0; return; }
    if (inc && !p.plan && this.t >= p.planT) p.plan = this.#plan(p);
    if (inc && p.ai && !p.arm && !p.swing && p.plan && !p.leave) this.#aiArm(p);
    // --- where to go
    let tx = null, tz = null, sp = p.max;
    const stick = Math.hypot(p.stick.x, p.stick.y);
    if (p.ai) {
      const g = inc ? p.plan : p.home; if (g) { tx = g.x; tz = g.z; if (!inc) sp *= .62; }
    } else if (p.arm && inc && p.plan) { tx = p.plan.x; tz = p.plan.z; if (!this.o.assist && Math.hypot(tx - p.x, tz - p.z) > 2.6) tx = null; }
    else if (stick > .15 && !(p.arm && inc)) {
      const v = Math.min(1, stick) * (p.sprint ? p.max * 1.08 : p.max * .84), k = v / stick;
      this.#accel(p, p.stick.x * k * p.side, -p.stick.y * k * p.side); p.moved = this.t; p.plan = null; p.planT = this.t;
      tx = undefined;
    } else if (this.o.assist && this.phase === 'rally') {
      const g = inc ? p.plan : p.home; if (g) { tx = g.x; tz = g.z; sp *= inc ? .92 : .6; }
    }
    if (tx === null) this.#accel(p, 0, 0);
    else if (tx !== undefined) {
      const dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz), v = d < .04 ? 0 : Math.min(sp, d * 7);
      this.#accel(p, d ? dx / d * v : 0, d ? dz / d * v : 0);
    }
    p.x = clamp(p.x + p.vx * DT, -8.6, 8.6); p.z = p.side * clamp((p.z + p.vz * DT) * p.side, .9, 17.2);
    p.ph += Math.hypot(p.vx, p.vz) * DT;
    // --- striking
    const a = p.arm; p.prep = clamp(p.prep + (a || p.ai && inc && p.plan ? DT / .28 : -DT / .3), 0, 1);
    if (p.swing) {
      if (!p.swing.done && this.t >= p.swing.tc) this.#strike(p);
      if (p.swing && this.t > p.swing.tc + .6) p.swing = null;
      return;
    }
    if (!a || !inc) { if (a && !p.ai && a.released && this.t - a.rel > .8) p.arm = null; return; }
    const c = this.#contact(p); if (!c) return;
    const auto = p.ai || !this.o.timing || a.pad === undefined && !this.o.timing;
    const due = c.at - LEAD, trig = auto ? this.t >= due : (a.released && this.t >= due - .28) || this.t >= c.at - .03;
    if (!trig) return;
    const h = (c.x - p.x) * p.side, reach = c.y > 1.85 ? 'smash' : h >= 0 ? 'fh' : 'bh';
    p.swing = this.#swing(reach, Math.max(c.at, this.t + .03), h, c.y, (c.z - p.z) * p.side);
    p.swing.arm = a; p.swing.b0 = c.b === 0;
    a.timing = p.ai ? 0 : auto ? clamp((a.t - due) / LEAD, 0, 1) * .7 : clamp((Math.abs((a.released ? a.rel : c.at) - due) - .06) / .28, 0, 1);
    if (!a.released) a.power = p.ai ? a.power : clamp((this.t + .1 - a.t) / .75, .12, 1);
  }
  #accel(p, vx, vz) {
    const dx = vx - p.vx, dz = vz - p.vz, d = Math.hypot(dx, dz), m = (this.o.court.surf === 'clay' ? 8 : 9.5) * DT;
    const k = d > m ? m / d : 1; p.vx += dx * k; p.vz += dz * k;
  }

  #strike(p) {
    const b = this.ball, s = p.swing, a = s.arm; s.done = true;
    const lat = Math.abs(b.x - p.x), dz = Math.abs(b.z - p.z), dist = Math.hypot(lat, Math.max(0, dz - .45));
    if (!this.#incoming(p) || this.bounces >= 2 || dist > 1.6 || b.y > 2.95) { p.arm = null; this.on('whiff', { who: p.i }); return; }
    s.bx = (b.x - p.x) * p.side; s.by = b.y; s.bz = (b.z - p.z) * p.side;
    const d = p.d, L = p.ai ? this.level : { err: 1, pow: 1, aim: 1 };
    const inV = Math.hypot(b.vx, b.vz), run = Math.hypot(p.vx, p.vz) / p.max;
    const over = s.kind === 'smash', stretch = clamp((dist - 1.0) / .75, 0, 1), low = clamp((.55 - b.y) / .4, 0, 1);
    const depth = p.z * p.side, near = depth < 6.5;
    let type = a.type; if (over && type !== 'drop' && type !== 'lob') type = 'smash';
    let pow = clamp(a.power ?? .5, 0, 1) * (1 - stretch * .5) * (1 - low * .3);
    const aim = p.ai ? a.aim : { x: p.stick.x * p.side, y: p.stick.y };
    // Everything that makes a stroke harder makes it scatter.
    const e = (this.rnd() < .10 ? 5.4 : 2.9) * (.30 + stretch * 1.2 + run * .6 + pow * pow * .5 + low * .45 + inV / 45 * .6 + a.timing * 1.2 + (this.isServe ? .15 : 0))
      * (1.7 - d.prec * 1.05) * L.err * (type === 'slice' || type === 'top' ? .85 : 1) * (p.ai ? 1 : 1.5);
    let tx = aim.x * 3.75, D, o;
    const side = -p.side;
    if (type === 'smash') { D = 8.2 + aim.y * 1.8; o = { mode: 'drive', speed: (27 + d.pow * 14) * (.7 + pow * .35) * L.pow, clear: .12, top: rpm(700) }; }
    else if (type === 'lob') { D = 9.4 + aim.y * .8; o = { mode: 'arc', el: near ? 1.0 : .86, top: rpm(1100) }; }
    else if (type === 'drop') { D = near ? 2.0 : 2.7; tx = aim.x * 3.1; o = { mode: 'arc', el: near ? .5 : .56, top: -rpm(1900) }; }
    else if (near && s.b0) { D = 7.9 + aim.y * 2.1; o = { mode: 'drive', speed: (15 + d.tch * 6 + pow * 8) * L.pow, clear: .16, top: type === 'slice' ? -rpm(900) : rpm(300) }; }
    else {
      D = 9.3 + aim.y * 1.5 + pow * .3;
      o = type === 'flat' ? { mode: 'drive', speed: (22 + d.pow * 9 + pow * 13) * L.pow, clear: .22, top: rpm(800) }
        : type === 'top' ? { mode: 'drive', speed: (20.5 + d.pow * 7 + pow * 10) * L.pow, clear: .62, top: rpm(2300 + pow * 700) }
        : { mode: 'drive', speed: (16.5 + d.tch * 4 + pow * 6) * L.pow, clear: .24, top: -rpm(1700) };
    }
    const wide = e * (type === 'drop' || type === 'lob' ? .6 : .72);
    tx = clamp(tx + this.gauss() * wide, -9, 9); D = clamp(D + this.gauss() * e * (type === 'drop' ? .55 : .95), .8, 17);
    if (o.clear) o.clear = Math.max(-.25, o.clear - Math.max(0, this.gauss()) * e * .8);
    if (type === 'drop') o.el -= Math.max(0, this.gauss()) * e * .16;
    const shot = solveShot(b, tx, side * D, o);
    // Recover: cover the middle of the opponent's angles, or follow the ball in.
    const goNet = p.ai ? (a.net || near && depth < 5.5) : near && depth < 5.5;
    p.net = goNet; p.home = goNet ? { x: tx * .35, z: p.side * 3.1 } : { x: -tx * .12, z: p.side * (12.3 + (d.style === 'contreur' ? .7 : 0)) };
    this.#fire(p, shot, type, s.b0 && !over ? 'volley' : s.kind);
  }

  // ---------------------------------------------------------------- AI
  #aiArm(p) {
    const L = this.level, o = this.p[1 - p.i], pl = p.plan, d = p.d, r = this.rnd, st = d.style;
    // Leave balls that are flying out.
    const land = this.path.find(s => s.b === 1);
    if (!this.isServe && land && !this.isIn(land.x, land.z, p.side) && r() < .55 + L.aim * .45) {
      const m = this.margin(land.x, land.z); if (m < -.25 || r() < L.aim * .5) { p.leave = true; p.plan = { ...pl, x: p.x, z: p.z }; p.arm = null; p.swing = null; return; }
    }
    const oppNet = o.z * o.side < 6, oppDeep = o.z * o.side > 10.5, short = pl.z * p.side < 9, tight = pl.late > -.12;
    const open = o.x > .2 ? -1 : o.x < -.2 ? 1 : r() < .5 ? -1 : 1, dirn = r() < .78 ? open : -open;
    const amb = L.aim * (tight ? .5 : 1);
    let aim = { x: dirn * (.3 + r() * .75) * amb, y: (r() * .9 - .15) * amb }, type, power = .35 + r() * .5, net = false;
    const w = { complet: [.4, .4, .2], serveur: [.65, .2, .15], lifteur: [.12, .78, .1], attaquant: [.62, .33, .05], contreur: [.25, .5, .25], volleyeur: [.35, .25, .4] }[st];
    let q = r(); type = q < w[0] ? 'flat' : q < w[0] + w[1] ? 'top' : 'slice';
    if (oppNet && r() < .3) { type = 'lob'; aim.y = .3; }
    else if (oppNet) { power = .8; aim.x = dirn * .95 * amb; }
    else if (short && oppDeep && !tight && r() < .07 + d.tch * .13) type = 'drop';
    else if (short && !tight) { power = .75 + r() * .25; net = r() < (st === 'volleyeur' ? .9 : st === 'contreur' ? .15 : .45); }
    else if (tight && r() < .5) { type = r() < .7 ? 'slice' : 'lob'; power = .3; }
    if (this.isServe) { power *= .7; aim.y = Math.max(aim.y, .1); }
    p.arm = { type, t: this.t, power, aim, net, released: true, rel: this.t };
  }

  // ---------------------------------------------------------------- lines
  // Signed distance to the nearest line that matters, positive = in.
  margin(x, z) {
    const a = Math.abs(z);
    if (this.isServe) return Math.min(COURT.W - Math.abs(x), COURT.S - a, x * this.boxSide) + .03;
    return Math.min(COURT.W - Math.abs(x), COURT.L - a) + .03;
  }
  isIn(x, z, side) { return z * side > 0 && this.margin(x, z) >= 0; }

  #onBounce() {
    const b = this.ball; this.bounces++;
    const speed = Math.hypot(b.vx, b.vz);
    this.on('bounce', { x: b.x, z: b.z, speed });
    if (this.phase !== 'rally') return;
    const h = this.last, o = 1 - h, oside = this.p[o].side;
    if (this.bounces === 1) {
      const ok = this.isIn(b.x, b.z, oside), m = b.z * oside > 0 ? this.margin(b.x, b.z) : -9;
      this.mark = { x: b.x, z: b.z, ok, m, frame: this.t };
      if (ok) { if (this.isServe && this.cord) { this.#end('let'); } else if (this.isServe && !this.second) this.stats[h].first++; return; }
      if (this.isServe) {
        if (!this.second) return this.#end('fault');
        this.stats[h].df++; return this.#end('point', o, 'Double faute');
      }
      this.stats[h].errors++;
      return this.#end('point', o, b.z * oside > 0 ? 'Faute' : 'Filet');
    }
    const ace = this.isServe && this.rally === 1;
    ace ? this.stats[h].aces++ : this.stats[h].winners++;
    this.#end('point', h, ace ? 'Ace !' : 'Point gagnant');
  }
  #end(kind, w, why) {
    if (this.phase === 'over') return;
    this.phase = 'over'; this.phaseT = 0; this.end = { kind, w, why };
    for (const p of this.p) if (!p.swing) p.arm = null;
    if (kind === 'point') {
      this.longest = Math.max(this.longest, this.rally); this.count++;
      this.end.close = this.mark && Math.abs(this.mark.m) < .16;
      if (!this.o.practice) { this.stats[w].points++; this.end.res = this.score.point(w); }
    } else if (kind === 'fault') this.end.close = this.mark && Math.abs(this.mark.m) < .16;
    this.on('end', { ...this.end, rally: this.rally });
  }
  // Called by the shell when the pause after a point is finished.
  next() {
    if (this.phase !== 'over' || this.score.winner >= 0) return;
    const k = this.end.kind; this.#setupPoint(k === 'fault' ? true : k === 'let' ? this.second : false);
  }

  // Ball machine
  feed() {
    if (this.phase !== 'feed') { if (this.phase !== 'over') return; this.#setupFeed(); }
    const r = this.rnd, b = this.ball; Object.assign(b, newBall(), { x: 0, y: 1, z: -11.2 });
    this.isServe = false; this.phase = 'rally';
    const s = solveShot(b, (r() * 2 - 1) * 2.9, 7.2 + r() * 2.8, r() < .12 ? { mode: 'arc', el: .95, top: rpm(600) } : { mode: 'drive', speed: 18 + this.level.pow * 7 + r() * 3, clear: .5, top: rpm(1400) });
    this.#fire(this.p[1], s, 'top', 'machine');
  }

  step() {
    this.t += DT; this.phaseT += DT;
    if (this.phase === 'serve') {
      this.#tickServe();
      if (this.phase === 'serve') { const rc = this.p[1 - this.score.server]; this.#tickPlayer(rc); const sv = this.p[this.score.server]; if (!this.toss) sv.prep = 0; return; }
    }
    if (this.phase === 'feed') { this.#tickPlayer(this.p[0]); if (this.phaseT > 1.0) this.feed(); return; }
    this.#tickPlayer(this.p[0]); this.#tickPlayer(this.p[1]);
    const b = this.ball, ev = stepBall(b, this.surf);
    if (Math.abs(b.z) > 17.8) { b.z = Math.sign(b.z) * 17.8; b.vz *= -.25; b.vx *= .5; }
    if (Math.abs(b.x) > 9.4) { b.x = Math.sign(b.x) * 9.4; b.vx *= -.25; b.vz *= .5; }
    if (ev === 'bounce') this.#onBounce(); else if (ev) { if (ev === 'cord') this.cord = true; this.on(ev); }
    if (this.phase === 'rally' && this.t - this.pathT > 8) this.#end('let');
    if (this.phase === 'over' && b.y <= R + .001) { b.vx *= .985; b.vz *= .985; }
  }

  snap() {
    const b = this.ball;
    return { t: this.t, b: [b.x, b.y, b.z], p: this.p.map(p => ({ x: p.x, z: p.z, vx: p.vx, vz: p.vz, ph: p.ph, prep: p.prep,
      h: p.plan ? p.plan.over ? 2 : p.plan.h : 1, split: this.t - p.split, toss: this.phase === 'serve' && this.score.server === p.i ? (this.toss ? this.phaseT : -1) : -2,
      s: p.swing ? { k: p.swing.kind, u: this.t - p.swing.tc, x: p.swing.bx, y: p.swing.by, z: p.swing.bz, ty: p.swing.arm?.type } : null })) };
  }
}
