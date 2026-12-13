import { execFileSync, spawn } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import { readFileSync, existsSync, lstatSync, readdirSync } from 'node:fs';
import { basename, dirname, join, relative, sep } from 'node:path';
import { scanText, riskyFile } from './rules.js';
import { createDiffParser } from './diff.js';
import { loadIgnore, parseIgnore } from './ignore.js';
import { loadConfig } from './config.js';

export { loadIgnore, globToRegex } from './ignore.js';

export const DEFAULT_MAX_BYTES = 1_000_000;
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next', 'vendor', '__pycache__', '.venv']);
// Not .lock: yarn.lock, Cargo.lock, poetry.lock etc. are text, and private
// registry URLs in them sometimes carry a token.
const BINARY_EXT = /\.(png|jpe?g|gif|webp|ico|pdf|zip|gz|tgz|woff2?|ttf|eot|mp[34]|mov|wasm|so|dylib|exe)$/i;

// Pin the diff format so user config (diff.noprefix, diff.mnemonicPrefix,
// textconv drivers, color.ui=always) can't change what the parser sees.
const DIFF_FLAGS = ['-U0', '--no-color', '--no-ext-diff', '--no-textconv', '--src-prefix=a/', '--dst-prefix=b/'];

function git(cwd, args, opts = {}) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024, ...opts });
}

/**
 * Stream a git command's stdout line by line, so history scans of large repos
 * don't have to hold the whole log in memory. Splits on \n only: a lone \r is
 * file content, not a line break.
 */
