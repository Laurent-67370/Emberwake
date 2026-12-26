// Courts and their surroundings, all generated: no image or model files.
import * as T from '../vendor/three.module.min.js';
import { COURT, netHeight } from './physics.js';
import { COURTS } from './data.js';

let seed = 1; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), rr = (a, b) => a + rnd() * (b - a);
const mat = (c, r = .85, o = {}) => new T.MeshStandardMaterial({ color: c, roughness: r, ...o });
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };
const tex = (c, srgb = true) => { const t = new T.CanvasTexture(c); if (srgb) t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return t; };
const shade = (hex, k) => '#' + new T.Color(hex).multiplyScalar(k).getHexString();

const GW = 20, GL = 40; // painted area
function courtTexture(c, big) {
  const S = big ? 100 : 50, [cv, x] = canvas(GW * S, GL * S), P = v => v * S;
  x.fillStyle = c.out; x.fillRect(0, 0, cv.width, cv.height);
  const W = COURT.WD, L = COURT.L, cx = GW / 2, cz = GL / 2, rect = (x0, z0, w, h) => x.fillRect(P(cx + x0), P(cz + z0), P(w), P(h));
  if (c.surf === 'grass') {
    for (let i = 0; i < GL; i += 1.25) { x.fillStyle = (i / 1.25) % 2 ? 'rgba(255,255,210,.07)' : 'rgba(0,30,0,.09)'; x.fillRect(0, P(i), cv.width, P(1.25)); }
  } else { x.fillStyle = c.inn; rect(-W, -L, W * 2, L * 2); }
  // grain and wear
  const n = big ? 60000 : 20000;
  for (let i = 0; i < n; i++) { x.fillStyle = rnd() < .5 ? 'rgba(255,255,255,.045)' : 'rgba(0,0,0,.055)'; const s = rr(1, c.surf === 'clay' ? 5 : 3); x.fillRect(rnd() * cv.width, rnd() * cv.height, s, s); }
  for (let i = 0; i < 260; i++) {
    const wear = rnd() < .7, px = wear ? cx + rr(-3, 3) : rr(1, GW - 1), pz = wear ? cz + (rnd() < .5 ? -1 : 1) * rr(10.9, 13.6) : rr(2, GL - 2), r = rr(.3, 1.3);
    const g = x.createRadialGradient(P(px), P(pz), 0, P(px), P(pz), P(r)); const col = c.surf === 'grass' ? '180,150,90' : c.surf === 'clay' ? '235,150,105' : '255,255,255';
    g.addColorStop(0, `rgba(${col},${c.surf === 'grass' ? (wear ? .1 : .03) : c.surf === 'clay' ? .07 : .022})`); g.addColorStop(1, `rgba(${col},0)`); x.fillStyle = g; x.fillRect(P(px - r), P(pz - r), P(2 * r), P(2 * r));
  }
  if (c.surf === 'clay') { x.strokeStyle = 'rgba(90,35,15,.10)'; x.lineWidth = 2; for (let i = 0; i < 260; i++) { const px = rr(2, 18), pz = rr(4, 36); x.beginPath(); x.moveTo(P(px), P(pz)); x.lineTo(P(px + rr(-.7, .7)), P(pz + rr(-.25, .25))); x.stroke(); } }
  x.fillStyle = c.surf === 'clay' ? '#f3e9dd' : '#fbfbf7'; const w = .06;
  for (const s of [-1, 1]) {
    rect(s * COURT.WD - (s > 0 ? w : 0), -L, w, 2 * L); rect(s * COURT.W - (s > 0 ? w : 0), -L, w, 2 * L);
    rect(-W, s * L - (s > 0 ? .1 : 0), 2 * W, .1); rect(-COURT.W, s * COURT.S - (s > 0 ? w : 0), 2 * COURT.W, w); rect(-w / 2, s * L - (s > 0 ? .3 : 0), w, .3);
  }
  rect(-w / 2, -COURT.S, w, 2 * COURT.S);
  return tex(cv);
}

