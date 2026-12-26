import * as T from '../vendor/three.module.min.js';
import { DT, R, predict } from './physics.js';
import { FORMATS } from './rules.js';
import { PLAYERS, COURTS, LEVELS, STYLES } from './data.js';
import { Match } from './match.js';
import { Athlete } from './athlete.js';
import { buildVenue } from './venue.js';
import * as snd from './audio.js';
import { inp, handlers, poll, bindTouch } from './input.js';

const $ = s => document.querySelector(s), clamp = (v, a, b) => v < a ? a : v > b ? b : v, mix = (a, b, k) => a + (b - a) * k;
const nat = window.LigneNative, buzz = ms => { if (cfg.vib) nat ? nat.vibrate(ms) : navigator.vibrate?.(ms); };
const load = (k, d) => { try { return { ...d, ...JSON.parse(localStorage.getItem(k) || '{}') }; } catch { return { ...d }; } };
const save = () => localStorage.setItem('ldf.cfg', JSON.stringify(cfg));
const cfg = load('ldf.cfg', { q: 1, speed: 1, timing: 0, assist: 1, cam: 0, mark: 1, vib: 1, autoCC: 1, fx: 2, crowd: 2, me: 0, op: 2, court: 0, fmt: 1, lvl: 0 });
const VOL = [0, .45, .9], SPEEDS = [.78, .9, 1];
const applyVol = () => { snd.vol.fx = VOL[cfg.fx]; snd.vol.crowd = VOL[cfg.crowd]; if (venue) snd.venue(venue.indoor ? .5 : venue.people > 2000 ? .35 : .12, venue.people); };

// ================================================================= renderer
const gl = new T.WebGLRenderer({ canvas: $('#gl'), antialias: true, powerPreference: 'high-performance' });
gl.toneMapping = T.ACESFilmicToneMapping; gl.toneMappingExposure = 1.02; gl.shadowMap.enabled = true; gl.shadowMap.type = T.PCFSoftShadowMap;
const cam = new T.PerspectiveCamera(40, 2, .05, 400); let scale = 1;
function resize() { const cap = [1, 1.6, 2.2][cfg.q]; gl.setPixelRatio(Math.min(devicePixelRatio || 1, cap) * scale); gl.setSize(innerWidth, innerHeight, false); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); }
addEventListener('resize', resize);
let venue = null, venueKey = '', men = [], menKey = '';
const props = new T.Group(), ballM = new T.Mesh(new T.SphereGeometry(R, 18, 14), new T.MeshStandardMaterial({ color: '#dff04a', roughness: .8, emissive: '#8f9d18', emissiveIntensity: .35 })); ballM.castShadow = true;
const blob = new T.Mesh(new T.CircleGeometry(.06, 16), new T.MeshBasicMaterial({ color: '#000', transparent: true, opacity: .35, depthWrite: false })); blob.rotation.x = -Math.PI / 2;
const ring = new T.Mesh(new T.RingGeometry(.2, .27, 32), new T.MeshBasicMaterial({ color: '#dcea4a', transparent: true, opacity: .8, depthWrite: false })); ring.rotation.x = -Math.PI / 2; ring.position.y = .012;
const markM = new T.Mesh(new T.CircleGeometry(1, 28), new T.MeshBasicMaterial({ color: '#2a1a10', transparent: true, opacity: .55, depthWrite: false })); markM.rotation.x = -Math.PI / 2; markM.position.y = .006;
const TN = 26, trailG = new T.BufferGeometry(); trailG.setAttribute('position', new T.BufferAttribute(new Float32Array(TN * 6), 3)); trailG.setAttribute('color', new T.BufferAttribute(new Float32Array(TN * 8), 4)); { const ix = []; for (let i = 0; i < TN - 1; i++) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); trailG.setIndex(ix); }
const trail = new T.Mesh(trailG, new T.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: T.DoubleSide })); trail.frustumCulled = false; let tpts = [];
props.add(ballM, blob, ring, markM, trail);

function setVenue(id) { const k = id + cfg.q; if (k === venueKey) return; venue?.scene.remove(props); men.forEach(m => m.root.removeFromParent()); venue?.dispose(); venue = buildVenue(gl, id, cfg.q); venueKey = k; venue.scene.add(props); men.forEach(m => venue.scene.add(m.root)); applyVol(); }
function setMen(a, b) { const k = a.id + b.id; if (k === menKey) return; men.forEach(m => { m.root.removeFromParent(); m.dispose(); }); men = [new Athlete(a), new Athlete(b)]; if (a.top === b.top) men[1].mats[1].color.set('#e9e2d0'); men.forEach(m => venue.scene.add(m.root)); menKey = k; }

function drawSnap(s, dt) {
  men[0].update(s.p[0], 1, s.b, dt); men[1].update(s.p[1], -1, s.b, dt);
  ballM.position.set(...s.b); ballM.rotation.x += dt * 14; const d = cam.position.distanceTo(ballM.position); ballM.scale.setScalar(ccView ? 1 : clamp(d / 11, 1, 2.3));
  blob.position.set(s.b[0], .009, s.b[2]); blob.material.opacity = clamp(.42 - s.b[1] * .07, .08, .42); blob.scale.setScalar(ballM.scale.x * (.8 + s.b[1] * .12)); blob.visible = !ccView;
  tpts.unshift([...s.b]); if (tpts.length > TN || dt === 0) tpts.length = Math.min(tpts.length, TN); const P = trailG.attributes.position, C = trailG.attributes.color;
  for (let i = 0; i < TN; i++) { const q = tpts[Math.min(i, tpts.length - 1)], w = R * .85 * ballM.scale.x * (1 - i / TN); P.setXYZ(i * 2, q[0] - w * .5, q[1] + w, q[2]); P.setXYZ(i * 2 + 1, q[0] + w * .5, q[1] - w, q[2]); const a = Math.pow(1 - i / TN, 2) * .42; C.setXYZW(i * 2, .95, 1, .55, a); C.setXYZW(i * 2 + 1, .95, 1, .55, a); } P.needsUpdate = C.needsUpdate = true;
}

