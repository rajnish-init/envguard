import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, chmodSync, mkdirSync, unlinkSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';

export const MARKER = 'installed by envguard';

// Which envguard subcommand each git hook runs, and how to bypass it.
export const HOOKS = {
  'pre-commit': { cmd: 'staged', what: 'commits', bypass: 'git commit --no-verify' },
  'pre-push': { cmd: 'pre-push', what: 'pushes', bypass: 'git push --no-verify' },
};

export function hooksDir(root) {
  const d = execFileSync('git', ['rev-parse', '--git-path', 'hooks'], { cwd: root, encoding: 'utf8' }).trim();
  return isAbsolute(d) ? d : join(root, d);
}

const shq = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

export function hookScript(nodePath, binPath, type = 'pre-commit') {
  const { cmd, what, bypass } = HOOKS[type];
  return `#!/bin/sh
# ${MARKER}: blocks ${what} that contain secrets.
# Bypass once (if you are sure) with: ${bypass}
node=${shq(nodePath)}
bin=${shq(binPath)}
if [ -x "$node" ] && [ -f "$bin" ]; then
  exec "$node" "$bin" ${cmd}
fi
# The node or envguard that installed this hook moved (nvm upgrade, re-clone...)
if [ -f "$bin" ] && command -v node >/dev/null 2>&1; then
  exec node "$bin" ${cmd}
fi
if command -v envguard >/dev/null 2>&1; then
  exec envguard ${cmd}
fi
echo "envguard: can't find envguard to check this." >&2
echo "  Reinstall the hook with 'envguard install', or skip once with '${bypass}'." >&2
exit 1
`;
}

const BEGIN = '# >>> envguard >>>';
const END = '# <<< envguard <<<';
const BLOCK_RE = new RegExp(`\\n?${BEGIN}[\\s\\S]*?${END}\\n?`);
const block = (command, type) =>
  `${BEGIN}\n# ${MARKER}: blocks ${HOOKS[type].what} that contain secrets\n${command} ${HOOKS[type].cmd} || exit 1\n${END}\n`;

/**
 * Husky (v9) points core.hooksPath at .husky/_, which it regenerates; the
 * hooks people edit and commit live in .husky/. Returns that path or null.
 */
export function huskyHook(root, type = 'pre-commit') {
  const dir = hooksDir(root).replace(/\\/g, '/');
  if (!/(^|\/)\.husky\/_\/?$/.test(dir)) return null;
  return join(dir, '..', type);
}

const appendBlock = (existing, body) =>
  existing.includes(BEGIN) ? existing.replace(BLOCK_RE, (m) => (m.startsWith('\n') ? '\n' : '') + body) : `${existing.replace(/\n*$/, existing ? '\n\n' : '')}${body}`;

/**
 * Install a hook (pre-commit or pre-push). With append, an existing hook keeps
 * its content and gets an envguard block added. Returns { hook, appended, husky }.
 */
export function installHook(root, { nodePath, binPath, append = false, type = 'pre-commit' }) {
  if (!HOOKS[type]) throw new Error(`unknown hook type "${type}"`);
  const husky = huskyHook(root, type);
  if (husky) {
    // Shared, committed file: no machine-specific paths. Expects envguard in devDependencies.
    const existing = existsSync(husky) ? readFileSync(husky, 'utf8') : '';
    writeFileSync(husky, appendBlock(existing, block('npx --no envguard', type)));
    chmodSync(husky, 0o755);
    return { hook: husky, appended: true, husky: true };
  }
  const dir = hooksDir(root);
  mkdirSync(dir, { recursive: true });
  const hook = join(dir, type);
  const existing = existsSync(hook) ? readFileSync(hook, 'utf8') : null;
  const local = block(`${shq(nodePath)} ${shq(binPath)}`, type);
  if (existing !== null && existing.includes(BEGIN)) {
    // refresh our block in place (e.g. after a Node upgrade)
    writeFileSync(hook, appendBlock(existing, local));
    return { hook, appended: true };
  }
  if (existing !== null && !existing.includes(MARKER)) {
    if (!append) {
      const err = new Error(`${hook} already exists and was not created by envguard.\nRun 'envguard install --append' to add envguard to it.`);
      err.usage = true;
      throw err;
    }
    writeFileSync(hook, `${existing.replace(/\n*$/, '\n')}\n${local}`);
    chmodSync(hook, 0o755);
    return { hook, appended: true };
  }
  writeFileSync(hook, hookScript(nodePath, binPath, type));
  chmodSync(hook, 0o755);
  return { hook, appended: false };
}

/** Remove envguard from a hook: the whole file if we wrote it, else just our block. */
export function uninstallHook(root, type = 'pre-commit') {
  const hook = huskyHook(root, type) ?? join(hooksDir(root), type);
  if (!existsSync(hook)) return null;
  const text = readFileSync(hook, 'utf8');
  if (text.includes(BEGIN)) {
    writeFileSync(hook, text.replace(BLOCK_RE, ''));
    return hook;
  }
  if (!text.includes(MARKER)) return null;
  unlinkSync(hook);
  return hook;
}

const GITIGNORE_BLOCK = `# Secrets (added by envguard init)
.env
.env.*
!.env.example
!.env.sample
!.env.template
`;

/**
 * Make sure .gitignore keeps .env files out. Returns true if it was changed.
 * Uses git itself to decide, so existing patterns in any form are respected.
 */
export function ensureGitignore(root) {
  const ignored = (path) => {
    try {
      execFileSync('git', ['check-ignore', '-q', '--no-index', path], { cwd: root, stdio: 'ignore' });
      return true;
    } catch {
      return false;
    }
  };
  if (ignored('.env') && ignored('.env.local')) return false;
  const file = join(root, '.gitignore');
  const existing = existsSync(file) ? readFileSync(file, 'utf8') : '';
  writeFileSync(file, `${existing.replace(/\n*$/, existing ? '\n\n' : '')}${GITIGNORE_BLOCK}`);
  return true;
}