function net(g) {
  const [cv, x] = canvas(64, 64); x.strokeStyle = 'rgba(18,22,24,.95)'; x.lineWidth = 7; x.strokeRect(0, 0, 64, 64);
  const t = tex(cv); t.wrapS = t.wrapT = T.RepeatWrapping; const X = COURT.POSTX, N = 40, pos = [], uv = [], ix = [], tp = [], ti = [];
  for (let i = 0; i <= N; i++) {
    const px = -X + 2 * X * i / N, h = netHeight(px); pos.push(px, .02, 0, px, h - .05, 0); uv.push((px + X) / .05, 0, (px + X) / .05, h / .05);
    tp.push(px, h - .06, .012, px, h, .012, px, h - .06, -.012, px, h, -.012);
    if (i < N) { const a = i * 2; ix.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); const b = i * 4; ti.push(b, b + 4, b + 1, b + 1, b + 4, b + 5, b + 2, b + 3, b + 6, b + 3, b + 7, b + 6, b + 1, b + 5, b + 3, b + 3, b + 5, b + 7); }
  }
  const mk = (p, i, u) => { const q = new T.BufferGeometry(); q.setAttribute('position', new T.Float32BufferAttribute(p, 3)); if (u) q.setAttribute('uv', new T.Float32BufferAttribute(u, 2)); q.setIndex(i); q.computeVertexNormals(); return q; };
  g.add(new T.Mesh(mk(pos, ix, uv), new T.MeshBasicMaterial({ map: t, transparent: true, side: T.DoubleSide, opacity: .8, depthWrite: false })));
  const tape = new T.Mesh(mk(tp, ti), mat('#ffffff', .7, { side: T.DoubleSide })); tape.castShadow = true; g.add(tape);
  const strap = new T.Mesh(new T.BoxGeometry(.05, COURT.NET, .02), mat('#ffffff')); strap.position.y = COURT.NET / 2; g.add(strap);
  for (const s of [-1, 1]) { const p = new T.Mesh(new T.CylinderGeometry(.045, .05, 1.12, 12), mat('#20332c', .4, { metalness: .4 })); p.position.set(s * X, .56, 0); p.castShadow = true; g.add(p); }
}

