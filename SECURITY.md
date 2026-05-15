# Security

## Reporting a vulnerability

Please report security problems privately through GitHub's
[private vulnerability reporting](https://github.com/rajnish-init/envguard/security/advisories/new)
rather than a public issue. That includes:

- a secret format envguard should catch but misses in a way someone could rely on
  (for example a bypass of the pre-commit or pre-push hook),
- anything that makes envguard print, store or send a secret it shouldn't,
- command or option injection through file names, branch names or config.

Never include a real, working credential in a report. Describe the format, or build an
example the way `test/fixtures.js` does.

## What envguard does with secrets

- It runs locally and makes no network requests.
- Output redacts secrets (first 4 and last 2 characters) unless you pass `--show`.
  SARIF and GitHub annotation output is always redacted.
- Baseline files store SHA-256 fingerprints, never secret values. A fingerprint of a
  weak, guessable password could in principle be brute-forced, so don't treat a
  baseline as a reason not to rotate.

## Limits

envguard is a safety net, not a guarantee. It matches known formats and likely-looking
assignments, so it can miss secrets in unusual formats, in binary files, in files over the
size limit (reported as skipped) and in anything excluded by `.envguardignore`. If a real
key reaches a remote, rotate it: removing it from history afterwards doesn't undo the leak.
