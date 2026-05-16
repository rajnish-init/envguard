import { parseArgs } from 'node:util';
import { readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanWorkingTree, scanStaged, scanHistory, scanPush, isGitRepo, repoRoot } from './scanner.js';
import { installHook, uninstallHook, ensureGitignore } from './hooks.js';
import { colorEnabled, formatGithub, formatJson, formatSarif, formatText } from './format.js';
import { loadConfig } from './config.js';
import { RULES, scanText } from './rules.js';
import { fingerprint, loadBaseline, writeBaseline, BASELINE_FILE } from './baseline.js';

const BIN = fileURLToPath(new URL('../bin/envguard.js', import.meta.url));

export const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

export const HELP = `envguard - keep API keys and .env files out of git

Usage: envguard <command> [options]

Setup:
  envguard init               ignore .env files and install the pre-commit hook
  envguard install [dir]      install the pre-commit hook (--pre-push: also pre-push;
                              --append: add to an existing hook)
  envguard uninstall [dir]    remove envguard's hooks (other hook content is kept)

Scan:
  envguard scan [path...]     files in the working tree (default .); - reads stdin
  envguard history [dir]      every commit on every branch (--range a..b: just those)
  envguard staged             staged changes (run by the pre-commit hook)
  envguard pre-push           commits being pushed (run by the pre-push hook)

Tune:
  envguard rules              list rules; ids work in .envguard.json and envguard:allow=
  envguard baseline [dir]     accept current findings so only new ones are reported

Output:
  -f, --format <fmt>          text (default), json, sarif, or github (Actions annotations)
  --json                      same as --format json
  -o, --output <file>         write the report to a file; print the text summary
  -q, --quiet                 print nothing when there are no findings
  --no-color, --color         force color off or on (default: terminals; honors NO_COLOR)
  --show                      print secrets unredacted (careful)
  --exit-zero                 exit 0 even when secrets are found (report-only CI)

Options:
  -c, --config <file>         config file (default: .envguard.json in the repo root)
  --baseline <file>           baseline file (default: .envguard-baseline.json)
  --no-baseline               report baselined findings too
  --range <a..b>              history: only these commits, e.g. origin/main..HEAD
  --max-file-size <n>         scan: skip larger files (default 1m; e.g. 500k, 10m)
  -h, --help                  show this help
  -v, --version               print the version

Ignore a false positive with an "envguard:allow" comment on the line
("envguard:allow=rule-id" for one rule), or list paths in .envguardignore.

Exit codes: 0 no findings, 1 findings, 2 usage or runtime error.
`;

export class UsageError extends Error {}

/**
 * Where .envguard.json and the baseline live for a scan target: the repo root
 * if the target is inside a repo, else the target directory (or the file's
 * directory, or the current directory for stdin).
 */
function projectRoot(target) {
  let dir = target === '-' || !existsSync(target) ? process.cwd() : target;
  if (existsSync(dir) && statSync(dir).isFile()) dir = dirname(dir);
  return isGitRepo(dir) ? repoRoot(dir) : dir;
}

/** "scanning history: 1200 commits" on a terminal, redrawn at most every 100ms. */
async function withProgress(stderr, env, run) {
  if (!stderr.isTTY || env.CI || env.TERM === 'dumb') return run(undefined);
  let last = 0;
  const onProgress = (n) => {
    const now = Date.now();
    if (now - last < 100) return;
    last = now;
    stderr.write(`\rscanning history: ${n} commits`);
  };
  try {
    return await run(onProgress);
  } finally {
    if (last) stderr.write('\r\x1b[K');
  }
}

/**
 * Run the CLI. Returns the exit code: 0 clean, 1 findings, 2 usage error.
 * io lets tests capture output without spawning a process.
 */
