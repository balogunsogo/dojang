// Phase 15 live-feedback and results check: HUD, cue ring, announcements and
// the advanced results screen at the handoff sizes (production build).
//   node scripts/dev/advanced-play-check.mjs [baseUrl] [--shots=dir]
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
const b = await chromium.launch();
const errors = [];
const seed = { version: 1, fighter: 'jae', belt: 'white', completed: [], records: {}, landed: {}, matches: { played: 0, won: 0, wins: {} } };
const start = async (viewport, drill, extra = {}) => {
  const ctx = await b.newContext({ viewport, ...extra });
  await ctx.addInitScript((s) => localStorage.setItem('dojang.progress.v1', JSON.stringify(s)), seed);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.stack || e.message));
  await p.goto(`${base}?nomenu3d`);
  await p.click('[data-testid=mode-training]');
  await p.click(`[data-testid=activity-${drill}]`);
  await p.click('[data-testid=begin-activity]');
  await p.waitForSelector('[data-testid=training-hud]', { timeout: 60000 });
  await p.waitForFunction(() => window.__dojang?.session, null, { timeout: 30000 });
  // Portrait phones: dismiss the existing rotate prompt.
  const portrait = p.getByText('Continue in portrait');
  if (await portrait.isVisible().catch(() => false)) await portrait.click();
  return p;
};
// Force a finished run (outcomes as given), as the controller would end it.
const finish = (p, passes, outcomes, medianMs) =>
  p.evaluate(
    ([n, o, m]) => {
      const s = window.__dojang.session;
      const t = s.training;
      t.passes = n;
      Object.assign(t.outcomes, o);
      if (m) Object.defineProperty(t, 'medianMs', { get: () => m });
      t.done = n >= t.script.spec.pass;
      if (!t.done) t.failed = true;
      s.finishTraining();
    },
    [passes, outcomes, medianMs],
  );