// ================================================================= cameras
const CAMS = [{ n: 'Télévision' }, { n: 'Derrière le joueur' }, { n: 'Au ras du court' }, { n: 'Épaule' }, { n: 'Vue haute' }];
const RCAMS = [{ n: 'Bord du filet' }, { n: 'Suivi de balle' }, { n: 'Fond opposé' }, { n: 'Joueur' }, { n: 'Adversaire' }];
const cp = new T.Vector3(0, 9, 24), ct = new T.Vector3(), wp = new T.Vector3(), wt = new T.Vector3(); let shake = 0, orbit = 0;
function aimCam(kind, s, dt, snap) {
  const p = s.p[0], b = s.b, asp = cam.aspect; let fov = 36, k = 5; const wide = clamp(1.95 / asp, 1, 2);
  if (kind === 0) { wp.set(p.x * .10, 8.6, 25.2); wt.set(p.x * .16, 0, 1.7); fov = 36; }
  else if (kind === 1) { wp.set(p.x * .82, 3.3, p.z + 6.0); wt.set(p.x * .45, .55, -5); fov = 47; }
  else if (kind === 2) { wp.set(p.x * .55, 1.75, Math.max(p.z + 5.2, 16.4)); wt.set(p.x * .35, 1.05, -4); fov = 43; }
  else if (kind === 3) { wp.set(p.x + .75, 2.15, p.z + 3.0); wt.set(p.x * .5 + b[0] * .1, .95, -7); fov = 58; k = 8; }
  else if (kind === 4) { wp.set(0, 21, 21); wt.set(0, 0, 3.4); fov = 40; }
  else if (kind === 10) { wp.set(6.3, 1.7, 1.6); wt.set(b[0], b[1], b[2]); fov = 46; k = 9; }
  else if (kind === 11) { const sg = b[2] > 0 ? 1 : 1; wp.set(b[0] * .8, Math.max(1, b[1] + .55), b[2] + 3.4 * sg); wt.set(b[0], b[1], b[2] - 2); fov = 52; k = 8; }
  else if (kind === 12) { wp.set(s.p[1].x * .6, 2.6, Math.min(s.p[1].z - 5, -17)); wt.set(0, .8, 4); fov = 42; }
  else if (kind === 13 || kind === 14) { const q = s.p[kind - 13], g = kind === 13 ? -1 : 1; wp.set(q.x + 2.2, 1.5, q.z + g * 3.8); wt.set(q.x, 1.05, q.z); fov = 42; k = 7; }
  else if (kind === 20) { orbit += dt * .07; wp.set(Math.sin(orbit) * 15 + 3, 4.6 + Math.sin(orbit * .7) * 2.6, Math.cos(orbit) * 21); wt.set(3.2 * Math.cos(orbit), .8, 0); fov = 40; k = 2; } // menu
  else if (kind === 21) { const q = s.p[0]; wp.set(q.x + 1.5 - .1, 1.5, q.z - 4.4); wt.set(q.x + 1.0, 1.0, q.z); fov = 38; k = 6; } // line-up
  else if (kind === 22) { const q = s.p[1]; wp.set(q.x - 1.5, 1.5, q.z + 4.4); wt.set(q.x - 1.0, 1.0, q.z); fov = 38; k = 6; }
  const e = snap ? 1 : 1 - Math.exp(-dt * k); cp.lerp(wp, e); ct.lerp(wt, e); cam.position.copy(cp); if (shake > .001) { cam.position.x += (Math.random() - .5) * shake; cam.position.y += (Math.random() - .5) * shake; shake *= .86; }
  cam.lookAt(ct); const f = kind < 20 ? Math.min(75, fov * Math.sqrt(wide)) : fov; if (Math.abs(cam.fov - f) > .01) { cam.fov = snap ? f : mix(cam.fov, f, e); cam.updateProjectionMatrix(); }
}

