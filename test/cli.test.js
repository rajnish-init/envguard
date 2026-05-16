import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { main } from '../src/cli.js';
import { FAKE } from './fixtures.js';

const BIN = fileURLToPath(new URL('../bin/envguard.js', import.meta.url));
const run = (args, opts = {}) => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8', ...opts });

/** Run main() in-process and capture its output. */
async function cli(args, env = {}) {
  let stdout = '';
  let stderr = '';
  const code = await main(args, {
    stdout: { write: (s) => (stdout += s), isTTY: false },
    stderr: { write: (s) => (stderr += s) },
    env,
  });
  return { code, stdout, stderr };
}

let dir;
beforeEach(() => (dir = mkdtempSync(join(tmpdir(), 'envguard-cli-'))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));

test('unknown options exit 2 without a stack trace', () => {
  const r = run(['scan', '--bogus']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /^envguard: Unknown option '--bogus'/);
  assert.doesNotMatch(r.stderr, /at .*\.js:\d+/);
});

test('scanning a missing directory exits 2', () => {
  const r = run(['scan', '/definitely/not/here']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /^envguard: /);
});

test('no command prints help and exits 2; --help exits 0', async () => {
  assert.equal((await cli([])).code, 2);
  const h = await cli(['--help']);
  assert.equal(h.code, 0);
  assert.match(h.stdout, /Usage:/);
});

test('text output includes line and column', async () => {
  writeFileSync(join(dir, 'a.js'), `\nconst k = "${FAKE.github}";\n`);
  const r = await cli(['scan', dir]);
  assert.equal(r.code, 1);
  assert.match(r.stdout, /a\.js:2:12/);
});

