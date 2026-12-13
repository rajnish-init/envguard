import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import { mkdtempSync, rmSync, writeFileSync, unlinkSync, symlinkSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanStaged, scanHistory, scanWorkingTree } from '../src/scanner.js';
import { diffPath } from '../src/diff.js';
import { FAKE } from './fixtures.js';

const BIN = fileURLToPath(new URL('../bin/envguard.js', import.meta.url));
let dir;
const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' });

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'envguard-'));
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'Test');
  git('config', 'commit.gpgsign', 'false');
  writeFileSync(join(dir, 'README.md'), '# hello\n');
  git('add', '.');
  git('commit', '-q', '-m', 'init');
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

test('scanStaged finds secrets only in staged content', () => {
  writeFileSync(join(dir, 'config.js'), `export const key = "${FAKE.openai}";\n`);
  assert.equal(scanStaged(dir).length, 0);
  git('add', 'config.js');
  const f = scanStaged(dir);
  assert.equal(f.length, 1);
  assert.equal(f[0].file, 'config.js');
  assert.equal(f[0].line, 1);
});

test('scanStaged flags a staged .env file by name', () => {
  writeFileSync(join(dir, '.env'), 'DEBUG=true\n');
  git('add', '.env');
  assert.deepEqual(scanStaged(dir).map((f) => f.rule), ['risky-file']);
});

test('scanHistory finds a secret that was committed and later deleted', async () => {
  writeFileSync(join(dir, '.env'), `AWS_ACCESS_KEY_ID=${FAKE.aws}\n`);
  git('add', '.env');
  git('commit', '-q', '-m', 'oops');
  const sha = git('rev-parse', 'HEAD').trim();
  unlinkSync(join(dir, '.env'));
  git('add', '-A');
  git('commit', '-q', '-m', 'remove env');

  assert.equal(scanWorkingTree(dir).length, 0, 'working tree is clean now');
  const f = await scanHistory(dir);
  const aws = f.find((x) => x.rule === 'aws-access-key');
  assert.ok(aws, 'still in history');
  assert.equal(aws.commit.sha, sha);
  assert.ok(f.some((x) => x.rule === 'risky-file' && x.file === '.env'));
});

test('.envguardignore excludes paths', () => {
  writeFileSync(join(dir, '.envguardignore'), 'fixtures/**\n');
  execFileSync('mkdir', ['-p', join(dir, 'fixtures/deep')]);
  writeFileSync(join(dir, 'fixtures/deep/keys.txt'), `${FAKE.github}\n`);
  assert.equal(scanWorkingTree(dir).length, 0);
});

test('installed pre-commit hook blocks a commit with a secret', () => {
  const install = spawnSync(process.execPath, [BIN, 'install'], { cwd: dir, encoding: 'utf8' });
  assert.equal(install.status, 0, install.stderr);

  writeFileSync(join(dir, 'app.py'), `STRIPE = "${FAKE.stripe}"\n`);
  git('add', 'app.py');
  const blocked = spawnSync('git', ['commit', '-m', 'add stripe'], { cwd: dir, encoding: 'utf8' });
  assert.notEqual(blocked.status, 0);
  assert.match(blocked.stdout + blocked.stderr, /Stripe live secret key/);

  writeFileSync(join(dir, 'app.py'), 'import os\nSTRIPE = os.environ["STRIPE_KEY"]\n');
  git('add', 'app.py');
  const ok = spawnSync('git', ['commit', '-m', 'use env var'], { cwd: dir, encoding: 'utf8' });
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
});

test('scanHistory attributes a risky file to the commit that first added it', async () => {
  writeFileSync(join(dir, '.env'), 'DEBUG=true\n');
  git('add', '.env');
  git('commit', '-q', '-m', 'add env');
  const first = git('rev-parse', 'HEAD').trim();
  writeFileSync(join(dir, '.env'), 'DEBUG=false\n');
  git('commit', '-q', '-am', 'tweak env');
  const risky = (await scanHistory(dir)).filter((x) => x.rule === 'risky-file');
  assert.equal(risky.length, 1);
  assert.equal(risky[0].commit.sha, first);
});

