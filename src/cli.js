import { parseArgs } from 'node:util';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanWorkingTree, scanStaged, scanHistory, isGitRepo, repoRoot } from './scanner.js';
import { installHook, uninstallHook } from './hooks.js';
import { colorEnabled, formatJson, formatSarif, formatText } from './format.js';
import { loadConfig } from './config.js';
import { RULES } from './rules.js';
import { fingerprint, loadBaseline, writeBaseline, BASELINE_FILE } from './baseline.js';

const BIN = fileURLToPath(new URL('../bin/envguard.js', import.meta.url));

export const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

export const HELP = `envguard - keep API keys and .env files out of git

Usage:
  envguard scan [dir]       scan files in the working tree (default: .)
  envguard staged           scan staged changes (what the pre-commit hook runs)
  envguard history [dir]    scan every commit on every branch for leaked secrets
  envguard install [dir]    install the git pre-commit hook
  envguard uninstall [dir]  remove the hook (only if envguard installed it)
  envguard baseline [dir]   accept current findings (working tree + history) as known
  envguard rules            list detection rules (ids work in config and envguard:allow=)

Options:
  -f, --format <fmt>        text (default), json or sarif
  --json                    same as --format json
  --show                    print secrets unredacted (careful)
  -c, --config <file>       config file (default: .envguard.json in the repo root)
  --baseline <file>         baseline file (default: .envguard-baseline.json in the repo root)
  --no-baseline             report everything, including baselined findings
  --append                  install: add envguard to an existing pre-commit hook
  --range <a..b>            history: only scan these commits (e.g. origin/main..HEAD)
  -v, --version             print the version
  -h, --help                show this help

Silence a line with a trailing "envguard:allow" comment, or list paths
in .envguardignore (globs, one per line).
Exit code: 0 = clean, 1 = findings, 2 = usage error.
`;

export class UsageError extends Error {}

/**
 * Run the CLI. Returns the exit code: 0 clean, 1 findings, 2 usage error.
 * io lets tests capture output without spawning a process.
 */
export async function main(argv, io = {}) {
  const { stdout = process.stdout, stderr = process.stderr, env = process.env } = io;
  const out = (s) => stdout.write(s);
  const err = (s) => stderr.write(s);

  let values, positionals;
  try {
    ({ values, positionals } = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        json: { type: 'boolean' },
        format: { type: 'string', short: 'f' },
        show: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' },
        version: { type: 'boolean', short: 'v' },
        config: { type: 'string', short: 'c' },
        baseline: { type: 'string' },
        'no-baseline': { type: 'boolean' },
        append: { type: 'boolean' },
        range: { type: 'string' },
      },
    }));
  } catch (e) {
    throw new UsageError(`${e.message}\nRun "envguard --help" for usage.`);
  }

  const format = values.format ?? (values.json ? 'json' : 'text');
  if (!['text', 'json', 'sarif'].includes(format)) throw new UsageError(`unknown format "${format}" (expected text, json or sarif)`);
  if (format === 'json') values.json = true;

  const [cmd, dirArg] = positionals;
  const root = resolve(dirArg || '.');

  if (values.version) {
    out(`${VERSION}\n`);
    return 0;
  }

  if (values.help || !cmd) {
    out(HELP + '\n');
    return cmd || values.help ? 0 : 2;
  }

  const needGit = () => {
    if (!isGitRepo(root)) throw new UsageError(`${root} is not a git repository`);
  };

  if (cmd === 'rules') {
    const base = isGitRepo(root) ? root : process.cwd();
    const config = loadConfig(base, values.config);
    const active = new Set(config.rules.map((r) => r.id));
    const all = [...RULES, ...config.rules.filter((r) => r.custom)];
    const list = all.map((r) => ({ id: r.id, description: r.description, enabled: active.has(r.id), custom: !!r.custom }));
    list.push({ id: 'risky-file', description: 'File that should never be committed (.env, keys, ...)', enabled: config.checkFiles, custom: false });
    if (values.json) out(JSON.stringify(list, null, 2) + '\n');
    else {
      const w = Math.max(...list.map((r) => r.id.length));
      for (const r of list) {
        const tag = !r.enabled ? '  (disabled)' : r.custom ? '  (custom)' : '';
        out(`${r.id.padEnd(w)}  ${r.description}${tag}\n`);
      }
    }
    return 0;
  }

  const stats = {};
  const opts = { configPath: values.config, stats, range: values.range };
  let findings;
  if (cmd === 'scan') findings = scanWorkingTree(root, opts);
  else if (cmd === 'staged') {
    needGit();
    findings = scanStaged(root, opts);
  } else if (cmd === 'history') {
    needGit();
    findings = await scanHistory(root, opts);
  } else if (cmd === 'baseline') {
    const base = isGitRepo(root) ? repoRoot(root) : root;
    const all = scanWorkingTree(root, opts);
    if (isGitRepo(root)) all.push(...(await scanHistory(root, opts)));
    const file = values.baseline ? resolve(values.baseline) : join(base, BASELINE_FILE);
    const n = writeBaseline(file, all);
    out(`wrote ${n} finding${n === 1 ? '' : 's'} to ${file}\n`);
    out('Commit it so teammates and CI share it. Baselined secrets are still exposed: rotate them.\n');
    return 0;
  } else if (cmd === 'install') {
    needGit();
    try {
      const { hook, appended, husky } = installHook(root, { nodePath: process.execPath, binPath: BIN, append: values.append });
      out(appended ? `added envguard to pre-commit hook ${hook}\n` : `installed pre-commit hook at ${hook}\n`);
      if (husky) out('Husky detected: commit .husky/pre-commit and add envguard to devDependencies so it runs for everyone.\n');
    } catch (e) {
      throw e.usage ? new UsageError(e.message) : e;
    }
    return 0;
  } else if (cmd === 'uninstall') {
    needGit();
    const removed = uninstallHook(root);
    out(removed ? `removed pre-commit hook ${removed}\n` : 'no envguard pre-commit hook installed\n');
    return 0;
  } else {
    err(`envguard: unknown command "${cmd}"\n\n`);
    out(HELP + '\n');
    return 2;
  }

  findings = findings.map((f) => ({ ...f, fingerprint: fingerprint(f) }));
  if (!values['no-baseline']) {
    const known = loadBaseline(isGitRepo(root) ? repoRoot(root) : root, values.baseline);
    findings = findings.filter((f) => !known.has(f.fingerprint));
  }

  if (format === 'sarif') out(formatSarif(findings, { version: VERSION, rules: RULES }));
  else if (format === 'json') out(formatJson(findings, { show: values.show }));
  else out(formatText(findings, { cmd, stats, show: values.show, color: colorEnabled(env, stdout.isTTY) }));
  return findings.length ? 1 : 0;
}
