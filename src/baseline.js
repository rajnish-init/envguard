import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { RULES } from './rules.js';

export const BASELINE_FILE = '.envguard-baseline.json';

/**
 * Stable id for a finding. Hashes the secret instead of storing it, so the
 * baseline file is safe to commit. Risky files are identified by path.
 */
const MARKER_RULES = new Set(RULES.filter((r) => r.marker).map((r) => r.id));

export function fingerprint(f) {
  // Rules whose match is a fixed header (BEGIN PRIVATE KEY) are told apart by
  // file, so baselining one key doesn't silently baseline every future key.
  const what = f.rule === 'risky-file' || MARKER_RULES.has(f.rule) ? `file:${f.file}` : f.secret;
  return createHash('sha256').update(`${f.rule}\0${what}`).digest('hex').slice(0, 32);
}

export function loadBaseline(root, path) {
  const file = path ? resolve(path) : join(root, BASELINE_FILE);
  if (!existsSync(file)) {
    if (path) throw new Error(`baseline file not found: ${file}`);
    return new Set();
  }
  let data;
  try {
    data = JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    throw new Error(`${file}: ${err.message}`);
  }
  if (!Array.isArray(data?.findings)) throw new Error(`${file}: expected a "findings" array`);
  return new Set(data.findings.map((f) => f.fingerprint));
}

export function writeBaseline(file, findings) {
  const seen = new Map();
  for (const f of findings) {
    const fp = fingerprint(f);
    if (!seen.has(fp)) seen.set(fp, { fingerprint: fp, rule: f.rule, file: f.file, line: f.line });
  }
  const list = [...seen.values()].sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  const body = {
    note: 'Known findings accepted by envguard. Secrets are stored as hashes only. Regenerate with: envguard baseline',
    findings: list,
  };
  writeFileSync(file, JSON.stringify(body, null, 2) + '\n');
  return list.length;
}