// ================================================================= match shell
let M = null, mode = 'menu', rec = [], acc = 0, pauseAfter = 0, camSnap = true, ccView = null, rp = null, tour = null, menuCam = 20, stepPh = 0, aim = null, demoN = 0;
const tag = p => p.name.split(' ').at(-1).toUpperCase();
function startMatch(o) {
  setVenue(o.court.id); setMen(...o.players); rec = []; acc = 0; camSnap = true; tpts = []; markM.visible = ring.visible = false; aim = null;
  M = new Match({ ...o, assist: !!cfg.assist, timing: !!cfg.timing, on: (e, d) => onEvent(e, d) }); M.demo = o.demo; $('#after').innerHTML = ''; if (!o.demo) board();
}
const human = () => M && !M.demo;
function demo() { const r = n => Math.floor(Math.random() * n), a = r(8); startMatch({ demo: true, players: [PLAYERS[a], PLAYERS[(a + 1 + r(7)) % 8]], human: [false, false], level: LEVELS[2], court: COURTS[demoN++ ? r(5) : 0], format: FORMATS.set }); mode = 'menu'; }
function play(practice = false, o = {}) {
  let op = PLAYERS[cfg.op]; if (cfg.op === cfg.me) op = PLAYERS[(cfg.op + 1) % 8]; screen(''); mode = 'play'; $('#hud').hidden = false;
  startMatch({ players: [PLAYERS[cfg.me], op], human: [true, false], level: LEVELS[cfg.lvl], court: COURTS[cfg.court], format: FORMATS[Object.keys(FORMATS)[cfg.fmt]], practice, ...o });
  if (practice) say('Entraînement', 'La machine envoie une balle dès que la précédente est finie');
}
let msgT = 0; function say(t, s = '', ms = 1500) { const m = $('#msg'); m.innerHTML = ''; m.append(t); if (s) { const e = document.createElement('small'); e.textContent = s; m.append(e); } m.classList.add('on'); clearTimeout(msgT); msgT = setTimeout(() => m.classList.remove('on'), ms); }
let cheer = 0;
function onEvent(e, d) {
  const H = human(); if (!M && e !== 'ready') return;
  if (mode === 'menu' && !H && e !== 'end') { if (e === 'hit') tpts = []; return; }
  if (e === 'hit') {
    snd.hit(d.power, d.type, M?.ball.x || 0, d.who === 1); tpts = [];
    if (d.who === 0) { buzz(14 + d.power * 22 | 0); if (d.power > .85) shake = .05; }
    const land = M.path.find(s => s.b === 1); if (land && cfg.mark && d.who === 1) { ring.visible = true; ring.position.set(land.x, .012, land.z); } else ring.visible = false;
    if (d.kind === 'serve') { $('#speed').innerHTML = `${Math.round(d.speed)} <small>km/h</small>`; $('#speed').classList.add('on'); setTimeout(() => $('#speed').classList.remove('on'), 2200); }
  } else if (e === 'bounce') { snd.bounce(d.speed, M.o.court.surf, d.x, d.z < 0); if (M.phase === 'rally') ring.visible = false; if (M.o.court.surf === 'clay' && M.bounces === 1) { markM.visible = true; markM.position.set(d.x, .006, d.z); markM.scale.set(.05, .09, 1); } }
  else if (e === 'net' || e === 'cord') snd.net();
  else if (e === 'ready') { if (H || mode === 'play') { if (rec.length > 3600) rec = []; board(); if (d.second) say('Second service', '', 900); else if (M?.count < 1 && d.server === 0) say('À vous de servir', inp.touch && !inp.pad ? 'Maintenez un coup, relâchez dans le repère' : 'Maintenez un coup, frappez dans le repère', 2600); } }
  else if (e === 'end') endPoint(d);
}
function endPoint(d) {
  pauseAfter = d.kind === 'point' ? 3.1 : 1.5; ring.visible = false; if (!human()) return;
  const me = d.w === 0, A = $('#after'); A.innerHTML = '';
  if (d.kind === 'fault') { say('Faute', '', 1100); } else if (d.kind === 'let') say('Let', 'Service à remettre', 1100);
  else {
    const big = d.why === 'Ace !' || d.why === 'Point gagnant'; let sub = M.o.practice ? '' : callScore(d.res);
    if (M.o.practice) { say(me ? 'Bien joué' : d.why === 'Point gagnant' ? 'Balle passée' : d.why, '', 1000); pauseAfter = 1.3; }
    else say(d.why === 'Point gagnant' ? (me ? 'Point gagnant' : 'Point ' + tag(M.p[1].d)) : d.why, sub, 2300);
    if (!M.o.practice) { const k = clamp((big ? .55 : .25) + d.rally / 22 + (d.res !== 'point' ? .35 : 0), .2, 1); cheer = k; snd.applause(k); if (d.close && !me) snd.ooh(); if (d.res === 'match' || d.res === 'set') buzz(120); }
    A.insertAdjacentHTML('beforeend', '<button data-act="replay">Replay</button>');
  }
  if (d.close) A.insertAdjacentHTML('beforeend', '<button data-act="close">Close Call</button>');
  if (d.kind !== 'let') A.insertAdjacentHTML('beforeend', '<button data-act="skip">Continuer</button>');
  if (d.kind !== 'let' && d.close && cfg.autoCC && Math.abs(M.mark.m) < .07 && !M.o.practice) setTimeout(() => { if (mode === 'play' && M?.phase === 'over') openClose(); }, 900);
  board();
}
function callScore(res) {
  const s = M.score; if (res === 'match') return 'Jeu, set et match'; if (res === 'set') return 'Jeu et set'; if (res === 'game') return `Jeu ${tag(M.p[M.end.w].d)}`;
  const a = s.server, x = s.label(a), y = s.label(1 - a); if (s.tb) return `${s.pts[a]} – ${s.pts[1 - a]}`; if (x === '40' && y === '40') return 'Égalité'; if (x === 'AV' || y === 'AV') return `Avantage ${tag(M.p[x === 'AV' ? a : 1 - a].d)}`; return x === y ? `${x} A` : `${x} – ${y}`;
}
function board() {
  const B = $('#board'); if (!M || M.demo) return; if (M.o.practice) { B.innerHTML = `<table><tr><td class="n">Entraînement</td><td>${M.count} balles</td></tr></table>`; return; }
  const s = M.score, over = s.winner >= 0, r = i => `<tr><td class="n"><i class="${s.server === i && !over ? 's' : ''}"></i>${tag(M.p[i].d)}</td>${s.history.map(h => `<td class="${h.g[i] > h.g[1 - i] ? 'w' : 'o'}">${h.tb && s.f.games === 0 ? h.tb[i] : h.g[i]}</td>`).join('')}${over ? '' : `${s.f.games ? `<td class="w">${s.games[i]}</td>` : ''}<td class="p">${s.label(i)}</td>`}</tr>`;
  const b = over ? null : s.big(); B.innerHTML = `<table>${r(0)}${r(1)}</table>${b ? `<div class="big">${b.kind}</div>` : ''}`;
}
function nextPoint() {
  $('#after').innerHTML = ''; $('#msg').classList.remove('on'); markM.visible = false;
  if (M.score.winner >= 0) { if (M.demo) return demo(); return results(); }
  rec = []; M.next(); board();
}

