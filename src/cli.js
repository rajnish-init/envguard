import { parseArgs } from 'node:util';
import { writeFileSync, existsSync, readFileSync, chmodSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanWorkingTree, scanStaged, scanHistory, isGitRepo, hooksDir, hookScript } from './scanner.js';
import { colorEnabled, formatJson, formatText } from './format.js';

const BIN = fileURLToPath(new URL('../bin/envguard.js', import.meta.url));

export const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

export const HELP = `envguard - keep API keys and .env files out of git

Usage:
  envguard scan [dir]       scan files in the working tree (default: .)
  envguard staged           scan staged changes (what the pre-commit hook runs)
  envguard history [dir]    scan every commit on every branch for leaked secrets
  envguard install [dir]    install the git pre-commit hook

Options:
  --json                    machine-readable output
  --show                    print secrets unredacted (careful)
  -c, --config <file>       config file (default: .envguard.json in the repo root)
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
        show: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' },
        version: { type: 'boolean', short: 'v' },
        config: { type: 'string', short: 'c' },
      },
    }));
  } catch (e) {
    throw new UsageError(`${e.message}\nRun "envguard --help" for usage.`);
  }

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

  const opts = { configPath: values.config };
  let findings;
  if (cmd === 'scan') findings = scanWorkingTree(root, opts);
  else if (cmd === 'staged') {
    needGit();
    findings = scanStaged(root, opts);
  } else if (cmd === 'history') {
    needGit();
    findings = await scanHistory(root, opts);
  } else if (cmd === 'install') {
    needGit();
    const dir = hooksDir(root);
    mkdirSync(dir, { recursive: true });
    const hook = join(dir, 'pre-commit');
    if (existsSync(hook) && !readFileSync(hook, 'utf8').includes('installed by envguard')) {
      throw new UsageError(
        `${hook} already exists and was not created by envguard. Add this line to it instead:\n` +
          `  "${process.execPath}" "${BIN}" staged || exit 1`,
      );
    }
    writeFileSync(hook, hookScript(process.execPath, BIN));
    chmodSync(hook, 0o755);
    out(`installed pre-commit hook at ${hook}\n`);
    return 0;
  } else {
    err(`envguard: unknown command "${cmd}"\n\n`);
    out(HELP + '\n');
    return 2;
  }

  if (values.json) out(formatJson(findings, { show: values.show }));
  else out(formatText(findings, { cmd, show: values.show, color: colorEnabled(env, stdout.isTTY) }));
  return findings.length ? 1 : 0;
}
