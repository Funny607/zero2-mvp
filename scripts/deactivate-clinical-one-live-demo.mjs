#!/usr/bin/env node

if (process.env.C1_LIVE_DEMO_ACKNOWLEDGE !== 'DISABLE_ZERO2_LIVE_DEMO_SYNC') {
  process.stderr.write(`${JSON.stringify({
    outcome: 'FAILED',
    code: 'LIVE_DEMO_DISABLE_ACKNOWLEDGEMENT_REQUIRED',
  })}\n`);
  process.exitCode = 2;
} else {
  process.env.C1_SYNC_DISABLE_ACKNOWLEDGE = 'DISABLE_ZERO2_CLINICAL_ONE_SYNC';
  await import('./disable-clinical-one-sync.mjs');
}
