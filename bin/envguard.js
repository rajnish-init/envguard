#!/usr/bin/env node
import { main } from '../src/cli.js';

// `envguard scan | head` closes the pipe early; that's not an error worth a stack trace.
process.stdout.on('error', (err) => {
  if (err.code === 'EPIPE') process.exit(process.exitCode ?? 0);
  throw err;
});

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (err) {
  // Usage errors and operational failures (missing dir, git errors) both exit 2,
  // so CI never confuses a crash with "secrets found".
  process.stderr.write(`envguard: ${err.message}\n`);
  process.exitCode = 2;
}
