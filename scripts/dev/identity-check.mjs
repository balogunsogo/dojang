// Phase 14: sign-in, connect and sync with the real supabase-js client, against a
// fake Supabase API served by Playwright (no network, no real project).
//   VITE_SUPABASE_URL=https://dojang-test.supabase.co VITE_SUPABASE_ANON_KEY=test npx vite build --outDir <dir>
//   npx vite preview --outDir <dir> --port 4185 ; node scripts/dev/identity-check.mjs [baseUrl] [--shots dir]
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const base = args.find((a) => a.startsWith('http')) ?? 'http://localhost:4185/';
const shots = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : null;
let pass = 0, fail = 0;
const check = (n, ok, d = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? `  (${d})` : ''}`); };
const errors = [];
const b = await chromium.launch();
const shot = (p, n) => shots && p.screenshot({ path: `${shots}/${n}.png` });

import { CODE, db, fakeSupabase } from './fakeSupabase.mjs';

async function device(v1, vp = { width: 1440, height: 900 }, o = {}) {
  const ctx = await b.newContext({ viewport: vp, ...(o.touch ? { hasTouch: true, isMobile: true } : {}) });
  await fakeSupabase(ctx);
  await ctx.addInitScript((v1) => {
    if (localStorage.getItem('dojang.owner.v1')) return;
    localStorage.setItem('dojang.settings.v1', JSON.stringify({ quality: 'low', menuScene: false }));
    if (v1) localStorage.setItem('dojang.progress.v1', JSON.stringify(v1));
  }, v1);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(`console: ${m.text()}`));
  await p.goto(base + '?nomenu3d');
  await p.waitForSelector('[data-testid=open-progress]');
  return p;
}
const v1 = (played, won, extra = {}) => ({ version: 1, fighter: 'amara', belt: 'yellow', completed: ['body10', 'head5'], records: { body10: { completions: 3, attempts: 5, bestAccuracy: 0.8, bestScore: 10, bestTime: 30, bestCombo: 3 } }, landed: { round: 40, front: 10, side: 5, punch: 7 }, matches: { played, won, wins: { easy: won, normal: 0, hard: 0 }, friendWins: 0 }, ...extra });
const status = (p, id = 'save-status') => p.getAttribute(`[data-testid=${id}]`, 'data-status');

// 1. Guest: Progress shows the local status and the guest save block; the cloud code isn't loaded.
const a = await device(v1(9, 6));
const loaded = await a.evaluate(() => performance.getEntriesByType('resource').map((r) => r.name).filter((n) => /cloud-|supabase/.test(n)));
check('guest startup loads no cloud code', loaded.length === 0, loaded.join(', '));
check('Home footer: Saved on this device', (await status(a, 'home-save-status')) === 'local');
await a.click('[data-testid=open-progress]');
await a.waitForSelector('[data-testid=save-block]');
check('Progress: guest save block offers Save my progress', !!(await a.$('[data-testid=save-my-progress]')));
await a.click('[data-testid=save-my-progress]');
await a.waitForSelector('[data-testid=auth-email]');
check('Connect: Send code disabled until the input looks like an email', await a.isDisabled('[data-testid=send-code]'));
await a.fill('[data-testid=auth-email]', 'ama@example.com');
await shot(a, 'connect-desktop');
await a.click('[data-testid=send-code]');
await a.waitForSelector('[data-testid=otp]');
check('Code: shows the email in full', (await a.textContent('[data-testid=code-email]')) === 'ama@example.com');
check('Code: resend waits 60 s', await a.isDisabled('[data-testid=resend]'));
await a.keyboard.type('111111');
await a.waitForSelector('[data-testid=code-error]');
check('Code: a wrong code auto-submits and shows its copy', (await a.textContent('[data-testid=code-error]')) === 'That code didn’t match. Check the latest email and try again.');
check('Code: the input keeps focus with everything selected', await a.evaluate(() => document.activeElement?.dataset.testid === 'otp' && document.activeElement.selectionStart === 0 && document.activeElement.selectionEnd === 6));
await shot(a, 'code-wrong-desktop');
// Paste with a space: fills every cell and verifies on its own.
await a.evaluate(() => { const i = document.querySelector('[data-testid=otp]'); const dt = new DataTransfer(); dt.setData('text', '482 193'); i.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); });
await a.waitForSelector('[data-testid=status-line]', { timeout: 15000 });
check('Connected: status line after the server acknowledged', (await a.textContent('[data-testid=status-line]')) === 'Connected as ama@example.com. Your progress is now saved across devices.');
const uid = db.users.get('ama@example.com');
check('server holds this install’s legacy baseline (policy adopt)', db.baselines.length === 1 && db.baselines[0].user_id === uid && db.baselines[0].policy === 'adopt');
await a.waitForFunction(() => document.querySelector('[data-testid=save-status]')?.dataset.status === 'synced', null, { timeout: 15000 }).catch(() => {});
check('Saved across devices once acknowledged', (await status(a)) === 'synced', await status(a));
await shot(a, 'connected-desktop');
// 2. Re-sending (a reload re-pushes nothing new; ids are unique on the server).
const before = db.events.length;
await a.reload();
await a.waitForSelector('[data-testid=open-progress]');
await a.waitForTimeout(1500);
check('a reload doesn’t duplicate events on the server', db.events.length === before, `${before} → ${db.events.length}`);
// 3. Account and sign-out.
await a.click('[data-testid=open-progress]');
await a.click('[data-testid=open-account]');
await a.waitForSelector('[data-testid=account-rows]');
check('Account shows the email in full', (await a.textContent('[data-testid=account-email]')) === 'ama@example.com');
await a.click('[data-testid=sign-out]');
await a.waitForSelector('[data-testid=signout-confirm]');
check('Sign out: alertdialog with focus on Stay signed in', await a.evaluate(() => document.activeElement?.dataset.testid === 'signout-stay' && !!document.querySelector('[role=alertdialog]')));
await shot(a, 'signout-desktop');
await a.keyboard.press('Escape');
check('Esc cancels the confirm', !(await a.$('[data-testid=signout-confirm]')));
await a.click('[data-testid=sign-out]');
await a.click('[data-testid=signout-confirm-yes]');
await a.waitForSelector('[data-testid=panel-overview]');
check('after sign-out: a fresh guest (no progress, local status)', (await a.textContent('[data-testid=num-matches]')).startsWith('Matches0') && (await status(a)) === 'local');

// 4. A second device with its own old save: reconciliation asks about earlier totals.
const d2 = await device(v1(23, 15), { width: 1440, height: 900 });
await d2.click('[data-testid=open-progress]');
await d2.click('[data-testid=save-my-progress]');
await d2.fill('[data-testid=auth-email]', 'ama@example.com');
await d2.click('[data-testid=send-code]');
await d2.waitForSelector('[data-testid=otp]');
await d2.keyboard.type(CODE);
await d2.waitForSelector('[data-testid=merge-legacy]', { timeout: 15000 });
check('second install: Bring your progress together asks only about earlier totals', !!(await d2.$('[data-testid=merge-legacy]')) && !(await d2.$('[data-testid=merge-open]')));
await shot(d2, 'merge-desktop');
await d2.click('[data-testid=combine]');
await d2.waitForSelector('[data-testid=status-line]', { timeout: 15000 });
check('combined: status line', /^Progress combined: Yellow belt/.test(await d2.textContent('[data-testid=status-line]')));
check('second baseline stored with policy max', db.baselines.length === 2 && db.baselines[1].policy === 'max');
check('keep the larger of each (default): 23 played', (await d2.textContent('[data-testid=num-matches]')).startsWith('Matches23'));

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
console.log(`\n${pass} passed, ${fail} failed`);
await b.close();
process.exit(fail ? 1 : 0);
