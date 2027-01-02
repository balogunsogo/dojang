// Phase 17B: two-browser friend-challenge check against a local room server.
// Usage: (cd server && npx wrangler dev) ; build with VITE_NET_URL=http://127.0.0.1:8787 VITE_ONLINE=1 and serve it, then
//   node scripts/dev/challenge-check.mjs [baseUrl] [--shots dir]
// Plays a full best-of-five (real, confirmed matches), rejoins after a reload mid-series,
// drops a player mid-game, starts a rematch series, exports the result card and opens Rivals.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const args = process.argv.slice(2);
const base = args.find((a) => a.startsWith('http')) ?? 'http://localhost:4190/';
const shots = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : null;
if (shots) mkdirSync(shots, { recursive: true });
const q = '?nomenu3d';
let pass = 0;
let fail = 0;
const check = (name, ok, detail = '') => {
  ok ? pass++ : fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};
const b = await chromium.launch({ args: ['--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--use-gl=angle', '--use-angle=swiftshader'] });
const errors = [];
const open = async (share = false) => {
  const ctx = await b.newContext({ viewport: { width: 900, height: 560 }, acceptDownloads: true });
  await ctx.addInitScript(() => localStorage.setItem('dojang.settings.v1', JSON.stringify({ quality: 'low', menuScene: false })));
  if (share)
    await ctx.addInitScript(() => {
      window.__shared = [];
      navigator.canShare = (d) => !!d?.files?.length;
      navigator.share = async (d) => void window.__shared.push({ files: d.files.map((f) => ({ name: f.name, type: f.type, size: f.size })), keys: Object.keys(d), text: d.text ?? '' });
    });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  return p;
};
const shot = async (p, name) => shots && (await p.screenshot({ path: `${shots}/${name}.png` }));
const netState = (p) => p.evaluate(() => { const s = window.__dojang?.net?.state; return s ? { status: s.status, games: s.series?.games.length ?? -1, uid: s.series?.uid, fmt: s.series?.format, hostCorner: s.hostCorner, matchId: s.matchId } : null; });

/**
 * Win a match the way a real player could: each round, walk in (trying the
 * movement keys and keeping whichever closes the distance), land a few kicks
 * for a health lead, then step away and let the round time out. The other
 * player stands still. No game hooks: only key presses.
 */
async function fight(p) {
  const t0 = Date.now();
  const read = () => p.evaluate(() => { const s = window.__dojang?.session; if (!s?.ready) return { phase: 'loading' }; const f = s.world.fighters; const a = f[s.me], o = f[1 - s.me]; return { phase: s.world.phase, d: Math.hypot(a.x - o.x, a.z - o.z), lead: Math.round(a.health - o.health), round: s.world.round }; });
  let key = 'KeyW';
  while (Date.now() - t0 < 400000) {
    const st = await read();
    if (st.phase === 'match-over') return Date.now() - t0;
    if (st.phase !== 'fight') { await p.waitForTimeout(250); continue; }
    if (st.lead >= 6) {
      // Ahead: keep away until the round times out.
      if (st.d < 2.2) { await p.keyboard.down('KeyS'); await p.waitForTimeout(250); await p.keyboard.up('KeyS'); } else await p.waitForTimeout(400);
      continue;
    }
    if (st.d > 1.2) {
      await p.keyboard.down(key); await p.waitForTimeout(200); await p.keyboard.up(key);
      const after = await read();
      if (after.d !== undefined && after.d >= st.d - 0.02) key = ['KeyW', 'KeyA', 'KeyD', 'KeyS'][(['KeyW', 'KeyA', 'KeyD', 'KeyS'].indexOf(key) + 1) % 4];
    } else { await p.keyboard.press(Math.random() < 0.5 ? 'KeyK' : 'KeyL'); await p.waitForTimeout(280); }
  }
  return -1;
}
const waitGames = (p, n) => p.waitForFunction((n) => (window.__dojang?.net?.state.series?.games.length ?? -1) >= n, n, { timeout: 30000 }).then(() => true, () => false);
const bothReady = async (a, c) => {
  await a.click('[data-testid=ready]');
  await c.click('[data-testid=ready]');
  await Promise.all([a, c].map((p) => p.waitForFunction(() => window.__dojang?.net?.state.status === 'playing' && window.__dojang?.session?.ready, null, { timeout: 60000 })));
};
const newMatch = async (a, c) => {
  await Promise.all([a, c].map((p) => p.evaluate(() => (window.__old = window.__dojang.session))));
  await a.click('[data-testid=rematch]');
  await c.click('[data-testid=rematch]');
  await Promise.all([a, c].map((p) => p.waitForFunction(() => window.__dojang?.session && window.__dojang.session !== window.__old && window.__dojang.session.ready, null, { timeout: 60000 })));
};