// ================================================================= replay & close call
function lerpSnap(t) {
  const n = rec.length - 1; if (n < 1) return rec[0]; let i = clamp(Math.floor((t - rec[0].t) * 60), 0, n - 1); while (i > 0 && rec[i].t > t) i--; while (i < n - 1 && rec[i + 1].t < t) i++;
  const a = rec[i], b = rec[i + 1], k = clamp((t - a.t) / (b.t - a.t || 1), 0, 1), far = Math.hypot(a.b[0] - b.b[0], a.b[2] - b.b[2]) > 3;
  return { t, b: far ? a.b : a.b.map((v, j) => mix(v, b.b[j], k)), p: a.p.map((p, j) => { const q = b.p[j], o = { ...p }; for (const f of ['x', 'z', 'vx', 'vz', 'ph', 'prep', 'split']) o[f] = mix(p[f], q[f], k); if (p.toss >= 0 && q.toss >= 0) o.toss = mix(p.toss, q.toss, k); if (p.s && q.s && p.s.k === q.s.k) o.s = { ...q.s, u: mix(p.s.u, q.s.u, k) }; return o; }) };
}
function openReplay(slow) {
  if (!human() || M.phase !== 'over' || rec.length < 20) return; mode = 'replay'; const t1 = rec.at(-1).t; let t0 = rec[0].t; const hitT = rec.findIndex(s => s.p.some(p => p.toss >= 0)); if (hitT > 0) t0 = rec[hitT].t; if (slow) t0 = Math.max(t0, t1 - 4);
  rp = { t: t0, t0, t1, on: true, slow: !!slow, cam: slow ? 0 : 5 + cfg.cam, snap: true }; $('#hud').hidden = true; const E = $('#replay'); E.hidden = false;
  E.innerHTML = `<div class="tag"></div><div class="bar"><button data-rp="play"></button><button data-rp="slow">Ralenti</button><input type="range" min="0" max="1000" value="0" aria-label="Position"><button data-rp="cam">Caméra</button><button data-rp="quit">Fermer</button></div>`;
  E.querySelector('input').oninput = e => { rp.t = mix(rp.t0, rp.t1, e.target.value / 1000); rp.on = false; rp.snap = true; rpUI(); }; rpUI();
}
const rpCams = () => [...RCAMS, ...CAMS];
function rpUI() { const E = $('#replay'); if (!rp || ccView) return; E.querySelector('.tag').textContent = 'Replay · ' + rpCams()[rp.cam].n; E.querySelector('[data-rp=play]').textContent = rp.on ? 'Pause' : 'Lecture'; E.querySelector('[data-rp=slow]').style.background = rp.slow ? 'var(--clay)' : ''; }
function rpDo(a) { if (!rp) return; if (a === 'quit') return closeReplay(); if (ccView) return; if (a === 'play') { if (rp.t >= rp.t1 - .02) { rp.t = rp.t0; rp.snap = true; } rp.on = !rp.on; } if (a === 'slow') rp.slow = !rp.slow; if (a === 'cam' || a === 'camb') { rp.cam = (rp.cam + (a === 'cam' ? 1 : 9)) % 10; camSnap = true; } rpUI(); }
function closeReplay() { mode = 'play'; rp = ccView = null; $('#replay').hidden = true; $('#hud').hidden = false; camSnap = true; tpts = []; markM.visible = false; pauseAfter = Math.max(pauseAfter, 0) > 0 ? .5 : .1; M.phaseT = 0; }
function openClose() {
  if (!human() || M.phase !== 'over' || !M.end.close) return; const k = M.mark; mode = 'replay'; ccView = k; rp = { t: k.frame - .55, t0: k.frame - .55, t1: k.frame + .22, on: true, hold: 0, snap: true }; tpts = []; camSnap = true;
  markM.visible = true; markM.scale.set(.031, .036, 1); markM.position.set(k.x, .006, k.z); $('#hud').hidden = true; $('#replay').hidden = false; $('#replay').innerHTML = '<div class="tag">Close Call</div>'; $('#replay').onpointerdown = () => { if (ccView && rp.shown) closeReplay(); };
}
function tickReplay(dt) {
  if (ccView) {
    const k = ccView, near = rp.t > k.frame - .16; if (rp.t < rp.t1) rp.t += dt * (near ? .12 : .5); else { rp.hold += dt; if (rp.hold > 2.2) return closeReplay(); }
    if (rp.t > k.frame + .03 && !rp.shown) { rp.shown = true; const mm = Math.max(1, Math.round(Math.abs(k.m) * 1000)); $('#replay').insertAdjacentHTML('beforeend', `<div class="verdict ${k.ok ? 'in' : 'out'}">${k.ok ? 'BONNE' : 'FAUTE'}<small>${k.ok ? 'Touche la ligne de' : 'Dehors de'} ${mm} mm</small></div>`); k.ok ? snd.applause(.6) : snd.ooh(); }
    const s = lerpSnap(Math.min(rp.t, rp.t1)); drawSnap(s, rp.snap ? 1 : dt); rp.snap = false; markM.visible = rp.t > k.frame;
    const z = clamp((rp.t - k.frame + .4) / .4, 0, 1), h = mix(3.2, .62, z * z * (3 - 2 * z)), sg = Math.sign(k.z) || 1; cam.position.set(k.x + h * .25, h, k.z + sg * h * .75); cam.lookAt(k.x, 0, k.z); cam.fov = 46; cam.updateProjectionMatrix(); cp.copy(cam.position); ct.set(k.x, 0, k.z); return;
  }
  if (rp.on) { rp.t += dt * (rp.slow ? .25 : 1); if (rp.t >= rp.t1) { rp.t = rp.t1; rp.on = false; rpUI(); } } if (inp.rt > .1 || inp.lt > .1) { rp.on = false; rp.t = clamp(rp.t + (inp.rt - inp.lt) * dt * 2, rp.t0, rp.t1); }
  const i = $('#replay input'); if (document.activeElement !== i || rp.on) i.value = (rp.t - rp.t0) / (rp.t1 - rp.t0) * 1000; const s = lerpSnap(rp.t); drawSnap(s, rp.snap ? 1 : dt); rp.snap = false; aimCam(rp.cam < 5 ? 10 + rp.cam : rp.cam - 5, s, dt, camSnap); camSnap = false;
}

