// Phase 14: the milestone invitation in a real match (first promotion), once.
//   node scripts/dev/invite-check.mjs [baseUrl] [--shots dir]
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const base = args.find((a) => a.startsWith('http')) ?? 'http://localhost:4180/';
const shots = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : null;
let pass = 0, fail = 0;
const check = (n, ok, d = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? `  (${d})` : ''}`); };
const errors = [];
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
// Every Yellow requirement but the win.
await ctx.addInitScript(() => {
  if (localStorage.getItem('dojang.owner.v1')) return;
  localStorage.setItem('dojang.settings.v1', JSON.stringify({ quality: 'low', menuScene: false }));
  localStorage.setItem('dojang.progress.v1', JSON.stringify({ version: 1, fighter: 'tunde', belt: 'white', completed: ['practice', 'body10'], records: { body10: { completions: 1, attempts: 10, bestAccuracy: 0.7, bestScore: 10, bestTime: 30, bestCombo: 2 } }, landed: { front: 1, round: 1, side: 1, punch: 1 }, matches: { played: 0, won: 0, wins: { easy: 0, normal: 0, hard: 0 }, friendWins: 0 } }));
});
const p = await ctx.newPage();
p.on('pageerror', (e) => errors.push(e.message));
async function kick(head) {
  await p.evaluate(() => { const [a, c] = window.__dojang.session.world.fighters; a.x = 0; a.z = -0.55; a.yaw = 0; c.x = 0; c.z = 0.55; c.yaw = Math.PI; a.stamina = 100; });
  const s0 = await p.evaluate(() => window.__dojang.session.world.fighters[0].attackSerial);
  if (head) await p.keyboard.down('KeyE');
  await p.keyboard.press('KeyL');
  if (head) await p.keyboard.up('KeyE');
  await p.waitForFunction((s) => window.__dojang.session.world.fighters[0].attackSerial > s, s0, { timeout: 10000 }).catch(() => {});
  await p.waitForFunction(() => ['idle', 'guard'].includes(window.__dojang.session.world.fighters[0].state) || window.__dojang.session.world.phase !== 'fight', null, { timeout: 10000 }).catch(() => {});
}
async function winMatch() {
  await p.waitForFunction(() => window.__dojang?.session?.ready, null, { timeout: 90000 });
  await p.evaluate(() => (window.__dojang.session.world.skipIntro = true));
  for (let r = 0; r < 3 && !(await p.evaluate(() => window.__dojang.session.world.phase === 'match-over')); r++) {
    await p.waitForFunction(() => ['fight', 'match-over'].includes(window.__dojang.session.world.phase), null, { timeout: 60000 });
    await kick(true);
    await p.evaluate(() => (window.__dojang.session.world.fighters[1].health = 12));
    for (let i = 0; i < 6 && (await p.evaluate(() => window.__dojang.session.world.phase === 'fight')); i++) await kick(i % 2 === 0);
  }
  await p.waitForSelector('[data-testid=result]', { timeout: 30000 });
}
await p.goto(base + '?nomenu3d&start=easy&ai=off');
await winMatch();
await p.waitForSelector('[data-testid=promotion]');
check('first promotion: the invitation sits under the promotion note', !!(await p.$('[data-testid=promotion] [data-testid=invite-promotion]')));
check('the result panel keeps Rematch as its primary', (await p.textContent('[data-testid=result] .btn-primary')).includes('Rematch'));
const metrics = await p.evaluate(() => { const o = JSON.parse(localStorage.getItem('dojang.owner.v1')).owner; return JSON.parse(localStorage.getItem(`dojang.events.${o}.v1`)).find((e) => e.kind === 'match.finished').payload.metrics; });
check('the match.finished event carries the new metrics (a knockout, head kicks)', metrics && metrics.knockouts >= 1 && metrics.headKicks >= 1 && (metrics.landed.round ?? 0) >= 1, JSON.stringify(metrics));
if (shots) await p.screenshot({ path: `${shots}/invite-promotion.png` });
await p.click('[data-testid=invite-not-now]');
check('“Not now” hides it', !(await p.$('[data-testid=invite-promotion]')));
check('…and dismisses that trigger for good', await p.evaluate(() => JSON.parse(localStorage.getItem('dojang.invite.v1')).dismissed.promotion === true));
// Leaving without choosing also dismisses (checked on a fresh page through the stored flag), and it never returns.
await p.goto(base + '?nomenu3d');
await p.waitForSelector('[data-testid=open-progress]');
check('no invitation anywhere else (Home)', !(await p.$('[data-testid^=invite-]')));
check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
console.log(`\n${pass} passed, ${fail} failed`);
await b.close();
process.exit(fail ? 1 : 0);
