// Guest startup bytes: every JS/CSS file loaded to reach the menu, for two builds.
//   serve build A on :4191 and build B on :4192, then
//   node scripts/dev/startup-size.mjs <distA> <distB>
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
const b = await chromium.launch();
for (const [label, url, dir] of [['main', 'http://localhost:4191/', process.argv[2]], ['branch', 'http://localhost:4192/', process.argv[3]]]) {
  const p = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await p.addInitScript(() => localStorage.setItem('dojang.settings.v1', JSON.stringify({ quality: 'low', menuScene: true })));
  await p.goto(url);
  await p.waitForSelector('[data-testid=open-progress]');
  await p.waitForTimeout(3000);
  const files = await p.evaluate(() => performance.getEntriesByType('resource').map((r) => new URL(r.name).pathname).filter((n) => /\.(js|css)$/.test(n)));
  let raw = 0, gz = 0;
  for (const f of files) { const buf = readFileSync(dir + f); raw += buf.length; gz += gzipSync(buf).length; }
  console.log(label, files.length, 'files', (raw / 1024).toFixed(1), 'KB raw', (gz / 1024).toFixed(1), 'KB gzip');
  console.log('  ', files.map((f) => f.replace('/assets/', '')).join(' '));
}
await b.close();
