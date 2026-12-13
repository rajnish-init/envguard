// Each rule: id, description, regex (global). Optional: group (capture group
// holding the secret, default 1), check(match) => false to reject a match,
// minEntropy, exclude (regex the secret must not match), generic (yields to
// provider-specific rules on the same value), files (regex the file path must
// match for the rule to apply).
export const RULES = [
  { id: 'aws-access-key', description: 'AWS access key ID', regex: /\b((?:AKIA|ASIA)[0-9A-Z]{16})\b/g },
  { id: 'github-token', description: 'GitHub token', regex: /\b((?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,})\b/g },
  { id: 'github-pat', description: 'GitHub fine-grained token', regex: /\b(github_pat_[A-Za-z0-9_]{60,})\b/g },
  { id: 'anthropic-key', description: 'Anthropic API key', regex: /\b(sk-ant-[A-Za-z0-9_-]{20,})/g },
  { id: 'openai-key', description: 'OpenAI API key', regex: /\b(sk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,})/g, exclude: /^sk-ant-/ },
  { id: 'stripe-live-key', description: 'Stripe live secret key', regex: /\b((?:sk|rk)_live_[A-Za-z0-9]{20,})\b/g },
  { id: 'slack-token', description: 'Slack token', regex: /\b(xox[abprs]-[A-Za-z0-9-]{10,})\b/g },
  { id: 'npm-token', description: 'npm access token', regex: /\b(npm_[A-Za-z0-9]{36})\b/g },
  {
    id: 'npmrc-auth',
    description: 'npm registry auth token',
    // //registry.npmjs.org/:_authToken=... in .npmrc (env references like ${NPM_TOKEN} are fine)
    generic: true,
    regex: /:_(?:authToken|auth|password)\s*=\s*["']?([^\s"'$][^\s"']{15,})/g,
  },
  { id: 'google-api-key', description: 'Google API key', regex: /\b(AIza[0-9A-Za-z_-]{35})\b/g },
  {
    id: 'private-key',
    description: 'Private key block',
    // The match is the BEGIN header, identical for every key: not identifying
    marker: true,
    regex: /(-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP |ENCRYPTED |SSH2 ENCRYPTED )?PRIVATE KEY(?: BLOCK)?-----)/g,
  },
  { id: 'putty-key', marker: true, description: 'PuTTY private key', regex: /^(PuTTY-User-Key-File-\d: [\w-]+)/g },
  { id: 'age-key', description: 'age secret key', regex: /\b(AGE-SECRET-KEY-1[0-9A-Z]{58})\b/g },
  {
    id: 'gitlab-token',
    description: 'GitLab token',
    // personal, pipeline trigger, deploy, runner, CI build, OAuth app and service account tokens
    regex: /\b((?:glpat|glptt|gldt|glrt|glcbt|gloas|glsoat|glft)-[A-Za-z0-9_-]{20,})/g,
  },
  {
    id: 'slack-webhook',
    description: 'Slack incoming webhook URL',
    regex: /(https:\/\/hooks\.slack\.com\/(?:services|workflows|triggers)\/[A-Za-z0-9+/_-]{20,})/g,
  },
  {
    id: 'discord-webhook',
    description: 'Discord webhook URL',
    regex: /(https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d{15,20}\/[A-Za-z0-9_-]{60,})/g,
  },
  { id: 'huggingface-token', description: 'Hugging Face token', regex: /\b(hf_[A-Za-z]{34,40})\b/g },
  { id: 'groq-key', description: 'Groq API key', regex: /\b(gsk_[A-Za-z0-9]{52})\b/g },
  { id: 'replicate-token', description: 'Replicate API token', regex: /\b(r8_[A-Za-z0-9]{37})\b/g },
  { id: 'xai-key', description: 'xAI API key', regex: /\b(xai-[A-Za-z0-9]{80})\b/g },
  { id: 'perplexity-key', description: 'Perplexity API key', regex: /\b(pplx-[A-Za-z0-9]{48})\b/g },
  { id: 'sendgrid-key', description: 'SendGrid API key', regex: /\b(SG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43})\b/g },
  { id: 'twilio-key', description: 'Twilio API key', regex: /\b(SK[0-9a-fA-F]{32})\b/g },
  { id: 'mailgun-key', description: 'Mailgun API key', regex: /\b(key-[0-9a-zA-Z]{32})\b/g },
  { id: 'mailchimp-key', description: 'Mailchimp API key', regex: /\b([0-9a-f]{32}-us[0-9]{1,2})\b/g },
  { id: 'telegram-bot-token', description: 'Telegram bot token', regex: /\b(\d{8,10}:AA[A-Za-z0-9_-]{33})(?![A-Za-z0-9_-])/g },
  { id: 'stripe-webhook-secret', description: 'Stripe webhook signing secret', regex: /\b(whsec_[A-Za-z0-9]{32,})\b/g },
  { id: 'shopify-token', description: 'Shopify access token', regex: /\b(shp(?:at|ca|pa|ss)_[a-fA-F0-9]{32})\b/g },
  { id: 'square-token', description: 'Square access token', regex: /\b((?:EAAA|sq0atp-)[A-Za-z0-9_-]{22,60})\b/g },
  { id: 'square-secret', description: 'Square OAuth secret', regex: /\b(sq0csp-[A-Za-z0-9_-]{43})\b/g },
  {
    id: 'braintree-token',
    description: 'Braintree/PayPal access token',
    regex: /\b(access_token\$production\$[a-z0-9]{16}\$[a-f0-9]{32})\b/g,
  },
  { id: 'digitalocean-token', description: 'DigitalOcean token', regex: /\b(do[opr]_v1_[a-f0-9]{64})\b/g },
  {
    id: 'azure-storage-key',
    description: 'Azure storage account key',
    regex: /AccountKey=([A-Za-z0-9+/]{86}==)/g,
  },
  { id: 'google-oauth-secret', description: 'Google OAuth client secret', regex: /\b(GOCSPX-[A-Za-z0-9_-]{28})(?![A-Za-z0-9_-])/g },
  {
    id: 'gcp-service-account',
    description: 'Google Cloud service account key',
    regex: /"private_key_id"\s*:\s*"([a-f0-9]{40})"/g,
  },
  { id: 'vault-token', description: 'HashiCorp Vault token', regex: /\b(hv[sb]\.[A-Za-z0-9_-]{24,})/g },
  { id: 'terraform-cloud-token', description: 'Terraform Cloud token', regex: /\b([A-Za-z0-9]{14}\.atlasv1\.[A-Za-z0-9_=-]{60,70})/g },
  { id: 'alibaba-key', description: 'Alibaba Cloud access key ID', regex: /\b(LTAI[A-Za-z0-9]{12,20})\b/g },
  { id: 'heroku-key', description: 'Heroku API key', regex: /\b(HRKU-AA[A-Za-z0-9_-]{58})(?![A-Za-z0-9_-])/g },
  { id: 'docker-hub-token', description: 'Docker Hub access token', regex: /\b(dckr_pat_[A-Za-z0-9_-]{27})(?![A-Za-z0-9_-])/g },
  { id: 'supabase-key', description: 'Supabase secret key', regex: /\b(sbp_[a-f0-9]{40}|sb_secret_[A-Za-z0-9_-]{31,})/g },
  { id: 'linear-key', description: 'Linear API key', regex: /\b(lin_api_[A-Za-z0-9]{40})\b/g },
  { id: 'notion-token', description: 'Notion integration token', regex: /\b(ntn_[A-Za-z0-9]{46}|secret_[A-Za-z0-9]{43})\b/g },
  { id: 'postman-key', description: 'Postman API key', regex: /\b(PMAK-[a-f0-9]{24}-[a-f0-9]{34})\b/g },
  { id: 'atlassian-token', description: 'Atlassian API token', regex: /\b(ATATT3[A-Za-z0-9_=-]{180,})/g },
  { id: 'doppler-token', description: 'Doppler token', regex: /\b(dp\.(?:pt|st|ct|sa|scim|audit)\.[A-Za-z0-9]{40,})/g },
  { id: 'sentry-token', description: 'Sentry auth token', regex: /\b(sntry[su]_[A-Za-z0-9+/=_-]{40,})/g },
  { id: 'pypi-token', description: 'PyPI upload token', regex: /\b(pypi-AgEIcHlwaS5vcmc[A-Za-z0-9_-]{50,})/g },
  { id: 'figma-token', description: 'Figma access token', regex: /\b(figd_[A-Za-z0-9_-]{40,})/g },
  { id: 'databricks-token', description: 'Databricks access token', regex: /\b(dapi[a-f0-9]{32}(?:-\d)?)\b/g },
  { id: 'grafana-token', description: 'Grafana service account token', regex: /\b(glsa_[A-Za-z0-9]{32}_[a-f0-9]{8})\b/g },
  { id: 'newrelic-key', description: 'New Relic user API key', regex: /\b(NRAK-[A-Z0-9]{27})\b/g },
  {
    id: 'jwt',
    description: 'JSON Web Token',
    regex: /\b(eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{16,})/g,
    // Only real JWTs: the header must decode to JSON naming a signing algorithm.
    // Unsigned (alg "none") tokens carry no secret.
    check: ([, token]) => {
      try {
        const header = JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString('utf8'));
        return typeof header.alg === 'string' && header.alg.toLowerCase() !== 'none';
      } catch {
        return false;
      }
    },
  },
  {
    id: 'url-credentials',
    description: 'Password in connection URL',
    // postgres://user:pass@host, https://user:token@git.example.com, ...
    regex:
      /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|rediss?|amqps?|mssql|sqlserver|https?|ftps?|smtps?|ldaps?):\/\/([^\s:/@'"`]*):([^\s/@'"`]+)@([^\s/:'"`?#]+)/gi,
    group: 2,
    check: ([, user, pass, host]) =>
      pass !== user &&
      !/^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|host\.docker\.internal|(.*\.)?example\.(com|org|net))$/i.test(host) &&
      !/^(\$|%|\{|<|\*+$)|^(pass(word)?|pwd|secret|changeme|admin|root|postgres|mysql|guest|token)$/i.test(pass),
  },
  {
    id: 'bearer-token',
    description: 'Hardcoded bearer token',
    // curl -H "Authorization: Bearer ...", headers: { Authorization: 'Bearer ...' }
    regex: /\bAuthorization["']?\s*[:=]\s*["']?(?:Bearer|token)\s+([A-Za-z0-9._~+/-]{20,}=*)/gi,
    minEntropy: 3.5,
    generic: true,
  },
  {
    id: 'env-secret',
    description: 'Secret in env-style assignment',
    // DB_PASSWORD=h7#Kq9!mZ2xLp4Wv  /  export API_KEY=...  (unquoted, as in .env files)
    regex:
      /^\s*(?:export\s+)?[A-Z0-9_]*(?:SECRET|PASSWORD|PASSWD|API_?KEY|ACCESS_?TOKEN|AUTH_?TOKEN|PRIVATE_?KEY|CREDENTIALS?)[A-Z0-9_]*\s*=\s*([^\s"'#$][^\s"']{11,})(?:\s+#.*)?\s*$/g,
    minEntropy: 3.2,
    generic: true,
  },
  {
    id: 'config-secret',
    description: 'Secret in config file',
    // password: h7#Kq9!mZ2xLp4Wv (YAML)  /  db.password=h7#Kq9!mZ2xLp4Wv (.properties, .ini)
    // Only in config files: in code, "password: someVariable" is an object literal.
    files: /\.(ya?ml|properties|ini|conf|cfg|toml)$/i,
    regex:
      /^\s*(?:-\s+)?([\w.-]*(?:secret|passwd|password|api[_-]?key|access[_-]?token|auth[_-]?token|private[_-]?key|credentials?)[\w.-]*)\s*[:=]\s*([^\s"'#{}[\]&*!|>$%][^\s"']{11,})(?:\s+#.*)?\s*$/gi,
    group: 2,
    check: ([, key]) => !NOT_A_SECRET_KEY.test(key),
    minEntropy: 3.2,
    generic: true,
  },
  {
    id: 'generic-secret',
    description: 'Hardcoded secret assignment',
    // SECRET_KEY = "..." / password: '...' / "apiKey": "..."
    regex: /\b([\w.-]*(?:secret|passwd|password|api[_-]?key|access[_-]?token|auth[_-]?token|refresh[_-]?token|client[_-]?secret|private[_-]?key|signing[_-]?key|encryption[_-]?key|credentials?|webhook[_-]?url)[\w.-]*)["']?\s*[:=]\s*["']([^"'\s]{12,})["']/gi,
    group: 2,
    // passwordField = "...", SECRET_NAME: "...", token_url = "..." name the thing, they don't hold it
    check: ([, key]) => !NOT_A_SECRET_KEY.test(key),
    minEntropy: 3.2,
    generic: true,
  },
];

// Where to revoke each kind of credential. Rotation is the real fix for a leak.
export const REVOKE = {
  'aws-access-key': 'https://console.aws.amazon.com/iam/home#/security_credentials',
  'github-token': 'https://github.com/settings/tokens',
  'github-pat': 'https://github.com/settings/personal-access-tokens',
  'gitlab-token': 'https://gitlab.com/-/user_settings/personal_access_tokens',
  'openai-key': 'https://platform.openai.com/api-keys',
  'anthropic-key': 'https://console.anthropic.com/settings/keys',
  'stripe-live-key': 'https://dashboard.stripe.com/apikeys',
  'stripe-webhook-secret': 'https://dashboard.stripe.com/webhooks',
  'slack-token': 'https://api.slack.com/apps',
  'slack-webhook': 'https://api.slack.com/apps',
  'google-api-key': 'https://console.cloud.google.com/apis/credentials',
  'google-oauth-secret': 'https://console.cloud.google.com/apis/credentials',
  'gcp-service-account': 'https://console.cloud.google.com/iam-admin/serviceaccounts',
  'npm-token': 'https://docs.npmjs.com/revoking-access-tokens',
  'huggingface-token': 'https://huggingface.co/settings/tokens',
  'sendgrid-key': 'https://app.sendgrid.com/settings/api_keys',
  'digitalocean-token': 'https://cloud.digitalocean.com/account/api/tokens',
  'pypi-token': 'https://pypi.org/manage/account/token/',
};

// Files whose name alone is a red flag when committed.
export const RISKY_FILES = [
  { re: /(^|\/)\.env(\.[\w-]+)?$/, allow: /\.(example|sample|template|dist|defaults|schema|vault)$/, why: '.env file' },
  { re: /(^|\/)[\w-]+\.env$/, allow: /(^|\/)(example|sample|template)[\w-]*\.env$/, why: '.env file' },
  { re: /(^|\/)id_(rsa|dsa|ecdsa|ed25519)$/, why: 'SSH private key' },
  { re: /\.(pem|p12|pfx|keystore|jks|kdbx|ovpn)$/, why: 'key/certificate store' },
  { re: /(^|\/)[\w.-]*(private|server|tls|ssl|signing)[\w.-]*\.key$/, why: 'private key file' },
  { re: /(^|\/)credentials\.json$/, why: 'credentials file' },
  { re: /(^|\/)\.aws\/credentials$/, why: 'AWS credentials file' },
  { re: /(^|\/)\.docker\/config\.json$/, why: 'Docker auth config' },
  { re: /(^|\/)\.(pgpass|netrc|git-credentials|htpasswd|pypirc)$/, why: 'credentials file' },
  { re: /-firebase-adminsdk-[\w-]+\.json$/, why: 'Firebase service account key' },
  { re: /(^|\/)terraform\.tfstate(\.backup)?$/, why: 'Terraform state (contains secrets in plain text)' },
];

// Documentation keys (AKIAIOSFODNN7EXAMPLE) and filler. Real keys are random
// enough that these words never appear in them by chance.
const STOPWORDS = /example|placeholder|dummy|sample|fake|x{6,}|0{8,}|1234567/i;

const NOT_A_SECRET_KEY =
  /(?:name|label|field|hint|placeholder|prompt|url|uri|path|file|dir|header|param|env|var|type|length|len|regex|pattern|policy|rule|message|msg|error|text|title|description|ref|arn|version)s?$/i;

// Generic rules only: identifiers and slugs (my-app-production, SOME_CONSTANT,
// com.example.App) are names, not secrets, however varied their letters.
const WORDY = /^(?:[a-z]+(?:[-_.][a-z]+)+|[A-Z]+(?:_[A-Z]+)+|[a-z]+(?:[A-Z][a-z]+)+)$/;

// A URL without user:pass@ is a location, not a credential (url-credentials
// handles the ones that embed a password).
const PLAIN_URL = /^[a-z][a-z0-9+.-]*:\/\/[^\s@]+$/i;

const PLACEHOLDER = /^(x+|\*+|<.*>|\$\{.*\}|your[_-]?.*|changeme|example.*|placeholder|dummy|test|redacted|xxx.*|\.\.\.)$/i;

export function shannonEntropy(s) {
  const freq = {};
  for (const ch of s) freq[ch] = (freq[ch] || 0) + 1;
  let h = 0;
  for (const n of Object.values(freq)) {
    const p = n / s.length;
    h -= p * Math.log2(p);
  }
  return h;
}

export function redact(secret) {
  if (secret.length <= 8) return '*'.repeat(secret.length);
  return secret.slice(0, 4) + '*'.repeat(Math.min(12, secret.length - 6)) + secret.slice(-2);
}

/** Scan one line of text. Returns [{ rule, description, secret, column }] */
/**
 * options.rules: rule list to use (default RULES)
 * options.allowlist: regexes; a secret matching any of them is not reported
 * options.specificOnly: skip generic rules
 */
export function scanLine(line, { specificOnly = false, rules = RULES, allowlist = [], file = '' } = {}) {
  // "envguard:allow" silences the line; "envguard:allow=rule-a,rule-b" only those rules
  // Hot path: most lines match nothing, so avoid per-line allocations.
  let allowed = null;
  if (line.includes('envguard:allow')) {
    const allow = /envguard:allow(?:=([\w,-]+))?/.exec(line);
    if (!allow[1]) return [];
    allowed = new Set(allow[1].split(','));
  }
  const hits = [];
  for (const rule of rules) {
    if (allowed?.has(rule.id)) continue;
    if (specificOnly && rule.generic) continue;
    if (rule.files && !rule.files.test(file)) continue;
    rule.regex.lastIndex = 0;
    let m;
    while ((m = rule.regex.exec(line))) {
      const secret = m[rule.group ?? 1];
      if (!secret || (rule.check && !rule.check(m))) continue;
      if (rule.exclude?.test(secret)) continue;
      if (allowlist.some((re) => re.test(secret))) continue;
      if (PLACEHOLDER.test(secret) || STOPWORDS.test(secret)) continue;
      if (rule.minEntropy && shannonEntropy(secret) < rule.minEntropy) continue;
      if (rule.generic && (WORDY.test(secret) || PLAIN_URL.test(secret))) continue;
      // Skip values that are clearly references, not literals
      if (rule.id === 'generic-secret' && /^(process\.env|os\.environ|env\(|\$)/.test(secret)) continue;
      hits.push({ rule: rule.id, description: rule.description, secret, column: m.index + 1, generic: !!rule.generic });
    }
  }
  if (hits.length < 2) {
    if (hits.length) delete hits[0].generic;
    return hits;
  }
  // A provider-specific rule beats a generic rule on the same value
  const specific = hits.filter((h) => !h.generic).map((h) => h.secret);
  return hits
    .filter((h) => !h.generic || !specific.some((s) => h.secret.includes(s)))
    .map(({ generic, ...h }) => h);
}

export function scanText(text, file, options = {}) {
  const findings = [];
  const lines = text.split(/\r?\n/);
  const normal = { ...options, file, specificOnly: false };
  // Minified bundles and one-line JSON: provider keys are still worth finding,
  // but generic key=value matching there is mostly noise.
  const long = { ...options, file, specificOnly: true };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    for (const h of scanLine(line, line.length > 5000 ? long : normal)) findings.push({ file, line: i + 1, ...h });
  }
  return findings;
}

export function riskyFile(path) {
  for (const r of RISKY_FILES) {
    if (r.re.test(path) && !(r.allow && r.allow.test(path))) return r.why;
  }
  return null;
}
