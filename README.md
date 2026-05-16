# envguard

**Stop API keys and `.env` files from getting into git, and find any that already have.**

Tens of millions of secrets get pushed to public GitHub repos every year. The usual story:
a `.env` committed before `.gitignore` existed, an AI assistant that hardcoded a key to make
a snippet run, or a "fix" that deleted the file but left it in git history.
envguard is a zero-dependency Node CLI that catches all three.

```
$ git commit -m "add payments"
envguard: 1 potential secret found

  src/billing.py:3:10  Stripe live secret key  sk_l************Yb

Commit blocked. Move the secret into an untracked .env file (and add .env to .gitignore),
or mark a false positive with an "envguard:allow" comment. To skip once: git commit --no-verify
```

## Quick start

```bash
npm install --save-dev envguard   # or: npm install -g envguard
npx envguard init                 # ignore .env files + install the pre-commit hook
npx envguard history              # once: check what's already in your history
```

`init` adds `.env` and `.env.*` to `.gitignore` (keeping `.env.example` committable) and
installs a pre-commit hook. From then on every commit is checked, and only the lines you
are adding: a secret that is already committed won't block unrelated work.

## What it finds

58 rules, plus risky file names. Run `envguard rules` for the full list.

| Kind | Examples |
| --- | --- |
| Cloud | AWS, Google Cloud (API keys, OAuth secrets, service account keys), Azure storage, DigitalOcean, Alibaba, Heroku, Vault, Terraform Cloud, Supabase |
| Code & packages | GitHub, GitLab, npm, PyPI, Docker Hub, Atlassian, Linear, Notion, Postman, Sentry, Figma, Databricks, Grafana, New Relic, Doppler |
| AI | OpenAI, Anthropic, Hugging Face, Groq, Replicate, xAI, Perplexity |
| Payments & messaging | Stripe (live and webhook secrets), Shopify, Square, Braintree, Slack, Discord, Telegram, SendGrid, Twilio, Mailgun, Mailchimp |
| Keys | RSA/EC/OpenSSH/PGP/encrypted private keys, PuTTY, age |
| Generic | `password = "h7#Kq9!mZ2…"`, `DB_PASSWORD=…` in `.env` files, `password: …` in YAML/`.properties`/`.ini`, `postgres://user:pass@host`, `Authorization: Bearer …`, signed JWTs |
| Risky files | `.env`, `*.env`, `id_rsa`, `*.pem`, `*.p12`, `credentials.json`, `.netrc`, `.pgpass`, `.git-credentials`, `terraform.tfstate`, Firebase admin SDK keys, … |

Generic rules are filtered to keep noise down: values must look random (entropy check), and
placeholders (`changeme`, `your-api-key`, `${VAR}`, `<token>`), documentation keys
(`AKIAIOSFODNN7EXAMPLE`), identifiers, plain URLs and localhost connection strings are skipped.

## Commands

| Command | What it scans |
| --- | --- |
| `envguard scan [path…]` | Files in the working tree (tracked and untracked, minus `.gitignore`d). Paths may be files; `-` reads stdin. |
| `envguard staged` | Lines being added in the staged changes. This is what the pre-commit hook runs. |
| `envguard history` | Every line ever added on every branch, including conflict resolutions in merges. |
| `envguard history --range origin/main..HEAD` | Only the given commits. |
| `envguard pre-push` | The commits a push would send. This is what the pre-push hook runs. |

`history` tells you which commit introduced each secret and whether it's still in HEAD
(in any file it was copied to):

```
  .env:1:19  AWS access key ID  AKIA************PX
      introduced in 3f9c2a1b7e "add deploy script" on 2026-04-11 by dev; removed since, still in history

Revoke and reissue:
  AWS access key ID: https://console.aws.amazon.com/iam/home#/security_credentials
```

**If history turns up a real key, rotate it.** Deleting the file or rewriting history
doesn't help anyone who already cloned the repo, or the bots that scrape GitHub within minutes.

Check text before you share it:

```bash
pbpaste | envguard scan -        # a snippet for an issue, a log, an AI answer
```

## Hooks

```bash
envguard install              # pre-commit hook
envguard install --pre-push   # also a pre-push hook (catches commits made with --no-verify)
envguard install --append     # add envguard to an existing hook instead of replacing it
envguard uninstall            # remove envguard's hooks, keep everything else in them
```

- **Husky:** detected automatically. envguard adds itself to `.husky/pre-commit` using
  `npx --no envguard`, so commit that file and add envguard to `devDependencies`.
