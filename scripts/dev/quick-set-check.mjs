// Usage: node scripts/dev/quick-set-check.mjs http://localhost:4173/
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const base = process.argv[2] ?? 'http://localhost:4173/';
const browser = await chromium.launch();
const errors = [];
async function match(touch, settings = {}, couch = false) {
  const p = await browser.newPage({ hasTouch: touch, isMobile: touch, viewport: touch ? {width: 844, height: 390} : {width: 1200, height: 680} });
  p.on('pageerror', e => errors.push(e.message));
  await p.addInitScript(s => {
    localStorage.setItem('dojang.settings.v1', JSON.stringify({quality: 'low', menuScene: false, selectedKick: 'front', ...s}));
    const pad = { connected: true, index: 0, id: 'DualSense', axes: [0,0,0,0], buttons: Array.from({length:17}, () => ({pressed:false})) };
    navigator.getGamepads = () => [pad];
    window.pad = pad;
  }, settings);
  await p.goto(base + (couch ? '?nomenu3d' : '?start=normal&ai=off&nomenu3d'));
  if (couch) {
    await p.getByTestId('mode-friend').click();
    await p.getByTestId('start-couch').click();
  }
  await p.getByTestId(touch ? 'set-switch' : 'set-p1').waitFor({timeout:60000});
  return p;
}
const expectSet = async (p, id) => {
  await p.waitForFunction(id => window.__dojang.input.techniqueSet === id, id, {timeout:5000});
  assert.equal(await p.evaluate(() => JSON.parse(localStorage.getItem('dojang.settings.v1')).techniqueSet ?? 'core'), 'core');
};
async function phone(classic) {
  const p = await match(true, {controlScheme: classic ? 'classic' : 'compact', leftHanded: classic});
  const pill = p.getByTestId('set-switch');
  const rect = await pill.boundingBox();
  assert.equal(rect.x < 422, classic);
  await pill.tap();
  await expectSet(p, 'precision');
  assert.equal(await p.locator(classic ? '.b-front .l' : '.kick-main .l').innerText(), 'Axe');
  const cdp = await p.context().newCDPSession(p);
  const touch = async (type,x,y) => cdp.send('Input.dispatchTouchEvent', {type, touchPoints: x == null ? [] : [{id: 1, x, y}]});
  const x = rect.x + rect.width/2, y = rect.y + rect.height/2;
  for (const [dx, next] of [[-42, 'core'], [42, 'precision']]) {
    await touch('touchStart',x,y);
    await touch('touchMove',x+dx,y);
    await touch('touchEnd');
    await expectSet(p,next);
  }
  await touch('touchStart',x,y);
  const choice = p.locator('[data-choice=rotation]');
  await choice.waitFor({timeout:5000});
  const target = await choice.boundingBox();
  await touch('touchMove',target.x+20,target.y+20);
  await touch('touchEnd');
  await expectSet(p,'rotation');
  await touch('touchStart',x,y);
  await choice.waitFor({timeout:5000});
  await touch('touchCancel');
  await expectSet(p,'rotation');
  await choice.waitFor({state:'hidden'});
  if (process.env.SHOTS) await p.screenshot({path: process.env.SHOTS + (classic ? '/classic.png' : '/compact.png')});
  if (!classic) {
    const kick = p.getByTestId('kick-main');
    const b = await kick.boundingBox();
    await touch('touchStart',b.x+42,b.y+42);
    await p.getByTestId('kick-wheel').locator('.wheel-item').first().waitFor();
    assert.equal(await pill.isVisible(),false);
    await p.keyboard.press('Digit2');
    assert.match(await kick.innerText(),/Tornado/);
    await touch('touchEnd');
    await expectSet(p,'precision');
    assert.match(await kick.innerText(),/Axe/);
  }
  await p.locator('.t-pause').dispatchEvent('pointerdown');
  await p.getByTestId('pause-settings').click();
  const settings = p.getByTestId('settings-panel');
  await settings.waitFor();
  assert.ok(await settings.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  if (process.env.SHOTS) await p.screenshot({path:process.env.SHOTS+'/settings.png'});
  await p.close();
  console.log('PASS',classic ? 'Classic left-handed' : 'Compact and kick wheel');
}
try {
  // Stop the test clock at contact so remote browser latency cannot move the
  // second tap out of the legal window. Neither attack nor its timing is injected.
  const d = await match(true, {selectedKick:'back'});
  await d.waitForFunction(() => window.__dojang.session.world.phase === 'fight');
  await d.keyboard.press('Digit4');
  await d.evaluate(() => {
    const session = window.__dojang.session;
    const frame = session.frame.bind(session);
    session.frame = dt => {
      const f = session.world.fighters[0];
      if (!window.releaseClock && f.attack?.move.id === 'round' && f.stateTick >= 11) return;
      frame(Math.min(dt, 1/60));
    };
  });
  await d.getByTestId('kick-main').tap();
  await d.waitForFunction(() => {
    const f = window.__dojang.session.world.fighters[0];
    return f.attack?.move.id === 'round' && f.stateTick >= 11;
  });
  await d.getByTestId('set-switch').tap();
  await expectSet(d,'core');
  await d.getByTestId('kick-main').tap();
  await d.evaluate(() => {window.releaseClock = true});
  await d.waitForFunction(() => window.__dojang.session.world.fighters[0].attack?.move.id === 'doubleRound');
  await d.close();
  console.log('PASS double roundhouse after changing sets at contact');
  await phone(false);
  await phone(true);
  const p = await match(false);
  await p.keyboard.down('Space');
  await p.keyboard.press('Digit3');
  await expectSet(p,'rotation');
  assert.ok(await p.evaluate(() => window.__dojang.input.poll().guard));
  await p.keyboard.up('Space');
  await p.keyboard.press('r');
  await expectSet(p,'combination');
  await p.locator('.set-bindings').waitFor();
  assert.match(await p.locator('.set-bindings').textContent(), /Double/);
  if (process.env.SHOTS) await p.screenshot({path:process.env.SHOTS+'/keys.png'});
  await p.evaluate(() => {window.pad.buttons[8].pressed=true; window.pad.axes[2]=1;});
  await p.locator('.set-help').waitFor();
  assert.match(await p.locator('.set-tag').innerText(),/Precision/);
  await p.evaluate(() => {window.pad.buttons[8].pressed=false; window.pad.axes[2]=0;});
  await expectSet(p,'precision');
  await p.keyboard.press('Escape');
  await p.getByTestId('pause-settings').waitFor();
  await p.keyboard.press('Digit4');
  await expectSet(p,'precision');
  await p.close();
  console.log('PASS keyboard, guard, controller selection and pause');
  const c = await match(false, {}, true);
  await c.keyboard.press('Digit4');
  await c.keyboard.press('Digit8');
  await expectSet(c,'combination');
  assert.match(await c.getByTestId('set-p2').innerText(),/Precision/);
  await c.close();
  console.log('PASS independent couch sets');
  assert.deepEqual(errors,[]);
} finally { await browser.close(); }