// ── Set up: host picks Best of 5 (the default) and invites the guest.
const host = await open();
await host.goto(base + q);
await host.click('[data-testid=mode-friend]');
await host.click('[data-testid=friend-where-online]');
const fmtDefault = await host.getAttribute('[data-testid=friend-series-bo5]', 'aria-checked').catch(() => null);
check('Play a friend · Online offers Best of 5 (default), Best of 3 and Single', fmtDefault === 'true' && !!(await host.$('[data-testid=friend-series-bo3]')) && !!(await host.$('[data-testid=friend-series-single]')), String(fmtDefault));
await host.fill('[data-testid=nick]', 'Hosty');
await host.click('[data-testid=create-room]');
await host.waitForSelector('[data-testid=room-code]', { timeout: 10000 });
const code = (await host.textContent('[data-testid=room-code]')).trim();
const guest = await open(true);
await guest.goto(`${base}${q}&room=${code}`);
await guest.fill('[data-testid=nick]', 'Guesty');
await guest.click('[data-testid=join-confirm]');
await host.waitForSelector('text=Guesty', { timeout: 10000 });
await guest.waitForSelector('[data-testid=series-line]', { timeout: 10000 }).catch(() => {});
const gLine = await guest.textContent('[data-testid=series-line]').catch(() => '');
check('guest joins by invite link and sees the challenge (Best of 5, first to 3)', /Level 0–0/.test(gLine) && /Best of 5/.test(gLine) && /first to 3/.test(gLine), gLine);
const corner0 = await host.textContent('.lobby-players').catch(() => '');
await guest.click('[data-testid=swap-corners]');
await host.waitForFunction(() => window.__dojang?.net?.state.hostCorner === 1 || document.querySelector('.lobby-players')?.textContent?.includes('Red corner'), null, { timeout: 5000 }).catch(() => {});
const corner1 = await host.textContent('.lobby-players').catch(() => '');
check('swap corners in the lobby (asked by the guest, applied for both)', /Hosty.*Blue corner/.test(corner0) && /Hosty.*Red corner/.test(corner1), `${corner0} → ${corner1}`);
await guest.click('[data-testid=swap-corners]');
await host.waitForFunction(() => document.querySelector('.lobby-players')?.textContent?.match(/Hosty.*Blue corner/), null, { timeout: 5000 }).catch(() => {});
await shot(host, 'lobby-host');

// ── Game 1: host wins.
await bothReady(host, guest);
const badge = await host.textContent('[data-testid=series-badge]').catch(() => '');
check('in-match badge shows the game and series score', /Game 1/.test(badge) && /0–0/.test(badge), badge);
const t1 = await fight(host);
const g1 = (await waitGames(host, 1)) && (await waitGames(guest, 1));
check('game 1 finishes and counts once, on both screens', t1 > 0 && g1, `${Math.round(t1 / 1000)} s`);
await host.waitForSelector('[data-testid=result-title]', { timeout: 10000 });
const h1 = await host.textContent('[data-testid=result-title]');
const lines1 = await Promise.all([host, guest].map((p) => p.textContent('[data-testid=series-line]')));
check('result shows the game, progress and leader for each player', /You win game 1/.test(h1) && /You lead 1–0/.test(lines1[0]) && /Hosty leads 1–0/.test(lines1[1]), `${h1} | ${lines1.join(' | ')}`);
await shot(host, 'result-game1');

