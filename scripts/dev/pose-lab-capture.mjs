// Captures the pose lab (?lab=poses) for review. Usage:
//   node scripts/dev/pose-lab-capture.mjs <url> <out.png> [moves] [view]
import { chromium } from 'playwright';
const [url = 'http://localhost:5173/', out = 'pose-lab.png', moves = '', view = 'quarter'] = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 2400 } });
const q = new URLSearchParams({ lab: 'poses', view, ...(moves ? { moves } : {}) });
await page.goto(`${url}?${q}`);
await page.waitForFunction(() => window.__labReady === true, null, { timeout: 120000 });
await page.locator('canvas').screenshot({ path: out });
await browser.close();
