// Phase 16A: the Precision technique set on touch (wheel labels, Kick button,
// the technique that reaches the simulation, classic buttons) and the
// Technique set setting; Rotation (16B) and Combination (16C). Usage: node scripts/dev/technique-set-check.mjs [baseUrl] [outDir]
import { chromium } from 'playwright';

const base = process.argv[2] ?? 'http://localhost:4173/';
const out = process.argv[3] ?? '.';
let pass = 0;
let fail = 0;
const check = (name, ok, detail = '') => {
  ok ? pass++ : fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};
const b = await chromium.launch();
const open = async (settings) => {
  const ctx = await b.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.addInitScript((s) => localStorage.setItem('dojang.settings.v1', JSON.stringify({ quality: 'low', menuScene: false, ...s })), settings);
  const p = await ctx.newPage();
  await p.goto(base + '?start=normal&ai=off&nomenu3d');
  await p.waitForSelector('[data-testid=touch-controls]', { timeout: 60000 });
  await p.waitForFunction(() => window.__dojang?.session?.world.phase === 'fight', null, { timeout: 30000 });
  return { ctx, p };
};
const moveOf = (p) => p.evaluate(() => window.__dojang.session.world.fighters[0].attack?.move.id ?? null);

// Compact: Precision with the Front slot selected throws an axe kick.
{
  const { ctx, p } = await open({ techniqueSet: 'precision', selectedKick: 'front' });
  const label = await p.locator('[data-testid=kick-main] .l').textContent();
  check('Kick button shows the set’s technique', label === 'Axe', label);
  const box = await p.locator('[data-testid=kick-main]').boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const cdp = await ctx.newCDPSession(p);
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
  await touch('touchStart', [{ x, y, id: 1 }]);
  await touch('touchEnd', []);
  await p.waitForTimeout(80);
  check('tapping Kick throws the axe kick', (await moveOf(p)) === 'axe');
  await p.waitForTimeout(1500);
  await touch('touchStart', [{ x, y, id: 2 }]);
  await p.waitForTimeout(700);
  const items = await p.$$eval('[data-testid=kick-wheel] .wheel-item .l', (els) => els.map((e) => e.textContent));
  check('wheel lists the Precision techniques', ['Push', 'L·Round', 'L·Axe', 'Axe', 'Round', 'Hook', 'Twist'].every((l) => items.includes(l)), items.join(' '));
  await p.screenshot({ path: `${out}/precision-wheel.png` });
  await touch('touchEnd', []);
  await ctx.close();
}
// Classic: the buttons follow the set; Core keeps its original labels.
{
  const { ctx, p } = await open({ techniqueSet: 'precision', controlScheme: 'classic' });
  const labels = await p.$$eval('.cluster.classic .tb .l', (els) => els.map((e) => e.textContent));
  check('classic buttons show Axe / Round / Hook / Twist', ['Axe', 'Round', 'Hook', 'Twist'].every((l) => labels.includes(l)), labels.join(' '));
  const sb = await p.locator('.b-side').boundingBox();
  const cdp = await ctx.newCDPSession(p);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: sb.x + sb.width / 2, y: sb.y + sb.height / 2, id: 1 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await p.waitForTimeout(80);
  check('the Side button throws the hook kick', (await moveOf(p)) === 'hook');
  await p.screenshot({ path: `${out}/precision-classic.png` });
  await ctx.close();
}
{
  const { ctx, p } = await open({ controlScheme: 'classic' });
  const labels = await p.$$eval('.cluster.classic .tb .l', (els) => els.map((e) => e.textContent));
  check('Core classic labels are unchanged', ['Front', 'Round', 'Side', 'Back'].every((l) => labels.includes(l)), labels.join(' '));
  // The setting, from the pause menu.
  await p.locator('.t-pause').dispatchEvent('pointerdown');
  await p.locator('[data-testid=pause-settings]').click();
  await p.waitForSelector('[data-testid=technique-set-precision]', { timeout: 10000 });
  await p.locator('[data-testid=technique-set-precision]').click();
  await p.waitForTimeout(100);
  const saved = await p.evaluate(() => JSON.parse(localStorage.getItem('dojang.settings.v1')).techniqueSet);
  check('choosing Precision in Settings saves it', saved === 'precision', saved);
  await p.locator('[data-testid=technique-set-precision]').scrollIntoViewIfNeeded();
  await p.screenshot({ path: `${out}/technique-set-setting.png` });
  await ctx.close();
}
// Phase 16B: Rotation on compact touch: the Kick button throws a tornado that leaves the mat.
{
  const { ctx, p } = await open({ techniqueSet: 'rotation', selectedKick: 'front' });
  const label = await p.locator('[data-testid=kick-main] .l').textContent();
  check('Rotation: Kick button shows Tornado', label === 'Tornado', label);
  await p.evaluate(() => {
    const w = window.__dojang.session.world;
    w.fighters[0].x = 0;
    w.fighters[0].z = -0.55;
    w.fighters[1].x = 0;
    w.fighters[1].z = 0.5;
  });
  const box = await p.locator('[data-testid=kick-main]').boundingBox();
  const cdp = await ctx.newCDPSession(p);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2, id: 1 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await p.waitForFunction(() => window.__dojang.session.world.fighters[0].lift > 0.25, null, { timeout: 3000 });
  check('Rotation: tapping Kick throws the tornado (airborne)', (await moveOf(p)) === 'tornado');
  await p.screenshot({ path: `${out}/rotation-tornado.png` });
  await p.waitForTimeout(1500);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2, id: 2 }] });
  await p.waitForTimeout(700);
  const items = await p.$$eval('[data-testid=kick-wheel] .wheel-item .l', (els) => els.map((e) => e.textContent));
  check('Rotation: wheel lists Tornado / Round / S·Hook / J·Back', ['Tornado', 'Round', 'S·Hook', 'J·Back'].every((l) => items.includes(l)), items.join(' '));
  await p.screenshot({ path: `${out}/rotation-wheel.png` });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await ctx.close();
}
// Phase 16C: Combination on compact touch. Double tap on the Kick button throws
// the double roundhouse (one tap: a roundhouse; a second tap as it lands: the
// second kick); the wheel and the classic buttons follow the set.
{
  const { ctx, p } = await open({ techniqueSet: 'combination', selectedKick: 'back' });
  const label = await p.locator('[data-testid=kick-main] .l').textContent();
  check('Combination: Kick button shows Double', label === 'Double', label);
  await p.evaluate(() => {
    const w = window.__dojang.session.world;
    w.fighters[0].x = 0;
    w.fighters[0].z = -0.5;
    w.fighters[1].x = 0;
    w.fighters[1].z = 0.55;
  });
  const box = await p.locator('[data-testid=kick-main]').boundingBox();
  const cdp = await ctx.newCDPSession(p);
  const tap = async (id) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2, id }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  await tap(1);
  await p.waitForFunction(() => window.__dojang.session.world.fighters[0].attack?.move.id === 'round', null, { timeout: 3000 });
  check('Combination: one tap throws a roundhouse', true);
  await p.waitForFunction(() => window.__dojang.session.world.fighters[0].stateTick >= 11, null, { timeout: 3000 });
  await tap(2);
  const second = await p
    .waitForFunction(() => window.__dojang.session.world.fighters[0].attack?.move.id === 'doubleRound', null, { timeout: 3000 })
    .then(() => true, () => false);
  check('Combination: a second tap as it lands throws the second kick', second);
  await p.screenshot({ path: `${out}/combination-double.png` });
  await p.waitForTimeout(1500);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2, id: 3 }] });
  await p.waitForTimeout(700);
  const items = await p.$$eval('[data-testid=kick-wheel] .wheel-item .l', (els) => els.map((e) => e.textContent));
  check('Combination: wheel lists Q·Mark / Round / Switch / Double / Skip', ['Q·Mark', 'Round', 'Switch', 'Double', 'Skip'].every((l) => items.includes(l)), items.join(' '));
  await p.screenshot({ path: `${out}/combination-wheel.png` });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await ctx.close();
}
{
  const { ctx, p } = await open({ techniqueSet: 'combination', controlScheme: 'classic' });
  const labels = await p.$$eval('.cluster.classic .tb .l', (els) => els.map((e) => e.textContent));
  check('Combination: classic buttons show Q·Mark / Round / Switch / Double', ['Q·Mark', 'Round', 'Switch', 'Double'].every((l) => labels.includes(l)), labels.join(' '));
  const sb = await p.locator('.b-side').boundingBox();
  const cdp = await ctx.newCDPSession(p);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: sb.x + sb.width / 2, y: sb.y + sb.height / 2, id: 1 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await p.waitForTimeout(80);
  check('Combination: the Side button throws the switch roundhouse', (await moveOf(p)) === 'switchRound');
  await p.waitForTimeout(150);
  const st = await p.evaluate(() => window.__dojang.session.world.fighters[0].stance);
  check('Combination: the switch roundhouse switches stance', st === 'southpaw', st);
  await p.screenshot({ path: `${out}/combination-classic.png` });
  await ctx.close();
}
await b.close();
console.log(`\n${pass}/${pass + fail} checks passed`);
process.exit(fail ? 1 : 0);
