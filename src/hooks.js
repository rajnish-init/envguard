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

/** Install the pre-commit hook. Returns the hook path; throws if a foreign hook is there. */
export function installHook(root, { nodePath, binPath }) {
  const dir = hooksDir(root);
  mkdirSync(dir, { recursive: true });
  const hook = join(dir, 'pre-commit');
  if (existsSync(hook) && !readFileSync(hook, 'utf8').includes(MARKER)) {
    const err = new Error(
      `${hook} already exists and was not created by envguard. Add this line to it instead:\n` +
        `  "${nodePath}" "${binPath}" staged || exit 1`,
    );
    err.usage = true;
    throw err;
  }
  writeFileSync(hook, hookScript(nodePath, binPath));
  chmodSync(hook, 0o755);
  return hook;
}

/** Remove the hook if envguard installed it. Returns the path removed, or null. */
export function uninstallHook(root) {
  const hook = join(hooksDir(root), 'pre-commit');
  if (!existsSync(hook) || !readFileSync(hook, 'utf8').includes(MARKER)) return null;
  unlinkSync(hook);
  return hook;
}
