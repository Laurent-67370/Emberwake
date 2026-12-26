// A procedural tennis player: bones are solved every frame from a few targets
// (feet, hands, racquet, torso twist), so any stroke can meet the ball exactly.
import * as T from '../vendor/three.module.min.js';

const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
const UP = V(0, 1, 0), clamp = (v, a, b) => v < a ? a : v > b ? b : v, mix = (a, b, k) => a + (b - a) * k;
const ease = k => k * k * (3 - 2 * k);

// Tapered limb along +Y, from [height 0..1, radius] pairs.
function limb(len, prof, sx = 1, sz = 1) {
  const pts = [new T.Vector2(0.0001, -prof[0][1] * .6)];
  const c = new T.SplineCurve(prof.map(p => new T.Vector2(p[1], p[0] * len)));
  pts.push(...c.getPoints(12)); pts.push(new T.Vector2(0.0001, len + prof.at(-1)[1] * .6));
  const g = new T.LatheGeometry(pts, 14); g.scale(sx, 1, sz); return g;
}

// Stroke key poses, body space: +x right, -z towards the net. t = seconds from contact.
// R hand, D racquet direction, L other hand, w torso twist (+ = turned right), c crouch, l forward lean
const READY = { R: [.14, 1.0, -.40], D: [-.45, .72, -.45], L: [-.14, 1.04, -.46], w: 0, c: .13, l: .24 };
const K = {
  fh: [
    [-.30, { R: [.62, 1.22, .22], D: [.25, .88, .35], L: [.12, 1.2, -.48], w: .95, c: .16, l: .12 }],
    [-.11, { R: [.60, .80, .30], D: [.55, -.35, .65], L: [-.2, 1.2, -.45], w: .8, c: .19, l: .14 }],
    [0, { ball: 1, D: [.9, .02, -.28], L: [-.38, 1.2, -.12], w: .08, c: .12, l: .16 }],
    [.13, { R: [.10, 1.42, -.58], D: [-.25, .55, -.8], L: [-.4, 1.2, 0], w: -.45, c: .08, l: .14 }],
    [.32, { R: [-.24, 1.5, -.22], D: [-.55, .05, .8], L: [-.34, 1.25, -.18], w: -.75, c: .08, l: .1 }]],
  bh: [
    [-.30, { R: [-.52, 1.08, .16], D: [-.25, .85, .42], two: 1, w: -1.05, c: .16, l: .14 }],
    [-.11, { R: [-.50, .76, .22], D: [-.55, -.35, .68], two: 1, w: -.95, c: .2, l: .16 }],
    [0, { ball: 1, D: [-.88, .0, -.35], two: 1, w: -.25, c: .13, l: .16 }],
    [.13, { R: [-.02, 1.38, -.55], D: [.35, .5, -.78], two: 1, w: .35, c: .08, l: .12 }],
    [.32, { R: [.26, 1.46, -.22], D: [.6, .1, .75], two: 1, w: .7, c: .08, l: .1 }]],
  slice: [
    [-.30, { R: [-.34, 1.42, .1], D: [-.2, .8, .5], L: [-.42, 1.38, .3], w: -1.05, c: .14, l: .12 }],
    [-.11, { R: [-.34, 1.32, .06], D: [-.4, .7, .4], L: [-.48, 1.2, .3], w: -.95, c: .17, l: .18 }],
    [0, { ball: 1, D: [-.9, .25, -.2], L: [-.5, 1.0, .35], w: -.55, c: .15, l: .2 }],
    [.14, { R: [.28, .92, -.6], D: [.25, .35, -.9], L: [-.55, 1.05, .4], w: -.1, c: .12, l: .16 }],
    [.34, { R: [.5, 1.15, -.4], D: [.6, .6, -.4], L: [-.5, 1.05, .3], w: .1, c: .1, l: .12 }]],
  smash: [
    [-.30, { R: [.36, 1.56, .2], D: [.1, .85, .45], L: [-.18, 1.98, -.28], w: .85, c: .15, l: -.1 }],
    [-.12, { R: [.34, 1.70, .16], D: [.05, -.85, .5], L: [-.28, 1.6, -.3], w: .6, c: .1, l: -.1 }],
    [0, { ball: 1, D: [.05, .97, -.18], L: [-.22, 1.15, -.2], w: -.05, c: -.02, l: .14, h: .16 }],
    [.13, { R: [.02, 1.25, -.68], D: [-.12, -.45, -.88], L: [-.2, 1.1, -.12], w: -.5, c: .08, l: .34, h: .06 }],
    [.32, { R: [-.32, .86, -.26], D: [-.45, -.65, .35], L: [-.12, 1.15, -.1], w: -.7, c: .14, l: .36 }]],
};
K.serve = K.smash;
const cat = (a, b, k) => a.map((v, i) => mix(v, b[i], k));