// ================================================================= menus
let scr = '', back = null;
function screen(html, onBack = null, cls = '') { scr = html ? cls || 'x' : ''; back = onBack; $('#screen').innerHTML = html; if (html && inp.pad) $('#screen button')?.classList.add('nav'); }
const list = a => `<div class="list">${a.map(([k, t, s]) => `<button data-go="${k}"><span>${t}</span>${s ? `<small>${s}</small>` : ''}</button>`).join('')}</div>`;
function home() {
  mode = 'menu'; menuCam = 20; tour = null; $('#hud').hidden = true; $('#replay').hidden = true; if (!M?.demo) demo(); const t = loadTour();
  screen(`<div class="side"><h1>Ligne<br>de Fond</h1><p class="lead">Simulation de tennis</p>${list([['quick', 'Match', 'Joueur, court, format'], ['tour', 'Tournoi', t ? 'En cours : ' + ROUNDS[t.r].toLowerCase() : 'Quart, demi, finale'], ['train', 'Entraînement', 'Machine à balles'], ['help', 'Commandes', ''], ['opts', 'Options', '']])}</div>`, () => nat?.quit?.(), 'home');
}
const bars = p => `<div class="bars">${[['Vitesse', p.spd], ['Puissance', p.pow], ['Précision', p.prec], ['Service', p.srv], ['Toucher', p.tch]].map(([n, v]) => `<span>${n}</span><i style="--v:${v * 100}%"></i>`).join('')}</div>`;
const row = (k, n, v, s = '') => `<div class="row"><span>${n}</span><div><button class="arr" data-dec="${k}" aria-label="${n} : précédent">‹</button><b>${v}${s ? `<small>${s}</small>` : ''}</b><button class="arr" data-inc="${k}" aria-label="${n} : suivant">›</button></div></div>`;
const pl = i => [PLAYERS[i].name, `${PLAYERS[i].c} · ${STYLES[PLAYERS[i].style]}`];
let setupKind = 'quick';
function setup(kind = setupKind) {
  setupKind = kind; if (cfg.op === cfg.me) cfg.op = (cfg.op + 1) % 8; showcase(); const c = COURTS[cfg.court], tr = kind === 'train', to = kind === 'tour';
  screen(`<div class="side"><h2>${tr ? 'Entraînement' : to ? 'Tournoi' : 'Match'}</h2>${row('me', 'Joueur', ...pl(cfg.me))}${bars(PLAYERS[cfg.me])}${to || tr ? '' : row('op', 'Adversaire', ...pl(cfg.op))}${to ? '' : row('court', 'Court', c.name, c.desc)}${tr ? '' : row('fmt', 'Format', Object.values(FORMATS)[cfg.fmt].label)}${row('lvl', tr ? 'Cadence' : 'Niveau', LEVELS[cfg.lvl].name)}<div class="btns"><button class="go" data-go="start">${tr ? 'S’entraîner' : to ? 'Tirage au sort' : 'Jouer'}</button><button class="sec" data-go="home">Retour</button></div></div>`, home, 'setup');
}
function showcase() { menuCam = menuCam === 22 ? 22 : 21; startMatch({ demo: true, players: [PLAYERS[cfg.me], PLAYERS[cfg.op]], human: [true, true], level: LEVELS[0], court: COURTS[cfg.court], format: FORMATS.set }); M.show = true; Object.assign(M.p[0], { x: 0, z: 13 }); Object.assign(M.p[1], { x: 0, z: -13 }); M.ball.y = -1; mode = 'menu'; }
const STEP = { me: 8, op: 8, court: 5, fmt: 4, lvl: 4 };
const OPT = { q: ['Graphismes', ['Fluide', 'Équilibré', 'Élevé']], speed: ['Vitesse du jeu', ['Lente', 'Normale', 'Réelle']], timing: ['Frappe', ['Simple', 'Au timing'], ['Le coup part au bon moment si vous maintenez', 'Vous relâchez quand la balle arrive']], assist: ['Placement', ['Manuel', 'Assisté'], ['Vous courez vers la balle', 'Le joueur court si le stick est au repos']], cam: ['Caméra', CAMS.map(c => c.n)], mark: ['Repère de rebond', ['Non', 'Oui']], autoCC: ['Close Call auto', ['Non', 'Oui']], fx: ['Effets', ['Coupés', 'Bas', 'Forts']], crowd: ['Public', ['Coupé', 'Bas', 'Fort']], vib: ['Vibrations', ['Non', 'Oui']] };
let optBack = home;
function options(b) { if (b) optBack = b; screen(`<div class="side"><h2>Options</h2>${Object.entries(OPT).map(([k, [n, v, s]]) => row(k, n, v[cfg[k]], s?.[cfg[k]])).join('')}<div class="btns"><button class="go" data-go="optback">Terminé</button></div></div>`, () => optBack(), 'opts'); }
function change(k, d) {
  const n = STEP[k] || OPT[k][1].length; do cfg[k] = (cfg[k] + d + n) % n; while ((k === 'op' || k === 'me') && setupKind === 'quick' && cfg.op === cfg.me); save(); snd.ui(false);
  if (STEP[k]) { if (k === 'op') menuCam = 22; if (k === 'me') menuCam = 21; const y = $('.side').scrollTop; setup(); $('.side').scrollTop = y; camSnap = false; }
  else { applyVol(); if (k === 'q') { scale = 1; resize(); if (venue) setVenue(venue.court.id); } if (M && !M.demo) { M.o.assist = !!cfg.assist; M.o.timing = !!cfg.timing; } const y = $('.side').scrollTop; options(); $('.side').scrollTop = y; }
  if (inp.pad) { document.querySelectorAll('.nav').forEach(e => e.classList.remove('nav')); $(`[data-inc="${k}"]`)?.classList.add('nav'); }
}
function help(b = home) {
  screen(`<div class="full"><h2>Commandes</h2><div class="two"><div><h3>Écran tactile</h3><p><b>Pouce gauche</b><span>Se déplacer, puis viser pendant un coup</span></p><p><b>Stick poussé à fond</b><span>Sprinter</span></p><p><b>Lifté, À plat, Slicé</b><span>Maintenir : plus c’est long, plus c’est fort</span></p><p><b>Lob, Amortie</b><span>Passer au-dessus, ou tout près du filet</span></p><p><b>Servir</b><span>Maintenir, relâcher dans le repère</span></p><p><b>Smash</b><span>Un coup sur une balle haute</span></p></div><div><h3>Manette</h3><p><b>Stick gauche / LT</b><span>Se déplacer, viser / sprinter</span></p><p><b>A · X · B · Y</b><span>À plat · Lifté · Slicé · Lob</span></p><p><b>RT</b><span>Frapper : pression vive = fort, lente = doux</span></p><p><b>RB</b><span>Amortie</span></p><p><b>Croix ← →, ↓</b><span>Caméra, Close Call</span></p><p><b>L3 / R3</b><span>Replay / ralenti des 4 dernières secondes</span></p></div><div><h3>Clavier</h3><p><b>Flèches, Maj</b><span>Se déplacer, sprinter</span></p><p><b>J K L I U</b><span>Lifté, à plat, slicé, lob, amortie</span></p></div></div><div class="btns"><button class="go" data-go="back">Retour</button></div></div>`, b, 'help');
}
function pause() {
  if (mode !== 'play' || !human()) return; mode = 'pause'; $('#hud').hidden = true; screen(`<div class="side"><h2>Pause</h2>${list([['resume', 'Reprendre'], ['opts', 'Options'], ['help', 'Commandes'], ...(M.o.practice ? [] : [['restart', tour ? 'Rejouer ce match' : 'Recommencer']]), ['home', tour ? 'Quitter (tournoi conservé)' : 'Quitter']])}</div>`, resume, 'pause');
}
function resume() { screen(''); mode = 'play'; $('#hud').hidden = false; camSnap = true; }
function results() {
  mode = 'results'; $('#hud').hidden = true; const s = M.score, w = s.winner, a = M.stats, n = i => M.p[i].d.name, pct = x => x.serves ? Math.round(100 * x.first / x.serves) + ' %' : '–';
  const sc = s.history.map(h => s.f.games === 0 ? h.tb.join('-') : h.g.join('-')).join('  '); snd.applause(1);
  const rows = [['Points gagnés', x => x.points], ['Aces', x => x.aces], ['Doubles fautes', x => x.df], ['Premiers services', pct], ['Coups gagnants', x => x.winners], ['Fautes directes', x => x.errors], ['Service le plus rapide', x => Math.round(x.top) + ' km/h']];
  let next = '<button class="go" data-go="again">Revanche</button>', head = w === 0 ? 'Victoire' : 'Défaite';
  if (tour) { const t = tour; if (w === 0) { t.r++; if (t.r > 2) { head = 'Vous remportez le tournoi !'; dropTour(); next = ''; } else { advance(t); saveTour(t); next = '<button class="go" data-go="draw">Tour suivant</button>'; } } else { head = 'Éliminé en ' + ROUNDS[t.r].toLowerCase(); dropTour(); next = '<button class="go" data-go="tour">Nouveau tournoi</button>'; } }
  screen(`<div class="full"><h2>${head}</h2><p class="lead">${sc} · échange le plus long : ${M.longest} frappes</p><table class="st"><tr><th>${n(0)}</th><th></th><th>${n(1)}</th></tr>${rows.map(([l, f]) => `<tr><td>${f(a[0])}</td><td style="font-weight:400">${l}</td><td><b>${f(a[1])}</b></td></tr>`).join('')}</table><div class="btns">${next}<button class="sec" data-go="home">Menu</button></div></div>`, home, 'results');
}
// Tournament: eight players, three rounds, kept between sessions
const ROUNDS = ['Quart de finale', 'Demi-finale', 'Finale'], TC = [1, 3, 0];
const loadTour = () => { try { return JSON.parse(localStorage.getItem('ldf.tour')); } catch { return null; } }, saveTour = t => localStorage.setItem('ldf.tour', JSON.stringify(t)), dropTour = () => { localStorage.removeItem('ldf.tour'); tour = null; };
function newTour() { const o = PLAYERS.map((_, i) => i).filter(i => i !== cfg.me); for (let i = o.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [o[i], o[j]] = [o[j], o[i]]; } tour = { me: cfg.me, r: 0, fmt: cfg.fmt, lvl: cfg.lvl, rounds: [[cfg.me, ...o]] }; saveTour(tour); draw(); }
function advance(t) { const c = t.rounds.at(-1), st = i => { const p = PLAYERS[i]; return p.spd + p.pow + p.prec + p.srv + p.tch; }, n = [t.me]; for (let i = 2; i < c.length; i += 2) { const a = c[i], b = c[i + 1]; n.push(Math.random() < .5 + (st(a) - st(b)) * .6 ? a : b); } t.rounds.push(n); }
function draw() { const t = tour; cfg.me = t.me; if (!M?.demo || M.show) demo(); menuCam = 20; mode = 'menu'; const col = [0, 1, 2].map(r => `<div><b>${ROUNDS[r]}</b>${(t.rounds[r] || Array(8 >> r).fill(null)).map(i => `<p class="${i === t.me ? 'me' : ''}">${i === null ? '…' : t.rounds[r + 1] && !t.rounds[r + 1].includes(i) ? `<s>${PLAYERS[i].name}</s>` : PLAYERS[i].name}</p>`).join('')}</div>`).join('');
  screen(`<div class="full"><h2>Tournoi</h2><p class="lead">${ROUNDS[t.r]} contre ${PLAYERS[t.rounds[t.r][1]].name}, ${COURTS[TC[t.r]].name}</p><div class="draw">${col}</div><div class="btns"><button class="go" data-go="tplay">Jouer</button><button class="sec" data-go="home">Menu</button><button class="sec" data-go="tdrop">Abandonner</button></div></div>`, home, 'draw'); }
