// Phase 13: arenas in real matches on a production build.
//   node scripts/dev/arena-check.mjs [baseUrl] [--shots dir] [--only gym,courtyard] [--no-replay]
// For each arena: the perf overlay's counts at high and low tier (gameplay
// camera, two fighters, shadow pass included), a gameplay screenshot, then a
// real match won by knockout and every replay preset at 16:9 and 9:16.
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const base = args.find((a) => a.startsWith('http')) ?? 'http://localhost:4180/';
const shots = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : null;
const only = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : null;
const noReplay = args.includes('--no-replay');
const ARENAS = (only ?? ['dojang', 'championship', 'courtyard', 'gym']);
let pass = 0, fail = 0;
const check = (n, ok, d = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? `  (${d})` : ''}`); };
const errors = [];
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

async function open(arena, quality, vp = { width: 1280, height: 720 }) {
  const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: 1 });
  await ctx.addInitScript(([arena, quality]) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('dojang.settings.v1', JSON.stringify({ quality, arena, menuScene: false, showPerf: true }));
    localStorage.setItem('dojang.progress.v1', JSON.stringify({ version: 1, fighter: 'tunde', belt: 'white', completed: ['practice'], records: {}, landed: {}, matches: { played: 0, won: 0, wins: { easy: 0, normal: 0, hard: 0 }, friendWins: 0 } }));
  }, [arena, quality]);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`${arena}/${quality}: ${e.message}`));
  return p;
}
async function start(p) {
  await p.goto(base + '?nomenu3d&start=normal&ai=off&perf=1');
  await p.waitForFunction(() => window.__dojang?.session?.ready, null, { timeout: 90000 });
  await p.evaluate(() => (window.__dojang.session.world.skipIntro = true));
}
/** Counts from the renderer after a settled frame (the perf overlay reads the same renderer.info). */
async function counts(p) {
  await p.waitForTimeout(2500);
  return p.evaluate(() => {
    const gl = window.__dojang.session.o.gl;
    const i = gl.info;
    return { calls: i.render.calls, tris: i.render.triangles, geo: i.memory.geometries, tex: i.memory.textures, arena: window.__dojang.session.arena, exposure: gl.toneMappingExposure, fog: !!window.__dojang.session.o.scene.fog, overlay: document.querySelector('[data-testid=perf]')?.textContent ?? '' };
  });
}
const shot = (p, n) => shots && p.screenshot({ path: `${shots}/${n}.jpg`, type: 'jpeg', quality: 85 });

async function kick(p, head = true) {
  await p.evaluate(() => { const [a, c] = window.__dojang.session.world.fighters; a.x = 0; a.z = -0.55; a.yaw = 0; c.x = 0; c.z = 0.55; c.yaw = Math.PI; a.stamina = 100; });
  const s0 = await p.evaluate(() => window.__dojang.session.world.fighters[0].attackSerial);
  if (head) await p.keyboard.down('KeyE');
  await p.keyboard.press('KeyL');
  if (head) await p.keyboard.up('KeyE');
  await p.waitForFunction((s) => window.__dojang.session.world.fighters[0].attackSerial > s, s0, { timeout: 10000 }).catch(() => {});
  await p.waitForFunction(() => ['idle', 'guard'].includes(window.__dojang.session.world.fighters[0].state) || window.__dojang.session.world.phase !== 'fight', null, { timeout: 10000 }).catch(() => {});
}
async function koRound(p) {
  await p.waitForFunction(() => window.__dojang.session.world.phase === 'fight', null, { timeout: 60000 });
  await kick(p, true);
  await p.waitForTimeout(800);
  await p.evaluate(() => (window.__dojang.session.world.fighters[1].health = 12));
  for (let i = 0; i < 6 && (await p.evaluate(() => window.__dojang.session.world.phase === 'fight')); i++) await kick(p, i % 2 === 0);
}
async function viewerReady(p) {
  await p.waitForFunction(() => document.querySelector('[data-testid=replay-play]') && !document.querySelector('[data-testid=replay-play]').disabled, null, { timeout: 60000 });
}

const table = [];
for (const arena of ARENAS) {
  for (const tier of args.includes('--replay-only') ? ['high'] : ['high', 'medium', 'low']) {
    const p = await open(arena, tier);
    await start(p);
    const c = await counts(p);
    table.push({ arena, tier, ...c });
    check(`${arena}/${tier}: session shows the arena`, c.arena === arena, `exposure ${c.exposure} fog ${c.fog}`);
    check(`${arena}/${tier}: ≤ 40 draw calls, ≤ 150k triangles`, c.calls <= 40 && c.tris <= 150000, `${c.calls} calls, ${(c.tris / 1000).toFixed(1)}k tris, geo ${c.geo}, tex ${c.tex}`);
    if (tier !== 'medium') await shot(p, `${arena}-game-${tier}`);
    if (tier === 'high' && !noReplay) {
      for (let r = 0; r < 2 && !(await p.evaluate(() => window.__dojang.session.world.phase === 'match-over')); r++) await koRound(p);
      await p.waitForSelector('[data-testid=watch-replay]', { timeout: 30000 });
      await p.click('[data-testid=watch-replay]');
      await viewerReady(p);
      const n = await p.evaluate(() => document.querySelector('[data-testid=replay-next]')?.disabled ? 1 : 2);
      for (const [vp, tag] of [[{ width: 1280, height: 720 }, ''], [{ width: 720, height: 1280 }, 'p']]) {
        await p.setViewportSize(vp);
        for (let clip = 0; clip < Math.min(n, 2); clip++) {
          if (clip) { await p.click('[data-testid=replay-next]'); await viewerReady(p); }
          for (const cam of ['broadcast', 'side', 'close']) {
            await p.click(`[data-testid=replay-cam-${cam}]`);
            await p.waitForTimeout(900);
            const side = await p.evaluate(() => window.__replay?.cur?.side ?? null);
            await shot(p, `${arena}-${tag}${cam}${clip ? '-2' : ''}`);
            if (cam === 'broadcast') console.log(`  ${arena} ${tag || 'l'} clip ${clip + 1}: side ${side}`);
          }
          if (clip === 0) {
            // The other side of the fighters: flip this clip's camera side and shoot each preset again.
            await p.evaluate(() => { const c = window.__replay?.cur; if (c) c.side = -c.side; });
            for (const cam of ['broadcast', 'side', 'close']) {
              await p.click(`[data-testid=replay-cam-${cam}]`);
              await p.waitForTimeout(900);
              await shot(p, `${arena}-${tag}${cam}-other`);
            }
            await p.evaluate(() => { const c = window.__replay?.cur; if (c) c.side = -c.side; });
          }
        }
        if (n > 1) { await p.click('[data-testid=replay-prev]'); await viewerReady(p); }
      }
    }
    await p.context().close();
  }
}

console.log('\n| Arena | Tier | Draw calls | Triangles | Geometries | Textures |\n|---|---|---|---|---|---|');
for (const t of table) console.log(`| ${t.arena} | ${t.tier} | ${t.calls} | ${(t.tris / 1000).toFixed(1)}k | ${t.geo} | ${t.tex} |`);
check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
console.log(`\n${pass} passed, ${fail} failed`);
await b.close();
process.exit(fail ? 1 : 0);
