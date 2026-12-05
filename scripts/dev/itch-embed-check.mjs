// itch.io-style embed check for an HTML5 package (the release ZIP, unzipped).
//   node scripts/dev/itch-embed-check.mjs <unzipped-dir> [--online] [--shots dir]
// Serves the package under /html/<id>/ on 127.0.0.1 and frames it from a page on
// localhost: a cross-site iframe, as on itch.io (game files on a CDN host,
// page on itch.io). Checks loading, relative paths, storage, a match in a chosen
// arena, an Open venue, and replay video export with saving, in the iframe.
// A second frame adds a strict sandbox (no allow-downloads) to show the worst case.
// --online (package built with a local relay): host and guest both in itch frames.
import { createServer } from 'node:http';
import { readFileSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const dir = args.find((a) => !a.startsWith('--') && !args[args.indexOf(a) - 1]?.startsWith('--shots'));
const online = args.includes('--online');
const shots = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : null;
if (!dir) throw new Error('usage: itch-embed-check.mjs <unzipped-dir> [--online] [--shots dir]');
let pass = 0, fail = 0;
const check = (n, ok, d = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? `  (${d})` : ''}`); };

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary', '.mp3': 'audio/mpeg', '.woff2': 'font/woff2', '.txt': 'text/plain' };
const PREFIX = '/html/1234567/';
const ITCH_ALLOW = 'autoplay; fullscreen *; geolocation; microphone; camera; midi; monetization; xr-spatial-tracking; gamepad; gyroscope; accelerometer; xr; cross-origin-isolated; web-share';
const notFound = [];
const game = createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (!p.startsWith(PREFIX)) { notFound.push(p); res.writeHead(404).end(); return; }
  const f = normalize(join(dir, p.slice(PREFIX.length) || 'index.html'));
  try {
    if (!statSync(f).isFile()) throw 0;
    res.writeHead(200, { 'content-type': MIME[extname(f)] ?? 'application/octet-stream' }).end(readFileSync(f));
  } catch {
    notFound.push(p);
    res.writeHead(404).end();
  }
}).listen(4301, '127.0.0.1');
const GAME = `http://127.0.0.1:4301${PREFIX}index.html`;
const page = createServer((req, res) => {
  const q = new URL(req.url, 'http://x').searchParams;
  const sandbox = q.get('sandbox') === '1' ? ' sandbox="allow-scripts allow-same-origin allow-pointer-lock allow-popups allow-forms"' : '';
  const src = GAME + (q.get('q') ? `?${q.get('q')}` : '');
  res.writeHead(200, { 'content-type': 'text/html' }).end(`<!doctype html><title>itch-like page</title><body style="margin:0;background:#222">
<iframe id="game" src="${src}" width="1280" height="720" frameborder="0" allow="${ITCH_ALLOW}" allowfullscreen${sandbox}></iframe></body>`);
}).listen(4302, 'localhost');

const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
const errors = [];
async function open(o = {}) {
  const ctx = await b.newContext({ viewport: { width: 1300, height: 740 }, acceptDownloads: true });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'http://localhost:4302' });
  await ctx.addInitScript(() => {
    if (location.hostname !== '127.0.0.1') return;
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('dojang.settings.v1', JSON.stringify({ quality: 'low', menuScene: false }));
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`));
  await p.goto(`http://localhost:4302/?${o.sandbox ? 'sandbox=1&' : ''}q=${encodeURIComponent(o.q ?? 'nomenu3d')}`);
  const f = await (await p.waitForSelector('#game')).contentFrame();
  await f.waitForSelector(o.wait ?? '[data-testid=mode-competitive]', { timeout: 60000 });
  return { p, f };
}
const ready = (f) => f.waitForFunction(() => window.__dojang?.session?.ready, null, { timeout: 90000 });

// 1. Loads in the frame; relative paths; storage; a match in the chosen arena.
{
  const { p, f } = await open();
  check('loads in a cross-site iframe under /html/<id>/', true);
  const info = await f.evaluate(() => ({ origin: location.origin, framed: window.self !== window.top, storage: (() => { try { localStorage.setItem('t', '1'); return localStorage.getItem('t') === '1'; } catch { return false; } })() }));
  check('third-party context with working localStorage', info.framed && info.origin === 'http://127.0.0.1:4301' && info.storage, JSON.stringify(info));
  await f.click('[data-testid=mode-arcade]');
  await f.click('[data-testid=arena-courtyard]');
  await p.reload();
  const f2 = await (await p.waitForSelector('#game')).contentFrame();
  await f2.waitForSelector('[data-testid=mode-arcade]');
  await f2.click('[data-testid=mode-arcade]');
  check('settings persist across a reload in the frame', (await f2.getAttribute('[data-testid=arena-courtyard]', 'aria-checked')) === 'true');
  await f2.click('[data-testid=start-match]');
  await ready(f2);
  const s = await f2.evaluate(() => ({ arena: window.__dojang.session.arena, calls: window.__dojang.session.o.gl.info.render.calls }));
  check('a match starts in the chosen arena (fighter model, textures, audio loaded)', s.arena === 'courtyard' && s.calls > 5, JSON.stringify(s));
  if (shots) await p.screenshot({ path: `${shots}/itch-frame-match.jpg`, type: 'jpeg', quality: 85 });

  // Win by knockout with real kicks, watch the replay, export it, and save the file.
  await f2.evaluate(() => (window.__dojang.session.world.skipIntro = true));
  const kick = async (head) => {
    await f2.evaluate(() => { const [a, c] = window.__dojang.session.world.fighters; a.x = 0; a.z = -0.55; a.yaw = 0; c.x = 0; c.z = 0.55; c.yaw = Math.PI; a.stamina = 100; });
    if (head) await p.keyboard.down('KeyE');
    await p.keyboard.press('KeyL');
    if (head) await p.keyboard.up('KeyE');
    await p.waitForTimeout(1500);
  };
  await f2.click('canvas');
  for (let r = 0; r < 3 && !(await f2.evaluate(() => window.__dojang.session.world.phase === 'match-over')); r++) {
    await f2.waitForFunction(() => ['fight', 'match-over'].includes(window.__dojang.session.world.phase), null, { timeout: 60000 });
    await kick(true);
    await f2.evaluate(() => (window.__dojang.session.world.fighters[1].health = 12));
    for (let i = 0; i < 6 && (await f2.evaluate(() => window.__dojang.session.world.phase === 'fight')); i++) await kick(i % 2 === 0);
  }
  await f2.waitForSelector('[data-testid=watch-replay]', { timeout: 60000 });
  await f2.click('[data-testid=watch-replay]');
  await f2.waitForFunction(() => document.querySelector('[data-testid=replay-play]') && !document.querySelector('[data-testid=replay-play]').disabled, null, { timeout: 60000 });
  check('replay viewer opens in the frame', true);
  await f2.click('[data-testid=replay-export]');
  await f2.waitForSelector('[data-testid=export-start], [data-testid=export-unsupported]');
  check('video export is supported in the frame', !!(await f2.$('[data-testid=export-start]')));
  await f2.click('[data-testid=export-start]');
  await f2.waitForSelector('[data-testid=export-done], [data-testid=export-error]', { timeout: 240000 });
  const done = await f2.$('[data-testid=export-done]');
  check('export finishes in the frame', !!done, done ? await done.textContent() : await f2.textContent('[data-testid=export-error]'));
  if (shots) await p.screenshot({ path: `${shots}/itch-frame-export.jpg`, type: 'jpeg', quality: 85 });
  const dl = p.waitForEvent('download', { timeout: 10000 }).catch(() => null);
  await f2.click('[data-testid=export-save]');
  const d = await dl;
  check('Save downloads the video from the frame (itch-style allow list, no sandbox)', !!d, d ? d.suggestedFilename() : 'no download');
  await p.context().close();
}

// 2. Worst case: a sandboxed frame without allow-downloads (not itch.io's default; shows what would break).
{
  const { p, f } = await open({ sandbox: true });
  const ok = await f.evaluate(() => { try { localStorage.setItem('t', '1'); return true; } catch { return false; } });
  check('sandboxed frame (allow-same-origin) still loads, with storage', ok);
  const dl = p.waitForEvent('download', { timeout: 5000 }).catch(() => null);
  await f.evaluate(() => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['x'], { type: 'video/webm' })); a.download = 't.webm'; document.body.append(a); a.click(); a.remove(); });
  const d = await dl;
  console.log(`INFO  sandbox without allow-downloads: a blob download ${d ? 'is allowed' : 'is blocked'} by this browser`);
  await p.context().close();
}

