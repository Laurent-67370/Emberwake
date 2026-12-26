// Headless checks: physics, scoring, and AI-v-AI matches for balance.
import assert from 'node:assert';
import { solveShot, predict, SURFACES, COURT } from '../src/physics.js';
import { Score, FORMATS } from '../src/rules.js';
import { Match } from '../src/match.js';
import { PLAYERS, COURTS, LEVELS } from '../src/data.js';

let seed = 7; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

// 1. The solver lands where it was asked to.
for (const o of [{ mode: 'drive', speed: 30, clear: .2, top: 100 }, { mode: 'drive', speed: 27, clear: .6, top: 290 }, { mode: 'drive', speed: 20, clear: .2, top: -180 }, { mode: 'arc', el: .9, top: 100 }, { mode: 'drive', speed: 48, clear: .06, side: 200 }]) {
  const serve = o.speed === 48, p = { x: 1.5, y: serve ? 2.75 : 1, z: 12 }, tz = serve ? -5.6 : -9.5, b = solveShot(p, -2.5, tz, o);
  const l = predict(b, SURFACES.hard).find(s => s.b === 1);
  assert(Math.hypot(l.x + 2.5, l.z - tz) < .45, JSON.stringify([o, l]));
}
// 2. Scoring.
let s = new Score(FORMATS.set, 0);
for (let i = 0; i < 24; i++) s.point(0); assert.equal(s.winner, 0); assert.deepEqual(s.history[0].g, [6, 0]);
s = new Score(FORMATS.set, 0); for (let g = 0; g < 12; g++) for (let i = 0; i < 4; i++) s.point(g % 2);
assert(s.tb && s.server === 0); s.point(0); assert.equal(s.server, 1); s.point(0); assert.equal(s.server, 1); s.point(0); assert.equal(s.server, 0);
s = new Score(FORMATS.set, 0); for (const w of [0, 0, 0, 1, 1, 1]) s.point(w); assert.equal(s.label(0), '40'); s.point(1); assert.equal(s.label(1), 'AV'); assert.equal(s.big().kind, 'Balle de break'); s.point(0); assert.equal(s.label(1), '40');

// 3. Matches.
export function play(a, b, level, court, n = 1, human) {
  const T = { pts: 0, shots: 0, whys: {}, wins: [0, 0], time: 0, aces: 0, df: 0, first: 0, serves: 0, held: 0, stuck: 0 };
  for (let k = 0; k < n; k++) {
    let over = false;
    const m = new Match({ players: [a, b], human: [!!human, false], level, court, format: FORMATS.court, rnd, on: (e, d) => {
      if (e === 'end' && d.kind === 'point') { T.pts++; T.shots += d.rally; T.whys[d.why] = (T.whys[d.why] || 0) + 1; }
    } });
    let i = 0; for (; i < 120 * 1500 && m.score.winner < 0; i++) { if (human) human(m); m.step(); if (m.phase === 'over' && m.phaseT > .6) m.next(); }
    if (m.score.winner < 0) T.stuck++; else T.wins[m.score.winner]++;
    T.time += m.t; for (const x of m.stats) { T.aces += x.aces; T.df += x.df; T.first += x.first; T.serves += x.serves; }
    for (const p of m.p) assert(Number.isFinite(p.x + p.z));
  }
  T.rally = +(T.shots / T.pts).toFixed(1); T.firstPct = Math.round(100 * T.first / T.serves); return T;
}
if (process.argv[1].endsWith('sim.mjs')) {
  const part = process.argv[2] || 'all', on = p => part === 'all' || part === p;
  if (on('ia')) LEVELS.forEach((L, i) => console.log('IA/IA', L.name, JSON.stringify(play(PLAYERS[0], PLAYERS[7], L, COURTS[0], 6))));
  if (on('courts')) COURTS.forEach(c => console.log(c.name, JSON.stringify(play(PLAYERS[2], PLAYERS[1], LEVELS[2], c, 5))));
  // A simple human: holds a stroke as soon as the ball leaves, aims at random, lets the assist run.
  const bot = hold => m => {
    const p = m.p[0], inc = m.phase === 'rally' && m.last === 1;
    if (m.phase === 'serve' && m.score.server === 0) { if (!m.toss && m.phaseT > .6) { m.press(0, m.second ? 'top' : 'flat'); p.stick = { x: rnd() - .5, y: 0 }; } else if (m.toss && m.phaseT > .78 + (rnd() - .5) * .1) m.release(0); }
    else if (inc && !p.arm && !p.swing && m.t - m.pathT > .3) { m.press(0, rnd() < .6 ? 'top' : 'flat'); p.stick = { x: (rnd() * 2 - 1) * .8, y: rnd() * .6 }; }
    else if (p.arm && !p.arm.released && m.t - p.arm.t > hold) m.release(0);
    if (!inc) p.stick = { x: 0, y: 0 };
  };
  if (on('humain')) LEVELS.forEach(L => console.log('Humain simulé /', L.name, JSON.stringify(play(PLAYERS[0], PLAYERS[2], L, COURTS[0], 14, bot(.45)))));
  console.log('OK');
}