- **[pre-commit](https://pre-commit.com):**

  ```yaml
  - repo: https://github.com/rajnish-init/envguard
    rev: <tag or commit>
    hooks:
      - id: envguard
  ```

If Node moves (an nvm upgrade, say), the hook falls back to `node` and `envguard` on your
`PATH`. If it can't find envguard at all it blocks the commit and tells you how to fix it,
rather than silently letting everything through.

## False positives

- **On the line:** add a comment containing `envguard:allow`, or `envguard:allow=rule-id` to
  silence just one rule (so a real key added to that line later is still caught).
- **By path:** list globs in `.envguardignore`. It uses `.gitignore` syntax: `*` and `**`,
  `dir/` for a whole directory, `/path` to anchor at the root, and `!path` to re-include.

  ```
  test/fixtures/
  docs/**/*.md
  !docs/security.md
  ```

- **By value or rule:** use `.envguard.json` (below).
- **Everything that's there today:** `envguard baseline` (below).

## Configuration

Optional `.envguard.json` in the repo root, or pass `--config <file>`:

```json
{
  "$schema": "https://raw.githubusercontent.com/rajnish-init/envguard/main/schema/envguard.schema.json",
  "disable": ["jwt"],
  "rules": [
    { "id": "acme-key", "description": "ACME internal API key", "regex": "acme_[a-z0-9]{32}" },
    { "id": "tf-admin", "regex": "admin_password\\s*=\\s*\"([^\"]+)\"", "paths": ["*.tf"] }
  ],
  "allow": ["^AKIA0000"],
  "ignore": ["vendor/**"]
}
```

| Key | Meaning |
| --- | --- |
| `disable` | Built-in rule ids to turn off (`envguard rules` lists them; `risky-file` turns off filename checks). |
| `rules` | Extra regex rules. The first capture group is the secret, or the whole match if there is none. Optional `flags`, `group`, `minEntropy`, and `paths` (globs) to apply a rule only to some files. |
| `allow` | Regexes for values that are never secrets, such as test keys or public IDs. |
| `ignore` | More paths to skip, same syntax as `.envguardignore`. |

Mistakes such as an unknown key, a misspelled rule id or an invalid regex are errors, not
silently ignored.

## Adopting envguard on an existing repo

```bash
envguard history                  # see what's there, rotate what's real
envguard baseline                 # accept the rest as known
git add .envguard-baseline.json
```

After that, scans only report new findings (`--no-baseline` shows everything). The baseline
holds SHA-256 fingerprints, never the secrets themselves, but baselined secrets are still
exposed in your history: rotate the real ones.

## CI

### GitHub Actions

```yaml
on: [push, pull_request]
jobs:
  secrets:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: rajnish-init/envguard@main # pin a tag or commit
```

By default the action scans only the commits in the push or pull request and annotates
findings inline on the diff. Inputs:

| Input | Default | |
| --- | --- | --- |
| `scan` | `changes` | `changes`, `history` (all commits) or `tree` (checked-out files) |
| `sarif` | | Also write SARIF here, for `github/codeql-action/upload-sarif` |
| `args` | | Extra arguments, e.g. `--exit-zero` to report without failing |

### Anywhere else

```bash
npx envguard history --range "$BASE..$HEAD"      # just this change
npx envguard scan --format sarif --output envguard.sarif
npx envguard scan --json
```

Output formats: `text`, `json`, `sarif` (2.1.0), `github` (workflow annotations).
Exit codes: `0` clean, `1` findings, `2` usage or runtime error (never confused with findings).
Secrets are redacted in every format unless you pass `--show`.

## Output and accessibility

- Locations print as `file:line:column`, which most editors and terminals make clickable.
- Color is only used on terminals and never carries meaning on its own. `NO_COLOR`,
  `--no-color` and `TERM=dumb` turn it off; `FORCE_COLOR` or `--color` turn it on.
- `--quiet` prints nothing when there's nothing to fix.

## Programmatic use

```js
import { scanText, scanHistory } from 'envguard';

scanText(source, 'app.js');           // [{ file, line, column, rule, description, secret }]
await scanHistory('/path/to/repo');   // same, plus { commit, inHead, files, inHeadFiles }
```

## Development

```bash
npm test          # unit + git integration tests
npm run bench     # scanner throughput
```

The test keys are built from string pieces at runtime, so the repo itself never contains
anything that looks like a real secret. See [CONTRIBUTING.md](CONTRIBUTING.md) for adding rules.

## License

MIT
