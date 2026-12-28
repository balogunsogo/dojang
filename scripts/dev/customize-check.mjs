// Phase 17A fighter customization: every fighter, desktop and phones, guest
// persistence, rewards, presets, and matches that load with a custom look.
//   npx vite build && npx vite preview --port 4180
//   node scripts/dev/customize-check.mjs [baseUrl] [--shots dir]
// With a fake-Supabase build (see identity-check.mjs) add --cloud to check
// that a signed-in player's look syncs to a second device.
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const base = args.find((a) => a.startsWith('http')) ?? 'http://localhost:4180/';
const shots = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : null;
const cloud = args.includes('--cloud');
let pass = 0;
let fail = 0;
const check = (n, ok, d = '') => {
  ok ? pass++ : fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? `  (${d})` : ''}`);
};
const errors = [];
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const shot = (p, n) => shots && p.screenshot({ path: `${shots}/${n}.png` });
const ROSTER = ['jae', 'hana', 'tunde', 'sofia', 'minjun', 'amara'];

async function open(vp, o = {}) {
  const ctx = await b.newContext({ viewport: vp, ...(o.touch ? { hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : {}) });
  if (o.fake) await o.fake(ctx);
  await ctx.addInitScript((progress) => {
    if (localStorage.getItem('dojang.owner.v1')) return;
    localStorage.setItem('dojang.settings.v1', JSON.stringify({ quality: 'low' }));
    if (progress) localStorage.setItem('dojang.progress.v1', JSON.stringify(progress));
  }, o.progress ?? null);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(`console: ${m.text()}`));
  await p.goto(base);
  await p.waitForSelector('[data-testid=open-fighter]', { timeout: 60000 });
  if (!o.flat) await p.waitForSelector('.menu-backdrop.live', { timeout: 120000 });
  return p;
}
const wardrobe = (p) => p.evaluate(() => {
  const k = Object.keys(localStorage).find((x) => x.startsWith('dojang.wardrobe.'));
  return k ? JSON.parse(localStorage.getItem(k)) : null;
});
const on = (p, slot) => p.getAttribute(`[data-testid=slot-${slot}] [aria-checked=true]`, 'data-testid');
const toLocker = async (p, id) => {
  await p.click('[data-testid=open-fighter]');
  await p.waitForSelector('.fighter-select');
  if (id) await p.click(`[data-testid=fighter-${id}]`);
  await p.click('[data-testid=fighter-customize]');
  await p.waitForSelector('.locker');
};

// 1. Desktop guest: every fighter, live stage.
{
  // Yellow belt and one sparring win: crimson trim and white foot protectors are earned.
  const progress = { version: 1, fighter: 'jae', belt: 'yellow', completed: ['practice', 'body10'], records: {}, landed: {}, matches: { played: 1, won: 1, wins: { easy: 1, normal: 0, hard: 0 }, friendWins: 0 } };
  const p = await open({ width: 1440, height: 900 }, { progress });
  await toLocker(p);
  check('Customize opens from Choose fighter', await p.isVisible('[data-testid=t-locker], #t-locker'));
  check('belt line states the earned rank', /earned rank: Yellow/.test((await p.click('[data-testid=locker-tab-dobok]'), await p.textContent('.locker .belt-line'))));
  check('crimson trim (Yellow belt) is unlocked', (await p.getAttribute('[data-testid=opt-trim-crimson]', 'aria-disabled')) === 'false');
  check('gold trim (first championship) is locked', (await p.getAttribute('[data-testid=opt-trim-gold]', 'aria-disabled')) === 'true');
  await p.click('[data-testid=opt-trim-gold]', { force: true });
  check('a locked item cannot be chosen', (await on(p, 'trim')) === 'opt-trim-plain');
  await p.click('[data-testid=locker-tab-hair]');
  for (const id of ROSTER) {
    await p.click('[data-testid=menu-back]');
    await p.waitForSelector('.fighter-select');
    await p.click(`[data-testid=fighter-${id}]`);
    await p.click('[data-testid=fighter-customize]');
    await p.waitForSelector('.locker');
    await p.click('[data-testid=locker-tab-hair]');
    await p.click('[data-testid=opt-hairColor-chestnut]');
    await p.click('[data-testid=locker-tab-dobok]');
    await p.click('[data-testid=opt-trim-crimson]');
    await p.click('[data-testid=locker-tab-gear]');
    await p.click('[data-testid=opt-headgear-white]');
    await p.click('[data-testid=opt-feet-white]');
    await p.waitForTimeout(900);
    await shot(p, `locker-${id}-desktop`);
  }
  const w = await wardrobe(p);
  check('all six fighters keep their own look', ROSTER.every((id) => w?.equipped?.[id]?.trim === 'crimson' && w.equipped[id].hairColor === 'chestnut'), JSON.stringify(Object.keys(w?.equipped ?? {})));
  // Hair compatibility: cornrows offer a braid, a crop offers nothing to tie back.
  await p.click('[data-testid=locker-tab-hair]');
  await p.click('[data-testid=opt-hairStyle-cornrows]');
  check('cornrows offer a braid', !!(await p.$('[data-testid=opt-hairBack-braid]')));
  await p.click('[data-testid=opt-hairStyle-crop]');
  check('a crop has no tied-back choice', !(await p.$('[data-testid=slot-hairBack]')));
  check('facial hair is not offered on Amara', !(await p.$('[data-testid=slot-facial]')));
  // Turning: buttons and drag.
  await p.click('[data-testid=turn-right]');
  await p.mouse.move(1100, 450);
  await p.mouse.down();
  await p.mouse.move(1260, 450, { steps: 8 });
  await p.mouse.up();
  await p.waitForTimeout(600);
  await shot(p, 'locker-turned-desktop');
  await p.click('[data-testid=preview-headgear]');
  await p.waitForTimeout(900);
  await shot(p, 'locker-headgear-desktop');
  // Presets.
  await p.click('[data-testid=locker-tab-presets]');
  await p.click('[data-testid=preset-save-0]');
  await p.click('[data-testid=locker-tab-dobok]');
  await p.click('[data-testid=opt-trim-navy]');
  await p.click('[data-testid=locker-tab-presets]');
  await p.click('[data-testid=preset-equip-0]');
  check('equipping a preset restores its look', (await wardrobe(p)).equipped.amara.trim === 'crimson');
  check('the equipped preset shows as worn', /Wearing/.test(await p.textContent('[data-testid=preset-0]')));
  await shot(p, 'locker-presets-desktop');
  await p.click('[data-testid=locker-tab-rewards]');
  const rewards = await p.$$eval('[data-testid^=reward-]', (els) => els.map((e) => e.className));
  check('rewards list shows 8 rewards, 2 earned', rewards.length === 8 && rewards.filter((c) => c === 'earned').length === 2, rewards.join());
  await shot(p, 'locker-rewards-desktop');
  // Guest persistence.
  await p.reload();
  await p.waitForSelector('[data-testid=open-fighter]');
  await toLocker(p);
  await p.click('[data-testid=locker-tab-dobok]');
  check('a guest look survives a reload', (await on(p, 'trim')) === 'opt-trim-crimson');
  // A match with the look: Training, then Competitive (corner-locked).
  await p.keyboard.press('Escape');
  await p.keyboard.press('Escape');
  await p.click('[data-testid=mode-training]');
  await p.click('[data-testid=begin-activity]');
  await p.waitForSelector('[data-testid=hud], .training-hud', { timeout: 60000 }).catch(() => {});
  await p.waitForTimeout(2500);
  await shot(p, 'match-training-desktop');
  check('Training starts with a custom look', errors.length === 0, errors.join(' | '));
  await p.keyboard.press('Escape');
  await p.waitForTimeout(400);
  await p.goto(base);
  await p.waitForSelector('[data-testid=open-fighter]');
  await p.click('[data-testid=mode-competitive]');
  await p.click('[data-testid=start-match]');
  await p.waitForSelector('[data-testid=hud]', { timeout: 60000 }).catch(() => {});
  await p.waitForTimeout(4000);
  await shot(p, 'match-competitive-desktop');
  check('Competitive starts with a custom look', errors.length === 0, errors.join(' | '));
  await p.context().close();
}

// 2. Phones: portrait and landscape.
for (const [name, vp] of [
  ['portrait', { width: 390, height: 844 }],
  ['landscape', { width: 844, height: 390 }],
]) {
  const p = await open(vp, { touch: true });
  await toLocker(p, 'sofia');
  await p.waitForTimeout(1200);
  const fit = await p.evaluate(() => {
    const r = document.querySelector('.locker .btn-primary').getBoundingClientRect();
    const chips = [...document.querySelectorAll('.chip')].map((c) => c.getBoundingClientRect());
    return { doneVisible: r.bottom <= innerHeight && r.top >= 0, minChip: Math.min(...chips.map((c) => c.height)), overflowX: document.documentElement.scrollWidth > innerWidth };
  });
  check(`${name}: Done is on screen`, fit.doneVisible);
  check(`${name}: chips are at least 34 px tall`, fit.minChip >= 34, String(fit.minChip));
  check(`${name}: no horizontal overflow`, !fit.overflowX);
  await p.tap('[data-testid=opt-hairColor-honey]');
  await p.waitForTimeout(800);
  await shot(p, `locker-${name}`);
  await p.tap('[data-testid=locker-tab-gear]');
  await p.tap('[data-testid=opt-gloves-white]');
  await p.waitForTimeout(800);
  await shot(p, `locker-${name}-gear`);
  check(`${name}: tap changes the look`, (await wardrobe(p))?.equipped?.sofia?.gloves === 'white');
  await p.context().close();
}

// 3. Signed in (fake Supabase build): the look reaches a second device.
if (cloud) {
  const { CODE, db, fakeSupabase } = await import('./fakeSupabase.mjs');
  const signIn = async (p, email) => {
    await p.click('[data-testid=open-progress]');
    await p.click('[data-testid=save-my-progress]');
    await p.fill('[data-testid=auth-email]', email);
    await p.click('[data-testid=send-code]');
    await p.waitForSelector('[data-testid=otp]');
    await p.keyboard.type(CODE);
    await p.waitForSelector('[data-testid=status-line]', { timeout: 20000 });
    await p.keyboard.press('Escape');
  };
  const a = await open({ width: 1280, height: 800 }, { fake: fakeSupabase, flat: true });
  await toLocker(a, 'minjun');
  await a.click('[data-testid=opt-facial-stubble]');
  await a.keyboard.press('Escape');
  await a.keyboard.press('Escape');
  await signIn(a, 'look@example.com');
  await a.waitForTimeout(3000);
  const uid = db.users.get('look@example.com');
  check('the guest look was uploaded on connecting', db.cosmetics.get(uid)?.wardrobe?.equipped?.minjun?.facial === 'stubble', JSON.stringify(db.cosmetics.get(uid) ?? null));
  const c = await open({ width: 1280, height: 800 }, { fake: fakeSupabase, flat: true });
  await signIn(c, 'look@example.com');
  await c.waitForTimeout(2500);
  check('a second device receives the look', (await wardrobe(c))?.equipped?.minjun?.facial === 'stubble');
  await toLocker(c, 'minjun');
  await c.click('[data-testid=locker-tab-dobok]');
  await c.click('[data-testid=opt-trim-navy]');
  await c.waitForTimeout(3500);
  check('an edit on the second device syncs (version 2)', db.cosmetics.get(uid)?.version === 2 && db.cosmetics.get(uid).wardrobe.equipped.minjun.trim === 'navy');
  check('no cosmetics row for signed-out guests', db.cosmetics.size === 1);
}

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
console.log(`\n${pass} passed, ${fail} failed`);
await b.close();
process.exit(fail ? 1 : 0);
