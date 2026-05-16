# Changelog

## 0.2.0

### Changed behavior

- **The pre-commit hook only checks the lines you are adding.** A secret that is already
  committed no longer blocks every later commit to that file; `envguard history` reports it.
- `envguard --help` exits 0. Runtime errors (missing directory, git failures) exit 2 with a
  one-line message instead of a stack trace and exit 1.
- `.envguardignore` follows `.gitignore` more closely: a bare name matches a directory and
  its contents, `/path` is anchored, `!path` re-includes.
- Lockfiles (`yarn.lock`, `Cargo.lock`, ...) are scanned; they were treated as binary.

### New

- 48 new rules (58 in total): GitLab, npm, Slack/Discord webhooks, Hugging Face, Groq, Replicate,
  xAI, Perplexity, SendGrid, Twilio, Mailgun, Mailchimp, Telegram, Stripe webhook secrets,
  Shopify, Square, Braintree, DigitalOcean, Azure storage, Google OAuth and service accounts,
  Vault, Terraform Cloud, Alibaba, Heroku, Docker Hub, Supabase, Linear, Notion, Postman,
  Atlassian, Doppler, Sentry, PyPI, Figma, Databricks, Grafana, New Relic, encrypted/PuTTY/age
  private keys, signed JWTs, bearer tokens, passwords in connection URLs, unquoted secrets in
  `.env`, YAML, `.properties` and `.ini` files. More risky file names (`.netrc`, `.pgpass`,
  `terraform.tfstate`, Firebase admin keys, ...).
- `envguard init`: ignore `.env` files and install the hook in one step.
- `envguard install --pre-push`, `--append`, Husky support, `envguard uninstall`, and a
  `.pre-commit-hooks.yaml` for the pre-commit framework.
- `envguard history --range a..b`. History shows the commit subject, whether each secret is
  still in HEAD (in any file it was copied to), and finds secrets added in merge conflict
  resolutions (git 2.36+).
- `.envguard.json`: disable rules, add custom rules (optionally limited to paths), allowlist
  values, ignore paths. JSON Schema for editor autocompletion.
- `envguard baseline` to adopt envguard on a repo with existing findings.
- `envguard rules`, `envguard scan -` (stdin), `scan` with several paths or single files.
- Output: `--format json|sarif|github`, `--output`, `--exit-zero`, `--quiet`,
  `--color/--no-color` (and `NO_COLOR`/`FORCE_COLOR`), `file:line:column` locations, links to
  revoke each leaked key type, exact next steps when a commit is blocked.
- A GitHub Action that scans the commits in a push or pull request.
- Programmatic API: `import { scanText, scanHistory } from 'envguard'`.

### Fixed

- `.npmrc` files were never checked (the rule was dead code).
- History: risky files were attributed to their newest commit, not the one that added them;
  added lines starting with `++ ` were misread as file headers; non-ASCII file names were
  skipped; `diff.noprefix`/`diff.mnemonicPrefix` config made staged and history scans
  report nothing; the whole log was buffered in memory (now streamed).
- Scanning a subdirectory ignored the repo-level `.envguardignore`.
- Symlinks were followed out of the repository.
- Lines over 5000 characters were skipped entirely; provider keys in them are now found.
- Documentation keys (`AKIAIOSFODNN7EXAMPLE`), word slugs, plain URLs and key names like
  `passwordField` no longer produce findings.
- The hook broke after a Node upgrade or moving the checkout; it now falls back to `PATH`
  and fails closed with instructions.
- `envguard ... | head` crashed with EPIPE.
- Raw secrets could reach CI logs via `--show`.

## 0.1.0

Initial release: secret rules with entropy and placeholder filtering, working tree, staged
and history scanners, pre-commit hook.