test('NO_COLOR and FORCE_COLOR control ANSI output', async () => {
  assert.doesNotMatch((await cli(['scan', dir])).stdout, /\x1b\[/, 'piped output is plain');
  assert.match((await cli(['scan', dir], { FORCE_COLOR: '1' })).stdout, /\x1b\[32m/);
  assert.doesNotMatch((await cli(['scan', dir], { FORCE_COLOR: '1', NO_COLOR: '1' })).stdout, /\x1b\[/);
});

test('--json redacts secrets unless --show', async () => {
  writeFileSync(join(dir, 'a.js'), `k = "${FAKE.github}"\n`);
  const [f] = JSON.parse((await cli(['scan', dir, '--json'])).stdout);
  assert.notEqual(f.secret, FAKE.github);
  const [g] = JSON.parse((await cli(['scan', dir, '--json', '--show'])).stdout);
  assert.equal(g.secret, FAKE.github);
});

test('--version prints the package version', async () => {
  const r = await cli(['--version']);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /^\d+\.\d+\.\d+\n$/);
});

test('rules lists built-in rules and reflects the config', async () => {
  writeFileSync(join(dir, 'cfg.json'), JSON.stringify({ disable: ['jwt'], rules: [{ id: 'acme', regex: 'acme_\\w+' }] }));
  const r = await cli(['rules', '--config', join(dir, 'cfg.json')]);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /^aws-access-key\s+AWS access key ID$/m);
  assert.match(r.stdout, /^jwt\s+.*\(disabled\)$/m);
  assert.match(r.stdout, /^acme\s+acme\s+\(custom\)$/m);
  const list = JSON.parse((await cli(['rules', '--json'])).stdout);
  assert.ok(list.some((x) => x.id === 'risky-file' && x.enabled));
});

test('closing the output pipe early is not a crash', () => {
  const r = spawnSync('sh', ['-c', `"${process.execPath}" "${BIN}" rules | head -1`], { encoding: 'utf8' });
  assert.equal(r.stderr, '');
  assert.match(r.stdout, /^aws-access-key/);
});

test('baseline suppresses known findings but not new ones', async () => {
  const { readFileSync } = await import('node:fs');
  writeFileSync(join(dir, 'old.js'), `k = "${FAKE.github}"\n`);
  const b = await cli(['baseline', dir]);
  assert.equal(b.code, 0, b.stderr);
  const saved = readFileSync(join(dir, '.envguard-baseline.json'), 'utf8');
  assert.ok(!saved.includes(FAKE.github), 'baseline stores hashes, not secrets');

  assert.equal((await cli(['scan', dir])).code, 0);
  writeFileSync(join(dir, 'new.js'), `k = "${FAKE.openai}"\n`);
  const r = await cli(['scan', dir, '--json']);
  assert.deepEqual(JSON.parse(r.stdout).map((f) => f.file), ['new.js']);
  const all = await cli(['scan', dir, '--json', '--no-baseline']);
  assert.equal(JSON.parse(all.stdout).length, 2);
});

test('--format sarif produces a SARIF 2.1.0 log', async () => {
  writeFileSync(join(dir, 'a b.js'), `\nk = "${FAKE.github}"\n`);
  const r = await cli(['scan', dir, '--format', 'sarif']);
  assert.equal(r.code, 1);
  const log = JSON.parse(r.stdout);
  assert.equal(log.version, '2.1.0');
  const [run] = log.runs;
  assert.deepEqual(run.tool.driver.rules.map((x) => x.id), ['github-token']);
  const [res] = run.results;
  assert.equal(res.ruleId, 'github-token');
  assert.equal(res.locations[0].physicalLocation.artifactLocation.uri, 'a%20b.js');
  assert.deepEqual(res.locations[0].physicalLocation.region, { startLine: 2, startColumn: 6 });
  assert.ok(!r.stdout.includes(FAKE.github), 'SARIF never contains the raw secret');
  assert.ok(res.partialFingerprints.envguard);
});

test('unknown --format is a usage error', async () => {
  await assert.rejects(cli(['scan', dir, '--format', 'xml']), /unknown format "xml"/);
});

test('text output links to where leaked keys can be revoked', async () => {
  writeFileSync(join(dir, 'a.js'), `k = "${FAKE.github}"\nj = "${FAKE.github}"\n`);
  const r = await cli(['scan', dir]);
  assert.match(r.stdout, /Revoke and reissue:\n  GitHub token: https:\/\/github\.com\/settings\/tokens\n/);
  assert.equal(r.stdout.match(/settings\/tokens/g).length, 1, 'listed once per rule');
});

test('a clean scan says how much was scanned', async () => {
  writeFileSync(join(dir, 'a.js'), 'ok\n');
  writeFileSync(join(dir, 'b.js'), 'ok\n');
  assert.match((await cli(['scan', dir])).stdout, /no secrets found in 2 files \(scan\)/);
});

test('envguard finds nothing in its own source', async () => {
  const repo = fileURLToPath(new URL('..', import.meta.url));
  const r = await cli(['scan', repo]);
  assert.equal(r.code, 0, r.stdout);
});

test('scan accepts several paths, including single files', async () => {
  writeFileSync(join(dir, 'a.js'), `k = "${FAKE.github}"\n`);
  writeFileSync(join(dir, 'b.js'), `k = "${FAKE.openai}"\n`);
  writeFileSync(join(dir, 'c.js'), `k = "${FAKE.stripe}"\n`);
  const r = await cli(['scan', join(dir, 'a.js'), join(dir, 'c.js'), '--json']);
  assert.deepEqual(JSON.parse(r.stdout).map((f) => f.file), ['a.js', 'c.js']);
  await assert.rejects(cli(['history', dir, dir]), /too many arguments/);
});

test('--output writes the report to a file and prints a summary', async () => {
  const { readFileSync } = await import('node:fs');
  writeFileSync(join(dir, 'a.js'), `k = "${FAKE.github}"\n`);
  const out = join(dir, 'report.sarif');
  const r = await cli(['scan', join(dir, 'a.js'), '--format', 'sarif', '--output', out]);
  assert.equal(r.code, 1);
  assert.match(r.stdout, /1 potential secret found/);
  assert.equal(JSON.parse(readFileSync(out, 'utf8')).runs[0].results.length, 1);
});

test('--exit-zero reports findings without failing', async () => {
  writeFileSync(join(dir, 'a.js'), `k = "${FAKE.github}"\n`);
  const r = await cli(['scan', dir, '--exit-zero']);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /potential secret/);
});

test('--format github emits escaped annotations plus the summary', async () => {
  writeFileSync(join(dir, 'a,b.js'), `\nk = "${FAKE.github}"\n`);
  const r = await cli(['scan', dir, '--format', 'github']);
  assert.equal(r.code, 1);
  assert.match(r.stdout, /^::error file=a%2Cb\.js,line=2,col=6,title=envguard%3A github-token::GitHub token ghp_\*+\w\w$/m);
  assert.match(r.stdout, /1 potential secret found/);
  assert.ok(!r.stdout.includes(FAKE.github));
});