// Animated crowd (two instanced draws). `cheer` uniform makes it jump.
const CH = { cheer: { value: 0 }, time: { value: 0 } };
function crowd(g, seats, dim) {
  if (!seats.length) return;
  const hook = m => { m.onBeforeCompile = s => { s.uniforms.uC = CH.cheer; s.uniforms.uT = CH.time; s.vertexShader = 'uniform float uC,uT;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
    float sd = instanceMatrix[3][0]*1.7 + instanceMatrix[3][2]*2.3 + instanceMatrix[3][1];
    transformed.y += abs(sin(uT*(7.+fract(sd)*4.)+sd*9.))*.13*uC + sin(uT*1.3+sd*5.)*.008; transformed.x += sin(uT*.8+sd*3.)*.012;`); }; return m; };
  const body = new T.InstancedMesh(new T.CapsuleGeometry(.19, .34, 1, 5), hook(mat('#fff', .95)), seats.length), head = new T.InstancedMesh(new T.SphereGeometry(.115, 6, 4), hook(mat('#fff', .8)), seats.length);
  const M = new T.Matrix4(), c = new T.Color(), pal = ['#c9d3dc', '#e9e4d8', '#33475b', '#8a2f36', '#2f6d8a', '#d9a441', '#4d5a46', '#f3f3f0', '#1f2530', '#b86b4b', '#7b8aa0', '#e4c7c0'], sk = ['#e9b997', '#d49a72', '#a86f4a', '#6f4531', '#f0c8aa'];
  seats.forEach((s, i) => { M.makeTranslation(s[0] + rr(-.07, .07), s[1] + .42, s[2]); body.setMatrixAt(i, M); body.setColorAt(i, c.set(pal[Math.floor(rnd() * pal.length)]).multiplyScalar(rr(.6, .95) * dim));
    M.makeTranslation(s[0] + rr(-.07, .07), s[1] + .93, s[2]); head.setMatrixAt(i, M); head.setColorAt(i, c.set(sk[Math.floor(rnd() * sk.length)]).multiplyScalar(dim)); });
  g.add(body, head);
}
// A straight stand facing the court. dir: 'x+','x-','z+','z-' = the side it stands on.
function stand(g, dir, dist, len, rows, o = {}) {
  const seats = [], R0 = o.y ?? 1.1, conc = mat(o.col || '#8b9097', .95), chair = mat(o.seat || '#21406b', .7), st = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), conc, rows), sm = new T.InstancedMesh(new T.BoxGeometry(1, .42, .06), chair, rows);
  const M = new T.Matrix4(), q = new T.Quaternion(), ax = dir[0], s = dir[1] === '+' ? 1 : -1;
  const put = (im, i, along, h, d, w, hh, dd) => { const p = ax === 'x' ? new T.Vector3(s * d, h, along) : new T.Vector3(along, h, s * d); im.setMatrixAt(i, M.compose(p, q, ax === 'x' ? new T.Vector3(dd, hh, w) : new T.Vector3(w, hh, dd))); };
  for (let i = 0; i < rows; i++) {
    const d = dist + i * .85 + (o.gap && i >= o.gap ? 1.6 : 0), y = R0 + i * .45 + (o.gap && i >= o.gap ? 1.8 : 0), w = len + i * (o.flare ?? 1.1);
    put(st, i, 0, y / 2, d, w, y, .85); put(sm, i, 0, y + .28, d + .34, w, ax === 'x' ? 1 : 1, ax === 'x' ? 1 : 1);
    for (let a = -w / 2 + .4; a < w / 2 - .3; a += .56) { const aisle = Math.abs(((a + 100) % 9) - 4.5) < .55; if (!aisle && rnd() < (o.fill ?? .9)) seats.push(ax === 'x' ? [s * d, y, a] : [a, y, s * d]); }
  }
  st.receiveShadow = true; g.add(st, sm);
  return seats;
}
function boards(g, hx, hz, col, words, glow) {
  const [cv, x] = canvas(2048, 128); x.fillStyle = col; x.fillRect(0, 0, 2048, 128); x.fillStyle = '#f7f1e3'; x.font = '700 50px sans-serif-condensed, "Arial Narrow", sans-serif'; x.textBaseline = 'middle'; x.textAlign = 'center';
  words.forEach((w, i) => x.fillText(w, (i + .5) * 2048 / words.length, 66)); const t = tex(cv);
  const m = mat('#ffffff', .8, { map: t }), m2 = m.clone(), t2 = t.clone(); t2.wrapS = T.RepeatWrapping; t2.repeat.set(hz / hx, 1); m2.map = t2; if (glow) { m.emissive = new T.Color('#ffffff'); m.emissiveMap = t; m.emissiveIntensity = .35; m2.emissive = m.emissive; m2.emissiveMap = t2; m2.emissiveIntensity = .35; }
  const plain = mat(col);
  for (const s of [-1, 1]) {
    const a = new T.Mesh(new T.PlaneGeometry(hx * 2, 1.05), m); a.position.set(0, .525, s * hz); a.rotation.y = s > 0 ? Math.PI : 0; g.add(a);
    const b = new T.Mesh(new T.PlaneGeometry(hz * 2, 1.05), m2); b.position.set(s * hx, .525, 0); b.rotation.y = s > 0 ? -Math.PI / 2 : Math.PI / 2; g.add(b);
  }
  plain.dispose();
}
function trees(g, spots, tone = '#3f6b34', kind = 'round') {
  const N = 5, geo = new T.IcosahedronGeometry(1, 2), p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) { const n = 1 + Math.sin(p.getX(i) * 9 + p.getY(i) * 7) * .07 + Math.sin(p.getZ(i) * 13) * .06; p.setXYZ(i, p.getX(i) * n, p.getY(i) * n, p.getZ(i) * n); } geo.computeVertexNormals();
  const leaf = new T.InstancedMesh(geo, mat('#ffffff', 1), spots.length * N), trunk = new T.InstancedMesh(new T.CylinderGeometry(.16, .26, 1, 7), mat('#5b4634', 1), spots.length), M = new T.Matrix4(), q = new T.Quaternion(), c = new T.Color();
  spots.forEach(([x, z, h], i) => {
    trunk.setMatrixAt(i, M.compose(new T.Vector3(x, h * .25, z), q, new T.Vector3(1, h * .5, 1)));
    for (let k = 0; k < N; k++) { const r = h * (kind === 'poplar' ? rr(.13, .17) : rr(.2, .3)), a = k * 2.4; const o = kind === 'poplar' ? .03 : .17;
      leaf.setMatrixAt(i * N + k, M.compose(new T.Vector3(x + Math.cos(a) * h * o, h * (kind === 'poplar' ? .3 + k * .15 : rr(.55, .85)), z + Math.sin(a) * h * o), q, new T.Vector3(r, r * (kind === 'poplar' ? 1.6 : .85), r)));
      leaf.setColorAt(i * N + k, c.set(tone).multiplyScalar(rr(.75, 1.25))); }
  });
  leaf.castShadow = true; g.add(leaf, trunk);
}
const box = (g, w, h, d, x, y, z, m, sh = true) => { const o = new T.Mesh(new T.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.castShadow = sh; o.receiveShadow = true; g.add(o); return o; };
function furniture(g) {
  const w = mat('#f0ede4', .6), gr = mat('#1f4a3c', .6), s = 7.2;
  for (const [x, z] of [[-.3, -.35], [.3, -.35], [-.3, .35], [.3, .35]]) box(g, .05, 1.9, .05, s + x, .95, z, w); box(g, .75, .06, .8, s, 1.9, 0, w); box(g, .1, .7, .7, s + .34, 2.25, 0, gr);
  const um = new T.Group(); um.position.set(s, 1.95, 0); g.add(um); const b = new T.Mesh(new T.CapsuleGeometry(.19, .4, 3, 8), mat('#22314d')), h = new T.Mesh(new T.SphereGeometry(.12, 12, 10), mat('#d9a27c')); b.position.y = .35; h.position.y = .85; um.add(b, h);
  for (const z of [-3.4, 3.4]) { box(g, .55, .08, 1.9, s + .2, .45, z, w); box(g, .06, .5, 1.9, s + .45, .75, z, w); box(g, .4, .3, .7, s + .2, .15, z, mat('#c4482f')); }
}
function sky(scene, top, mid, low, sunDir) {
  const m = new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, fog: false, uniforms: { a: { value: new T.Color(top) }, b: { value: new T.Color(mid) }, c: { value: new T.Color(low) }, s: { value: sunDir } },
    vertexShader: 'varying vec3 d;void main(){d=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec3 d;uniform vec3 a,b,c,s;float h(vec2 p){return fract(sin(dot(p,vec2(12.9,78.2)))*43758.5);}float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y);}
    void main(){vec3 v=normalize(d);float y=max(v.y,0.);vec3 k=mix(c,b,smoothstep(0.,.22,y));k=mix(k,a,smoothstep(.15,.8,y));
    ${sunDir.w ? `vec2 p=v.xz/(y+.12)*1.6;float q=n(p)*.55+n(p*2.1)*.28+n(p*4.3)*.17;k=mix(k,vec3(1.),smoothstep(.5,.85,q)*.6*smoothstep(.02,.25,y));k+=vec3(1.,.85,.6)*pow(max(dot(v,s.xyz),0.),200.)*1.5+vec3(1.,.7,.4)*pow(max(dot(v,s.xyz),0.),8.)*.18;` : ''}
    gl_FragColor=vec4(k,1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}` });
  const o = new T.Mesh(new T.SphereGeometry(180, 32, 20), m); o.frustumCulled = false; scene.add(o); return o;
}

