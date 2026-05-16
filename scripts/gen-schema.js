// Regenerate schema/envguard.schema.json from the rule list: npm run gen:schema
import { writeFileSync } from 'node:fs';
import { RULES } from '../src/rules.js';

const schema = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  $id: 'https://raw.githubusercontent.com/rajnish-init/envguard/main/schema/envguard.schema.json',
  title: 'envguard configuration (.envguard.json)',
  type: 'object',
  additionalProperties: false,
  properties: {
    $schema: { type: 'string' },
    disable: {
      description: 'Built-in rules to turn off. See: envguard rules',
      type: 'array',
      uniqueItems: true,
      items: { enum: [...RULES.map((r) => r.id), 'risky-file'] },
    },
    rules: {
      description: 'Extra rules for credentials envguard does not know about.',
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'regex'],
        properties: {
          id: { type: 'string', pattern: '^[a-z0-9][a-z0-9-]*$' },
          description: { type: 'string' },
          regex: { type: 'string', description: 'JavaScript regex. The first capture group (or the whole match) is the secret.' },
          flags: { type: 'string', pattern: '^[imsu]*$' },
          group: { type: 'integer', minimum: 0 },
          minEntropy: { type: 'number', minimum: 0, description: 'Skip matches less random than this (Shannon bits per character, e.g. 3.2).' },
          paths: { type: 'array', items: { type: 'string' }, description: 'Only apply the rule to these paths (.envguardignore glob syntax).' },
        },
      },
    },
    allow: { description: 'Regexes for values that are never secrets (test keys, public IDs).', type: 'array', items: { type: 'string' } },
    ignore: { description: 'Paths to skip, same syntax as .envguardignore.', type: 'array', items: { type: 'string' } },
  },
};

writeFileSync(new URL('../schema/envguard.schema.json', import.meta.url), JSON.stringify(schema, null, 2) + '\n');
