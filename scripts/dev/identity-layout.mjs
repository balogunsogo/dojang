// Phase 14: layouts at the handoff's viewports (§11) and touch-target / overflow checks.
//   (build and serve as for identity-check.mjs) node scripts/dev/identity-layout.mjs [baseUrl] [--shots dir]
import { chromium } from 'playwright';
import { CODE, fakeSupabase } from './fakeSupabase.mjs';

const args = process.argv.slice(2);
const base = args.find((a) => a.startsWith('http')) ?? 'http://localhost:4185/';
const shots = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : null;
let pass = 0, fail = 0;
const check = (n, ok, d = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? `  (${d})` : ''}`); };
const errors = [];
const b = await chromium.launch();
const VPS = [[1440, 900], [1024, 768], [844, 390], [740, 360], [390, 844]];
const v1 = { version: 1, fighter: 'amara', belt: 'yellow', completed: ['practice', 'body10', 'head5', 'alternate', 'combo-front-round', 'combo-lead-rear'], records: { alternate: { completions: 4, attempts: 9, bestAccuracy: 0.82, bestScore: 12, bestTime: 40, bestCombo: 5 } }, landed: { round: 248, front: 112, side: 71, punch: 64, leadRound: 39, leadFront: 22, back: 18, leadSide: 9 }, matches: { played: 23, won: 15, wins: { easy: 6, normal: 7, hard: 1 }, friendWins: 1 } };

async function audit(p, name) {
  await p.waitForTimeout(350); // screen fade
  if (shots) await p.screenshot({ path: `${shots}/${name}.png` });
  const r = await p.evaluate(() => {
    const over = document.documentElement.scrollWidth > innerWidth + 1;
    const small = [...document.querySelectorAll('.screen button, .screen input, .screen [role=tab]')]
      .filter((el) => el.offsetParent && !el.closest('.otp') && el.getAttribute('type') !== 'checkbox')
      .map((el) => [el, el.getBoundingClientRect()])
      .filter(([, r]) => r.height > 0 && r.height < 43.5)
      .map(([el, r]) => `${el.dataset.testid || el.textContent.trim().slice(0, 20)}:${Math.round(r.height)}`);
    return { over, small };
  });
  check(`${name}: no sideways scroll, touch targets ≥ 44 px`, !r.over && r.small.length === 0, r.over ? 'overflow' : r.small.join(', '));
}

for (const [w, h] of VPS) {
  const touch = w < 600 || h < 500;
  const ctx = await b.newContext({ viewport: { width: w, height: h }, ...(touch ? { hasTouch: true, isMobile: true } : {}) });
  await fakeSupabase(ctx);
  await ctx.addInitScript((v1) => {
    if (localStorage.getItem('dojang.owner.v1')) return;
    localStorage.setItem('dojang.settings.v1', JSON.stringify({ quality: 'low', menuScene: false }));
    localStorage.setItem('dojang.progress.v1', JSON.stringify(v1));
  }, v1);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(base + '?nomenu3d');
  await p.waitForSelector('[data-testid=open-progress]');
  const tag = `${w}x${h}`;
  await audit(p, `home-${tag}`);
  await p.click('[data-testid=open-progress]');
  for (const s of ['overview', 'stats', 'achievements', 'techniques', 'belts']) {
    await p.click(`[data-testid=section-${s}]`);
    await audit(p, `progress-${s}-${tag}`);
  }
  await p.click('[data-testid=section-overview]');
  await p.click('[data-testid=save-my-progress]');
  await p.waitForSelector('[data-testid=auth-email]');
  const autofocus = await p.evaluate(() => document.activeElement?.dataset.testid === 'auth-email');
  check(`connect-${tag}: email autofocus ${touch ? 'off on touch' : 'on desktop'}`, autofocus === !touch);
  await p.fill('[data-testid=auth-email]', `p${w}@example.com`);
  await audit(p, `connect-${tag}`);
  await p.click('[data-testid=send-code]');
  await p.waitForSelector('[data-testid=otp]');
  await p.fill('[data-testid=otp]', '482');
  await audit(p, `code-${tag}`);
  const vis = await p.evaluate(() => { const v = document.querySelector('[data-testid=verify]').getBoundingClientRect(); const o = document.querySelector('.otp').getBoundingClientRect(); return { verify: Math.round(v.bottom), cells: Math.round(o.bottom), h: innerHeight }; });
  check(`code-${tag}: cells and Verify on screen`, vis.verify <= vis.h && vis.cells <= vis.h, JSON.stringify(vis));
  await p.fill('[data-testid=otp]', CODE);
  await p.waitForSelector('[data-testid=status-line]', { timeout: 15000 });
  await audit(p, `connected-${tag}`);
  await p.click('[data-testid=open-account]');
  await p.waitForSelector('[data-testid=account-rows]');
  await p.click('[data-testid=sign-out]');
  await audit(p, `signout-${tag}`);
  await ctx.close();
}
check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
console.log(`\n${pass} passed, ${fail} failed`);
await b.close();
process.exit(fail ? 1 : 0);