export function buildVenue(renderer, id, q) {
  seed = 4242; const c = COURTS.find(k => k.id === id), scene = new T.Scene(), g = new T.Group(); scene.add(g); const big = q > 0;
  const night = !!c.night, gold = c.sun === 'gold', dir = new T.Vector3(...(night ? [-9, 26, 10] : gold ? [-20, 13, 9] : [-13, 24, 11]));
  const sd = dir.clone().normalize(), sv = new T.Vector4(sd.x, sd.y, sd.z, night ? 0 : 1);
  const dome = night ? sky(scene, '#04060f', '#0a1226', '#1c2744', sv) : gold ? sky(scene, '#3f6fae', '#9db8d0', '#f4cf9d', sv) : sky(scene, '#2467b8', '#77abe0', '#d7e6ee', sv);
  { const p = new T.PMREMGenerator(renderer), es = new T.Scene(), d2 = dome.clone(); es.add(d2); const fl = new T.Mesh(new T.CircleGeometry(100, 16), new T.MeshBasicMaterial({ color: shade(c.out, .7) })); fl.rotation.x = -Math.PI / 2; fl.position.y = -4; es.add(fl);
    if (night) for (const [x, z] of [[-30, -30], [30, -30], [-30, 30], [30, 30]]) { const l = new T.Mesh(new T.BoxGeometry(16, 6, 16), new T.MeshBasicMaterial({ color: new T.Color(6, 6, 6.4) })); l.position.set(x, 34, z); es.add(l); }
    scene.environment = p.fromScene(es, .02).texture; scene.environmentIntensity = night ? .55 : .5; p.dispose(); }
  scene.add(new T.HemisphereLight(night ? '#c9d8ff' : gold ? '#ffe2bd' : '#dcecff', shade(c.out, 1), night ? .9 : .75));
  const sun = new T.DirectionalLight(night ? '#f4f7ff' : gold ? '#ffcb8c' : '#fff3df', night ? 2.6 : gold ? 3.3 : 3.1); sun.position.copy(dir); sun.target.position.set(0, 0, 0); scene.add(sun, sun.target);
  sun.castShadow = q >= 0; sun.shadow.mapSize.setScalar(q > 1 ? 4096 : 2048); Object.assign(sun.shadow.camera, { left: -13, right: 13, top: 19, bottom: -19, near: 2, far: 70 }); sun.shadow.bias = -.0006; sun.shadow.normalBias = .02;
  // ground
  const [bc, bx] = canvas(128, 128), id2 = bx.createImageData(128, 128); for (let i = 0; i < id2.data.length; i += 4) { const v = 120 + rnd() * 60; id2.data[i] = id2.data[i + 1] = id2.data[i + 2] = v; id2.data[i + 3] = 255; } bx.putImageData(id2, 0, 0);
  const bump = tex(bc, false); bump.wrapS = bump.wrapT = T.RepeatWrapping; bump.repeat.set(24, 48);
  const cm = mat('#ffffff', c.surf === 'hard' ? .62 : c.surf === 'indoor' ? .8 : .95, { map: courtTexture(c, big), bumpMap: bump, bumpScale: c.surf === 'clay' ? 1.2 : .6 });
  const ground = new T.Mesh(new T.PlaneGeometry(GW, GL), cm); ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; g.add(ground);
  const around = new T.Mesh(new T.CircleGeometry(170, 40), mat({ garden: '#55803f', park: '#6b8a4c', club: '#6f7f49' }[c.decor] || shade(c.out, .75), 1)); around.rotation.x = -Math.PI / 2; around.position.y = -.03; around.receiveShadow = true; g.add(around);
  net(g); furniture(g);
  const f = big ? 1 : .55, ring = (n, r0, r1, h0, h1) => Array.from({ length: n }, (_, i) => { const a = i / n * 6.283 + rr(-.1, .1), r = rr(r0, r1); return [Math.cos(a) * r, Math.sin(a) * r * 1.15, rr(h0, h1)]; });
  let seats = [];
  if (c.decor === 'stadium') {
    boards(g, 9.9, 18.4, '#101c33', ['LIGNE DE FOND', 'ARÈNE DE MINUIT', 'LIGNE DE FOND', 'ARÈNE DE MINUIT'], true); const o = { col: '#3a4454', seat: '#1c4f86', fill: .93 * f, gap: 8, flare: .9 };
    for (const d of ['x+', 'x-']) seats.push(...stand(g, d, 11, 36, 19, o)); for (const d of ['z+', 'z-']) seats.push(...stand(g, d, 19.5, 20, 19, { ...o, flare: 1.7 }));
    const lm = new T.MeshBasicMaterial({ color: new T.Color(3, 3, 3.2) }), roof = mat('#1b2331', .6, { side: T.DoubleSide });
    for (const s of [-1, 1]) { const r1 = box(g, 12, .4, 76, s * 27, 17.5, 0, roof, false); r1.rotation.z = s * .12; const r2 = box(g, 46, .4, 12, 0, 17.5, s * 36, roof, false); r2.rotation.x = -s * .12;
      for (let i = -5; i <= 5; i++) { box(g, .5, .5, 2.6, s * 21, 16.4, i * 5.6, lm, false); if (Math.abs(i) < 4) box(g, 2.6, .5, .5, i * 5.4, 16.4, s * 30, lm, false); } }
  } else if (c.decor === 'club') {
    boards(g, 9.6, 18.2, '#1f4a3c', ['CLUB DES TILLEULS', 'LIGNE DE FOND', 'CLUB DES TILLEULS']); const o = { col: '#c9b79a', seat: '#1f4a3c', fill: .8 * f };
    seats.push(...stand(g, 'x+', 11, 26, 6, o), ...stand(g, 'x-', 11, 26, 6, o), ...stand(g, 'z-', 19.4, 16, 5, o), ...stand(g, 'z+', 19.4, 16, 5, o));
    const wall = mat('#ead9bd'), roof = mat('#9c4a30'), win = mat('#33424a', .2); box(g, 26, 5.5, 8, 0, 2.75, -36, wall); const r = new T.Mesh(new T.CylinderGeometry(.01, 6.2, 4, 4, 1), roof); r.rotation.y = Math.PI / 4; r.scale.set(3.1, 1, 1.1); r.position.set(0, 7.5, -36); r.castShadow = true; g.add(r);
    for (let i = -5; i <= 5; i++) { box(g, 1.2, 1.8, .1, i * 2.2, 3.6, -31.95, win, false); }
    trees(g, ring(big ? 46 : 24, 27, 52, 8, 14), '#5f7d35');
  } else if (c.decor === 'garden') {
    boards(g, 9.6, 18.2, '#17402a', ['LE PRÉ BLANC', 'LIGNE DE FOND']); const h = mat('#2f5a2c', 1);
    for (const s of [-1, 1]) { box(g, 1.2, 2.4, 44, s * 18.5, 1.2, 0, h); box(g, 38, 2.4, 1.2, 0, 1.2, s * 26, h); }
    const o = { col: '#e4e2d6', seat: '#17402a', fill: .85 * f }; seats.push(...stand(g, 'x+', 10.8, 28, 7, o), ...stand(g, 'x-', 10.8, 28, 7, o), ...stand(g, 'z-', 19.4, 18, 6, o), ...stand(g, 'z+', 19.4, 18, 6, o));
    trees(g, ring(big ? 44 : 22, 34, 60, 9, 15), '#467a37'); trees(g, ring(big ? 18 : 10, 30, 44, 12, 18), '#3c6634', 'poplar');
  } else if (c.decor === 'park') {
    const fm = mat('#24483a', .6, { metalness: .3 }), [cv, x] = canvas(32, 32); x.strokeStyle = 'rgba(40,80,64,1)'; x.lineWidth = 3; x.beginPath(); x.moveTo(0, 0); x.lineTo(32, 32); x.moveTo(32, 0); x.lineTo(0, 32); x.stroke();
    const t = tex(cv); t.wrapS = t.wrapT = T.RepeatWrapping;
    for (const s of [-1, 1]) for (const [w, X, Z, ry] of [[40, s * 10, 0, Math.PI / 2], [20, 0, s * 20, 0]]) { const u = t.clone(); u.repeat.set(w * 5, 18); const p = new T.Mesh(new T.PlaneGeometry(w, 3.6), new T.MeshBasicMaterial({ map: u, transparent: true, side: T.DoubleSide, depthWrite: false, opacity: .75 })); p.position.set(X, 1.8, Z); p.rotation.y = ry; g.add(p);
      for (let a = -w / 2; a <= w / 2; a += 4) box(g, .07, 3.7, .07, X || a, 1.85, Z || a, fm); box(g, X ? .07 : w, .07, X ? w : .07, X, 3.65, Z, fm); }
    seats.push(...stand(g, 'x+', 11.4, 14, 3, { col: '#b8a27c', seat: '#8f7a55', fill: .6, y: .5, flare: 0 }));
    trees(g, ring(big ? 60 : 30, 23, 55, 7, 15), '#4c7c3a'); trees(g, [[-14, -25, 13], [13, -27, 15], [-3, -30, 14], [6, -29, 11], [-16, 8, 11]], '#54833c');
    const bm = [mat('#d8c3a5'), mat('#c98f72'), mat('#aab4bd')]; for (let i = 0; i < 16; i++) { const a = i / 16 * 6.28, h = rr(9, 20); box(g, rr(8, 14), h, 8, Math.cos(a) * 85, h / 2, Math.sin(a) * 85, bm[i % 3], false); }
  } else {
    const wall = mat('#2a3340', .9), wood = mat('#b98d5a', .7), panel = mat('#365a68', .9); scene.remove(dome); scene.background = new T.Color('#1a212c');
    boards(g, 9.7, 18.2, '#e0582c', ['LA HALLE', 'LIGNE DE FOND', 'LA HALLE']); const o = { col: '#4a525e', seat: '#d9dde0', fill: .8 * f }; seats.push(...stand(g, 'x+', 11, 32, 8, o), ...stand(g, 'x-', 11, 32, 8, o), ...stand(g, 'z-', 19.4, 18, 4, o));
    for (const s of [-1, 1]) { box(g, .5, 13, 60, s * 20.5, 6.5, 0, wall, false); box(g, 42, 13, .5, 0, 6.5, s * 27, wall, false); for (let i = -3; i <= 3; i++) { box(g, .1, 4, 5.4, s * 20.2, 8.6, i * 7.4, panel, false); box(g, 4.6, 4, .1, i * 5.6, 8, s * 26.7, panel, false); } }
    const lm = new T.MeshBasicMaterial({ color: new T.Color(2.4, 2.4, 2.3) }); box(g, 42, .3, 60, 0, 14.6, 0, mat('#39424f', .9), false);
    for (let i = -4; i <= 4; i++) { const a = new T.Mesh(new T.TorusGeometry(24, .35, 6, 24, 1.86), wood); a.rotation.z = Math.PI / 2 - .93; a.position.set(0, -10.2, i * 6.4); g.add(a); for (const s of [-1, 0, 1]) box(g, 4.2, .12, .5, s * 8.5, 12.4, i * 6.4 + 3.2, lm, false); }
  }
  crowd(g, seats, night ? .5 : .85);
  if (!night) scene.fog = new T.Fog(gold ? '#e6cba5' : '#c3d6e2', 55, 190);
  return { scene, court: c, sun, indoor: c.decor === 'hall', people: seats.length,
    tick(t, cheer) { CH.time.value = t; CH.cheer.value += (cheer - CH.cheer.value) * .06; },
    dispose() { scene.traverse(o => { o.geometry?.dispose(); if (o.dispose && o.isInstancedMesh) o.dispose(); for (const m of [].concat(o.material || [])) { m.map?.dispose(); m.bumpMap?.dispose(); m.dispose(); } }); scene.environment?.dispose(); sun.shadow.map?.dispose(); } };
}
