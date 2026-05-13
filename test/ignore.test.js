import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseIgnore } from '../src/ignore.js';

const check = (rules, path) => parseIgnore(rules)(path);

test('globs match at any depth', () => {
  assert.ok(check('*.md', 'docs/a/readme.md'));
  assert.ok(!check('*.md', 'docs/a/readme.mdx'));
  assert.ok(check('docs/examples/*.md', 'docs/examples/a.md'));
  assert.ok(!check('docs/examples/*.md', 'docs/examples/deep/a.md'));
  assert.ok(check('test/**', 'test/fixtures/keys.txt'));
});

test('a bare name matches a directory and its contents', () => {
  assert.ok(check('fixtures', 'packages/a/fixtures/keys.txt'));
  assert.ok(check('fixtures/', 'fixtures/keys.txt'));
  assert.ok(!check('fixtures', 'src/fixtures.js'));
});

test('a leading slash anchors to the root', () => {
  assert.ok(check('/build', 'build/out.js'));
  assert.ok(!check('/build', 'src/build/out.js'));
});

test('negation re-includes paths, last match wins', () => {
  const rules = 'test/**\n!test/integration/**\n';
  assert.ok(check(rules, 'test/unit/a.js'));
  assert.ok(!check(rules, 'test/integration/a.js'));
});

test('comments, blank lines and CRLF are ignored', () => {
  assert.ok(check('# fixtures\r\n\r\nfixtures\r\n', 'fixtures/a'));
});
