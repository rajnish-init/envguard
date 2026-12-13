# Contributing

envguard has no runtime dependencies and should stay that way: it runs inside people's git
hooks, so every dependency is something that can break, slow down or compromise a commit.

```bash
npm test          # all tests (needs git on PATH)
npm run bench     # scanner throughput, run before and after touching rules.js
```

## Adding a detection rule

Rules live in `src/rules.js`. A good rule matches a format the provider documents, with a
distinctive prefix, so it is close to free of false positives.

```js
{ id: 'acme-token', description: 'ACME API token', regex: /\b(acme_[A-Za-z0-9]{40})\b/g },
```

- `regex` must have the `g` flag. Capture group 1 is the secret (or set `group`).
- Anchor both ends (`\b`, or a negative lookahead such as `(?![A-Za-z0-9_-])` when the key
  can end in `-`), so that a longer random string doesn't match.
- Optional: `check(match)` to veto a match, `minEntropy`, `exclude`, and `generic: true` for
  broad patterns that should yield to specific ones.
- If you know where the key is revoked, add the URL to `REVOKE`.

Then:

1. Add a case to `test/providers.test.js`. Build the fake key with `gen()` from
   `test/fixtures.js`, never as a literal: real-looking keys in the repo trip GitHub push
   protection and other scanners.
2. Run `npm run gen:schema` so `.envguard.json` autocompletion knows the new id.
3. Run `npm test`. One test runs envguard over its own source, so a rule that matches its own
   regex or docs gets caught there.

## Reducing false positives

Please include the line that was misreported (with the secret replaced), and add it to
`test/rules.test.js` as a case that must produce no finding.

## Commits

Small and focused, with a message that says why. Behavior changes need a test.
