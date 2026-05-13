import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../bin/envguard.js', import.meta.url));
export const run = (args, opts = {}) => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8', ...opts });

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

test('no command prints help and exits 2', () => {
  const r = run([]);
  assert.equal(r.status, 2);
  assert.match(r.stdout, /Usage:/);
});

test('text output includes line and column', async () => {
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const { FAKE } = await import('./fixtures.js');
  const dir = mkdtempSync(join(tmpdir(), 'envguard-cli-'));
  try {
    writeFileSync(join(dir, 'a.js'), `\nconst k = "${FAKE.github}";\n`);
    const r = run(['scan', dir]);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /a\.js:2:12/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('NO_COLOR and FORCE_COLOR control ANSI output', async () => {
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const dir = mkdtempSync(join(tmpdir(), 'envguard-cli-'));
  try {
    const base = { ...process.env };
    delete base.NO_COLOR;
    delete base.FORCE_COLOR;
    assert.doesNotMatch(run(['scan', dir], { env: base }).stdout, /\x1b\[/, 'piped output is plain');
    assert.match(run(['scan', dir], { env: { ...base, FORCE_COLOR: '1' } }).stdout, /\x1b\[32m/);
    assert.doesNotMatch(run(['scan', dir], { env: { ...base, FORCE_COLOR: '1', NO_COLOR: '1' } }).stdout, /\x1b\[/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