export async function main(argv, io = {}) {
  const { stdout = process.stdout, stderr = process.stderr, stdin = process.stdin, env = process.env } = io;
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
        output: { type: 'string', short: 'o' },
        'exit-zero': { type: 'boolean' },
        'max-file-size': { type: 'string' },
        quiet: { type: 'boolean', short: 'q' },
        color: { type: 'boolean' },
        'no-color': { type: 'boolean' },
        show: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' },
        version: { type: 'boolean', short: 'v' },
        config: { type: 'string', short: 'c' },
        baseline: { type: 'string' },
        'no-baseline': { type: 'boolean' },
        append: { type: 'boolean' },
        range: { type: 'string' },
        'pre-push': { type: 'boolean' },
      },
    }));
  } catch (e) {
    throw new UsageError(`${e.message}\nRun "envguard --help" for usage.`);
  }

  // --color / --no-color override NO_COLOR, FORCE_COLOR and terminal detection
  const colorEnv = values['no-color'] ? { ...env, NO_COLOR: '1' } : values.color ? { ...env, NO_COLOR: '', FORCE_COLOR: '1' } : env;
  const format = values.format ?? (values.json ? 'json' : 'text');
  if (!['text', 'json', 'sarif', 'github'].includes(format)) {
    throw new UsageError(`unknown format "${format}" (expected text, json, sarif or github)`);
  }
  if (format === 'json') values.json = true;

  if (values.show && env.CI && !values.output) {
    throw new UsageError('refusing --show in CI: build logs are often public and kept for months. Use --output <file> if you really need raw values.');
  }

  const [cmd, dirArg, ...morePaths] = positionals;
  const root = resolve(dirArg || '.');
  const project = projectRoot(dirArg === '-' ? '-' : root);
  if (morePaths.length && cmd !== 'scan') throw new UsageError(`too many arguments for "${cmd}"`);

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
    const config = loadConfig(project, values.config);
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
  let maxBytes;
  if (values['max-file-size'] !== undefined) {
    const m = /^(\d+(?:\.\d+)?)\s*(k|kb|m|mb)?$/i.exec(values['max-file-size']);
    if (!m) throw new UsageError(`invalid --max-file-size "${values['max-file-size']}" (e.g. 500k, 5m)`);
    maxBytes = Number(m[1]) * ({ k: 1e3, kb: 1e3, m: 1e6, mb: 1e6 }[m[2]?.toLowerCase()] ?? 1);
  }
  const opts = { configPath: values.config, stats, range: values.range, maxBytes };
  let findings;
  if (cmd === 'scan' && dirArg === '-') {
    // `pbpaste | envguard scan -`: check a snippet, log or LLM answer before sharing it
    let text = '';
    for await (const chunk of stdin) text += chunk;
    const config = loadConfig(project, values.config);
    findings = scanText(text, '<stdin>', { rules: config.rules, allowlist: config.allowlist });
    stats.files = 1;
  } else if (cmd === 'scan') {
    findings = [];
    for (const p of [root, ...morePaths.map((x) => resolve(x))]) findings.push(...scanWorkingTree(p, opts));
  }
  else if (cmd === 'staged') {
    needGit();
    findings = scanStaged(root, opts);
  } else if (cmd === 'history') {
    needGit();
    findings = await withProgress(stderr, env, (onProgress) => scanHistory(root, { ...opts, onProgress }));
  } else if (cmd === 'pre-push') {
    needGit();
    let refs = '';
    for await (const chunk of stdin) refs += chunk;
    findings = await scanPush(root, refs, opts);
  } else if (cmd === 'baseline') {
    const all = scanWorkingTree(root, opts);
    if (isGitRepo(root)) all.push(...(await scanHistory(root, opts)));
    const file = values.baseline ? resolve(values.baseline) : join(project, BASELINE_FILE);
    const n = writeBaseline(file, all);
    out(`wrote ${n} finding${n === 1 ? '' : 's'} to ${file}\n`);
    out('Commit it so teammates and CI share it. Baselined secrets are still exposed: rotate them.\n');
    return 0;
  } else if (cmd === 'install') {
    needGit();
    try {
      for (const type of values['pre-push'] ? ['pre-commit', 'pre-push'] : ['pre-commit']) {
        const { hook, appended, husky } = installHook(root, { nodePath: process.execPath, binPath: BIN, append: values.append, type });
        out(appended ? `added envguard to ${type} hook ${hook}\n` : `installed ${type} hook at ${hook}\n`);
        if (husky) out(`Husky detected: commit .husky/${type} and add envguard to devDependencies so it runs for everyone.\n`);
      }
    } catch (e) {
      throw e.usage ? new UsageError(e.message) : e;
    }
    return 0;
  } else if (cmd === 'init') {
    needGit();
    const top = repoRoot(root);
    out(ensureGitignore(top) ? 'added .env patterns to .gitignore\n' : '.gitignore already ignores .env files\n');
    const { hook, husky } = installHook(top, { nodePath: process.execPath, binPath: BIN, append: true });
    out(`envguard will check every commit (${hook})\n`);
    if (husky) out('Husky detected: commit .husky/pre-commit and add envguard to devDependencies.\n');
    out("\nNext: run 'envguard history' once to check for secrets that were committed before today.\n");
    return 0;
  } else if (cmd === 'uninstall') {
    needGit();
    const removed = ['pre-commit', 'pre-push'].map((t) => uninstallHook(root, t)).filter(Boolean);
    out(removed.length ? removed.map((h) => `removed envguard from ${h}\n`).join('') : 'no envguard hooks installed\n');
    return 0;
  } else {
    err(`envguard: unknown command "${cmd}"\n\n`);
    out(HELP + '\n');
    return 2;
  }

  findings = findings.map((f) => ({ ...f, fingerprint: fingerprint(f) }));
  if (!values['no-baseline']) {
    const known = loadBaseline(project, values.baseline);
    findings = findings.filter((f) => !known.has(f.fingerprint));
  }

  const render = (fmt, color, show = values.show) =>
    fmt === 'sarif'
      ? formatSarif(findings, { version: VERSION, rules: RULES })
      : fmt === 'json'
        ? formatJson(findings, { show })
        : fmt === 'github'
          ? formatGithub(findings) + formatText(findings, { cmd, stats, show: false, color: false })
          : formatText(findings, { cmd, stats, show, color });
  if (values.quiet && !findings.length && format === 'text') {
    // silence is success (handy in hooks); findings and errors still print
  } else if (values.output) {
    // Report goes to the file; the terminal still gets the readable summary.
    writeFileSync(resolve(values.output), render(format, false));
    // --show applies to the file only: the summary may end up in a log
    out(render('text', colorEnabled(colorEnv, stdout.isTTY), false));
  } else {
    out(render(format, colorEnabled(colorEnv, stdout.isTTY)));
  }
  return findings.length && !values['exit-zero'] ? 1 : 0;
}