function playTour() { const t = tour; play(false, { players: [PLAYERS[t.me], PLAYERS[t.rounds[t.r][1]]], level: LEVELS[Math.min(3, t.lvl + (t.r === 2 ? 1 : 0))], court: COURTS[TC[t.r]], format: FORMATS[Object.keys(FORMATS)[t.fmt]] }); }

const GO = {
  quick: () => setup('quick'), train: () => setup('train'), tour: () => { tour = loadTour(); tour ? draw() : setup('tour'); }, tplay: playTour, tdrop: () => { dropTour(); setup('tour'); }, draw: () => draw(),
  start: () => setupKind === 'tour' ? newTour() : play(setupKind === 'train'), home, back: () => back?.(), optback: () => optBack(), opts: () => { const b = scr === 'pause' ? () => { mode = 'play'; pause(); } : home; options(b); }, help: () => help(scr === 'pause' ? () => { mode = 'play'; pause(); } : home),
  resume, restart: () => tour ? playTour() : play(false), again: () => play(false),
};
const ACT = { cam: () => { cfg.cam = (cfg.cam + 1) % CAMS.length; save(); say(CAMS[cfg.cam].n, '', 700); }, pause, replay: () => openReplay(false), slow: () => openReplay(true), close: openClose, skip: () => { if (M.phase === 'over') pauseAfter = 0; } };
document.addEventListener('click', e => {
  snd.unlock(); const b = e.target.closest('button'); if (!b) return; const d = b.dataset; document.querySelectorAll('.nav').forEach(x => x.classList.remove('nav'));
  if (d.go) { snd.ui(true); GO[d.go](); } else if (d.inc) change(d.inc, 1); else if (d.dec) change(d.dec, -1); else if (d.act) ACT[d.act](); else if (d.rp) rpDo(d.rp);
});
addEventListener('pointerdown', e => { snd.unlock(); if (e.pointerType === 'touch') inp.pad = false; }, true);

