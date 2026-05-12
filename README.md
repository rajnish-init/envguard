# envguard

**Stop API keys and `.env` files from getting into git, and find any that already have.**

Tens of millions of secrets get pushed to public GitHub repos every year. The usual story:
a `.env` committed before `.gitignore` existed, an AI assistant that hardcoded a key to make
a snippet run, or a "fix" that deleted the file but left it in git history.
envguard is a zero-dependency Node CLI that catches all three.

```
$ git commit -m "add payments"
envguard: 1 potential secret found

  src/billing.py:3  Stripe live secret key  sk_l************Yb

Commit blocked. Move the secret into an untracked .env file (and add .env to .gitignore),
or mark a false positive with an "envguard:allow" comment. To skip once: git commit --no-verify
```

## What it finds

| Rule | Example |
| --- | --- |
| AWS access key IDs | `AKIA…` / `ASIA…` |
| GitHub tokens | `ghp_…`, `gho_…`, `github_pat_…` |
| OpenAI / Anthropic keys | `sk-proj-…`, `sk-ant-…` |
| Stripe live keys | `sk_live_…`, `rk_live_…` |
| Slack tokens, Google API keys | `xoxb-…`, `AIza…` |
| Private key blocks | `-----BEGIN … PRIVATE KEY-----` |
| Hardcoded secrets | `password = "h7#Kq9!mZ2…"` (filtered by entropy, so `"changeme"` doesn't trigger) |
| Risky files | `.env`, `.env.production`, `id_rsa`, `*.pem`, `credentials.json` (`.env.example` is allowed) |

## Install

```bash
git clone https://github.com/rajnish-init/envguard && cd envguard
npm link
```

## Use

```bash
envguard install      # add a pre-commit hook to the current repo
envguard scan         # scan the working tree
envguard staged       # scan what's staged (this is what the hook runs)
envguard history      # scan every commit on every branch
envguard scan --json  # for CI
```

`envguard history` tells you which commit introduced each secret:

```
  .env:1  AWS access key ID  AKIA************PX
      introduced in 3f9c2a1b7e on 2026-04-11 by dev
```

**If history turns up a real key, rotate it.** Deleting the file or rewriting history
doesn't help anyone who already cloned the repo, or the bots that scrape GitHub within minutes.

## False positives

- Add `envguard:allow` in a comment on the line.
- List paths in `.envguardignore`, one glob per line (`*` and `**` supported):

```
test/**
docs/examples/*.md
```

## CI

Exit codes: `0` clean, `1` findings, `2` usage error.

```yaml
- run: npx envguard scan --json
```

## Development

```bash
npm test
```

The test keys are built from string pieces at runtime, so the repo itself never contains anything that looks like a real secret.

## License

MIT
