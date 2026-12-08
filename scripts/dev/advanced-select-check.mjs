// Phase 15 Training selection check: the Advanced group, tier control and
// layouts at the handoff's six sizes (production build).
//   node scripts/dev/advanced-select-check.mjs [baseUrl] [--shots=dir]
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const base = args.find((a) => a.startsWith('http')) ?? 'http://localhost:4185/';
const shots = args.find((a) => a.startsWith('--shots='))?.slice(8);
let pass = 0;
let fail = 0;
const check = (name, ok, detail = '') => {
  ok ? pass++ : fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};
const CORE = ['practice', 'body10', 'head5', 'combo-front-round', 'combo-lead-rear', 'combo-side-back', 'alternate', 'block-counter', 'moving'];
const rec = (s) => ({ completions: 1, attempts: 1, bestAccuracy: 0, bestScore: s, bestTime: null, bestCombo: 0 });
const seed = { version: 1, fighter: 'jae', belt: 'blue', completed: [...CORE, 'react-defend/1'], records: { 'react-defend/1': rec(90) }, landed: {}, matches: { played: 0, won: 0, wins: {} } };
const b = await chromium.launch();
const errors = [];
const open = async (viewport, extra = {}) => {
  const ctx = await b.newContext({ viewport, ...extra });
  await ctx.addInitScript((s) => localStorage.setItem('dojang.progress.v1', JSON.stringify(s)), seed);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.stack || e.message));
  await p.goto(`${base}?nomenu3d`);
  await p.click('[data-testid=mode-training]');
  await p.waitForSelector('.training-select');
  await p.waitForTimeout(400);
  return p;
};
const sizes = [
  ['desktop', { width: 1440, height: 900 }],
  ['tablet', { width: 1024, height: 768 }],
  ['landscape', { width: 844, height: 390 }, true],
  ['landscape-small', { width: 740, height: 360 }, true],
  ['portrait', { width: 390, height: 844 }, true],
  ['small', { width: 375, height: 667 }, true],
];
for (const [name, viewport, touch] of sizes) {
  const p = await open(viewport, touch ? { hasTouch: true, isMobile: true } : {});
  const counts = await p.textContent('[data-testid=advanced-counts]');
  check(`${name}: advanced counts`, counts.includes('1 of 3 drills · 1 of 9 tiers'), counts);
  await p.click('[data-testid=activity-react-defend]');
  await p.waitForTimeout(150);
  // Recommended tier (Sharp) pre-selected.
  const on = await p.$eval('[data-testid=tier-react-defend-2]', (e) => e.getAttribute('aria-checked'));
  check(`${name}: Sharp recommended and pre-selected`, on === 'true');
  check(`${name}: Begin names the tier`, /Begin Sharp/.test(await p.textContent('[data-testid=begin-activity]')));
  const seg = await p.$$eval('[data-testid^=tier-react-defend-]', (els) => els.map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height), e.scrollWidth <= e.clientWidth]; }));
  const minH = touch ? 44 : 40;
  check(`${name}: segments ≥90 wide, ≥${minH} tall, no truncation`, seg.every(([w, h, fit]) => w >= 90 && h >= minH && fit), JSON.stringify(seg));
  const begin = await p.$eval('[data-testid=begin-activity]', (e) => { const r = e.getBoundingClientRect(); return [r.bottom <= innerHeight, r.right <= innerWidth, Math.round(r.height)]; });
  check(`${name}: Begin visible`, begin[0] && begin[1], JSON.stringify(begin));
  const overflow = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  check(`${name}: no horizontal overflow`, !overflow);
  if (shots) await p.screenshot({ path: `${shots}/select-${name}.png` });
  await p.context().close();
}
// Keyboard: ← / → on the row change tier; choice remembered; Enter begins the tier key.
{
  const p = await open({ width: 1440, height: 900 });
  await p.click('[data-testid=activity-counter-recovery]');
  await p.focus('input[value=counter-recovery]');
  check('counter: Steady recommended', (await p.$eval('[data-testid=tier-counter-recovery-1]', (e) => e.getAttribute('aria-checked'))) === 'true');
  await p.keyboard.press('ArrowRight');
  await p.keyboard.press('ArrowRight');
  check('→ twice on the row picks Fight Pace', (await p.$eval('[data-testid=tier-counter-recovery-3]', (e) => e.getAttribute('aria-checked'))) === 'true');
  check('row keeps focus and selection', await p.evaluate(() => document.activeElement?.value === 'counter-recovery'));
  check('Window/Tell fact', /0\.4 s to contact/.test(await p.textContent('[data-testid=advanced-detail]')));
  const stored = await p.evaluate(() => localStorage.getItem('dojang.advancedTier.v1'));
  check('tier choice remembered on the device', stored === '{"counter-recovery":3}', stored);
  await p.click('[data-testid=activity-find-opening]');
  check('opening: Window fact', /1 s open/.test(await p.textContent('[data-testid=advanced-detail]')));
  check('recommended line', /Recommended — start here\./.test(await p.textContent('[data-testid=tier-rec]')));
  await p.click('[data-testid=activity-body10]');
  check('core activity: core detail, no tier control', (await p.$('[data-testid=advanced-detail]')) === null && /Begin challenge/.test(await p.textContent('[data-testid=begin-activity]')));
  await p.click('[data-testid=activity-counter-recovery]');
  check('remembered tier restored', /Begin Fight Pace/.test(await p.textContent('[data-testid=begin-activity]')));
  await p.keyboard.press('Enter');
  await p.waitForTimeout(800);
  const act = await p.evaluate(() => window.__dojang?.store?.getState?.().activity ?? document.querySelector('.hud.training') !== null);
  check('Enter starts the drill', !!act, String(act));
  await p.context().close();
}
check('no page errors', errors.length === 0, errors.join('\n'));
await b.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
