// Film strips of each stroke, to check the animation. usage: node tools/strokes.mjs <outdir>
process.env.KEEP = '1'; process.argv[3] = 'none'; const { pg, step } = await import('./shot.mjs'); const out = process.argv[2];
await pg.evaluate(() => { __game.cfg.me = 0; __game.cfg.op = 7; __game.cfg.court = 1; __game.play(); });
for (const [n, k, x, y, z, ty] of [['fh', 'fh', .8, 1, -.38, 'top'], ['bh', 'bh', -.78, 1, -.38, 'top'], ['slice', 'bh', -.78, .9, -.38, 'slice'], ['smash', 'smash', .22, 2.45, -.4, 'smash'], ['serve', 'serve', .22, 2.72, -.4, 'flat'], ['run', null]]) {
  await pg.evaluate(a => { const [n, k, x, y, z, ty] = a, G = __game, M = G.M, p = M.p[0]; M.step = () => { }; p.x = 0; p.z = 12; if (!M.o0) M.o0 = M.snap;
    window.__u = -.45; M.snap = () => { const s = M.o0.call(M), q = s.p[0]; q.x = n === 'run' ? __u * 4 : 0; q.z = 12; q.vx = n === 'run' ? 4.6 : 0; q.vz = n === 'run' ? -1 : 0; q.ph = n === 'run' ? __u * 5 + 3 : 0; q.prep = k ? 1 : 0; q.h = k === 'bh' ? -1 : k === 'smash' ? 2 : 1; q.toss = k === 'serve' ? __u + .98 : -2; q.split = 9; q.s = k && __u > -.2 ? { k, u: __u, x, y, z, ty } : null; s.b = k ? [x, y + (__u < 0 ? 0 : 0), 12 + z - Math.max(0, __u) * 25 + Math.min(0, __u) * 4] : [3, 1, 0]; return s; }; }, [n, k, x, y, z, ty]);
  await step(40, 1 / 60);
  await pg.evaluate(() => { document.querySelector('#hud').hidden = true; });
  const fr = []; for (const u of [-.4, -.2, -.1, 0, .06, .13, .32]) { await pg.evaluate(u => { window.__skipDraw = true; while (__u < u) { __u += 1 / 120; __game.tick(1 / 120); } }, u); fr.push(await pg.evaluate(() => { const g = document.querySelector('#gl'); __game.side?.(); const c = document.createElement('canvas'); c.width = 300; c.height = 330; c.getContext('2d').drawImage(g, g.width / 2 - g.height * .455, 0, g.height * .91, g.height, 0, 0, 300, 330); return c.toDataURL('image/png'); })); }
  const { writeFileSync } = await import('node:fs'); fr.forEach((d, i) => writeFileSync(`${out}/s_${n}_${i}.png`, Buffer.from(d.split(',')[1], 'base64')));
}
process.exit(0);
