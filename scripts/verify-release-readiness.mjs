import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { validateReleaseEvidence } from './release-evidence.mjs';

const legal = JSON.parse(await readFile('docs/legal/content.json', 'utf8'));
const pendingCopy = JSON.parse(await readFile('lib/locales/pending-release.json', 'utf8'));
// Match the intentionally hidden member-language choices in preferencesModel.ts.
// Re-enabling either language also restores its public-release translation gate here.
if (Object.entries(pendingCopy.languages).some(([code, keys]) => !['bn', 'ur'].includes(code) && keys.length)) {
  throw new Error('New release UI translations/native review are pending. Resolve lib/locales/pending-release.json before approving a simultaneous public launch.');
}
const name = process.env.EXPO_PUBLIC_LEGAL_OPERATOR_NAME?.trim();
const email = process.env.EXPO_PUBLIC_LEGAL_CONTACT_EMAIL?.trim() ?? '';
const effective = process.env.EXPO_PUBLIC_LEGAL_EFFECTIVE_DATE ?? '';
const age = Number(process.env.EXPO_PUBLIC_LEGAL_MINIMUM_AGE ?? 16);
const approved = Boolean(name && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)
  && /^\d{4}-\d{2}-\d{2}$/.test(effective) && Number.isFinite(Date.parse(effective))
  && new Date(effective).toISOString().slice(0, 10) === effective
  && Number.isInteger(age) && age >= 16 && age <= 18
  && process.env.EXPO_PUBLIC_LEGAL_APPROVED_VERSION === legal.version);
if (!process.env.RELEASE_EVIDENCE_PATH) throw new Error('Set RELEASE_EVIDENCE_PATH to the reviewed evidence for this release commit. Pending work is not a passing release.');
const evidence = JSON.parse(await readFile(process.env.RELEASE_EVIDENCE_PATH, 'utf8'));
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const count = validateReleaseEvidence(evidence, { commit, legalApproved: approved });
console.log(`Release evidence structure passed for ${count} reviewed gates and both platform builds. Human/provider evidence must still be independently inspected; this script does not prove a live verdict or authorize store publication.`);
