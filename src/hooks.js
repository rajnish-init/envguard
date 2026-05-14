import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, chmodSync, mkdirSync, unlinkSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';

export const MARKER = 'installed by envguard';

export function hooksDir(root) {
  const d = execFileSync('git', ['rev-parse', '--git-path', 'hooks'], { cwd: root, encoding: 'utf8' }).trim();
  return isAbsolute(d) ? d : join(root, d);
}

const shq = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

export function hookScript(nodePath, binPath) {
  return `#!/bin/sh
# installed by envguard: blocks commits that contain secrets.
# Bypass once (if you are sure) with: git commit --no-verify
node=${shq(nodePath)}
bin=${shq(binPath)}
if [ -x "$node" ] && [ -f "$bin" ]; then
  exec "$node" "$bin" staged
fi
# The node or envguard that installed this hook moved (nvm upgrade, re-clone...)
if [ -f "$bin" ] && command -v node >/dev/null 2>&1; then
  exec node "$bin" staged
fi
if command -v envguard >/dev/null 2>&1; then
  exec envguard staged
fi
echo "envguard: can't find envguard to check this commit." >&2
echo "  Reinstall the hook with 'envguard install', or skip once with 'git commit --no-verify'." >&2
exit 1
`;
}

const BEGIN = '# >>> envguard >>>';
const END = '# <<< envguard <<<';
const block = (command) => `${BEGIN}\n# ${MARKER}: blocks commits that contain secrets\n${command} staged || exit 1\n${END}\n`;

/**
 * Husky (v9) points core.hooksPath at .husky/_, which it regenerates; the
 * hook people edit and commit is .husky/pre-commit. Returns that path or null.
 */
export function huskyHook(root) {
  const dir = hooksDir(root).replace(/\\/g, '/');
  if (!/(^|\/)\.husky\/_\/?$/.test(dir)) return null;
  return join(dir, '..', 'pre-commit');
}

/**
 * Install the pre-commit hook. With append, an existing hook keeps its
 * content and gets an envguard block added. Returns { hook, appended }.
 */
export function installHook(root, { nodePath, binPath, append = false }) {
  const husky = huskyHook(root);
  if (husky) {
    // Shared, committed file: no machine-specific paths. Expects envguard in devDependencies.
    const existing = existsSync(husky) ? readFileSync(husky, 'utf8') : '';
    const body = block('npx --no envguard');
    const text = existing.includes(BEGIN)
      ? existing.replace(new RegExp(`${BEGIN}[\\s\\S]*?${END}\\n?`), body)
      : `${existing.replace(/\n*$/, existing ? '\n\n' : '')}${body}`;
    writeFileSync(husky, text);
    chmodSync(husky, 0o755);
    return { hook: husky, appended: true, husky: true };
  }
  const dir = hooksDir(root);
  mkdirSync(dir, { recursive: true });
  const hook = join(dir, 'pre-commit');
  const existing = existsSync(hook) ? readFileSync(hook, 'utf8') : null;
  if (existing !== null && !existing.includes(MARKER)) {
    if (!append) {
      const err = new Error(`${hook} already exists and was not created by envguard.\nRun 'envguard install --append' to add envguard to it.`);
      err.usage = true;
      throw err;
    }
    writeFileSync(hook, `${existing.replace(/\n*$/, '\n')}\n${block(`${shq(nodePath)} ${shq(binPath)}`)}`);
    chmodSync(hook, 0o755);
    return { hook, appended: true };
  }
  if (existing?.includes(BEGIN)) {
    // refresh our block in place (e.g. after a Node upgrade)
    writeFileSync(hook, existing.replace(new RegExp(`${BEGIN}[\\s\\S]*?${END}\\n?`), block(`${shq(nodePath)} ${shq(binPath)}`)));
    return { hook, appended: true };
  }
  writeFileSync(hook, hookScript(nodePath, binPath));
  chmodSync(hook, 0o755);
  return { hook, appended: false };
}

/** Remove envguard from the hook: the whole file if we wrote it, else just our block. */
export function uninstallHook(root) {
  const hook = huskyHook(root) ?? join(hooksDir(root), 'pre-commit');
  if (!existsSync(hook)) return null;
  const text = readFileSync(hook, 'utf8');
  if (text.includes(BEGIN)) {
    writeFileSync(hook, text.replace(new RegExp(`\\n?${BEGIN}[\\s\\S]*?${END}\\n?`), ''));
    return hook;
  }
  if (!text.includes(MARKER)) return null;
  unlinkSync(hook);
  return hook;
}