// Desktop HUD and the Steady tell ring.
{
  const p = await start({ width: 1440, height: 900 }, 'react-defend');
  const hud = await p.textContent('[data-testid=training-hud] .train-bar');
  check('HUD: Advanced kind label', hud.includes('Advanced'), hud);
  check('HUD: name "Read and defend · Steady"', hud.includes('Read and defend · Steady'));
  check('HUD: progress "Read 0 / 10"', /Read 0 \/ 10/.test(await p.textContent('[data-testid=training-progress]')));
  check('HUD: no clock, no accuracy', !(await p.$('.hud.training .clock')) && !hud.includes('Acc'));
  check('hint line: Watch for the tell', /Watch for the tell · hold Space to block, or step back/.test(await p.textContent('[data-testid=training-hint]')));
  const ring = await p.waitForFunction(
    () => {
      const s = window.__dojang.session;
      const t = s.training;
      const r = s.fx?.target;
      return t.tellRing > 1.2 && r?.visible ? [t.tellRing, '#' + r.material.color.getHexString(), r.material.opacity, r.scale.x] : null;
    },
    null,
    { timeout: 20000, polling: 16 },
  );
  const [k, col, op, sc] = await ring.jsonValue();
  check('Steady tell ring: coral, 0.95, closing scale', col === '#e07a5f' && Math.abs(op - 0.95) < 0.01 && sc > 1.25, `${k.toFixed(2)} ${col} ${op} ${sc.toFixed(2)}`);
  const live = await p.waitForFunction(() => document.querySelector('[data-testid=sr-live]')?.textContent.trim(), null, { timeout: 5000 });
  check('live region says Tell', (await live.jsonValue()) === 'Tell');
  if (shots) await p.screenshot({ path: `${shots}/hud-steady-tell.png` });
  await finish(p, 8, { read: 8, held: 1, late: 1 }, 310);
  await p.waitForSelector('[data-testid=adv-result-title]');
  check('results: Passed', (await p.textContent('[data-testid=adv-result-title]')) === 'Passed');
  check('results: primary Next: Sharp', /Next: Sharp/.test(await p.textContent('[data-testid=next-tier]')));
  check('results: outcomes line', /Read 8.*Guard held 1.*Late 1/.test(await p.textContent('[data-testid=adv-outcomes]')));
  check('results: next step from most common miss', /One guard was already up/.test(await p.textContent('[data-testid=adv-next-step]')));
  const txt = await p.textContent('[data-testid=training-summary]');
  check('results: facts', /Score\s*80/.test(txt) && /Reads\s*8 of 10/.test(txt) && /310 ms/.test(txt) && /Best at Steady/.test(txt), txt.slice(0, 200));
  check('results: progress line, no belt block', /Advanced training · 1 of 3 drills · 1 of 9 tiers/.test(txt) && !(await p.$('[data-testid=belt-reqs]')));
  if (shots) await p.screenshot({ path: `${shots}/results-desktop.png` });
  await p.click('[data-testid=next-tier]');
  await p.waitForFunction(() => /Read and defend · Sharp/.test(document.querySelector('[data-testid=training-hud]')?.textContent ?? ''), null, { timeout: 30000 });
  check('Next: Sharp starts the Sharp tier', true);
  // No ring at Sharp.
  await p.waitForFunction(() => window.__dojang.session.training.script.phase === 'cue', null, { timeout: 20000, polling: 16 });
  check('no tell ring at Sharp', await p.evaluate(() => window.__dojang.session.training.tellRing < 0 && !window.__dojang.session.fx?.target?.visible));
  await p.context().close();
}
// Find the opening: steady opening ring and the hint word.
{
  const p = await start({ width: 1440, height: 900 }, 'find-opening');
  await p.waitForFunction(() => window.__dojang.session.fx?.target?.visible, null, { timeout: 20000 });
  const r = await p.evaluate(() => { const t = window.__dojang.session.fx.target; return ['#' + t.material.color.getHexString(), t.material.opacity]; });
  await p.waitForTimeout(300);
  const op2 = await p.evaluate(() => window.__dojang.session.fx.target.material.opacity);
  check('opening ring #ffe27a at 1.0, no pulse', r[0] === '#ffe27a' && r[1] === 1 && op2 === 1, JSON.stringify([...r, op2]));
  check('hint: Target: Body in the opening colour', /Target: Body/.test(await p.textContent('[data-testid=training-hint]')) && (await p.$eval('.tgt.adv', (e) => getComputedStyle(e).color)) === 'rgb(255, 226, 122)');
  await finish(p, 3, { clean: 2, sharp: 1, early: 3, missed: 2 });
  await p.waitForSelector('[data-testid=adv-result-title]');
  check('not passed: Not yet + Retry primary', (await p.textContent('[data-testid=adv-result-title]')) === 'Not yet' && !!(await p.$('[data-testid=retry-activity].btn-primary, .btn-primary[data-testid=retry-activity]')));
  check('not passed: next step Early', /Kicks hit the guard/.test(await p.textContent('[data-testid=adv-next-step]')));
  await p.context().close();
}
// Results and HUD at phone sizes.
for (const [name, viewport] of [
  ['tablet', { width: 1024, height: 768 }],
  ['landscape', { width: 844, height: 390 }],
  ['landscape-small', { width: 740, height: 360 }],
  ['portrait', { width: 390, height: 844 }],
  ['small', { width: 375, height: 667 }],
]) {
  const p = await start(viewport, 'counter-recovery', { hasTouch: name !== 'tablet', isMobile: name !== 'tablet' });
  const bar = await p.$eval('.hud.training .train-bar', (e) => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), Math.round(r.height)]; });
  check(`${name}: HUD bar within the screen`, bar[0] >= 0 && bar[1] <= viewport.width, JSON.stringify(bar));
  if (shots) await p.screenshot({ path: `${shots}/hud-${name}.png` });
  await finish(p, 6, { counter: 6, late: 1, jumped: 1 }, 180);
  await p.waitForSelector('[data-testid=adv-result-title]');
  await p.waitForTimeout(400);
  const fit = await p.evaluate(() => {
    const out = [...document.querySelectorAll('.adv-results button, .adv-results dd, .adv-results p')].filter((e) => { const r = e.getBoundingClientRect(); return r.bottom > innerHeight + 1 || r.right > innerWidth + 1; });
    const sc = document.querySelector('.adv-results .panel-scroll');
    return [out.length, sc.scrollHeight > sc.clientHeight + 1];
  });
  check(`${name}: results fit without clipping${name.startsWith('landscape') ? ' or scrolling' : ''}`, fit[0] === 0 && (!name.startsWith('landscape') || !fit[1]), JSON.stringify(fit));
  if (shots) await p.screenshot({ path: `${shots}/results-${name}.png` });
  await p.context().close();
}
check('no page errors', errors.length === 0, errors.join('\n'));
await b.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
