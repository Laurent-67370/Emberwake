// Plays through the real page: rally, replay, close call, result, tournament, options. usage: node tools/e2e.mjs <outdir>
process.env.KEEP = '1'; process.argv[3] = 'none'; const { pg, step, snap, bot } = await import('./shot.mjs'); import assert from 'node:assert';
const ev = (f, a) => pg.evaluate(f, a), text = s => pg.textContent(s), part = process.argv[4] || 'all', on = p => part === 'all' || part === p;
if (on('match')) {
  await ev(() => { Object.assign(__game.cfg, { court: 0, me: 0, op: 7, cam: 0, lvl: 1, fmt: 3 }); __game.play(); });
  assert(await bot(6000, "M.rally >= 4 && M.last === 1 && M.ball.z > 2") >= 0); await snap('rally_tv');
  for (const [i, n] of ['', 'dos', 'ras', 'epaule', 'haute'].entries()) if (i) { await ev(k => __game.setCam(k), i); await bot(3, 'false'); await snap('rally_' + n); }
  await ev(() => __game.setCam(0));
  assert(await bot(9000, "M.phase === 'over' && M.end.kind === 'point' && M.phaseT > .6") >= 0); await snap('point');
  await pg.click('[data-act=replay]'); await step(70); await snap('replay'); await pg.click('[data-rp=cam]'); await step(30); await snap('replay2'); await pg.click('[data-rp=quit]'); await step(3); assert.equal(await ev(() => __game.mode), 'play');
  assert(await bot(40000, "M.phase === 'over' && M.end.close && M.end.kind === 'point' && M.phaseT > .3") >= 0); await pg.click('[data-act=close]'); await step(190); await snap('close'); assert.match(await text('#replay'), /BONNE|FAUTE/); await step(260); assert.equal(await ev(() => __game.mode), 'play', 'close call ends');
  // touch: drag the stick, hold a stroke
  await bot(3000, "M.phase === 'serve' && M.score.server === 0 && !M.toss && M.phaseT > .4");
  await ev(() => { const b = document.querySelector('[data-shot=flat]'), z = document.querySelector('#stickzone'); z.setPointerCapture = b.setPointerCapture = () => { }; const e = (el, t, id, x, y) => el.dispatchEvent(new PointerEvent(t, { pointerId: id, clientX: x, clientY: y, pointerType: 'touch', bubbles: true, cancelable: true })); window.__e = e; e(z, 'pointerdown', 5, 150, 330); e(z, 'pointermove', 5, 190, 300); e(b, 'pointerdown', 6, 0, 0); });
  await step(30); assert(await ev(() => !!__game.M.toss && __game.M.p[0].stick.x > .3), 'touch serve'); await snap('serve'); await step(17); await ev(() => { __e(document.querySelector('[data-shot=flat]'), 'pointerup', 6, 0, 0); __e(document.querySelector('#stickzone'), 'pointerup', 5, 0, 0); }); await step(30); assert.equal(await ev(() => __game.M.phase !== 'serve'), true, 'served');
  await pg.click('[data-act=pause]'); await step(2); await snap('pause'); await pg.click('[data-go=opts]'); await step(2); await snap('opts'); await pg.click('[data-inc=timing]'); await pg.click('[data-dec=timing]'); await pg.click('[data-go=optback]'); await pg.click('[data-go=resume]');
  // Android gamepad bridge
  await bot(3000, "M.phase === 'rally' && M.last === 1"); await ev(() => { __nativePad(.9, 0, 0, 0, 1, 0); }); await step(4); assert(await ev(() => __game.M.p[0].vx > .3 && __game.M.p[0].sprint), 'pad sprint'); await ev(() => { __nativeKey('x', true); }); assert.equal(await ev(() => __game.M.p[0].arm?.type || 'busy') !== undefined, true); await ev(() => { __nativePad(0, 0, 0, 0, 0, 0); __nativeKey('x', false); });
  assert(await ev(() => { const G = __game, S = G.M.score; while (S.winner < 0) S.point(0); return true; })); await bot(6000, "M.phase === 'over'"); await step(400); await snap('results'); assert.equal(await ev(() => __game.mode), 'results');
}
if (on('menus')) {
  await ev(() => { localStorage.clear(); __game.cfg.fmt = 0; __game.home(); }); await step(3); await pg.click('[data-go=tour]'); await step(3); await snap('tour0'); await pg.click('[data-go=start]'); await step(3); await snap('draw'); await pg.click('[data-go=tplay]'); await step(5);
  await ev(() => { const S = __game.M.score; while (S.winner < 0) S.point(0); }); await bot(6000, "M.phase === 'over'"); await step(400); assert.match(await text('#screen'), /Tour suivant/); await pg.click('[data-go=draw]'); await step(3); assert.match(await text('#screen'), /Demi-finale contre/);
  await pg.click('[data-go=home]'); await step(3); await pg.click('[data-go=help]'); await step(1); await snap('help'); await pg.click('[data-go=back]'); await pg.click('[data-go=train]'); await step(3); await pg.click('[data-go=start]'); assert(await bot(4000, 'M.count >= 3') >= 0); await snap('train'); await ev(() => { __game.cfg.court = 0; __game.play(); }); await step(2); console.log('arène', JSON.stringify(await ev(() => __game.info())));
  await ev(() => __nativeBack()); assert.equal(await ev(() => __game.mode), 'pause'); await ev(() => __nativeBack()); assert.equal(await ev(() => __game.mode), 'play');
  console.log('draw calls', JSON.stringify(await ev(() => __game.info())));
}
console.log('E2E OK', part); process.exit(0);
