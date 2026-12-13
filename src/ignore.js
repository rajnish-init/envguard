import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Parse .envguardignore. A subset of .gitignore syntax:
 *   *.md        any file named *.md, at any depth
 *   fixtures    a file or directory named fixtures, and everything under it
 *   /build      only at the repository root
 *   docs/**     ** spans directories
 *   !keep.md    re-include something an earlier pattern excluded (last match wins)
 *   # comment
 */
export function parseIgnore(text) {
  const pats = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .map((l) => {
      const negate = l.startsWith('!');
      if (negate) l = l.slice(1);
      return { negate, re: globToRegex(l) };
    });
  return (path) => {
    let ignored = false;
    for (const p of pats) if (p.re.test(path)) ignored = !p.negate;
    return ignored;
  };
}

export function loadIgnore(root) {
  const f = join(root, '.envguardignore');
  if (!existsSync(f)) return () => false;
  return parseIgnore(readFileSync(f, 'utf8'));
}

export function globToRegex(glob) {
  const anchored = glob.startsWith('/');
  if (anchored) glob = glob.slice(1);
  if (glob.endsWith('/')) glob = glob.slice(0, -1);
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
  // A pattern matches the path itself or any directory on the way to it.
  return new RegExp(`${anchored ? '^' : '(^|/)'}${re}(/.*)?$`);
}
