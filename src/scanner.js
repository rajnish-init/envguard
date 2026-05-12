import { execFileSync, spawn } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import { readFileSync, existsSync, lstatSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { scanText, riskyFile } from './rules.js';

const MAX_BYTES = 1_000_000;
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next', 'vendor', '__pycache__', '.venv']);
const BINARY_EXT = /\.(png|jpe?g|gif|webp|ico|pdf|zip|gz|tgz|woff2?|ttf|eot|mp[34]|mov|lock|wasm|so|dylib|exe)$/i;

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

/** Load .envguardignore: one glob-ish pattern per line (* and ** supported). */
export function loadIgnore(root) {
  const f = join(root, '.envguardignore');
  if (!existsSync(f)) return () => false;
  const pats = readFileSync(f, 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .map(globToRegex);
  return (path) => pats.some((re) => re.test(path));
}

export function globToRegex(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') {
      re += '.*';
      i++;
      if (glob[i + 1] === '/') i++;
    } else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`(^|/)${re}$`);
}

function scanContent(path, text, ignored) {
  if (ignored(path)) return [];
  const out = [];
  const why = riskyFile(path);
  if (why) out.push({ file: path, line: 0, rule: 'risky-file', description: `${why} should not be committed`, secret: '' });
  if (text && !looksBinary(text)) out.push(...scanText(text, path));
  return out;
}

/** Scan files in the working tree. In a git repo only tracked + untracked-not-ignored files. */
export function scanWorkingTree(dir) {
  let root = dir;
  let files;
  if (isGitRepo(dir)) {
    // Work from the top level so paths and .envguardignore are repo-relative,
    // even when scanning a subdirectory.
    root = repoRoot(dir);
    const sub = git(dir, ['rev-parse', '--show-prefix']).trim() || '.';
    files = git(root, ['ls-files', '-co', '--exclude-standard', '-z', '--', sub]).split('\0').filter(Boolean);
  } else {
    files = walk(root).map((f) => toPosix(relative(root, f)));
  }
  const ignored = loadIgnore(root);
  const findings = [];
  for (const f of files) {
    if (BINARY_EXT.test(f)) continue;
    const abs = join(root, f);
    if (!existsSync(abs)) continue;
    // lstat: git stores a symlink as its target path, so don't follow it out of the repo
    const st = lstatSync(abs);
    if (!st.isFile() || st.size > MAX_BYTES) continue;
    findings.push(...scanContent(f, readFileSync(abs, 'utf8'), ignored));
  }
  return findings;
}

/** Scan what is staged right now (what the next commit will contain). */
export function scanStaged(dir) {
  const root = repoRoot(dir);
  const ignored = loadIgnore(root);
  const files = git(root, ['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z']).split('\0').filter(Boolean);
  const findings = [];
  for (const f of files) {
    if (BINARY_EXT.test(f)) continue;
    let text = '';
    try {
      text = git(root, ['show', `:${f}`]);
    } catch {
      continue;
    }
    if (text.length > MAX_BYTES) continue;
    findings.push(...scanContent(f, text, ignored));
  }
  return findings;
}

/**
 * Scan every line ever added in any commit on any branch.
 * Reports the commit that introduced each secret, so you know what to rotate.
 */
export async function scanHistory(dir) {
  const root = repoRoot(dir);
  const ignored = loadIgnore(root);
  const log = gitLines(root, ['log', '--all', '-p', '--no-color', '--no-ext-diff', '-U0', '--format=__COMMIT__ %H %ad %an', '--date=short']);
  // key -> finding; git log is newest-first, so re-sightings move the finding back
  // to an older commit until it rests on the one that introduced it
  const byKey = new Map();
  let commit = null;
  let file = null;
  let lineNo = 0;
  let added = 0; // '+' lines still expected in the current hunk
  for await (const raw of log) {
    if (raw.startsWith('__COMMIT__ ')) {
      const [, sha, date, ...author] = raw.split(' ');
      commit = { sha, date, author: author.join(' ') };
      file = null;
      added = 0;
      continue;
    }
    // Inside a hunk every '+' line is content, even one that looks like a header
    if (added > 0 && raw.startsWith('+')) {
      added--;
      if (!file || ignored(file)) continue;
      for (const f of scanText(raw.slice(1), file)) {
        const key = `${f.rule}:${f.secret}`;
        if (byKey.has(key)) Object.assign(byKey.get(key), { file, line: lineNo, commit });
        else byKey.set(key, { ...f, line: lineNo, commit });
      }
      lineNo++;
      continue;
    }
    if (raw.startsWith('+++ ')) {
      file = diffPath(raw.slice(4));
      if (file && !ignored(file)) {
        const why = riskyFile(file);
        const key = `risky:${file}`;
        if (why && byKey.has(key)) byKey.get(key).commit = commit;
        else if (why) byKey.set(key, { file, line: 0, rule: 'risky-file', description: `${why} was committed`, secret: '', commit });
      }
      continue;
    }
    if (raw.startsWith('@@')) {
      // @@ -a,b +c,d @@  (d defaults to 1 when omitted)
      const m = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(raw);
      lineNo = m ? Number(m[1]) : 0;
      added = m ? (m[2] === undefined ? 1 : Number(m[2])) : 0;
    }
  }
  return [...byKey.values()];
}

/** Path from a '+++ ' header: b/path, "b/quoted\tpath", or /dev/null (deleted). */
export function diffPath(p) {
  if (p.startsWith('"')) p = unquoteC(p);
  return p.startsWith('b/') ? p.slice(2) : null;
}

// git C-quotes paths with special bytes: "caf\303\251" -> café
function unquoteC(q) {
  const bytes = [];
  const esc = { n: 10, t: 9, r: 13, '"': 34, '\\': 92, a: 7, b: 8, f: 12, v: 11 };
  for (let i = 1; i < q.length - 1; i++) {
    if (q[i] !== '\\') {
      bytes.push(...Buffer.from(q[i]));
    } else if (/[0-7]/.test(q[i + 1])) {
      bytes.push(parseInt(q.slice(i + 1, i + 4), 8));
      i += 3;
    } else {
      bytes.push(esc[q[i + 1]] ?? q.charCodeAt(i + 1));
      i++;
    }
  }
  return Buffer.from(bytes).toString('utf8');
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

export function hooksDir(root) {
  const d = git(root, ['rev-parse', '--git-path', 'hooks']).trim();
  return d.startsWith('/') ? d : join(root, d);
}

export function hookScript(nodePath, binPath) {
  return `#!/bin/sh
# installed by envguard: blocks commits that contain secrets.
# Bypass once (if you are sure) with: git commit --no-verify
exec "${nodePath}" "${binPath}" staged
`;
}
