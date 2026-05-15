import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scanLine, scanText, riskyFile, redact, shannonEntropy } from '../src/rules.js';
import { FAKE } from './fixtures.js';

const rulesFor = (line) => scanLine(line).map((h) => h.rule);

test('detects provider keys', () => {
  assert.deepEqual(rulesFor(`aws_key = ${FAKE.aws}`), ['aws-access-key']);
  assert.deepEqual(rulesFor(`token: ${FAKE.github}`), ['github-token']);
  assert.deepEqual(rulesFor(`const k = "${FAKE.openai}"`), ['openai-key']);
  assert.deepEqual(rulesFor(`ANTHROPIC_API_KEY=${FAKE.anthropic}`), ['anthropic-key']);
  assert.deepEqual(rulesFor(`stripe(${FAKE.stripe})`), ['stripe-live-key']);
  assert.deepEqual(rulesFor(`key=${FAKE.google}`), ['google-api-key']);
});

test('detects npm tokens and .npmrc auth lines', () => {
  assert.deepEqual(rulesFor(`token=${FAKE.npm}`), ['npm-token']);
  assert.deepEqual(rulesFor(`//registry.npmjs.org/:_authToken=${FAKE.npm}`), ['npm-token']);
  assert.deepEqual(rulesFor('//npm.example.com/:_authToken=Zx8Kq2Lm9Np4Rt6Vw1Yb'), ['npmrc-auth']);
  assert.deepEqual(rulesFor('//registry.npmjs.org/:_authToken=${NPM_TOKEN}'), []);
});

test('anthropic keys are not double-reported as openai keys', () => {
  assert.ok(!rulesFor(FAKE.anthropic).includes('openai-key'));
});

test('a specific match suppresses generic-secret on the same value', () => {
  assert.deepEqual(rulesFor(`api_key = "${FAKE.openai}"`), ['openai-key']);
});

test('detects private key headers', () => {
  assert.deepEqual(rulesFor('-----BEGIN ' + 'RSA PRIVATE KEY-----'), ['private-key']);
});

test('generic-secret requires a random-looking literal', () => {
  assert.deepEqual(rulesFor('DB_PASSWORD = "h7#Kq9!mZ2xLp4Wv"'), ['generic-secret']);
  assert.deepEqual(rulesFor('password = "aaaaaaaaaaaaaaaa"'), []); // low entropy
  assert.deepEqual(rulesFor('api_key = "your-api-key-here"'), []); // placeholder
  assert.deepEqual(rulesFor('password = process.env.DB_PASSWORD'), []); // not a literal
});

test('envguard:allow silences a line', () => {
  assert.deepEqual(rulesFor(`k = "${FAKE.openai}" // envguard:allow`), []);
  assert.deepEqual(rulesFor(`k = "${FAKE.openai}" // envguard:allow test fixture`), []);
});

test('envguard:allow=rule only silences the named rules', () => {
  const line = `password = "h7#Kq9!mZ2xLp4Wv"; k = "${FAKE.github}"`;
  assert.deepEqual(rulesFor(`${line} // envguard:allow=generic-secret`), ['github-token']);
  assert.deepEqual(rulesFor(`${line} // envguard:allow=generic-secret,github-token`), []);
});

test('riskyFile flags .env but not .env.example', () => {
  assert.equal(riskyFile('.env'), '.env file');
  assert.equal(riskyFile('apps/api/.env.production'), '.env file');
  assert.equal(riskyFile('.env.example'), null);
  assert.equal(riskyFile('deploy/id_ed25519'), 'SSH private key');
  assert.equal(riskyFile('src/environment.ts'), null);
});

test('redact keeps only the edges', () => {
  const r = redact(FAKE.openai);
  assert.ok(r.startsWith('sk-p'));
  assert.ok(!r.includes('Zx8Kq2'));
});

test('entropy separates random strings from words', () => {
  assert.ok(shannonEntropy('h7#Kq9!mZ2xLp4Wv') > shannonEntropy('passwordpassword'));
});

test('very long lines are still checked for provider keys', () => {
  const minified = 'var a=1;'.repeat(1000) + `var k="${FAKE.stripe}";` + 'password="h7#Kq9!mZ2xLp4Wv";';
  assert.deepEqual(scanText(minified, 'app.min.js').map((f) => f.rule), ['stripe-live-key']);
});

test('documentation example keys are ignored', () => {
  assert.deepEqual(rulesFor('aws_access_key_id = AKIA' + 'IOSFODNN7EXAMPLE'), []);
  assert.deepEqual(rulesFor('key: sk_live_' + 'xxxxxxxxxxxxxxxxxxxxxxxx'), []);
  assert.deepEqual(rulesFor('OPENAI_API_KEY=sk-' + 'proj-your-fake-key-1234567890'), []);
});

test('url-credentials skips local, templated and placeholder passwords', () => {
  const pw = 'Tq9' + 'vLm2Xw8Zr';
  assert.deepEqual(rulesFor(`DATABASE_URL=postgres://app:${pw}@db.internal.net:5432/app`), ['url-credentials']);
  assert.deepEqual(rulesFor(`git clone https://bot:${pw}@git.corp.net/repo.git`), ['url-credentials']);
  assert.deepEqual(rulesFor(`postgres://app:${pw}@localhost:5432/app`), []);
  assert.deepEqual(rulesFor('postgres://postgres:postgres@db:5432/app'), []);
  assert.deepEqual(rulesFor('mongodb+srv://app:${DB_PASS}@cluster0.mongodb.net'), []);
  assert.deepEqual(rulesFor('redis://:<password>@cache.internal.net'), []);
  assert.deepEqual(rulesFor(`REDIS_URL=rediss://:${pw}@cache.internal.net:6380`), ['url-credentials']);
  assert.deepEqual(rulesFor('https://user:pass@example.com/'), []);
});

