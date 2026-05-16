import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseConfig, loadConfig } from '../src/config.js';
import { scanWorkingTree } from '../src/scanner.js';
import { FAKE, gen } from './fixtures.js';

let dir;
beforeEach(() => (dir = mkdtempSync(join(tmpdir(), 'envguard-cfg-'))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const write = (name, text) => writeFileSync(join(dir, name), text);
const rules = () => scanWorkingTree(dir).map((f) => f.rule).sort();

test('no config file means all built-in rules', () => {
  write('a.txt', `${FAKE.github}\n`);
  write('.env', 'X=1\n');
  assert.deepEqual(rules(), ['github-token', 'risky-file']);
});

test('disable turns off rules, including risky-file', () => {
  write('a.txt', `${FAKE.github}\n`);
  write('.env', 'X=1\n');
  write('.envguard.json', JSON.stringify({ disable: ['github-token', 'risky-file'] }));
  assert.deepEqual(rules(), []);
});

test('custom rules are applied, with or without a capture group', () => {
  write('.envguard.json', JSON.stringify({
    rules: [
      { id: 'acme-key', description: 'ACME key', regex: 'acme_[a-z0-9]{24}' },
      { id: 'acme-secret', regex: 'ACME_SECRET=(\\w{16,})' },
    ],
  }));
  write('a.txt', `k = acme_${gen(24, 'lower')}\nACME_SECRET=${gen(20)}\n`);
  const f = scanWorkingTree(dir);
  assert.deepEqual(f.map((x) => x.rule), ['acme-key', 'acme-secret']);
  assert.ok(f[0].secret.startsWith('acme_'));
  assert.ok(!f[1].secret.startsWith('ACME_SECRET'));
  assert.equal(f[1].description, 'acme-secret');
});

test('allow regexes skip matching values', () => {
  write('.envguard.json', JSON.stringify({ allow: ['^ghp_a1B2'] }));
  write('a.txt', `${FAKE.github}\n`);
  assert.deepEqual(rules(), []);
});

test('ignore globs add to .envguardignore', () => {
  write('.envguard.json', JSON.stringify({ ignore: ['a.txt'] }));
  write('a.txt', `${FAKE.github}\n`);
  assert.deepEqual(rules(), []);
});

test('invalid config is rejected with a clear message', () => {
  assert.throws(() => parseConfig({ disabled: [] }), /unknown key "disabled"/);
  assert.throws(() => parseConfig({ disable: ['nope'] }), /unknown rule "nope"/);
  assert.throws(() => parseConfig({ disable: 'jwt' }), /"disable" must be an array/);
  assert.throws(() => parseConfig({ rules: [{ id: 'x', regex: '(' }] }), /invalid regex in rule x/);
  assert.throws(() => parseConfig({ rules: [{ id: 'jwt', regex: 'a' }] }), /clashes with a built-in/);
  assert.throws(() => parseConfig({ rules: [{ id: 'Bad Id', regex: 'a' }] }), /"id" must be/);
  write('.envguard.json', '{ nope');
  assert.throws(() => loadConfig(dir), /\.envguard\.json: /);
  assert.throws(() => loadConfig(dir, join(dir, 'missing.json')), /config file not found/);
});

test('custom rules can be limited to paths', () => {
  write('.envguard.json', JSON.stringify({ rules: [{ id: 'tf-pass', regex: 'admin_password = (\\S+)', paths: ['*.tf', 'infra/**'] }] }));
  write('main.tf', 'admin_password = Zr8pQ2mL9x\n');
  write('notes.md', 'admin_password = Zr8pQ2mL9x\n');
  assert.deepEqual(scanWorkingTree(dir).map((f) => f.file), ['main.tf']);
  assert.throws(() => parseConfig({ rules: [{ id: 'x', regex: 'a', paths: '*.tf' }] }), /"paths" must be an array/);
});