// Directional focus for pads and keyboards
function nav(k) {
  const bs = [...document.querySelectorAll('#screen button')]; if (!bs.length) return false; let i = bs.findIndex(b => b.classList.contains('nav')); const cur = bs[i];
  if (k === 'ok') { if (!cur) return false; cur.click(); return true; }
  if (cur && (k === 'left' || k === 'right') && (cur.dataset.inc || cur.dataset.dec)) { change(cur.dataset.inc || cur.dataset.dec, k === 'right' ? 1 : -1); return true; }
  const st = bs.filter(b => !b.dataset.dec); let j = st.indexOf(cur); j = j < 0 ? 0 : clamp(j + (k === 'down' || k === 'right' ? 1 : -1), 0, st.length - 1); cur?.classList.remove('nav'); st[j].classList.add('nav'); st[j].scrollIntoView({ block: 'nearest' }); snd.ui(false); return true;
}
handlers.ui = (k, pad, stick) => {
  snd.unlock();
  if (mode === 'replay') { const m = { ok: 'play', back: 'quit', replay: 'quit', slow: 'quit', rb: 'slow', up: 'camb', down: 'cam', left: 'camb', right: 'cam' }[k]; if (ccView) { if (rp.shown || k === 'back') closeReplay(); } else if (m && !stick) rpDo(m); return true; }
  if (scr) { if (k === 'back') { back?.(); return true; } if (['up', 'down', 'left', 'right', 'ok'].includes(k)) return nav(k); if (k === 'pause' && scr === 'pause') resume(); return true; }
  if (mode !== 'play') return false; if (k === 'pause' || k === 'back' && !pad) { pause(); return true; } if (stick || !pad && ['up', 'down', 'left', 'right'].includes(k)) return false;
  if (k === 'cam' || k === 'right') { ACT.cam(); return true; } if (k === 'left') { cfg.cam = (cfg.cam + 3) % 5; ACT.cam(); return true; }
  if (M.phase === 'over') { if (k === 'replay') { openReplay(false); return true; } if (k === 'slow') { openReplay(true); return true; } if (k === 'close' || k === 'down') { openClose(); return true; } if (k === 'ok') { pauseAfter = 0; return true; } }
  return false;
};
handlers.press = t => { if (mode !== 'play') return; if (t === 'smash?') { if (M.p[0].plan?.over) M.press(0, 'flat'); return; } M.press(0, t); };
handlers.release = p => { if (mode === 'play') M.release(0, p); };
window.__nativePause = () => { snd.suspend(); if (mode === 'play') pause(); }; window.__nativeResume = () => snd.resume();
window.__nativeBack = () => { if (mode === 'replay') closeReplay(); else if (mode === 'play') pause(); else back?.(); };
document.addEventListener('visibilitychange', () => { if (document.hidden) window.__nativePause(); else snd.resume(); });
document.addEventListener('contextmenu', e => e.preventDefault());

