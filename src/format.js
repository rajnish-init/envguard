import { redact, REVOKE } from './rules.js';

/** Decide whether to emit ANSI color. https://no-color.org, https://force-color.org */
export function colorEnabled(env, isTTY) {
  if ('NO_COLOR' in env && env.NO_COLOR !== '') return false;
  if ('FORCE_COLOR' in env && env.FORCE_COLOR !== '0') return true;
  return !!isTTY && env.TERM !== 'dumb';
}

export function painter(enabled) {
  const c = (code) => (s) => (enabled ? `\x1b[${code}m${s}\x1b[0m` : s);
  return { red: c(31), green: c(32), yellow: c(33), dim: c(2) };
}

const shown = (f, show) => (show ? f.secret : redact(f.secret));

export function formatJson(findings, { show = false } = {}) {
  return JSON.stringify(findings.map((f) => ({ ...f, secret: shown(f, show) })), null, 2) + '\n';
}

// https://docs.github.com/actions/reference/workflow-commands-for-github-actions
const ghData = (s) => String(s).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const ghProp = (s) => ghData(s).replace(/:/g, '%3A').replace(/,/g, '%2C');

/** GitHub Actions annotations: findings show inline on the pull request diff. */
export function formatGithub(findings) {
  return findings
    .map((f) => {
      const props = [`file=${ghProp(f.file)}`, ...(f.line ? [`line=${f.line}`] : []), ...(f.column ? [`col=${f.column}`] : []), `title=${ghProp(`envguard: ${f.rule}`)}`];
      const where = f.commit ? ` (introduced in ${f.commit.sha.slice(0, 10)}; rotate it)` : '';
      const secret = f.secret ? ` ${redact(f.secret)}` : '';
      return `::error ${props.join(',')}::${ghData(`${f.description}${secret}${where}`)}\n`;
    })
    .join('');
}

/** SARIF 2.1.0, for GitHub code scanning and other SARIF viewers. */
export function formatSarif(findings, { version = '0.0.0', rules = [] } = {}) {
  const used = new Map();
  for (const f of findings) if (!used.has(f.rule)) used.set(f.rule, f.description);
  const known = new Map(rules.map((r) => [r.id, r.description]));
  const ids = [...used.keys()];
  return (
    JSON.stringify(
      {
        $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
        version: '2.1.0',
        runs: [
          {
            tool: {
              driver: {
                name: 'envguard',
                version,
                informationUri: 'https://github.com/rajnish-init/envguard',
                rules: ids.map((id) => ({
                  id,
                  shortDescription: { text: known.get(id) ?? used.get(id) },
                  defaultConfiguration: { level: 'error' },
                  properties: { tags: ['security', 'secret'] },
                })),
              },
            },
            results: findings.map((f) => ({
              ruleId: f.rule,
              ruleIndex: ids.indexOf(f.rule),
              level: 'error',
              message: {
                text: f.commit
                  ? `${f.description} (introduced in ${f.commit.sha.slice(0, 10)}). Rotate it: it stays in git history.`
                  : `${f.description}${f.secret ? ` ${redact(f.secret)}` : ''}`,
              },
              locations: [
                {
                  physicalLocation: {
                    artifactLocation: { uri: encodeURI(f.file) },
                    region: { startLine: Math.max(1, f.line), ...(f.column ? { startColumn: f.column } : {}) },
                  },
                },
              ],
              partialFingerprints: { envguard: f.fingerprint },
            })),
          },
        ],
      },
      null,
      2,
    ) + '\n'
  );
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function formatText(findings, { cmd, show = false, color = false, stats = {} } = {}) {
  const p = painter(color);
  const skipped = stats.skipped?.length
    ? p.dim(`envguard: skipped ${plural(stats.skipped.length, 'file')} over the size limit (${stats.skipped.slice(0, 3).join(', ')}${stats.skipped.length > 3 ? ', ...' : ''}); raise it with --max-file-size`) + '\n'
    : '';
  return formatFindings(findings, { cmd, show, p, stats }) + skipped;
}

function formatFindings(findings, { cmd, show, p, stats }) {
  if (!findings.length) {
    const what = stats.commits !== undefined ? plural(stats.commits, 'commit') : stats.files !== undefined ? plural(stats.files, cmd === 'staged' ? 'staged file' : 'file') : null;
    return p.green(`envguard: no secrets found${what ? ` in ${what}` : ''} (${cmd})`) + '\n';
  }

  const out = [p.red(`envguard: ${findings.length} potential secret${findings.length > 1 ? 's' : ''} found`), ''];
  for (const f of findings) {
    const loc = f.line ? `${f.file}:${f.line}${f.column ? `:${f.column}` : ''}` : f.file;
    const secret = f.secret ? `  ${shown(f, show)}` : '';
    out.push(`  ${p.yellow(loc)}  ${f.description}${p.dim(secret)}`);
    if (f.commit) {
      const subject = f.commit.subject ? ` "${f.commit.subject.length > 60 ? f.commit.subject.slice(0, 57) + '...' : f.commit.subject}"` : '';
      const elsewhere = f.inHeadFiles?.filter((x) => x !== f.file) ?? [];
      const status =
        f.inHead === undefined ? ''
        : !f.inHead ? '; removed since, still in history'
        : elsewhere.length ? `; still in HEAD in ${elsewhere.join(', ')}`
        : '; still in HEAD';
      out.push(p.dim(`      introduced in ${f.commit.sha.slice(0, 10)}${subject} on ${f.commit.date} by ${f.commit.author}${status}`));
    }
  }
  out.push('');
  const revoke = [...new Set(findings.map((f) => f.rule))].filter((r) => REVOKE[r]);
  if (revoke.length && cmd !== 'staged') {
    out.push('Revoke and reissue:');
    for (const r of revoke) out.push(`  ${findings.find((f) => f.rule === r).description}: ${REVOKE[r]}`);
    out.push('');
  }
  if (cmd === 'staged') {
    const files = findings.filter((f) => f.rule === 'risky-file').map((f) => f.file);
    const secrets = findings.filter((f) => f.rule !== 'risky-file');
    out.push('Commit blocked.');
    if (files.length) {
      const quoted = files.map((f) => (/^[\w./-]+$/.test(f) ? f : `'${f.replace(/'/g, `'\\''`)}'`)).join(' ');
      out.push(`  Unstage the file${files.length > 1 ? 's' : ''} and keep ${files.length > 1 ? 'them' : 'it'} out of git:`);
      out.push(`    git rm --cached ${quoted}`);
      out.push(`    echo ${files.length > 1 ? "'<name>'" : `'${files[0].split('/').pop()}'`} >> .gitignore`);
    }
    if (secrets.length) {
      out.push('  Move the secret into an untracked .env file and read it from the environment.');
      out.push(`  Not a secret? Add a comment on the line: envguard:allow=${secrets[0].rule}`);
    }
    out.push('  To skip once: git commit --no-verify');
  } else if (cmd === 'pre-push') {
    out.push('Push blocked: these commits contain secrets. Remove them from the commits (git commit --amend,');
    out.push('or git rebase -i for older ones) before pushing. To skip once: git push --no-verify');
  } else if (cmd === 'history') {
    out.push('Deleting a file does not remove it from git history, and anyone who cloned the repo still has it.');
    out.push('Rotate (revoke and reissue) each key listed above first, then rewrite history if you need to.');
  }
  return out.join('\n') + '\n';
}
