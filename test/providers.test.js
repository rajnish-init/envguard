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
];

for (const [rule, line] of CASES) {
  test(`${rule}: ${line.slice(0, 40)}`, () => {
    assert.deepEqual(
      scanLine(line).map((h) => h.rule),
      [rule],
    );
  });
}