// ================================================================= loop
let last = 0, slowF = 0, fastF = 0, time = 0;
function frame(ts) {
  requestAnimationFrame(frame); tick(Math.min(.05, (ts - last) / 1000 || .016)); last = ts;
}
function tick(dt) {
  time += dt; poll(); const H = $('#hud'); H.classList.toggle('pad', inp.pad || !inp.touch && !window.__forceTouch);
  // Keep the frame rate: drop resolution first.
  if (dt > .024) { slowF++; fastF = 0; } else { fastF++; slowF = Math.max(0, slowF - .5); } if (slowF > 50 && scale > .6) { scale -= .12; slowF = 0; resize(); } else if (fastF > 1500 && scale < 1) { scale = Math.min(1, scale + .06); fastF = 0; resize(); }
  if (mode === 'replay') tickReplay(dt);
  else if (M) {
    const run = mode === 'play' || mode === 'menu' && !M.show;
    if (run) {
      const p = M.p[0]; if (!M.demo) { p.stick.x = clamp(inp.x + inp.ax * .6, -1, 1); p.stick.y = clamp(inp.y + inp.ay * .6, -1, 1); if (!p.arm && !M.toss) { p.stick.x = inp.x; p.stick.y = inp.y; } p.sprint = inp.sprint; }
      acc += dt * (M.demo ? 1 : SPEEDS[cfg.speed]); while (acc >= DT) { acc -= DT; M.step(); if (M.o && !M.demo && (M.n = (M.n || 0) + 1) % 2 === 0) { rec.push(M.snap()); if (rec.length > 5400) rec.shift(); } }
      if (M.phase === 'over' && !M.o.practice || M.phase === 'over' && M.o.practice) { pauseAfter -= dt; if (pauseAfter <= 0) nextPoint(); }
    }
    if (!M) return;
    const s = M.snap(); if (M.show) { s.b = [Math.sin(time * .5) * .8, 1.45, menuCam === 21 ? 8 : -8]; for (const p of s.p) p.toss = -2; ballM.visible = trail.visible = blob.visible = false; } else ballM.visible = trail.visible = true;
    drawSnap(s, dt); if (M.show) blob.visible = false; aimCam(mode === 'menu' ? menuCam : mode === 'results' ? 20 : cfg.cam, s, dt, camSnap); camSnap = false;
    if (run && !M.demo) { const v = Math.hypot(s.p[0].vx, s.p[0].vz), q = Math.floor(s.p[0].ph / 1.05); if (q !== stepPh) { stepPh = q; if (v > 1.4) snd.step(M.o.court.surf, .03 + v * .012); } }
    const g = !M.demo && M.gauge(0), G = $('#gauge'); G.classList.toggle('on', !!g); if (g) { G.classList.toggle('serve', !!g.serve); G.firstElementChild.style.width = `calc(${g.v * 100}% - 4px)`; if (g.serve) G.lastElementChild.style.left = g.sweet * 100 + '%'; }
    if (ring.visible) ring.scale.setScalar(1 + Math.sin(time * 9) * .1);
  }
  cheer *= Math.exp(-dt * .55); venue?.tick(time, mode === 'play' || mode === 'replay' ? cheer : mode === 'results' ? .8 : .1); if (!window.__skipDraw) gl.render(venue.scene, cam);
}
bindTouch(document); resize(); setVenue(COURTS[0].id); home(); applyVol(); requestAnimationFrame(frame);
window.__game = { get M() { return M; }, get mode() { return mode; }, cfg, tick, play, setup, home, openReplay, openClose, side: (k = 1) => { cam.position.set(2.6 * k, 1.5, 8.8); cam.lookAt(0, 1.15, 11.8); cam.fov = 44; cam.updateProjectionMatrix(); gl.render(venue.scene, cam); }, info: () => gl.info.render, setCam: k => { cfg.cam = k; camSnap = true; }, PLAYERS };