test('jwt requires a decodable signed header', () => {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const payload = b64({ role: 'service_role', iss: 'supabase', iat: 1700000000 });
  const sig = 'Qm9' + 'yZWQgb2YgdGhpcyB5ZXQ_x';
  assert.deepEqual(rulesFor(`SUPABASE_KEY=${b64({ alg: 'HS256', typ: 'JWT' })}.${payload}.${sig}`), ['jwt']);
  assert.deepEqual(rulesFor(`t=${b64({ alg: 'none' })}.${payload}.${sig}`), []);
  assert.deepEqual(rulesFor(`t=eyJ${'notbase64json'}.eyJ${'alsonotjson'}.${sig}`), []);
});

test('bearer-token catches hardcoded Authorization headers', () => {
  const tok = 'q8Zr2' + 'Lm9xKw4Tp7Vn3Yb6';
  assert.deepEqual(rulesFor(`curl -H "Authorization: Bearer ${tok}" https://api.x.io`), ['bearer-token']);
  assert.deepEqual(rulesFor(`headers: { Authorization: 'token ${tok}' }`), ['bearer-token']);
  assert.deepEqual(rulesFor('-H "Authorization: Bearer $API_TOKEN"'), []);
  assert.deepEqual(rulesFor(`-H "Authorization: Bearer \${token}"`), []);
});

test('env-secret catches unquoted .env values', () => {
  assert.deepEqual(rulesFor('DB_PASSWORD=h7#Kq9!mZ2xLp4Wv'), ['env-secret']);
  assert.deepEqual(rulesFor('export JWT_SECRET=Zr8pQ2mL9xVt4Kw7'), ['env-secret']);
  assert.deepEqual(rulesFor('DB_PASSWORD=h7#Kq9!mZ2xLp4Wv # prod'), ['env-secret']);
  assert.deepEqual(rulesFor('DB_PASSWORD=$OTHER_VAR'), []);
  assert.deepEqual(rulesFor('DB_PASSWORD='), []);
  assert.deepEqual(rulesFor('SECRET_NAME=my-app-production'), []); // a slug, not a secret
  assert.deepEqual(rulesFor('API_KEY_HEADER=X_CUSTOM_API_HEADER'), []);
  assert.deepEqual(rulesFor(`OPENAI_API_KEY=${FAKE.openai}`), ['openai-key']);
});

test('generic-secret ignores keys that name rather than hold a secret', () => {
  assert.deepEqual(rulesFor('passwordField = "h7#Kq9!mZ2xLp4Wv"'), []);
  assert.deepEqual(rulesFor('"secretArn": "arn:aws:secretsmanager:us-east-1:12345:secret:db-Ab12Cd"'), []);
  assert.deepEqual(rulesFor('api_key_header: "X-Api-Key-Zr8pQ2m"'), []);
  assert.deepEqual(rulesFor('client_secret: "h7#Kq9!mZ2xLp4Wv"'), ['generic-secret']);
});

test('generic-secret covers refresh tokens, signing and encryption keys', () => {
  assert.deepEqual(rulesFor('refresh_token: "Zr8pQ2mL9xVt4Kw7Yb3"'), ['generic-secret']);
  assert.deepEqual(rulesFor('const signingKey = "Zr8pQ2mL9xVt4Kw7Yb3";'), ['generic-secret']);
  assert.deepEqual(rulesFor('ENCRYPTION_KEY: "Zr8pQ2mL9xVt4Kw7Yb3"'), ['generic-secret']);
});

test('riskyFile covers credential stores beyond .env', () => {
  for (const f of ['.pgpass', 'home/.netrc', '.git-credentials', 'infra/terraform.tfstate', 'certs/server.key',
    'myapp-firebase-adminsdk-abc12-0123456789.json', '.aws/credentials', 'vpn/office.ovpn', 'docker/prod.env', '.env.keys']) {
    assert.ok(riskyFile(f), f);
  }
  for (const f of ['slides/deck.key', 'docker/example.env', '.env.schema', '.env.vault', 'src/env.ts', 'terraform.tf']) {
    assert.equal(riskyFile(f), null, f);
  }
});

test('generic rules ignore plain URLs', () => {
  assert.deepEqual(rulesFor("'client-secret': 'https://console.example.net/settings/credentials',"), []);
  assert.deepEqual(rulesFor('SECRETS_ENDPOINT=https://vault.internal.net:8200/v1/kv'), []);
});

test('config-secret finds unquoted secrets only in config files', () => {
  const rules = (text, file) => scanText(text, file).map((f) => f.rule);
  assert.deepEqual(rules('spring:\n  datasource:\n    password: h7#Kq9!mZ2xLp4Wv\n', 'application.yml'), ['config-secret']);
  assert.deepEqual(rules('db.password=h7#Kq9!mZ2xLp4Wv\n', 'app.properties'), ['config-secret']);
  assert.deepEqual(rules('  - API_KEY: Zr8pQ2mL9xVt4Kw7Yb3\n', 'docker-compose.yaml'), ['config-secret']);
  assert.deepEqual(rules('password: ${DB_PASSWORD}\n', 'application.yml'), []);
  assert.deepEqual(rules('password: !vault |\n', 'vars.yml'), []);
  assert.deepEqual(rules('secretName: my-app-credentials\n', 'k8s.yaml'), []);
  assert.deepEqual(rules('  password: process.env.DB_PASSWORD_X,\n', 'db.js'), []);
});