async function* gitLines(cwd, args) {
  const child = spawn('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d));
  const done = new Promise((res, rej) => {
    child.on('error', rej);
    child.on('close', res);
  });
  const decoder = new StringDecoder('utf8');
  let buf = '';
  for await (const chunk of child.stdout) {
    buf += decoder.write(chunk);
    let nl;
    while ((nl = buf.indexOf('\n')) !== -1) {
      yield buf.slice(0, nl);
      buf = buf.slice(nl + 1);
    }
  }
  buf += decoder.end();
  if (buf) yield buf;
  const code = await done;
  if (code !== 0) throw new Error(`git ${args[0]} failed: ${stderr.trim()}`);
}

let gitVersion;
export function gitVersionAtLeast(major, minor) {
  gitVersion ??= (/(\d+)\.(\d+)/.exec(execFileSync('git', ['version'], { encoding: 'utf8' })) ?? [0, 0, 0]).slice(1).map(Number);
  return gitVersion[0] > major || (gitVersion[0] === major && gitVersion[1] >= minor);
}

export function isGitRepo(cwd) {
  try {
    return git(cwd, ['rev-parse', '--is-inside-work-tree'], { stdio: ['ignore', 'pipe', 'ignore'] }).trim() === 'true';
  } catch {
    return false;
  }
}

// Rules and ignore globs are written with '/', so normalize Windows paths
export const toPosix = (p) => (sep === '/' ? p : p.split(sep).join('/'));

export function repoRoot(cwd) {
  return git(cwd, ['rev-parse', '--show-toplevel']).trim();
}

function looksBinary(text) {
  return text.slice(0, 8000).includes('\u0000');
}

/**
 * Per-scan settings: which paths are ignored and how lines are matched.
 * Callers may pass their own (tests, the CLI with --config); otherwise it is
 * built from the repository's .envguardignore.
 */
export function scanContext(root, { config, configPath } = {}) {
  config ??= loadConfig(root, configPath);
  const fromFile = loadIgnore(root);
  const fromConfig = parseIgnore(config.ignore.join('\n'));
  return {
    ignored: (p) => fromFile(p) || fromConfig(p),
    checkFiles: config.checkFiles,
    match: { rules: config.rules, allowlist: config.allowlist },
  };
}

function scanContent(path, text, { ignored, match, checkFiles }) {
  if (ignored(path)) return [];
  const out = [];
  const why = checkFiles && riskyFile(path);
  if (why) out.push({ file: path, line: 0, rule: 'risky-file', description: `${why} should not be committed`, secret: '' });
  if (text && !looksBinary(text)) out.push(...scanText(text, path, match));
  return out;
}

/** Scan files in the working tree. In a git repo only tracked + untracked-not-ignored files. */
export function scanWorkingTree(target, options = {}) {
  if (!existsSync(target)) throw new Error(`no such file or directory: ${target}`);
  const single = lstatSync(target).isFile();
  const dir = single ? dirname(target) : target;
  let root = dir;
  let files;
  if (single) {
    // An explicitly named file is scanned even if .gitignore'd (pre-commit
    // frameworks pass exactly the files they want checked).
    let prefix = '';
    if (isGitRepo(dir)) {
      prefix = git(dir, ['rev-parse', '--show-prefix']).trim();
      root = repoRoot(dir);
    }
    files = [prefix + basename(target)];
  } else if (isGitRepo(dir)) {
    // Work from the top level so paths and .envguardignore are repo-relative,
    // even when scanning a subdirectory.
    root = repoRoot(dir);
    const sub = git(dir, ['rev-parse', '--show-prefix']).trim() || '.';
    files = git(root, ['ls-files', '-co', '--exclude-standard', '-z', '--', sub]).split('\0').filter(Boolean);
  } else {
    files = walk(root).map((f) => toPosix(relative(root, f)));
  }
  const ctx = scanContext(root, options);
  const findings = [];
  for (const f of files) {
    if (BINARY_EXT.test(f)) continue;
    const abs = join(root, f);
    if (!existsSync(abs)) continue;
    // lstat: git stores a symlink as its target path, so don't follow it out of the repo
    const st = lstatSync(abs);
    if (!st.isFile()) continue;
    if (st.size > (options.maxBytes ?? DEFAULT_MAX_BYTES)) {
      if (options.stats) (options.stats.skipped ??= []).push(f);
      continue;
    }
    findings.push(...scanContent(f, readFileSync(abs, 'utf8'), ctx));
    if (options.stats) options.stats.files = (options.stats.files ?? 0) + 1;
  }
  return findings;
}

/**
 * Scan what is staged right now (what the next commit will contain).
 * Only added lines are checked, so a secret that is already committed doesn't
 * block every later commit to that file (`envguard history` reports those).
 */
export function scanStaged(dir, options = {}) {
  const root = repoRoot(dir);
  const { ignored, match, checkFiles } = scanContext(root, options);
  const findings = [];
  const names = git(root, ['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z']).split('\0').filter(Boolean);
  for (const file of names) {
    const why = checkFiles && !ignored(file) && riskyFile(file);
    if (why) findings.push({ file, line: 0, rule: 'risky-file', description: `${why} should not be committed`, secret: '' });
  }
  const diff = git(root, ['diff', '--cached', ...DIFF_FLAGS, '--diff-filter=ACMR']);
  const parser = createDiffParser({
    onAdded(file, text, line) {
      if (ignored(file) || BINARY_EXT.test(file)) return;
      for (const h of scanText(text, file, match)) findings.push({ ...h, line });
    },
  });
  for (const raw of diff.split('\n')) parser.push(raw);
  if (options.stats) options.stats.files = names.length;
  return findings;
}

/**
 * Scan every line ever added in any commit on any branch (or in options.range).
 * Reports the commit that introduced each secret, so you know what to rotate.
 */
export async function scanHistory(dir, options = {}) {
  const root = repoRoot(dir);
  const { ignored, match, checkFiles } = scanContext(root, options);
  // options.range: 'origin/main..HEAD' etc. Default: every commit on every ref.
  const { range } = options;
  if (range !== undefined && (typeof range !== 'string' || !range || range.startsWith('-'))) {
    throw new Error(`invalid commit range: ${range}`);
  }
  // options.revs is for internal callers (pre-push) that need e.g. [sha, '--not', '--remotes']
  const revs = options.revs ?? (range ? [range] : ['--all']);
  // Merge commits show no diff by default, so a secret typed in while
  // resolving a conflict would be invisible. remerge-diff (git 2.36+) shows
  // exactly what the merge added beyond the automatic result.
  const merges = gitVersionAtLeast(2, 36) ? ['--diff-merges=remerge'] : [];
  const log = gitLines(root, ['log', ...revs, '-p', ...merges, ...DIFF_FLAGS, '--format=__COMMIT__%x1f%H%x1f%ad%x1f%an%x1f%s', '--date=short', '--']);
  // key -> finding; git log is newest-first, so re-sightings move the finding back
  // to an older commit until it rests on the one that introduced it
  const byKey = new Map();
  let commit = null;
  let commits = 0;
  if (options.stats) options.stats.commits ??= 0;
  const diff = createDiffParser({
    onFile(file) {
      if (ignored(file) || !checkFiles) return;
      const why = riskyFile(file);
      const key = `risky:${file}`;
      if (why && byKey.has(key)) byKey.get(key).commit = commit;
      else if (why) byKey.set(key, { file, line: 0, rule: 'risky-file', description: `${why} was committed`, secret: '', commit });
    },
    onAdded(file, text, line) {
      if (ignored(file)) return;
      for (const f of scanText(text, file, match)) {
        const key = `${f.rule}:${f.secret}`;
        const seen = byKey.get(key);
        if (seen) {
          seen.files.add(file);
          Object.assign(seen, { file, line, commit });
        } else {
          byKey.set(key, { ...f, line, commit, files: new Set([file]) });
        }
      }
    },
  });
  for await (const raw of log) {
    if (raw.startsWith('__COMMIT__\x1f')) {
      const [, sha, date, author, subject] = raw.split('\x1f');
      commit = { sha, date, author, subject };
      diff.reset();
      commits++;
      if (options.stats) options.stats.commits = (options.stats.commits ?? 0) + 1;
      options.onProgress?.(commits);
    } else {
      diff.push(raw);
    }
  }
  return markPresentAtHead(root, [...byKey.values()]);
}

/**
 * Note on each history finding whether it is still in HEAD. Either way the
 * secret needs rotating, but one still in HEAD also needs removing.
 */
function markPresentAtHead(root, findings) {
  const cache = new Map();
  const atHead = (file) => {
    if (!cache.has(file)) {
      try {
        cache.set(file, git(root, ['show', `HEAD:${file}`], { stdio: ['ignore', 'pipe', 'ignore'] }));
      } catch {
        cache.set(file, null); // deleted, or no HEAD yet
      }
    }
    return cache.get(file);
  };
  for (const f of findings) {
    // Every file the secret was ever added to, not just where it first appeared:
    // a key copied into a second file is still in HEAD after the first is cleaned.
    const files = f.files ? [...f.files] : [f.file];
    const present = files.filter((file) => {
      const text = atHead(file);
      return text !== null && (f.rule === 'risky-file' || text.includes(f.secret));
    });
    f.inHead = present.length > 0;
    if (f.files) {
      f.files = files.sort();
      f.inHeadFiles = present.sort();
    }
  }
  return findings;
}

function walk(dir, out = []) {
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(ent.name)) continue;
    const p = join(dir, ent.name);
    if (ent.isDirectory()) walk(p, out);
    else if (ent.isFile()) out.push(p);
  }
  return out;
}

const ZERO = /^0+$/;

/**
 * Scan the commits a push would send. `refs` is git's pre-push stdin:
 * "<local ref> <local sha> <remote ref> <remote sha>" per line.
 */
export async function scanPush(dir, refs, options = {}) {
  const byFp = new Map();
  for (const line of refs.split('\n')) {
    const [, localSha, , remoteSha] = line.trim().split(/\s+/);
    if (!localSha || ZERO.test(localSha)) continue; // deleting a remote branch
    if (!/^[0-9a-f]{7,64}$/i.test(localSha) || !/^[0-9a-f]{7,64}$/i.test(remoteSha ?? '')) continue;
    // New branch: everything not already on some remote
    const revs = ZERO.test(remoteSha) ? [localSha, '--not', '--remotes'] : [`${remoteSha}..${localSha}`];
    for (const f of await scanHistory(dir, { ...options, revs })) byFp.set(`${f.rule}:${f.secret}:${f.file}`, f);
  }
  return [...byFp.values()];
}
