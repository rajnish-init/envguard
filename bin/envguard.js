#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { writeFileSync, existsSync, readFileSync, chmodSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanWorkingTree, scanStaged, scanHistory, isGitRepo, hooksDir, hookScript } from '../src/scanner.js';
import { redact } from '../src/rules.js';

const HELP = `envguard - keep API keys and .env files out of git

Usage:
  envguard scan [dir]       scan files in the working tree (default: .)
  envguard staged           scan staged changes (what the pre-commit hook runs)
  envguard history [dir]    scan every commit on every branch for leaked secrets
  envguard install [dir]    install the git pre-commit hook

Options:
  --json                    machine-readable output
  --show                    print secrets unredacted (careful)

Silence a line with a trailing "envguard:allow" comment, or list paths
in .envguardignore (globs, one per line).
Exit code: 0 = clean, 1 = findings, 2 = usage error.
`;

function fail(msg) {
  console.error(`envguard: ${msg}`);
  process.exit(2);
}

process.on('uncaughtException', (err) => fail(err.message));
process.on('unhandledRejection', (err) => fail(err?.message ?? String(err)));

let parsed;
try {
  parsed = parseArgs({
    allowPositionals: true,
    options: {
      json: { type: 'boolean' },
      show: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
} catch (err) {
  fail(`${err.message}\nRun "envguard --help" for usage.`);
}
const { values, positionals } = parsed;

const [cmd, dirArg] = positionals;
const root = resolve(dirArg || '.');
// https://no-color.org and https://force-color.org
const env = process.env;
const useColor =
  !values.json &&
  !('NO_COLOR' in env && env.NO_COLOR !== '') &&
  (('FORCE_COLOR' in env && env.FORCE_COLOR !== '0') || (process.stdout.isTTY && env.TERM !== 'dumb'));
const c = (code, s) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : s);

if (values.help || !cmd) {
  console.log(HELP);
  process.exit(cmd ? 0 : 2);
}

function needGit() {
  if (!isGitRepo(root)) {
    console.error(`${root} is not a git repository`);
    process.exit(2);
  }
}

let findings;
if (cmd === 'scan') findings = scanWorkingTree(root);
else if (cmd === 'staged') {
  needGit();
  findings = scanStaged(root);
} else if (cmd === 'history') {
  needGit();
  findings = await scanHistory(root);
} else if (cmd === 'install') {
  needGit();
  const dir = hooksDir(root);
  mkdirSync(dir, { recursive: true });
  const hook = join(dir, 'pre-commit');
  if (existsSync(hook) && !readFileSync(hook, 'utf8').includes('installed by envguard')) {
    console.error(`${hook} already exists and was not created by envguard. Add this line to it instead:`);
    console.error(`  "${process.execPath}" "${fileURLToPath(import.meta.url)}" staged || exit 1`);
    process.exit(2);
  }
  writeFileSync(hook, hookScript(process.execPath, fileURLToPath(import.meta.url)));
  chmodSync(hook, 0o755);
  console.log(`installed pre-commit hook at ${hook}`);
  process.exit(0);
} else {
  console.error(`unknown command "${cmd}"\n`);
  console.log(HELP);
  process.exit(2);
}

if (values.json) {
  const out = findings.map((f) => ({ ...f, secret: values.show ? f.secret : redact(f.secret) }));
  console.log(JSON.stringify(out, null, 2));
  process.exit(findings.length ? 1 : 0);
}

if (!findings.length) {
  console.log(c(32, `envguard: no secrets found (${cmd})`));
  process.exit(0);
}

console.log(c(31, `envguard: ${findings.length} potential secret${findings.length > 1 ? 's' : ''} found\n`));
for (const f of findings) {
  const loc = f.line ? `${f.file}:${f.line}${f.column ? `:${f.column}` : ''}` : f.file;
  const secret = f.secret ? `  ${values.show ? f.secret : redact(f.secret)}` : '';
  console.log(`  ${c(33, loc)}  ${f.description}${c(2, secret)}`);
  if (f.commit) console.log(c(2, `      introduced in ${f.commit.sha.slice(0, 10)} on ${f.commit.date} by ${f.commit.author}`));
}

console.log('');
if (cmd === 'staged') {
  console.log('Commit blocked. Move the secret into an untracked .env file (and add .env to .gitignore),');
  console.log('or mark a false positive with an "envguard:allow" comment. To skip once: git commit --no-verify');
} else if (cmd === 'history') {
  console.log('Deleting a file does not remove it from git history, and anyone who cloned the repo still has it.');
  console.log('Rotate (revoke and reissue) each key listed above first, then rewrite history if you need to.');
}
process.exit(1);
