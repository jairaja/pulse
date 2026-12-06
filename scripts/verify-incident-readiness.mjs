import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { assertNoConflictMarkers, assertRequiredSections } from './readiness-guards.mjs';

const [gateway, monitor, runbook, config] = await Promise.all([
  readFile('supabase/functions/vote/index.ts', 'utf8'),
  readFile('supabase/functions/operational-health/index.ts', 'utf8'),
  readFile('docs/incident-response.md', 'utf8'),
  readFile('supabase/config.toml', 'utf8')
]);
for (const required of ['vote_rejected', 'vote_processed', 'TURNSTILE_EXPECTED_HOSTNAME', 'captchaBinding']) {
  if (!gateway.includes(required)) throw new Error(`Vote gateway readiness missing: ${required}`);
}
for (const required of ['PULSE_MONITOR_TOKEN', 'SECURITY_ALERT_WEBHOOK_URL', 'get_operational_health']) {
  if (!monitor.includes(required)) throw new Error(`Operational monitor missing: ${required}`);
}
assertRequiredSections(runbook, ['Kill switch', 'Secret compromise', 'CAPTCHA outage', 'Alert delivery', 'Finalizer replay', 'Rollback'], 'Incident runbook');
const tracked = [...new Set(execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean))];
for (const name of tracked.filter(name => /\.(?:md|ts|tsx|js|mjs|json|sql|toml|ya?ml|html|css|txt)$/.test(name))) {
  let source;
  try { source = await readFile(name, 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') continue; throw error; }
  assertNoConflictMarkers(source, name);
}
if (!config.includes('[functions.operational-health]') || !config.includes('[functions.turnstile-challenge]')) {
  throw new Error('Required Edge Functions are missing from Supabase config.');
}
console.log('Static operations checks passed: expected controls/runbook present and tracked source has no conflict markers. Hosted alerts and recovery drills remain unverified by this check.');
