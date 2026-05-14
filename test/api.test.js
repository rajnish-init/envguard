import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as api from 'envguard';
import { FAKE } from './fixtures.js';

test('the package entry point exposes the documented API', () => {
  for (const name of ['scanWorkingTree', 'scanStaged', 'scanHistory', 'scanPush', 'scanLine', 'scanText', 'loadConfig', 'fingerprint', 'formatSarif']) {
    assert.equal(typeof api[name], 'function', name);
  }
  assert.ok(Array.isArray(api.RULES));
  assert.deepEqual(api.scanText(`k = "${FAKE.github}"`, 'a.js').map((f) => [f.file, f.line, f.rule]), [['a.js', 1, 'github-token']]);
});