export class Athlete {
  constructor(d) {
    this.d = d; const g = this.root = new T.Group();
    const m = (c, r = .75) => new T.MeshStandardMaterial({ color: c, roughness: r });
    const skin = m(d.skin, .55), top = m(d.top, .85), bot = m(d.bot, .85), white = m('#f4f4f0', .7), hair = m(d.hair, .6);
    const shoe = m('#f7f7f5', .5), sole = m(d.top, .6), dark = m('#17181c', .4);
    this.mats = [skin, top, bot, white, hair, shoe, sole, dark];
    const f = d.f, add = (geo, mat, parent = g) => { const o = new T.Mesh(geo, mat); o.castShadow = true; parent.add(o); return o; };
    const k = f ? .9 : 1; this.k = k;
    const bone = (parts) => { const o = new T.Group(); g.add(o); for (const [geo, mat] of parts) add(geo, mat, o); return o; };
    this.thigh = [0, 1].map(() => bone([
      [limb(.45, [[0, .088 * k], [.3, .083 * k], [.7, .064 * k], [1, .053 * k]]), skin],
      [limb(f ? .2 : .34, [[0, .112 * k], [.5, .112 * k], [1, .108 * k]]), bot]]));
    this.shin = [0, 1].map(() => bone([
      [limb(.45, [[0, .052 * k], [.28, .062 * k], [.65, .044 * k], [1, .034 * k]]), skin],
      [limb(.17, [[0, .045], [1, .046]]).translate(0, .28, 0), white]]));
    this.foot = [0, 1].map(() => { const o = new T.Group(); g.add(o);
      const s = new T.SphereGeometry(1, 14, 10); add(s, shoe, o).scale.set(.052, .05, .135); o.children[0].position.set(0, .055, -.055);
      const h = add(new T.CylinderGeometry(.04, .046, .09, 12), shoe, o); h.position.set(0, .085, .025);
      const l = add(new T.CapsuleGeometry(.047, .17, 3, 10), sole, o); l.rotation.x = Math.PI / 2; l.scale.z = .3; l.position.set(0, .016, -.055); return o; });
    this.upper = [0, 1].map(() => bone([
      [limb(.29, [[0, .05 * k], [.35, .052 * k], [1, .037 * k]]), skin],
      [limb(f ? .09 : .16, [[0, .066 * k], [1, .066 * k]]), top]]));
    this.fore = [0, 1].map((_, i) => bone([
      [limb(.27, [[0, .038 * k], [.3, .042 * k], [1, .025 * k]]), skin],
      ...(i === 0 ? [[limb(.05, [[0, .033], [1, .033]]).translate(0, .2, 0), white]] : [])]));
    this.hand = [0, 1].map(() => { const o = add(new T.SphereGeometry(.042 * k, 10, 8), skin); o.scale.set(.85, 1.1, .85); return o; });
    // Torso: hips, shirt, shoulders
    this.pelvis = add(limb(.17, [[0, .125], [.5, .138], [1, .122]], 1.08, .78), bot);
    if (f) add(new T.CylinderGeometry(.135, .215, .23, 20, 1, true), bot, this.pelvis).position.y = -.02, bot.side = T.DoubleSide;
    this.torso = add(limb(.46, f ? [[0, .118], [.35, .116], [.72, .142], [.92, .125], [1, .07]] : [[0, .128], [.35, .138], [.75, .168], [.93, .148], [1, .075]], 1.12, .72), top);
    // Head
    const h = this.head = new T.Group(); g.add(h);
    const neck = add(new T.CylinderGeometry(.048 * k, .056 * k, .13, 12), skin, h); neck.position.y = -.12;
    const sk = add(new T.SphereGeometry(.1, 20, 16), skin, h); sk.scale.set(.86, 1.12, .98);
    const jaw = add(new T.SphereGeometry(.07, 14, 10), skin, h); jaw.position.set(0, -.062, -.026); jaw.scale.set(.88, .8, .95);
    const nose = add(new T.ConeGeometry(.013, .036, 8), skin, h); nose.position.set(0, -.012, -.1); nose.rotation.x = -.35;
    for (const s of [-1, 1]) {
      const e = add(new T.SphereGeometry(.0125, 8, 6), white, h); e.position.set(s * .034, .012, -.086); e.castShadow = false;
      const p = add(new T.SphereGeometry(.0075, 8, 6), dark, h); p.position.set(s * .034, .012, -.0965); p.castShadow = false;
      const b = add(new T.BoxGeometry(.03, .006, .01), hair, h); b.position.set(s * .034, .036, -.094); b.castShadow = false;
      const ear = add(new T.SphereGeometry(.018, 8, 6), skin, h); ear.position.set(s * .087, -.005, .005); ear.scale.x = .5;
    }
    const mouth = add(new T.BoxGeometry(.034, .005, .008), m('#8c4a42'), h); mouth.position.set(0, -.052, -.093); mouth.castShadow = false;
    const hr = add(new T.SphereGeometry(.108, 20, 12, 0, 6.3, 0, 1.75), hair, h); hr.scale.set(.9, 1.1, 1); hr.position.set(0, .012, .012); hr.rotation.x = .32;
    if (d.tail) { this.tail = add(limb(.26, [[0, .022], [.3, .038], [1, .008]]), hair, h); this.tail.position.set(0, .05, .105); }
    if (d.cap) { const cm = m(d.cap); const c = add(new T.SphereGeometry(.114, 20, 10, 0, 6.3, 0, 1.45), cm, h); c.scale.set(.92, 1.05, 1.02); c.position.y = .028; c.rotation.x = .08;
      const b = add(new T.CylinderGeometry(.085, .085, .008, 18, 1, false, Math.PI / 2, Math.PI), cm, h); b.position.set(0, .045, -.085); b.rotation.x = -.12; b.rotation.y = 0; }
    if (d.band) { const b = add(new T.TorusGeometry(.0985, .012, 8, 26), m(d.band), h); b.rotation.x = Math.PI / 2 + .1; b.scale.set(.9, 1.02, 1.6); b.position.y = .045; }
    // Racquet, handle at the origin, pointing +Y, face normal Z
    const r = this.racket = new T.Group(); g.add(r);
    const fr = m(d.top === '#ffffff' || d.top === '#f5f1e6' ? '#1c2c4c' : d.top, .3); fr.metalness = .3;
    add(new T.CylinderGeometry(.0155, .017, .2, 8), dark, r).position.y = .04;
    const hoop = add(new T.TorusGeometry(.128, .0105, 8, 30), fr, r); hoop.scale.set(.98, 1.27, 1); hoop.position.y = .485;
    for (const s of [-1, 1]) { const a = add(new T.CylinderGeometry(.008, .009, .235, 6), fr, r); a.position.set(s * .036, .24, 0); a.rotation.z = -s * .33; }
    const cv = document.createElement('canvas'); cv.width = cv.height = 128; const x = cv.getContext('2d'); x.strokeStyle = 'rgba(250,250,240,.95)'; x.lineWidth = 1.6;
    for (let i = 4; i < 128; i += 8) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, 128); x.moveTo(0, i); x.lineTo(128, i); x.stroke(); }
    const st = new T.Mesh(new T.CircleGeometry(.127, 24), new T.MeshBasicMaterial({ map: new T.CanvasTexture(cv), transparent: true, side: T.DoubleSide, opacity: .7, depthWrite: false }));
    st.scale.set(.98, 1.27, 1); st.position.y = .485; r.add(st);
    // Smoothed state
    this.s = { R: V(...READY.R), D: V(...READY.D), L: V(...READY.L), w: 0, c: .13, l: .2, h: 0, hip: 0, run: 0, two: 1, look: V(0, 1, -10) };
    this.a = V(); this.b = V(); this.m4 = new T.Matrix4(); this.q = new T.Quaternion();
    const hs = f ? .955 : 1.02; g.scale.setScalar(hs); this.hs = hs;
  }

  #pose(p) {
    const sw = p.s;
    if (sw && sw.u < .62) {
      let kind = sw.k; if (sw.ty === 'slice' || sw.ty === 'drop') kind = kind === 'bh' ? 'slice' : kind; if (kind === 'smash' && sw.ty === 'x') kind = 'fh';
      const ks = K[kind] || K.fh, u = sw.u, res = i => {
        const k = ks[i][1]; if (!k.ball) return k;
        const dl = Math.hypot(...k.D), D = k.D.map(v => v / dl), n = [sw.x, sw.y, sw.z].map(v => v / this.hs);
        return { ...k, R: n.map((v, j) => v - D[j] * .485) };
      };
      if (u >= .32) return this.#blend(res(4), READY, ease(clamp((u - .32) / .3, 0, 1)));
      let i = 0; while (i < 3 && u > ks[i + 1][0]) i++;
      return this.#blend(res(i), res(i + 1), clamp((u - ks[i][0]) / (ks[i + 1][0] - ks[i][0]), 0, 1));
    }
    if (p.toss > -2 && p.toss < 0) return { R: [.18, .98, -.38], D: [-.2, .3, -.9], L: [-.2, 1.0, -.45], w: .35, c: .04, l: .1, two: 0 };
    if (p.toss >= 0) {
      const k = clamp(p.toss / .55, 0, 1), up = ease(clamp(k * 1.5, 0, 1));
      return { R: cat([.3, .85, -.2], [.36, 1.52, .22], ease(k)), D: cat([.2, -.5, -.6], [.1, .85, .45], ease(k)), L: cat([-.2, .85, -.45], [-.22, 1.98, -.32], up), w: .9 * k, c: .05 + .17 * Math.sin(k * 2.2), l: -.08 * k };
    }
    const ks = p.h === 2 ? K.smash : p.h < 0 ? K.bh : K.fh;
    const r = this.#blend(READY, ks[0][1], ease(p.prep)); if (p.prep < .1) r.two = 1; return r;
  }
  #blend(a, b, k) {
    const o = { R: cat(a.R, b.R, k), D: cat(a.D, b.D, k), w: mix(a.w, b.w, k), c: mix(a.c, b.c, k), l: mix(a.l, b.l, k), h: mix(a.h || 0, b.h || 0, k), two: (a.two || 0) * (1 - k) + (b.two || 0) * k };
    const la = a.L || a.R, lb = b.L || b.R; o.L = cat(la, lb, k); return o;
  }

  update(p, side, ball, dt) {
    const S = this.s, g = this.root, t = this.#pose(p), snap = dt > .2;
    const kf = snap ? 1 : 1 - Math.exp(-dt * (p.s && p.s.u < .4 ? 48 : 13)), ks = snap ? 1 : 1 - Math.exp(-dt * 11);
    S.R.lerp(this.a.set(...t.R), kf); S.D.lerp(this.a.set(...t.D), kf); S.L.lerp(this.a.set(...t.L), kf);
    S.w += (t.w - S.w) * kf; S.c += (t.c - S.c) * ks; S.l += (t.l - S.l) * ks; S.h += ((t.h || 0) - S.h) * kf; S.two += ((t.two || 0) - S.two) * ks;
    g.position.set(p.x, 0, p.z); g.rotation.y = side > 0 ? 0 : Math.PI;
    // Local velocity, gait
    const vx = p.vx * side, vz = p.vz * side, v = Math.hypot(vx, vz), run = clamp(v / 4.5, 0, 1); S.run += (run - S.run) * ks;
    const dirx = v > .1 ? vx / v : 0, dirz = v > .1 ? vz / v : -1;
    const wantHip = v > 1.2 ? clamp(Math.atan2(dirx, -dirz), -1.35, 1.35) * clamp((v - 1) / 2.5, 0, 1) * (dirz > .5 ? .25 : 1) : S.w * .4; // turn the hips to run
    let dh = wantHip - S.hip; S.hip += dh * ks;
    const cyc = p.ph * (2 * Math.PI) / mix(1.15, 2.3, S.run), hop = (p.split > 0 && p.split < .3 && v < 2 && !p.s) ? Math.sin(p.split / .3 * Math.PI) * .07 : 0;
    const breath = Math.sin(performance.now() / 420 + side) * .006;
    const crouch = Math.max(S.c - S.h * .6, -.02) + S.run * .03, P = V(0, .93 - crouch + S.h + hop + Math.abs(Math.sin(cyc)) * .045 * S.run + breath, 0);
    const swingW = Math.sin(cyc) * .16 * S.run, tw = S.w * .75 + swingW * .6 + (p.prep < .2 && !p.s ? S.hip * .55 : S.hip * .1);
    const lean = S.l + S.run * .1, spine = V(Math.sin(S.hip * .6) * S.run * .12 + dirx * S.run * .1, 1, -lean * .75 + dirz * S.run * .06).normalize();
    const C = P.clone().addScaledVector(spine, .47);
    const rt = (a, o = V()) => o.set(Math.cos(a), 0, Math.sin(a)); // the body's right once twisted by a
    const hr = rt(S.hip), sr = rt(tw);
    // Legs
    const stance = .19 + S.c * .75 + (1 - S.run) * .03;
    for (let i = 0; i < 2; i++) {
      const s = i ? -1 : 1, ph = cyc + (i ? Math.PI : 0), st = mix(.0, .5, S.run) * (v > .15 ? 1 : 0) + (v > .15 ? .1 : 0);
      const lift = Math.max(0, Math.sin(ph)) * (.05 + .22 * S.run) * (v > .15 ? 1 : 0), along = -Math.cos(ph) * st;
      const F = V(hr.x * s * stance * (1 - S.run * .55) + dirx * along, .0 + lift + (S.h > .02 ? S.h * .8 : 0) + hop, hr.z * s * stance * (1 - S.run * .55) + dirz * along + (i ? -.06 : .06) * (1 - S.run) * (1 + Math.abs(S.w) * 2.2));
      if (S.w > .4 && v < 1) F.z += i ? -.12 : .1; if (S.w < -.4 && v < 1) F.z += i ? .1 : -.14;
      const H = P.clone().addScaledVector(hr, s * .095 * this.k); H.y -= .02;
      const A = V(F.x, F.y + .085, F.z), pole = V(Math.sin(S.hip) * 1 + s * .18, 0, -Math.cos(S.hip));
      const kn = this.#ik(H, A, .45, .45, pole);
      this.#set(this.thigh[i], H, kn, pole); this.#set(this.shin[i], kn, A, pole);
      this.foot[i].position.copy(A).y -= .085; this.foot[i].rotation.set(lift > .02 ? -lift * 2.2 * (dirz < 0 ? 1 : .4) : 0, -S.hip * .85 - s * .22 * (1 - S.run), 0, 'YXZ');
    }
    this.#set(this.pelvis, P.clone().addScaledVector(spine, -.08), P.clone().addScaledVector(spine, .1), V(hr.z, 0, -hr.x));
    const midT = rt(mix(S.hip, tw, .75));
    this.#set(this.torso, P.clone().addScaledVector(spine, .05), C.clone().addScaledVector(spine, .06), V(midT.z, 0, -midT.x));
    // Arms
    const free = S.run * clamp(1 - p.prep * 2, 0, 1) * (p.s ? 0 : 1);
    for (let i = 0; i < 2; i++) {
      const s = i ? -1 : 1, Sh = C.clone().addScaledVector(sr, s * .185 * this.k); Sh.y -= .02;
      const tgt = i === 0 ? S.R.clone() : S.L.clone();
      if (i === 0) { tgt.x += Math.sin(cyc) * dirx * .1 * free; tgt.z -= Math.sin(cyc) * .16 * free; tgt.x += .12 * free; }
      else { tgt.lerp(S.R.clone().addScaledVector(this.a.copy(S.D).normalize(), .1), clamp(S.two, 0, 1) * (1 - free)); tgt.z += Math.sin(cyc) * .24 * free; tgt.x -= .14 * free; tgt.y -= .05 * free; }
      const max = .545, d = tgt.clone().sub(Sh), L = d.length();
      if (L > max) { if (i === 0) this.slip = L - max; tgt.copy(Sh).addScaledVector(d, max / L); }
      const el = this.#ik(Sh, tgt, .29, .27, V(s * .55, -1, .35));
      this.#set(this.upper[i], Sh, el); this.#set(this.fore[i], el, tgt); this.hand[i].position.copy(tgt);
      if (i === 0) this.#racket(tgt, p);
    }
    // Head looks at the ball
    const hd = this.head; hd.position.copy(C).addScaledVector(spine, .235);
    if (ball) { const lx = (ball[0] - p.x) * side, lz = (ball[2] - p.z) * side, tg = this.a.set(lx, ball[1], lz); if (lz > -.3) tg.z = -.3 - Math.abs(lx) * .3; S.look.lerp(tg, snap ? 1 : 1 - Math.exp(-dt * 9)); }
    const lk = S.look.clone().sub(hd.position); const yaw = clamp(Math.atan2(-lk.x, -lk.z), -1.25, 1.25), pit = clamp(Math.atan2(lk.y, Math.hypot(lk.x, lk.z)), -.5, .75);
    hd.rotation.set(pit, yaw, 0, 'YXZ');
    if (this.tail) this.tail.rotation.set(Math.PI - .55 - S.run * .6 + Math.sin(cyc * 2) * .12 * S.run, 0, Math.sin(cyc) * .25 * S.run);
  }
  #racket(h, p) {
    const y = this.a.copy(this.s.D).normalize(), r = this.racket;
    // Face the net at contact; otherwise keep the face vertical-ish.
    const n = this.b.set(0, 0, -1); if (Math.abs(y.z) > .85) n.set(1, 0, 0);
    const x = V().crossVectors(y, n).normalize(), z = V().crossVectors(x, y);
    r.position.copy(h); r.quaternion.setFromRotationMatrix(this.m4.makeBasis(x, y, z));
  }
  #ik(a, b, l1, l2, pole) {
    const d = b.clone().sub(a); let L = d.length(); const max = (l1 + l2) * .998; if (L > max) { d.multiplyScalar(max / L); L = max; b.copy(a).add(d); }
    d.normalize(); const c = (l1 * l1 + L * L - l2 * l2) / (2 * L), h = Math.sqrt(Math.max(0, l1 * l1 - c * c));
    const o = pole.clone().addScaledVector(d, -pole.dot(d)); if (o.lengthSq() < 1e-6) o.set(0, 0, -1); o.normalize();
    return a.clone().addScaledVector(d, c).addScaledVector(o, h);
  }
  // Put a +Y mesh on the segment a→b, its -Z towards fwd.
  #set(o, a, b, fwd = V(0, 0, -1)) {
    const y = b.clone().sub(a).normalize(), z = fwd.clone().negate(); z.addScaledVector(y, -z.dot(y)); if (z.lengthSq() < 1e-6) z.set(1, 0, 0).addScaledVector(y, -y.x); z.normalize();
    const x = V().crossVectors(y, z); o.position.copy(a); o.quaternion.setFromRotationMatrix(this.m4.makeBasis(x, y, z));
  }
  dispose() { this.root.traverse(o => o.geometry?.dispose()); this.mats.forEach(m => m.dispose()); }
}
