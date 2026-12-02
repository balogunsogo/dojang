// Phase 13 online: both players see the host's arena; an id the guest's build
// doesn't know plays in the Dojang there, without desync.
// Usage: (cd server && npx wrangler dev) ; build with VITE_NET_URL=http://127.0.0.1:8787 VITE_ONLINE=1, serve, then
//   node scripts/dev/arena-online-check.mjs [baseUrl] [--shots dir]
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const base = args.find((a) => a.startsWith('http')) ?? 'http://localhost:4190/';
const shots = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : null;
let pass = 0, fail = 0;
const check = (n, ok, d = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? `  (${d})` : ''}`); };
const errors = [];
const b = await chromium.launch({ args: ['--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });

async function open(arena, rewrite = null) {
  const ctx = await b.newContext({ viewport: { width: 900, height: 560 } });
  await ctx.addInitScript((a) => localStorage.setItem('dojang.settings.v1', JSON.stringify({ quality: 'low', menuScene: false, arena: a })), arena);
  if (rewrite) {
    // A newer build's host: its cfg and start messages carry an arena this build doesn't have.
    await ctx.addInitScript(([from, to]) => {
      const send = WebSocket.prototype.send;
      WebSocket.prototype.send = function (d) { return send.call(this, typeof d === 'string' ? d.split(`"arena":"${from}"`).join(`"arena":"${to}"`) : d); };
    }, rewrite);
  }
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  return p;
}

async function room(hostArena, rewrite, label) {
  const host = await open(hostArena, rewrite);
  await host.goto(base + '?nomenu3d');
  await host.click('[data-testid=mode-friend]');
  await host.click('[data-testid=friend-where-online]');
  await host.fill('[data-testid=nick]', 'Hosty');
  await host.click('[data-testid=create-room]');
  await host.waitForSelector('[data-testid=room-code]', { timeout: 10000 });
  const code = (await host.textContent('[data-testid=room-code]')).trim();
  const guest = await open('gym'); // the guest's own setting must not matter
  await guest.goto(`${base}?nomenu3d&room=${code}`);
  await guest.fill('[data-testid=nick]', 'Guesty');
  await guest.click('[data-testid=join-confirm]');
  await guest.waitForSelector('text=Hosty', { timeout: 10000 });
  await host.waitForSelector('[data-testid=arena]');
  return { host, guest };
}
async function play(host, guest) {
  await host.click('[data-testid=ready]');
  await guest.click('[data-testid=ready]');
  await Promise.all([host, guest].map((p) => p.waitForFunction(() => window.__dojang?.session?.ready, null, { timeout: 60000 })));
  await Promise.all([host, guest].map((p) => p.waitForFunction(() => window.__dojang.session.world.phase === 'fight', null, { timeout: 60000 })));
  for (let i = 0; i < 6; i++) {
    await host.keyboard.down('KeyW');
    await host.keyboard.press('KeyJ');
    await guest.keyboard.press('KeyJ');
    await host.waitForTimeout(300);
    await host.keyboard.up('KeyW');
  }
  await host.waitForTimeout(1500);
  return Promise.all([host, guest].map((p) => p.evaluate(() => { const s = window.__dojang.session; return { arena: s.arena, frame: s.net.frame, desync: s.net.desyncs, st: s.world.fighters.map((f) => Math.round(f.stamina)), z0: +s.world.fighters[0].z.toFixed(2) }; })));
}

// 1. Host picks the Championship Arena in the lobby; the guest sees it read-only and plays in it.
{
  const { host, guest } = await room('courtyard', null, 'known');
  check('host lobby: picker preselects the remembered arena', (await host.getAttribute('[data-testid=arena-courtyard]', 'aria-checked')) === 'true');
  await host.click('[data-testid=arena-championship]');
  await guest.waitForFunction(() => /Championship Arena/.test(document.querySelector('[data-testid=guest-arena]')?.textContent ?? ''), null, { timeout: 8000 }).catch(() => {});
  const line = await guest.textContent('[data-testid=guest-arena]');
  check('guest: read-only line names the host’s arena', /^Arena · Championship Arena · the host’s choice$/.test(line.trim()), line);
  check('guest: no picker', !(await guest.$('[data-testid=arena]')));
  if (shots) {
    await host.$eval('[data-testid=arena]', (el) => el.scrollIntoView({ block: 'center' }));
    await guest.$eval('[data-testid=guest-arena]', (el) => el.scrollIntoView({ block: 'center' }));
    await host.screenshot({ path: `${shots}/ui-online-host.jpg`, type: 'jpeg', quality: 85, fullPage: true }); await guest.screenshot({ path: `${shots}/ui-online-guest.jpg`, type: 'jpeg', quality: 85, fullPage: true }); }
  const st = await play(host, guest);
  check('both peers play in the host’s arena', st[0].arena === 'championship' && st[1].arena === 'championship', JSON.stringify(st));
  check('simulation advancing, in agreement, no desyncs', st[0].frame > 200 && st[1].frame > 200 && st[0].desync === 0 && st[1].desync === 0 && Math.abs(st[0].z0 - st[1].z0) < 0.3, JSON.stringify(st));
  await host.context().close();
  await guest.context().close();
}

// 2. A newer host sends an arena this build doesn't know: the guest says so and plays in the Dojang.
{
  const { host, guest } = await room('courtyard', ['courtyard', 'volcano-temple'], 'unknown');
  await guest.waitForFunction(() => /your version/.test(document.querySelector('[data-testid=guest-arena]')?.textContent ?? ''), null, { timeout: 8000 }).catch(() => {});
  const line = await guest.textContent('[data-testid=guest-arena]');
  check('guest: unknown arena falls back, and says so', /^Arena · The Dojang \(your version doesn’t have the host’s arena\)$/.test(line.trim()), line);
  if (shots) await guest.$eval('[data-testid=guest-arena]', (el) => el.scrollIntoView({ block: 'center' }));
  if (shots) await guest.screenshot({ path: `${shots}/ui-online-guest-unknown.jpg`, type: 'jpeg', quality: 85, fullPage: true });
  const st = await play(host, guest);
  check('host shows its arena, guest the Dojang', st[0].arena === 'courtyard' && st[1].arena === 'dojang', JSON.stringify(st));
  check('different arenas, same match: no desyncs, positions agree', st[0].frame > 200 && st[1].frame > 200 && st[0].desync === 0 && st[1].desync === 0 && Math.abs(st[0].z0 - st[1].z0) < 0.3 && Math.abs(st[0].st[0] - st[1].st[0]) <= 3, JSON.stringify(st));
  await host.context().close();
  await guest.context().close();
}

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
console.log(`\n${pass} passed, ${fail} failed`);
await b.close();
process.exit(fail ? 1 : 0);