// 3. The Open: the quarterfinal plays in the Community Gym, in the frame.
{
  const { f } = await open();
  await f.click('[data-testid=mode-tournament]');
  await f.click('[data-testid=enter-open]');
  await f.click('[data-testid=fight-stage]');
  await f.click('[data-testid=fight]');
  await ready(f);
  check('The Open: quarterfinal in the Community Gym', (await f.evaluate(() => window.__dojang.session.arena)) === 'gym');
  await f.page().context().close();
}

// 4. Online (package built with a relay): host and guest, each in an itch-style frame.
if (online) {
  const host = await open();
  await host.f.click('[data-testid=mode-friend]');
  await host.f.click('[data-testid=friend-where-online]');
  await host.f.fill('[data-testid=nick]', 'Hosty');
  await host.f.click('[data-testid=create-room]');
  await host.f.waitForSelector('[data-testid=room-code]', { timeout: 15000 });
  const code = (await host.f.textContent('[data-testid=room-code]')).trim();
  await host.f.click('[data-testid=share-link]');
  await host.p.waitForTimeout(500);
  const copied = /Link copied/.test(await host.f.textContent('[data-testid=share-link]'));
  const clipText = copied ? await host.p.evaluate(async () => { try { return await navigator.clipboard.readText(); } catch { return ''; } }) : '';
  console.log(`INFO  "Copy link" in the frame: ${copied ? `copied ${clipText || '(clipboard not readable here)'}` : 'nothing copied (the clipboard is not delegated to the frame); the room code on screen still works'}`);
  check('host creates a room inside the frame (WebSocket to the relay from a cross-site frame)', /^[A-Z0-9]{6}$/.test(code), code);
  const guest = await open({ q: `nomenu3d&room=${code}`, wait: '[data-testid=join-confirm]' });
  await guest.f.fill('[data-testid=nick]', 'Guesty');
  await guest.f.click('[data-testid=join-confirm]');
  await host.f.waitForSelector('text=Guesty', { timeout: 15000 });
  check('guest joins by code inside another frame', true);
  await host.f.waitForFunction(() => document.querySelector('.ping')?.textContent?.includes('ms'), null, { timeout: 15000 }).catch(() => {});
  const ping = await host.f.textContent('.ping').catch(() => '');
  console.log(`INFO  connection: ${ping}`);
  await host.f.click('[data-testid=ready]');
  await guest.f.click('[data-testid=ready]');
  await Promise.all([ready(host.f), ready(guest.f)]);
  await Promise.all([host.f, guest.f].map((f) => f.waitForFunction(() => window.__dojang.session.world.phase === 'fight', null, { timeout: 60000 })));
  await host.f.click('canvas');
  for (let i = 0; i < 6; i++) { await host.p.keyboard.down('KeyW'); await host.p.keyboard.press('KeyJ'); await host.p.waitForTimeout(300); await host.p.keyboard.up('KeyW'); }
  await host.p.waitForTimeout(1500);
  const st = await Promise.all([host.f, guest.f].map((f) => f.evaluate(() => { const s = window.__dojang.session; return { frame: s.net.frame, desync: s.net.desyncs, z0: +s.world.fighters[0].z.toFixed(2) }; })));
  check('online match runs in both frames with no desync', st.every((s) => s.frame > 200 && s.desync === 0) && Math.abs(st[0].z0 - st[1].z0) < 0.3, JSON.stringify(st));
  await host.p.context().close();
  await guest.p.context().close();
}

const missing = notFound.filter((p) => !p.endsWith('favicon.ico'));
check('no 404s and nothing requested outside the package path', missing.length === 0, missing.slice(0, 5).join(', '));
// Chrome refuses programmatic focus in a cross-site frame before the first click (autofocus on menus).
// Expected on itch.io: players click the game before the keyboard reaches it.
const focusNotes = errors.filter((e) => /focus-without-user-activation/.test(e)).length;
if (focusNotes) console.log(`INFO  ${focusNotes}× "focus-without-user-activation": menu autofocus waits for the player's first click (normal in an embed)`);
const clip = errors.filter((e) => /Clipboard API has been blocked/.test(e)).length;
if (clip) console.log(`INFO  ${clip}× Clipboard API blocked by the frame's permissions policy (the build's fallback is reported above)`);
const real = errors.filter((e) => !/favicon|focus-without-user-activation|Clipboard API has been blocked/.test(e));
check('no page or console errors', real.length === 0, real.slice(0, 3).join(' | '));
console.log(`\n${pass} passed, ${fail} failed`);
await b.close();
game.close();
page.close();
process.exit(fail ? 1 : 0);