// ── Guest reloads mid-series and rejoins from Play a friend.
await guest.goto(base + q);
await guest.click('[data-testid=mode-friend]');
await guest.click('[data-testid=friend-where-online]').catch(() => {});
await guest.waitForSelector('[data-testid=resume-challenge]', { timeout: 5000 }).catch(() => {});
const resumeText = await guest.textContent('[data-testid=resume-challenge]').catch(() => '');
check('after a reload, Play a friend offers to rejoin the unfinished challenge', /Hosty/.test(resumeText) && /leads 1–0/.test(resumeText), resumeText);
await shot(guest, 'resume-guest');
await guest.click('[data-testid=resume-rejoin]');
await Promise.all([host, guest].map((p) => p.waitForFunction(() => window.__dojang?.net?.state.status === 'lobby' || document.querySelector('[data-testid=ready]'), null, { timeout: 15000 }).catch(() => {})));
await guest.waitForSelector('[data-testid=series-line]', { timeout: 10000 }).catch(() => {});
const afterRejoin = await Promise.all([host, guest].map((p) => p.textContent('[data-testid=series-line]').catch(() => '')));
check('rejoin keeps the series on both sides (1–0) and both are back in the lobby', /You lead 1–0/.test(afterRejoin[0]) && /Hosty leads 1–0/.test(afterRejoin[1]), afterRejoin.join(' | '));

// ── Game 2 (guest wins), games 3 and 4 (host wins): 3–1.
await bothReady(host, guest);
const t2 = await fight(guest);
check('game 2 (won by the guest) counts', t2 > 0 && (await waitGames(host, 2)) && (await waitGames(guest, 2)));
const level = await host.textContent('[data-testid=series-line]').catch(() => '');
check('series level after two games', /Level 1–1/.test(level), level);
await newMatch(host, guest);
check('game 3 counts', (await fight(host)) > 0 && (await waitGames(host, 3)) && (await waitGames(guest, 3)));
await newMatch(host, guest);
check('game 4 counts', (await fight(host)) > 0 && (await waitGames(host, 4)) && (await waitGames(guest, 4)));
await host.waitForSelector('[data-testid=result-title]', { timeout: 10000 });
const hEnd = await host.textContent('[data-testid=result-title]');
const gEnd = await guest.textContent('[data-testid=result-title]');
const states = await Promise.all([host, guest].map(netState));
check('the best-of-five ends at 3–1 for the host on both screens', /You win the series/.test(hEnd) && /Hosty wins the series/.test(gEnd) && states[0].uid === states[1].uid && states.every((s) => s.games === 4), `${hEnd} | ${gEnd}`);
const corners = await host.evaluate(() => window.__dojang.net.state.series.games.map((g) => g.hostCorner));
// "Next game" swaps corners (games 2→3→4); a start from the lobby keeps them (Swap corners is there).
check('corners swap on every "Next game"', corners[1] !== corners[2] && corners[2] !== corners[3], corners.join());

