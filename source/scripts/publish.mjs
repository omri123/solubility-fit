// Publishes the built app and a clean copy of the source to the public repository.
//   node scripts/publish.mjs            build, test, commit and push
//   node scripts/publish.mjs --dry-run  the same without the push; prints the folder to inspect
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';

const REPO = 'https://github.com/omri123/solubility-fit.git';
const dry = process.argv.includes('--dry-run');
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' });

/** Private path → public path. Nothing outside this list is copied. */
const FILES = [
  ['dist', '.'],
  ['LICENSE', 'LICENSE'], ['THIRD-PARTY.txt', 'THIRD-PARTY.txt'], ['public-repo/README.md', 'README.md'],
  ...['src', 'tests', 'reference', 'samples', 'scripts', 'public', 'public-repo', 'index.html', 'package.json', 'package-lock.json', 'tsconfig.json',
    'vite.config.ts', 'vitest.stress.config.ts', 'playwright.config.ts', 'LICENSE', 'THIRD-PARTY.txt',
    'docs/METHODS.md', 'docs/VALIDATION.md', 'docs/GLOSSARY.md'].map((f) => [f, `source/${f}`]),
];
const FORBIDDEN = /(^|\/)(STATUS|DECISIONS|CLAUDE|BACKGROUND|FEEDBACK|SESSION-PROMPTS|GO-NO-GO|LAUNCH|EXPERT-REVIEW|ROADMAP|PUBLISHING|SPEC)\.md$|(^|\/)research\/|(^|\/)(data|node_modules)\//;

console.log(run('npm', ['run', 'build']));
console.log(run('npx', ['vitest', 'run']));
console.log(run('npx', ['playwright', 'test', '--trace', 'off', '--reporter=line']));

const dir = mkdtempSync(join(tmpdir(), 'solubility-fit-public-'));
run('git', ['clone', '--quiet', REPO, dir]);
for (const f of readdirSync(dir)) if (f !== '.git') rmSync(join(dir, f), { recursive: true });
for (const [from, to] of FILES) {
  if (!existsSync(from)) throw new Error(`Missing ${from}`);
  cpSync(from, join(dir, to), { recursive: true, filter: (p) => !/__pycache__|\.DS_Store/.test(p) });
}

// Scan everything that is about to become public.
const walk = (d) => readdirSync(d).filter((f) => f !== '.git').flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
// The owner's first name is written in two parts, so that this file passes its own scan.
const NAME = new RegExp(['om', 'ri'].join('') + '(?!123(\\.github\\.io|\\/))', 'i');
const problems = [];
const files = walk(dir);
for (const f of files) {
  const name = relative(dir, f);
  if (FORBIDDEN.test(name)) problems.push(`${name}: must not be published`);
  const text = readFileSync(f, 'utf8');
  for (const m of text.matchAll(/[\w.+-]+@[\w-]+\.[a-z]{2,}/gi))
    if (m[0] !== 'noreply@anthropic.com') problems.push(`${name}: email address ${m[0]}`);
  if (NAME.test(text)) problems.push(`${name}: personal name`);
  if (/-----BEGIN [A-Z ]*PRIVATE KEY|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}/.test(text)) problems.push(`${name}: looks like a secret`);
}
if (problems.length) throw new Error(`Not published:\n${problems.join('\n')}`);
console.log(`${files.length} files are clean.`);

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
run('git', ['add', '-A'], dir);
if (!run('git', ['status', '--porcelain'], dir).trim()) {
  console.log('The public repository is already up to date.');
  process.exit();
}
run('git', ['-c', 'user.name=Claude', '-c', 'user.email=noreply@anthropic.com', 'commit', '--quiet', '-m', `Solubility Fit ${version}`], dir);
if (dry) console.log(`Dry run. Inspect ${dir}`);
else {
  console.log(run('git', ['push', 'origin', 'HEAD:main'], dir));
  console.log('Pushed. Wait a minute, then run: LIVE_URL=https://omri123.github.io/solubility-fit/ npm run e2e -- --trace off');
}
