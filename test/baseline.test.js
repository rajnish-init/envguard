import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fingerprint } from '../src/baseline.js';
import { FAKE } from './fixtures.js';

test('fingerprints depend on rule and secret, not location', () => {
  const a = fingerprint({ rule: 'github-token', secret: FAKE.github, file: 'a.js', line: 1 });
  assert.equal(a, fingerprint({ rule: 'github-token', secret: FAKE.github, file: 'b.js', line: 9 }));
  assert.notEqual(a, fingerprint({ rule: 'github-token', secret: FAKE.openai, file: 'a.js', line: 1 }));
  assert.match(a, /^[0-9a-f]{32}$/);
});

test('private key findings are fingerprinted by file, since every header is identical', () => {
  const header = '-----BEGIN ' + 'PRIVATE KEY-----';
  const one = fingerprint({ rule: 'private-key', secret: header, file: 'deploy/key.txt' });
  assert.notEqual(one, fingerprint({ rule: 'private-key', secret: header, file: 'other/key.txt' }));
  assert.notEqual(fingerprint({ rule: 'risky-file', secret: '', file: '.env' }), fingerprint({ rule: 'risky-file', secret: '', file: 'a/.env' }));
});