// ── Result card: download (host) and native share (guest, share sheet stubbed).
await host.waitForSelector('[data-testid=card-preview]', { timeout: 5000 }).catch(() => {});
const prev = await host.evaluate(() => { const i = document.querySelector('[data-testid=card-preview]'); return i ? { w: i.naturalWidth, h: i.naturalHeight, alt: i.alt } : null; });
check('the series result shows a card preview (1200×630)', prev?.w === 1200 && prev?.h === 630, JSON.stringify(prev));
await shot(host, 'result-series');
const [dl] = await Promise.all([host.waitForEvent('download', { timeout: 5000 }).catch(() => null), host.click('[data-testid=card-download]')]);
const dlPath = dl ? await dl.path() : null;
const { readFileSync } = await import('node:fs');
const png = dlPath ? readFileSync(dlPath) : null;
check('Download card saves a PNG', !!png && png.subarray(1, 4).toString() === 'PNG' && /dojang-series-\d{4}-\d{2}-\d{2}\.png/.test(dl.suggestedFilename()), dl?.suggestedFilename() ?? 'no download');
if (shots && png) (await import('node:fs')).writeFileSync(`${shots}/card.png`, png);
await guest.click('[data-testid=card-share]').catch(() => {});
await guest.waitForFunction(() => window.__shared?.length > 0, null, { timeout: 5000 }).catch(() => {});
const shared = await guest.evaluate(() => window.__shared);
check('Share card passes an image file to the share sheet, with no link', shared?.length === 1 && shared[0].files[0].type === 'image/png' && !shared[0].keys.includes('url') && !/http|room|[A-Z0-9]{6}/.test(shared[0].text.replace(/Best of 5/, '')), JSON.stringify(shared));
const cardText = await host.evaluate(() => document.querySelector('[data-testid=card-preview]')?.alt ?? '');
check('the card never includes the room code', !cardText.includes(code));

// ── Rematch: a new series both agree to; then a mid-game drop is not counted.
const oldUid = states[0].uid;
await newMatch(host, guest);
const re = await Promise.all([host, guest].map(netState));
check('Rematch starts a new series at 0–0 on both screens', re[0].uid !== oldUid && re[0].uid === re[1].uid && re[0].games === 0 && re[1].games === 0);
// The guest's tab closes mid-game (a real drop: the direct link and the relay both go).
await guest.close();
await host.waitForSelector('[data-testid=net-waiting]', { timeout: 8000 }).catch(() => {});
await host.waitForSelector('[data-testid=net-notice]', { timeout: 30000 }).catch(() => {});
const notice = await host.textContent('[data-testid=net-notice]').catch(() => '');
const inLobby = !!(await host.$('[data-testid=ready]'));
// The new series had no games yet, so the host's lobby still offers its format (unchanged).
const fmtKept = await host.getAttribute('[data-testid=friend-series-bo5]', 'aria-checked').catch(() => null);
check('a friend who drops mid-game: back to the lobby, the game is not counted, the series is kept', /wasn’t counted/.test(notice) && inLobby && fmtKept === 'true', `${notice} | bo5 ${fmtKept}`);
await shot(host, 'lobby-dropped');

// ── Rivals: the finished series is in the head-to-head; the unfinished one is recorded when the host leaves.
await host.click('[data-testid=menu-back]'); // "Leave" in the lobby
await host.waitForSelector('[data-testid=open-rivals]', { timeout: 10000 }).catch(() => {});
await host.click('[data-testid=open-rivals]');
await host.waitForSelector('[data-testid=rival]', { timeout: 5000 }).catch(() => {});
const rival = await host.textContent('[data-testid=rival]').catch(() => '');
check('Rivals lists Guesty with the series and game record', /Guesty/.test(rival) && /1–0\s*series/.test(rival) && /3–1 games/.test(rival), rival);
await host.click('[data-testid=rival-card]').catch(() => {});
const rcard = !!(await host.waitForSelector('[data-testid=card-preview]', { timeout: 5000 }).catch(() => null));
check('a past series can export its card from Rivals', rcard);
await shot(host, 'rivals-desktop');
const stored = await host.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('dojang.rivals.')).map((k) => localStorage.getItem(k)).join(''));
check('rivalry history stores no room code or invite link', !stored.includes(code) && !stored.includes('room='));

// ── Phone layouts: Rivals and the lobby.
await host.setViewportSize({ width: 390, height: 844 });
await host.waitForTimeout(300);
const fits = await host.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
check('Rivals fits a phone in portrait', fits);
await shot(host, 'rivals-phone');

check('no page errors', errors.length === 0, errors.join(' | '));
await b.close();
console.log(`\n${pass}/${pass + fail} checks passed`);
process.exit(fail ? 1 : 0);
