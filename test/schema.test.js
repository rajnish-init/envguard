import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RULES } from '../src/rules.js';

const schema = JSON.parse(readFileSync(new URL('../schema/envguard.schema.json', import.meta.url), 'utf8'));

test('config schema lists exactly the built-in rule ids (npm run gen:schema)', () => {
  assert.deepEqual(schema.properties.disable.items.enum, [...RULES.map((r) => r.id), 'risky-file']);
});

test('config schema covers every key the loader accepts', () => {
  assert.deepEqual(Object.keys(schema.properties).sort(), ['$schema', 'allow', 'disable', 'ignore', 'rules']);
});
