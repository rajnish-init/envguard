import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scanLine } from '../src/rules.js';
import { gen } from './fixtures.js';

// [expected rule id, line containing a fake key]. Keys are assembled at runtime.
const CASES = [
  ['gitlab-token', `GITLAB_TOKEN=glpat-${gen(20, 'b64url')}`],
  ['gitlab-token', `trigger: "glptt-${gen(40, 'hex')}"`],
  ['slack-webhook', `url = "https://hooks.slack.com/services/T${gen(8, 'upper')}/B${gen(8, 'upper')}/${gen(24)}"`],
  ['discord-webhook', `WEBHOOK=https://discord.com/api/webhooks/${gen(18, '0123456789')}/${gen(68, 'b64url')}`],
  ['huggingface-token', `HF_TOKEN=hf_${gen(34, 'letters')}`],
  ['groq-key', `GROQ_API_KEY="gsk_${gen(52)}"`],
  ['replicate-token', `REPLICATE_API_TOKEN=r8_${gen(37)}`],
  ['xai-key', `client = Client(api_key="xai-${gen(80)}")`],
  ['perplexity-key', `PPLX=pplx-${gen(48)}`],
  ['sendgrid-key', `SENDGRID_API_KEY=SG.${gen(22, 'b64url')}.${gen(43, 'b64url')}`],
  ['twilio-key', `twilio_key = "SK${gen(32, 'hex')}"`],
  ['mailgun-key', `auth=("api", "key-${gen(32)}")`],
  ['mailchimp-key', `MAILCHIMP=${gen(32, 'hex')}-us21`],
  ['telegram-bot-token', `bot = Bot("${gen(9, '0123456789')}:AA${gen(33, 'b64url')}")`],
  ['stripe-webhook-secret', `STRIPE_WEBHOOK_SECRET=whsec_${gen(32)}`],
  ['shopify-token', `X-Shopify-Access-Token: shpat_${gen(32, 'hex')}`],
  ['square-token', `SQUARE_ACCESS_TOKEN=EAAA${gen(60, 'b64url')}`],
  ['square-secret', `secret = "sq0csp-${gen(43, 'b64url')}"`],
  ['braintree-token', `token = "access_token$production$${gen(16, 'lower')}$${gen(32, 'hex')}"`],
  ['digitalocean-token', `DIGITALOCEAN_TOKEN=dop_v1_${gen(64, 'hex')}`],
  ['azure-storage-key', `DefaultEndpointsProtocol=https;AccountName=acct;AccountKey=${gen(86, 'b64')}==;EndpointSuffix=core.windows.net`],
  ['google-oauth-secret', `"client_secret": "GOCSPX-${gen(28, 'b64url')}"`],
  ['gcp-service-account', `  "private_key_id": "${gen(40, 'hex')}",`],
  ['vault-token', `VAULT_TOKEN=hvs.${gen(90, 'b64url')}`],
  ['terraform-cloud-token', `token = "${gen(14)}.atlasv1.${gen(67, 'b64url')}"`],
  ['alibaba-key', `ALIBABA_CLOUD_ACCESS_KEY_ID=LTAI${gen(20)}`],
  ['heroku-key', `HEROKU_API_KEY=HRKU-AA${gen(58, 'b64url')}`],
  ['docker-hub-token', `echo dckr_pat_${gen(27, 'b64url')} | docker login -u me --password-stdin`],
  ['supabase-key', `SUPABASE_ACCESS_TOKEN=sbp_${gen(40, 'hex')}`],
];

for (const [rule, line] of CASES) {
  test(`${rule}: ${line.slice(0, 40)}`, () => {
    assert.deepEqual(
      scanLine(line).map((h) => h.rule),
      [rule],
    );
  });
}
