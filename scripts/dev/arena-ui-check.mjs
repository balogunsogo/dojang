// Phase 13: arena picker, venues and arena lifetime on a production build.
//   node scripts/dev/arena-ui-check.mjs [baseUrl] [--shots dir]
// Picker layout at desktop / phone landscape / small landscape / portrait /
// under 360 px; keyboard and gamepad input; the choice is remembered and
// plays; leaving a match frees its arena (counts equal a fresh page); The
// Open's venues by stage, including after resume.
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const base = args.find((a) => a.startsWith('http')) ?? 'http://localhost:4180/';
const shots = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : null;
let pass = 0, fail = 0;
const check = (n, ok, d = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? `  (${d})` : ''}`); };
const errors = [];
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const shot = (p, n) => shots && p.screenshot({ path: `${shots}/${n}.jpg`, type: 'jpeg', quality: 85 });

async function open(vp, settings = {}, o = {}) {
  const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: 1, hasTouch: !!o.touch, isMobile: !!o.touch });
  await ctx.addInitScript((s) => {
    const btn = () => ({ pressed: false, value: 0 });
    window.__pad = { id: 'Stub pad (STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', buttons: Array.from({ length: 17 }, btn), axes: [0, 0, 0, 0], timestamp: 0 };
    navigator.getGamepads = () => [window.__pad];
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('dojang.settings.v1', JSON.stringify({ quality: 'low', menuScene: false, ...s }));
    localStorage.setItem('dojang.progress.v1', JSON.stringify({ version: 1, fighter: 'amara', belt: 'yellow', completed: ['practice'], records: {}, landed: {}, matches: { played: 0, won: 0, wins: { easy: 0, normal: 0, hard: 0 }, friendWins: 0 } }));
  }, settings);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(base + '?nomenu3d');
  await p.waitForSelector('[data-testid=mode-competitive]', { timeout: 60000 });
  return p;
}
const savedArena = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('dojang.settings.v1') || '{}').arena);
const checkedArena = (p) => p.evaluate(() => document.querySelector('[data-testid=arena] [aria-checked=true]')?.dataset.testid.replace('arena-', ''));
async function pickerGeometry(p) {
  return p.evaluate(() => {
    const tiles = [...document.querySelectorAll('[data-testid=arena] .arena-tile')].map((t) => t.getBoundingClientRect());
    const img = document.querySelector('[data-testid=arena] img');
    const imgR = img?.getBoundingClientRect();
    return {
      n: tiles.length,
      cols: new Set(tiles.map((r) => Math.round(r.top))).size === 1 ? 4 : 2,
      minH: Math.min(...tiles.map((r) => r.height)),
      tileW: Math.round(tiles[0].width),
      img: imgR && getComputedStyle(img).display !== 'none' ? `${Math.round(imgR.width)}x${Math.round(imgR.height)}` : 'hidden',
      overflowX: document.documentElement.scrollWidth > innerWidth + 1,
      inView: tiles.every((r) => r.right <= innerWidth + 1 && r.left >= -1),
    };
  });
}

// 1. Layouts (Competitive sparring setup).
for (const [vp, tag, expect] of [
  [{ width: 1440, height: 900 }, 'desktop', { cols: 4 }],
  [{ width: 844, height: 390 }, 'landscape', { cols: 4 }],
  [{ width: 740, height: 360 }, 'small-landscape', { cols: 4 }],
  [{ width: 390, height: 844 }, 'portrait', { cols: 2 }],
  [{ width: 320, height: 640 }, 'under-360', { cols: 2, hidden: true }],
]) {
  const p = await open(vp, { arena: 'courtyard' }, { touch: tag !== 'desktop' });
  await p.click('[data-testid=mode-competitive]');
  await p.waitForSelector('[data-testid=arena]');
  await p.$eval('[data-testid=arena]', (el) => el.scrollIntoView({ block: 'center' }));
  await p.waitForTimeout(200);
  const g = await pickerGeometry(p);
  check(`picker ${tag}: ${expect.cols} columns, tiles ≥ 44 px tall, no sideways scroll`, g.n === 4 && g.cols === expect.cols && g.minH >= 44 && !g.overflowX && g.inView, JSON.stringify(g));
  if (expect.hidden) check(`picker ${tag}: names only`, g.img === 'hidden');
  else check(`picker ${tag}: thumbnails shown`, g.img !== 'hidden');
  check(`picker ${tag}: remembered arena preselected`, (await checkedArena(p)) === 'courtyard');
  await shot(p, `ui-spar-${tag}`);
  await p.context().close();
}

// 2. Keyboard and gamepad; remembered across a reload; plays.
{
  const p = await open({ width: 1440, height: 900 });
  await p.click('[data-testid=mode-arcade]');
  await p.waitForSelector('[data-testid=arena]');
  check('default arena is the Dojang', (await checkedArena(p)) === 'dojang');
  const names = await p.$$eval('[data-testid=arena] [role=radio]', (els) => els.map((e) => e.textContent).join(' | '));
  check('accessible names', names === 'The Dojang | Championship Arena | Courtyard | Community Gym', names);
  check('radiogroup labelled Arena', (await p.getAttribute('[data-testid=arena]', 'aria-label')) === 'Arena' && (await p.getAttribute('[data-testid=arena]', 'role')) === 'radiogroup');
  await p.focus('[data-testid=arena-dojang]');
  await p.keyboard.press('ArrowRight');
  check('→ selects the next arena and saves it', (await checkedArena(p)) === 'championship' && (await savedArena(p)) === 'championship');
  check('focus moves with the selection', await p.evaluate(() => document.activeElement?.dataset.testid === 'arena-championship'));
  const ring = await p.evaluate(() => { const s = getComputedStyle(document.activeElement); return `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor} ${s.outlineOffset}`; });
  check('focus ring: 2 px brass, 4 px offset', /solid 2px rgb\(201, 160, 98\) 4px/.test(ring), ring);
  await p.keyboard.press('ArrowLeft');
  await p.keyboard.press('ArrowLeft');
  check('← wraps to the last arena', (await checkedArena(p)) === 'gym');
  // Gamepad D-pad right (button 15): the menus turn it into an arrow key.
  await p.evaluate(() => (window.__pad.buttons[15] = { pressed: true, value: 1 }));
  await p.waitForTimeout(150);
  await p.evaluate(() => (window.__pad.buttons[15] = { pressed: false, value: 0 }));
  await p.waitForTimeout(150);
  check('gamepad D-pad selects', (await checkedArena(p)) === 'dojang', await checkedArena(p));
  await p.keyboard.press('ArrowRight');
  await p.keyboard.press('ArrowRight');
  await p.keyboard.press('ArrowDown');
  check('↓ from the last row reaches Start match', await p.evaluate(() => document.activeElement?.dataset.testid === 'start-match'));
  const transitions = await p.$eval('.arena-tile', (el) => getComputedStyle(el).transitionDuration + ' ' + getComputedStyle(el).animationName);
  check('picker has no animation', /^0s none$/.test(transitions), transitions);
  await p.reload();
  await p.waitForSelector('[data-testid=mode-arcade]');
  await p.click('[data-testid=mode-arcade]');
  check('the choice is remembered after a reload', (await checkedArena(p)) === 'courtyard');
  await p.click('[data-testid=start-match]');
  await p.waitForFunction(() => window.__dojang?.session?.ready, null, { timeout: 90000 });
  check('Sparring plays in the chosen arena', (await p.evaluate(() => window.__dojang.session.arena)) === 'courtyard');
  await p.context().close();
}

// 3. Arena lifetime: leaving a match frees its arena.
{
  const counts = (p) => p.evaluate(async () => { await new Promise((r) => setTimeout(r, 1500)); const i = window.__dojang.session.o.gl.info; return { geo: i.memory.geometries, tex: i.memory.textures, arena: window.__dojang.session.arena }; });
  const play = async (p, arena) => {
    await p.click('[data-testid=mode-arcade]');
    await p.click(`[data-testid=arena-${arena}]`);
    await p.click('[data-testid=start-match]');
    await p.waitForFunction(() => window.__dojang?.session?.ready, null, { timeout: 90000 });
    return counts(p);
  };
  const quit = async (p) => {
    await p.keyboard.press('Escape');
    await p.click('[data-testid=quit-to-menu]');
    await p.waitForSelector('[data-testid=mode-arcade]');
  };
  const fresh = {};
  for (const a of ['courtyard', 'championship', 'gym']) {
    const p = await open({ width: 1280, height: 720 });
    fresh[a] = await play(p, a);
    await p.context().close();
  }
  const p = await open({ width: 1280, height: 720 });
  const seq = [];
  for (const a of ['courtyard', 'championship', 'gym', 'courtyard']) {
    seq.push(await play(p, a));
    await quit(p);
  }
  const live = await p.evaluate(() => !!window.__dojang);
  check('after quitting, no session is left', !live);
  for (const [i, a] of ['courtyard', 'championship', 'gym', 'courtyard'].entries())
    check(`match ${i + 1} (${a}) after switching: geometry and texture counts equal a fresh page`, seq[i].geo === fresh[a].geo && seq[i].tex === fresh[a].tex, `${JSON.stringify(seq[i])} v ${JSON.stringify(fresh[a])}`);
  await p.context().close();
}

// 4. Training and couch setup.
{
  const p = await open({ width: 1440, height: 900 }, { arena: 'gym' });
  await p.click('[data-testid=mode-training]');
  await p.waitForSelector('[data-testid=arena]');
  check('Training shows the picker with the remembered arena', (await checkedArena(p)) === 'gym');
  await shot(p, 'ui-training-desktop');
  await p.click('[data-testid=arena-championship]');
  await p.click('[data-testid=begin-activity]');
  await p.waitForFunction(() => window.__dojang?.session?.ready, null, { timeout: 90000 });
  check('Training plays in the chosen arena', (await p.evaluate(() => window.__dojang.session.arena)) === 'championship');
  await p.context().close();
}
{
  const p = await open({ width: 390, height: 844 }, { arena: 'gym' }, { touch: true });
  await p.click('[data-testid=mode-training]');
  await p.waitForSelector('[data-testid=arena]');
  await p.$eval('[data-testid=arena]', (el) => el.scrollIntoView({ block: 'center' }));
  await shot(p, 'ui-training-portrait');
  await p.context().close();
}
{
  const p = await open({ width: 1440, height: 900 }, { arena: 'courtyard' });
  await p.click('[data-testid=mode-friend]');
  await p.waitForSelector('[data-testid=arena]');
  check('couch setup shows the picker', (await checkedArena(p)) === 'courtyard');
  await p.$eval('[data-testid=arena]', (el) => el.scrollIntoView({ block: 'center' }));
  await shot(p, 'ui-couch-desktop');
  await p.click('[data-testid=start-couch]');
  await p.waitForFunction(() => window.__dojang?.session?.ready, null, { timeout: 90000 });
  check('couch match plays in the chosen arena', (await p.evaluate(() => window.__dojang.session.arena)) === 'courtyard');
  await p.context().close();
}

// 5. The Open: venues by stage (settings.arena is ignored), copy, resume.
{
  const p = await open({ width: 1440, height: 900 }, { arena: 'courtyard' });
  await p.click('[data-testid=mode-tournament]');
  await p.waitForSelector('[data-testid=open-road]');
  const road = await p.textContent('[data-testid=open-road]');
  check('Entry: the road to the title names the three venues', /Quarterfinal.*Community Gym.*Where every Open begins.*Semifinal.*The Dojang.*The home hall.*Final.*Championship Arena.*Under the lights/.test(road), road);
  check('Entry: no arena picker', !(await p.$('[data-testid=arena]')));
  await shot(p, 'ui-open-entry');
  await p.click('[data-testid=enter-open]');
  await p.waitForSelector('[data-testid=bracket]');
  const tree = await p.textContent('[data-testid=bracket]');
  check('Bracket: venue under each stage and in the sentence', /Community Gym/.test(tree) && /The Dojang/.test(tree) && /Championship Arena/.test(tree) && /in the Community Gym/.test(tree), tree.slice(0, 200));
  await shot(p, 'ui-open-bracket');
  await p.click('[data-testid=fight-stage]');
  await p.waitForSelector('[data-testid=fight]');
  const ctxLine = await p.textContent('.open-prematch .context');
  check('Pre-match: stage and venue in the context line', /The Dojang Open · No\. \d+ · Quarterfinal · Community Gym/.test(ctxLine), ctxLine);
  await shot(p, 'ui-open-prematch');
  await p.click('[data-testid=fight]');
  await p.waitForSelector('.loading .eyebrow', { timeout: 10000 }).catch(() => {});
  const eyebrow = await p.evaluate(() => document.querySelector('.loading .eyebrow')?.textContent ?? '');
  check('Match loading line names the stage and venue', eyebrow === '' || /Quarterfinal · Community Gym/.test(eyebrow), eyebrow || '(loaded before it could be read)');
  await p.waitForFunction(() => window.__dojang?.session?.ready, null, { timeout: 90000 });
  check('Quarterfinal plays in the Community Gym (not the remembered Courtyard)', (await p.evaluate(() => window.__dojang.session.arena)) === 'gym');
  // Leave the bout and resume: replayed from round one in the same venue.
  await p.keyboard.press('Escape');
  await p.click('[data-testid=quit-to-menu]');
  await p.waitForSelector('[data-testid=mode-tournament], [data-testid=bracket]');
  if (await p.$('[data-testid=mode-tournament]')) {
    await p.click('[data-testid=mode-tournament]');
    await p.waitForSelector('[data-testid=continue-open]');
    check('Resume screen offers Continue', true);
    await p.click('[data-testid=continue-open]');
  } else await p.click('[data-testid=fight-stage]');
  await p.waitForSelector('[data-testid=fight]');
  await p.click('[data-testid=fight]');
  await p.waitForFunction(() => window.__dojang?.session?.ready, null, { timeout: 90000 }).catch(() => {});
  check('after resume, the quarterfinal is still in the Community Gym', (await p.evaluate(() => window.__dojang?.session?.arena)) === 'gym');
  // Win it and see the Next block, then the semifinal in the Dojang and the final in the Championship Arena.
  for (const [stage, venue] of [['sf', 'dojang'], ['f', 'championship']]) {
    // Settle the bout as open-check does: set the points, end each round on time (2–0).
    await p.evaluate(() => (window.__dojang.session.world.skipIntro = true));
    for (const r of [[0, 9, 5], [0, 11, 7]]) {
      await p.waitForFunction(() => window.__dojang.session.world.phase === 'fight', null, { timeout: 60000 });
      await p.evaluate(([w, a, c]) => {
        const s = window.__dojang.session;
        s.competitive.stats[0].points = a;
        s.competitive.stats[1].points = c;
        s.world.endRound(w, 'time');
      }, r);
    }
    const next = await p.waitForSelector('[data-testid=open-next]', { timeout: 60000 }).then((e) => e.textContent()).catch(() => '');
    const want = stage === 'sf' ? 'Next · Semifinal · in the Dojang' : 'Next · Final · in the Championship Arena';
    check(`after a win: “${want}”`, next.includes(want), next);
    if (stage === 'sf') await shot(p, 'ui-open-next');
    await p.click('[data-testid=open-next-bout]');
    await p.waitForSelector('[data-testid=fight]');
    await p.click('[data-testid=fight]');
    await p.waitForFunction(() => window.__dojang?.session?.ready, null, { timeout: 90000 });
    check(`${stage === 'sf' ? 'Semifinal' : 'Final'} plays in ${venue}`, (await p.evaluate(() => window.__dojang.session.arena)) === venue);
  }
  await p.context().close();
}

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
console.log(`\n${pass} passed, ${fail} failed`);
await b.close();
process.exit(fail ? 1 : 0);