test('scanHistory is not fooled by added lines that look like diff headers', async () => {
  writeFileSync(join(dir, 'notes.md'), `++ b/.env\nkey: ${FAKE.github}\n`);
  git('add', 'notes.md');
  git('commit', '-q', '-m', 'notes');
  const f = await scanHistory(dir);
  assert.deepEqual(f.map((x) => [x.rule, x.file, x.line]), [['github-token', 'notes.md', 2]]);
});

test('diffPath unquotes C-style paths', () => {
  assert.equal(diffPath('b/src/app.js'), 'src/app.js');
  assert.equal(diffPath('/dev/null'), null);
  assert.equal(diffPath('"b/caf\\303\\251/.env"'), 'café/.env');
  assert.equal(diffPath('"b/tab\\there"'), 'tab\there');
});

test('scanHistory handles non-ASCII file names', async () => {
  execFileSync('mkdir', ['-p', join(dir, 'configuración')]);
  writeFileSync(join(dir, 'configuración/.env'), `KEY=${FAKE.aws}\n`);
  git('add', '.');
  git('commit', '-q', '-m', 'add');
  const files = new Set((await scanHistory(dir)).map((x) => x.file));
  assert.deepEqual([...files], ['configuración/.env']);
});

test('scanHistory keeps carriage returns inside lines', async () => {
  writeFileSync(join(dir, 'win.txt'), `a\rb\r\nkey=${FAKE.github}\r\n`);
  git('add', '.');
  git('commit', '-q', '-m', 'crlf');
  const [f] = await scanHistory(dir);
  assert.equal(f.line, 2);
});

test('scanWorkingTree does not follow symlinks out of the repo', () => {
  const outside = mkdtempSync(join(tmpdir(), 'envguard-outside-'));
  try {
    writeFileSync(join(outside, 'keys.txt'), `${FAKE.github}\n`);
    symlinkSync(join(outside, 'keys.txt'), join(dir, 'link.txt'));
    assert.equal(scanWorkingTree(dir).length, 0);
  } finally {
    rmSync(outside, { recursive: true, force: true });
  }
});

test('scanning a subdirectory uses repo-relative paths and the root ignore file', () => {
  execFileSync('mkdir', ['-p', join(dir, 'app/fixtures'), join(dir, 'app/src')]);
  writeFileSync(join(dir, '.envguardignore'), 'app/fixtures/**\n');
  writeFileSync(join(dir, 'app/fixtures/k.txt'), `${FAKE.github}\n`);
  writeFileSync(join(dir, 'app/src/k.txt'), `${FAKE.github}\n`);
  writeFileSync(join(dir, 'other.txt'), `${FAKE.github}\n`);
  assert.deepEqual(scanWorkingTree(join(dir, 'app')).map((f) => f.file), ['app/src/k.txt']);
});

test('scanStaged only checks added lines, not secrets already committed', () => {
  writeFileSync(join(dir, 'legacy.py'), `KEY = "${FAKE.openai}"\nx = 1\n`);
  git('add', '.');
  git('commit', '-q', '-m', 'legacy');
  writeFileSync(join(dir, 'legacy.py'), `KEY = "${FAKE.openai}"\nx = 2\ny = "${FAKE.github}"\n`);
  git('add', '.');
  assert.deepEqual(scanStaged(dir).map((f) => [f.rule, f.line]), [['github-token', 3]]);
});

test('diff parsing ignores diff.noprefix and diff.mnemonicPrefix config', async () => {
  git('config', 'diff.noprefix', 'true');
  git('config', 'diff.mnemonicPrefix', 'true');
  writeFileSync(join(dir, 'app.js'), `k = "${FAKE.github}"\n`);
  git('add', '.');
  assert.equal(scanStaged(dir).length, 1);
  git('commit', '-q', '-m', 'x');
  assert.equal((await scanHistory(dir)).length, 1);
});

