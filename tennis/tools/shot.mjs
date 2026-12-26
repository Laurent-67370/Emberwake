// Drives the real page in Chromium and saves screenshots. usage: node tools/shot.mjs <outdir> [case...]
import { createRequire } from 'node:module'; import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const { chromium } = createRequire('/opt/')('playwright'); const root = path.resolve(import.meta.dirname, '..'), out = process.argv[2], only = process.argv.slice(3); fs.mkdirSync(out, { recursive: true });
const mime = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, r) => { const f = path.join(root, q.url === '/' ? 'index.html' : q.url.split('?')[0]); fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': mime[path.extname(f)] || 'text/plain' }); r.end(d); }); }).listen(0); const url = `http://localhost:${srv.address().port}/`;
const br = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const pg = await br.newPage({ viewport: { width: 1000, height: 460 }, hasTouch: true, isMobile: true }); pg.setDefaultTimeout(6000); const errs = []; pg.on('pageerror', e => errs.push(e.stack)); pg.on('console', m => m.type() === 'error' && errs.push(m.text()));
await pg.addInitScript(() => { window.requestAnimationFrame = () => 0; }); // frames are stepped by hand
await pg.goto(url); await pg.waitForFunction(() => window.__game);
const step = (n, dt = 1 / 60) => pg.evaluate(([n, dt]) => { window.__skipDraw = true; for (let i = 0; i < n; i++) { if (i === n - 1) window.__skipDraw = false; __game.tick(dt); } }, [n, dt]);
const snap = n => pg.screenshot({ path: `${out}/${n}.png` }), want = n => !only.length || only.includes(n);
const bot = (n, until) => pg.evaluate(([n, u]) => { const G = __game, f = new Function('M', 'return ' + u); for (let i = 0; i < n; i++) { window.__skipDraw = true; const M = G.M, p = M.p[0], inc = M.phase === 'rally' && M.last === 1; if (M.phase === 'serve' && M.score.server === 0) { if (!M.toss && M.phaseT > .6) M.press(0, 'flat'); else if (M.toss && M.phaseT > .78 && M.toss.rel === undefined) M.release(0); } else if (inc && !p.arm && !p.swing && M.t - M.pathT > .3) M.press(0, 'top'); G.tick(1 / 60); if (f(M)) { window.__skipDraw = false; G.tick(.0001); return i; } } window.__skipDraw = false; G.tick(.0001); return -1; }, [n, until]);
pg.on('pageerror', e => { console.log('ERREUR PAGE', e.stack); process.exitCode = 1; });
export { pg, step, snap, bot };
if (want('home')) { await step(4); await snap('home'); }
if (want('setup')) { await pg.click('[data-go=quick]'); await step(3); await snap('setup'); await pg.evaluate(() => __game.home()); }
for (const c of [0, 1, 2, 3, 4]) if (want('court' + c)) { await pg.evaluate(c => { __game.cfg.court = c; __game.cfg.me = c; __game.cfg.op = c + 1; __game.cfg.cam = 0; __game.play(); }, c); await step(3); await snap('court' + c); }
if (errs.length) { console.log('ERREURS', errs.slice(0, 5).join('\n')); process.exitCode = 1; } else console.log('aucune erreur JS');
if (!process.env.KEEP) { await br.close(); srv.close(); }