test('files over the size limit are reported as skipped, and the limit is adjustable', async () => {
  writeFileSync(join(dir, 'big.txt'), 'x\n'.repeat(600) + `k = "${FAKE.github}"\n`);
  const r = await cli(['scan', dir, '--max-file-size', '1k']);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /skipped 1 file over the size limit \(big\.txt\)/);
  assert.equal((await cli(['scan', dir, '--max-file-size', '2k'])).code, 1);
  await assert.rejects(cli(['scan', dir, '--max-file-size', 'lots']), /invalid --max-file-size/);
});

test('history of a repo with no commits says it scanned 0 commits', async () => {
  execFileSync('git', ['init', '-q'], { cwd: dir });
  assert.match((await cli(['history', dir])).stdout, /no secrets found in 0 commits/);
});

test('scan - reads standard input', () => {
  const r = run(['scan', '-'], { input: `curl -H "x" https://api.github.com\ntoken=${FAKE.github}\n`, cwd: dir });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /<stdin>:2:7  GitHub token/);
  assert.equal(run(['scan', '-'], { input: 'nothing here\n', cwd: dir }).status, 0);
});

test('--quiet prints nothing on success but still reports findings', async () => {
  assert.equal((await cli(['scan', dir, '-q'])).stdout, '');
  writeFileSync(join(dir, 'a.js'), `k = "${FAKE.github}"\n`);
  assert.match((await cli(['scan', dir, '-q'])).stdout, /GitHub token/);
});

test('--no-color and --color override the environment', async () => {
  assert.doesNotMatch((await cli(['scan', dir, '--no-color'], { FORCE_COLOR: '1' })).stdout, /\x1b\[/);
  assert.match((await cli(['scan', dir, '--color'], { NO_COLOR: '1' })).stdout, /\x1b\[32m/);
});

test('the baseline applies when scanning single files and stdin', async () => {
  writeFileSync(join(dir, 'old.js'), `k = "${FAKE.github}"\n`);
  await cli(['baseline', dir]);
  assert.equal((await cli(['scan', join(dir, 'old.js')])).code, 0);
  assert.equal(run(['scan', '-'], { input: `k = "${FAKE.github}"\n`, cwd: dir }).status, 0);
});

test('lockfiles are scanned as text', async () => {
  writeFileSync(join(dir, 'yarn.lock'), `pkg@1.0.0:\n  resolved "https://ci:Tq9vLm2Xw8Zr@npm.corp.net/pkg/-/pkg-1.0.0.tgz"\n`);
  const r = await cli(['scan', dir, '--json']);
  assert.deepEqual(JSON.parse(r.stdout).map((f) => [f.file, f.rule]), [['yarn.lock', 'url-credentials']]);
});

test('--show is refused in CI unless the report goes to a file', async () => {
  await assert.rejects(cli(['scan', dir, '--show'], { CI: 'true' }), /refusing --show in CI/);
  assert.equal((await cli(['scan', dir, '--show', '--output', join(dir, 'r.json'), '--json'], { CI: 'true' })).code, 0);
});

test('with --output, --show only affects the file, never the printed summary', async () => {
  const { readFileSync } = await import('node:fs');
  writeFileSync(join(dir, 'a.js'), `k = "${FAKE.github}"\n`);
  const file = join(dir, 'r.json');
  const r = await cli(['scan', join(dir, 'a.js'), '--show', '--json', '--output', file]);
  assert.ok(!r.stdout.includes(FAKE.github));
  assert.ok(readFileSync(file, 'utf8').includes(FAKE.github));
});

test('history shows progress on a terminal and clears it afterwards', async () => {
  execFileSync('git', ['init', '-q'], { cwd: dir });
  execFileSync('git', ['-c', 'user.email=t@e', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'x'], { cwd: dir });
  let err = '';
  const io = { stdout: { write() {}, isTTY: false }, stderr: { write: (s) => (err += s), isTTY: true }, env: {} };
  await main(['history', dir], io);
  assert.match(err, /^\rscanning history: 1 commits\r\x1b\[K$/);
  err = '';
  await main(['history', dir], { ...io, env: { CI: 'true' } });
  assert.equal(err, '', 'never in CI');
});