test('hook falls back to node on PATH, and fails closed if envguard is gone', async () => {
  const { hookScript } = await import('../src/hooks.js');
  const { chmodSync } = await import('node:fs');
  const { dirname } = await import('node:path');
  const hook = join(dir, '.git/hooks/pre-commit');
  writeFileSync(hook, hookScript('/nonexistent/node', BIN));
  chmodSync(hook, 0o755);
  writeFileSync(join(dir, 'app.py'), `STRIPE = "${FAKE.stripe}"\n`);
  git('add', 'app.py');
  const env = { ...process.env, PATH: `${dirname(process.execPath)}:/usr/bin:/bin` };
  const blocked = spawnSync('git', ['commit', '-m', 'x'], { cwd: dir, encoding: 'utf8', env });
  assert.notEqual(blocked.status, 0);
  assert.match(blocked.stdout + blocked.stderr, /Stripe live secret key/);

  writeFileSync(hook, hookScript('/nonexistent/node', '/nonexistent/envguard.js'));
  const gone = spawnSync('git', ['commit', '-m', 'x'], { cwd: dir, encoding: 'utf8', env: { ...env, PATH: '/usr/bin:/bin' } });
  assert.notEqual(gone.status, 0);
  assert.match(gone.stderr, /can't find envguard/);
});

test('uninstall removes only an envguard hook', () => {
  const hook = join(dir, '.git/hooks/pre-commit');
  assert.equal(spawnSync(process.execPath, [BIN, 'install'], { cwd: dir }).status, 0);
  const r = spawnSync(process.execPath, [BIN, 'uninstall'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.match(r.stdout, /removed envguard from .*pre-commit/);
  writeFileSync(hook, '#!/bin/sh\nnpm run lint\n');
  const again = spawnSync(process.execPath, [BIN, 'uninstall'], { cwd: dir, encoding: 'utf8' });
  assert.match(again.stdout, /no envguard hooks installed/);
  assert.ok(readFileSync(hook, 'utf8').includes('npm run lint'));
});

test('install --append adds to an existing hook and uninstall takes it back out', () => {
  const { chmodSync } = fs;
  const hook = join(dir, '.git/hooks/pre-commit');
  writeFileSync(hook, '#!/bin/sh\necho lint-ok\n');
  chmodSync(hook, 0o755);
  const refused = spawnSync(process.execPath, [BIN, 'install'], { cwd: dir, encoding: 'utf8' });
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, /--append/);

  assert.equal(spawnSync(process.execPath, [BIN, 'install', '--append'], { cwd: dir }).status, 0);
  assert.equal(spawnSync(process.execPath, [BIN, 'install', '--append'], { cwd: dir }).status, 0, 'idempotent');
  const text = readFileSync(hook, 'utf8');
  assert.equal(text.match(/>>> envguard >>>/g).length, 1);

  writeFileSync(join(dir, 'app.py'), `STRIPE = "${FAKE.stripe}"\n`);
  git('add', 'app.py');
  const blocked = spawnSync('git', ['commit', '-m', 'x'], { cwd: dir, encoding: 'utf8' });
  assert.notEqual(blocked.status, 0);
  assert.match(blocked.stdout + blocked.stderr, /lint-ok/);

  spawnSync(process.execPath, [BIN, 'uninstall'], { cwd: dir });
  assert.equal(readFileSync(hook, 'utf8'), '#!/bin/sh\necho lint-ok\n');
});

test('install writes to .husky/pre-commit when husky manages hooks', () => {
  fs.mkdirSync(join(dir, '.husky/_'), { recursive: true });
  writeFileSync(join(dir, '.husky/pre-commit'), 'npm test\n');
  git('config', 'core.hooksPath', '.husky/_');
  const r = spawnSync(process.execPath, [BIN, 'install'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Husky detected/);
  const text = readFileSync(join(dir, '.husky/pre-commit'), 'utf8');
  assert.match(text, /^npm test\n\n# >>> envguard >>>\n.*\nnpx --no envguard staged \|\| exit 1\n# <<< envguard <<<\n$/);
  assert.ok(!text.includes(process.execPath), 'no machine-specific paths in a committed file');
  assert.ok(!fs.existsSync(join(dir, '.husky/_/pre-commit')));
  spawnSync(process.execPath, [BIN, 'uninstall'], { cwd: dir });
  assert.equal(readFileSync(join(dir, '.husky/pre-commit'), 'utf8'), 'npm test\n');
});

test('scanHistory with a range only sees those commits', async () => {
  writeFileSync(join(dir, 'old.txt'), `${FAKE.github}\n`);
  git('add', '.');
  git('commit', '-q', '-m', 'old');
  const base = git('rev-parse', 'HEAD').trim();
  writeFileSync(join(dir, 'new.txt'), `${FAKE.openai}\n`);
  git('add', '.');
  git('commit', '-q', '-m', 'new');
  const f = await scanHistory(dir, { range: `${base}..HEAD` });
  assert.deepEqual(f.map((x) => x.file), ['new.txt']);
  await assert.rejects(scanHistory(dir, { range: '--output=/tmp/x' }), /invalid commit range/);
  await assert.rejects(scanHistory(dir, { range: 'nope..HEAD' }), /git log failed/);
});

test('pre-push hook blocks pushing a commit that contains a secret', () => {
  const remote = mkdtempSync(join(tmpdir(), 'envguard-remote-'));
  try {
    execFileSync('git', ['init', '-q', '--bare', remote]);
    git('remote', 'add', 'origin', remote);
    git('push', '-q', 'origin', 'main');
    assert.equal(spawnSync(process.execPath, [BIN, 'install', '--pre-push'], { cwd: dir }).status, 0);
    // committed with --no-verify, so only pre-push can catch it
    writeFileSync(join(dir, 'app.py'), `STRIPE = "${FAKE.stripe}"\n`);
    git('add', 'app.py');
    git('commit', '-q', '--no-verify', '-m', 'oops');
    const push = spawnSync('git', ['push', 'origin', 'main'], { cwd: dir, encoding: 'utf8' });
    assert.notEqual(push.status, 0);
    assert.match(push.stdout + push.stderr, /Push blocked/);

    git('checkout', '-q', '-b', 'clean', 'HEAD~1');
    writeFileSync(join(dir, 'ok.txt'), 'fine\n');
    git('add', 'ok.txt');
    git('commit', '-q', '-m', 'ok');
    const ok = spawnSync('git', ['push', 'origin', 'clean'], { cwd: dir, encoding: 'utf8' });
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  } finally {
    rmSync(remote, { recursive: true, force: true });
  }
});

test('scanning a single file in a repo reports its repo-relative path', () => {
  fs.mkdirSync(join(dir, 'src'));
  writeFileSync(join(dir, 'src/a.js'), `k = "${FAKE.github}"\n`);
  assert.deepEqual(scanWorkingTree(join(dir, 'src/a.js')).map((f) => f.file), ['src/a.js']);
});

test('history findings carry the commit subject', async () => {
  writeFileSync(join(dir, 'a.txt'), `${FAKE.github}\n`);
  git('add', '.');
  git('commit', '-q', '-m', 'wire up the deploy bot');
  const [f] = await scanHistory(dir);
  assert.equal(f.commit.subject, 'wire up the deploy bot');
  assert.equal(f.commit.author, 'Test');
  const r = spawnSync(process.execPath, [BIN, 'history'], { cwd: dir, encoding: 'utf8' });
  assert.match(r.stdout, /introduced in [0-9a-f]{10} "wire up the deploy bot" on \d{4}-\d\d-\d\d by Test/);
});

test('history marks whether each finding is still in HEAD', async () => {
  writeFileSync(join(dir, 'a.txt'), `${FAKE.github}\n`);
  writeFileSync(join(dir, 'b.txt'), `${FAKE.openai}\n`);
  git('add', '.');
  git('commit', '-q', '-m', 'add');
  writeFileSync(join(dir, 'b.txt'), 'cleaned\n');
  git('commit', '-q', '-am', 'clean');
  const f = await scanHistory(dir);
  assert.deepEqual(f.map((x) => [x.file, x.inHead]).sort(), [['a.txt', true], ['b.txt', false]]);
});

test('history sees secrets added while resolving a merge conflict', async (t) => {
  const { gitVersionAtLeast } = await import('../src/scanner.js');
  if (!gitVersionAtLeast(2, 36)) return t.skip('needs git 2.36+');
  writeFileSync(join(dir, 'cfg.txt'), 'token=none\n');
  git('add', '.');
  git('commit', '-q', '-m', 'base');
  git('checkout', '-q', '-b', 'feature');
  writeFileSync(join(dir, 'cfg.txt'), 'token=feature\n');
  git('commit', '-q', '-am', 'feature');
  git('checkout', '-q', 'main');
  writeFileSync(join(dir, 'cfg.txt'), 'token=main\n');
  git('commit', '-q', '-am', 'main');
  spawnSync('git', ['merge', 'feature'], { cwd: dir });
  writeFileSync(join(dir, 'cfg.txt'), `token=${FAKE.github}\n`);
  git('commit', '-q', '-am', 'merge feature');
  const merge = git('rev-parse', 'HEAD').trim();
  const f = await scanHistory(dir);
  assert.deepEqual(f.map((x) => [x.rule, x.commit.sha]), [['github-token', merge]]);
});

test('scanHistory reports progress per commit', async () => {
  const seen = [];
  await scanHistory(dir, { onProgress: (n) => seen.push(n) });
  assert.deepEqual(seen, [1]);
});

test('init ignores .env files and installs the hook, idempotently', () => {
  writeFileSync(join(dir, '.gitignore'), 'node_modules/\n');
  const r = spawnSync(process.execPath, [BIN, 'init'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /added \.env patterns/);
  assert.match(readFileSync(join(dir, '.gitignore'), 'utf8'), /^node_modules\/\n\n# Secrets.*\n\.env\n\.env\.\*\n!\.env\.example\n/);
  assert.ok(fs.existsSync(join(dir, '.git/hooks/pre-commit')));
  writeFileSync(join(dir, '.env.example'), 'KEY=\n');
  assert.equal(git('status', '--porcelain', '--', '.env.example').trim(), '?? .env.example', '.env.example stays committable');
  const again = spawnSync(process.execPath, [BIN, 'init'], { cwd: dir, encoding: 'utf8' });
  assert.match(again.stdout, /already ignores/);
});

test('blocked commits explain how to unstage risky files and silence false positives', () => {
  writeFileSync(join(dir, '.env'), 'X=1\n');
  writeFileSync(join(dir, 'a.py'), `K = "${FAKE.github}"\n`);
  git('add', '-f', '.env', 'a.py');
  const r = spawnSync(process.execPath, [BIN, 'staged'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /git rm --cached \.env\n/);
  assert.match(r.stdout, /echo '\.env' >> \.gitignore/);
  assert.match(r.stdout, /envguard:allow=github-token/);
});

test('a secret copied into another file is still in HEAD after the first copy is removed', async () => {
  writeFileSync(join(dir, 'a.txt'), `${FAKE.github}\n`);
  git('add', '.');
  git('commit', '-q', '-m', 'a');
  writeFileSync(join(dir, 'b.txt'), `${FAKE.github}\n`);
  git('add', '.');
  git('commit', '-q', '-m', 'b');
  git('rm', '-q', 'a.txt');
  git('commit', '-q', '-m', 'clean a');
  const [f] = await scanHistory(dir);
  assert.equal(f.file, 'a.txt');
  assert.deepEqual(f.files, ['a.txt', 'b.txt']);
  assert.equal(f.inHead, true);
  assert.deepEqual(f.inHeadFiles, ['b.txt']);
  const r = spawnSync(process.execPath, [BIN, 'history'], { cwd: dir, encoding: 'utf8' });
  assert.match(r.stdout, /still in HEAD in b\.txt/);
});
