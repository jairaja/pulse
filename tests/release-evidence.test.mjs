import test from 'node:test';
import assert from 'node:assert/strict';
import { validateReleaseEvidence } from '../scripts/release-evidence.mjs';

const keys = ['hostedP0Acceptance','hostedMidnightRollover','deletionAndRetention','privacyAudienceAndAge','dependencySecurityReview','moderationAndSupport','staticLanguageReview','questionTranslationReview','backupRestoreAndRollback','signedAndroidPhysicalAcceptance','playIntegrityProductionVerdict','signedIosPhysicalAcceptance','iosAppAttestProductionVerdict','storePrivacyDeclarations','jointPublicationApproval'];
const complete = () => ({ schemaVersion: 1, commit: 'release-sha', releaseTogether: true,
  android: { playBuild: 'internal-build-42' }, ios: { testFlightBuild: 'testflight-build-42' },
  checks: Object.fromEntries(keys.map(key => [key, { passed: true, evidence: 'private-evidence-reference', reviewer: 'Release owner', reviewedAt: '2026-12-06T12:00:00Z' }])) });
test('Android success cannot silently bypass pending iOS and joint-release approval', () => {
  const evidence = complete(); evidence.checks.signedIosPhysicalAcceptance.passed = false;
  assert.throws(() => validateReleaseEvidence(evidence, { commit: 'release-sha', legalApproved: true }), /signedIosPhysicalAcceptance/);
  const security = complete(); security.checks.dependencySecurityReview.passed = false;
  assert.throws(() => validateReleaseEvidence(security, { commit: 'release-sha', legalApproved: true }), /dependencySecurityReview/);
});
test('unapproved policies, stale commit, empty evidence and unreviewed translations block release', () => {
  assert.throws(() => validateReleaseEvidence(complete(), { commit: 'release-sha', legalApproved: false }), /legal/);
  assert.throws(() => validateReleaseEvidence(complete(), { commit: 'changed-sha', legalApproved: true }), /this commit/);
  const evidence = complete(); evidence.checks.staticLanguageReview.evidence = '';
  assert.throws(() => validateReleaseEvidence(evidence, { commit: 'release-sha', legalApproved: true }), /staticLanguageReview/);
});
test('a complete reviewed evidence record is structurally valid without claiming live checks were run', () => {
  assert.equal(validateReleaseEvidence(complete(), { commit: 'release-sha', legalApproved: true }), keys.length);
});
