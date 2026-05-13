import { readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { RULES } from './rules.js';

export const CONFIG_FILE = '.envguard.json';

export class ConfigError extends Error {}

const KEYS = new Set(['$schema', 'disable', 'rules', 'allow', 'ignore']);
const RULE_KEYS = new Set(['id', 'description', 'regex', 'flags', 'group', 'minEntropy']);

/**
 * Load .envguard.json from the repo root (or an explicit path):
 * {
 *   "disable": ["jwt", "risky-file"],        built-in rules to turn off
 *   "rules": [{ "id": "acme-key", "description": "ACME key", "regex": "acme_[a-z0-9]{32}" }],
 *   "allow": ["^AKIA0000"],                  regexes for values that are never secrets
 *   "ignore": ["vendor/**"]                  paths, same syntax as .envguardignore
 * }
 */
export function loadConfig(root, path) {
  const file = path ? resolve(path) : join(root, CONFIG_FILE);
  if (!existsSync(file)) {
    if (path) throw new ConfigError(`config file not found: ${file}`);
    return parseConfig({});
  }
  let raw;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    throw new ConfigError(`${file}: ${err.message}`);
  }
  try {
    return parseConfig(raw);
  } catch (err) {
    throw new ConfigError(`${file}: ${err.message}`);
  }
}

export function parseConfig(raw) {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new ConfigError('config must be a JSON object');
  for (const k of Object.keys(raw)) if (!KEYS.has(k)) throw new ConfigError(`unknown key "${k}"`);

  const list = (k) => {
    const v = raw[k] ?? [];
    if (!Array.isArray(v)) throw new ConfigError(`"${k}" must be an array`);
    return v;
  };

  const known = new Set([...RULES.map((r) => r.id), 'risky-file']);
  const disable = new Set(list('disable'));
  for (const id of disable) if (!known.has(id)) throw new ConfigError(`"disable" names unknown rule "${id}"`);

  const custom = list('rules').map(compileRule);
  for (const r of custom) if (known.has(r.id)) throw new ConfigError(`custom rule id "${r.id}" clashes with a built-in rule`);

  return {
    rules: [...RULES.filter((r) => !disable.has(r.id)), ...custom],
    checkFiles: !disable.has('risky-file'),
    allowlist: list('allow').map((src) => regex(src, '', 'allow')),
    ignore: list('ignore').map(String),
  };
}

function regex(src, flags, where) {
  try {
    return new RegExp(src, flags);
  } catch (err) {
    throw new ConfigError(`invalid regex in ${where}: ${err.message}`);
  }
}

function compileRule(r, i) {
  if (typeof r !== 'object' || r === null) throw new ConfigError(`rules[${i}] must be an object`);
  for (const k of Object.keys(r)) if (!RULE_KEYS.has(k)) throw new ConfigError(`rules[${i}]: unknown key "${k}"`);
  if (!/^[a-z0-9][a-z0-9-]*$/.test(r.id ?? '')) throw new ConfigError(`rules[${i}]: "id" must be lowercase letters, digits and dashes`);
  if (typeof r.regex !== 'string') throw new ConfigError(`rules[${i}] (${r.id}): "regex" must be a string`);
  const flags = [...new Set(`${r.flags ?? ''}g`)].join('');
  const re = regex(r.regex, flags, `rule ${r.id}`);
  // Without a capture group the whole match is the secret
  const groups = new RegExp(`${r.regex}|`, flags.replace('g', '')).exec('').length - 1;
  return {
    id: r.id,
    description: r.description ?? r.id,
    regex: re,
    group: r.group ?? (groups > 0 ? 1 : 0),
    minEntropy: r.minEntropy,
    custom: true,
  };
}
