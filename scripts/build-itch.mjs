// Build the itch.io HTML5 package: a ZIP with index.html at its root.
//   VITE_NET_URL=https://<relay> npm run build:itch
//
// Env (all optional; set them to match the Vercel production project):
//   VITE_NET_URL     multiplayer relay. Unset: Online is hidden (Same device still works).
//   VITE_ONLINE      "1" to show Online to everyone (as on the website, if it is set there).
//   VITE_INVITE_URL  where invite links point. Default: the website, so a friend can join
//                    from a browser without itch.io. Set it to "" to use the iframe's own URL.
//
// The build id is the commit's (as Vercel's production build), so itch.io players
// and website players can play each other online when both run the same commit.
import { execFileSync, execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const OUT = 'dist-itch';
const REL = join('release', 'itch');
const git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).trim();

const sha = git('rev-parse', 'HEAD');
const short = sha.slice(0, 12);
const dirty = git('status', '--porcelain', '--untracked-files=no') !== '';
let onMain = false;
try {
  onMain = git('rev-parse', 'origin/main') === sha;
} catch {
  /* no origin/main ref */
}
const env = {
  ...process.env,
  BUILD_ID: sha,
  VITE_INVITE_URL: process.env.VITE_INVITE_URL ?? 'https://dojang.balogunoluwasogo.com/',
};
const warn = [];
if (dirty) warn.push('the working tree has uncommitted changes: this is not a clean production build.');
if (!onMain) warn.push('HEAD is not origin/main (run `git fetch origin main` and check out main for a release).');
if (!env.VITE_NET_URL) warn.push('VITE_NET_URL is not set: Online play will be hidden in this package.');

console.log(`Building ${OUT}/ from ${short}${dirty ? ' (dirty)' : ''}…`);
execSync('npx tsc -b', { stdio: 'inherit' });
execSync(`npx vite build --outDir ${OUT} --emptyOutDir`, { stdio: 'inherit', env });

// ── Checks ──────────────────────────────────────────────────────────
const files = [];
const walk = (d) => readdirSync(d).forEach((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : files.push(join(d, f))));
walk(OUT);
const rel = files.map((f) => relative(OUT, f).split('\\').join('/'));
const fail = [];
if (!rel.includes('index.html')) fail.push('index.html is missing at the root');
const html = readFileSync(join(OUT, 'index.html'), 'utf8');
// Every local reference in index.html is relative and exists.
for (const m of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
  const u = m[1];
  if (/^(https?:|data:|mailto:|#)/.test(u)) continue;
  if (u.startsWith('/')) fail.push(`index.html uses a root-absolute path: ${u}`);
  else if (!existsSync(join(OUT, u.split(/[?#]/)[0]))) fail.push(`index.html references a missing file: ${u}`);
}
// No root-absolute asset paths in the built code or styles (they break under itch.io's /html/<id>/ path).
for (const f of rel.filter((f) => /\.(js|css|html|webmanifest)$/.test(f))) {
  const t = readFileSync(join(OUT, f), 'utf8');
  const bad = t.match(/(?:url\(\s*["']?|["'`])\/(?:assets|audio|icons|fonts)\/[^"'`)\s]*/g);
  if (bad) fail.push(`${f} has root-absolute asset paths: ${[...new Set(bad)].slice(0, 3).join(', ')}`);
}
const bytes = files.reduce((n, f) => n + statSync(f).size, 0);
if (rel.length >= 1000) fail.push(`${rel.length} files: itch.io accepts fewer than 1,000 per ZIP`);
const built = rel.filter((f) => f.endsWith('.js')).some((f) => new RegExp(`["'\`]${short}["'\`]`).test(readFileSync(join(OUT, f), 'utf8')));
if (!built) fail.push(`build id ${short} not found in the bundle`);
if (fail.length) {
  console.error('\nPackage checks failed:\n- ' + fail.join('\n- '));
  process.exit(1);
}

// ── ZIP (index.html at the root) ────────────────────────────────────
mkdirSync(REL, { recursive: true });
const name = `dojang-itch-${short}.zip`;
const zipPath = join(REL, name);
rmSync(zipPath, { force: true });
try {
  execFileSync('zip', ['-r', '-X', '-q', '-9', join('..', zipPath), '.'], { cwd: OUT, stdio: 'inherit' });
} catch {
  console.error(`\n\`zip\` is not available. Zip the CONTENTS of ${OUT}/ yourself (index.html must be at the root of the ZIP).`);
  process.exit(1);
}
const zipBytes = statSync(zipPath).size;
const sum = createHash('sha256').update(readFileSync(zipPath)).digest('hex');
const info = [
  `DOJANG itch.io package`,
  `file:        ${name}`,
  `commit:      ${sha}`,
  `build id:    ${short}  (website players on the same commit can play online with this build)`,
  `built:       ${new Date().toISOString()}`,
  `online:      ${env.VITE_NET_URL ? `relay ${env.VITE_NET_URL}; shown to everyone: ${env.VITE_ONLINE === '1' ? 'yes' : 'no (hidden unless enabled with ?online=1, which itch.io players cannot add)'}` : 'hidden (VITE_NET_URL not set)'}`,
  `invite base: ${env.VITE_INVITE_URL || '(the iframe URL)'}`,
  `contents:    ${rel.length} files, ${(bytes / 1048576).toFixed(1)} MB unpacked; ZIP ${(zipBytes / 1048576).toFixed(1)} MB`,
  `sha256:      ${sum}`,
  ...(warn.length ? ['', 'WARNINGS:', ...warn.map((w) => `- ${w}`)] : []),
  '',
].join('\n');
writeFileSync(join(REL, `dojang-itch-${short}.txt`), info);
console.log('\n' + info);
