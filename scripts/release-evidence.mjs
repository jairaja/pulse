const required = [
  'hostedP0Acceptance', 'hostedMidnightRollover', 'deletionAndRetention', 'privacyAudienceAndAge', 'dependencySecurityReview',
  'moderationAndSupport', 'staticLanguageReview', 'questionTranslationReview', 'backupRestoreAndRollback',
  'signedAndroidPhysicalAcceptance', 'playIntegrityProductionVerdict', 'signedIosPhysicalAcceptance',
  'iosAppAttestProductionVerdict', 'storePrivacyDeclarations', 'jointPublicationApproval'
];

export function validateReleaseEvidence(evidence, { commit, legalApproved }) {
  if (!legalApproved) throw new Error('Owner-approved legal identity/contact/version configuration is required.');
  if (!evidence || evidence.schemaVersion !== 1 || evidence.commit !== commit || evidence.releaseTogether !== true) {
    throw new Error('Release evidence must identify this commit and explicitly require Android and iOS together.');
  }
  for (const key of required) {
    const check = evidence.checks?.[key];
    if (!check || check.passed !== true || typeof check.evidence !== 'string' || check.evidence.trim().length < 8
      || typeof check.reviewer !== 'string' || !check.reviewer.trim()
      || !Number.isFinite(Date.parse(check.reviewedAt))) {
      throw new Error(`Missing reviewed release evidence: ${key}.`);
    }
  }
  if (!evidence.android?.playBuild || !evidence.ios?.testFlightBuild) throw new Error('Both Play and TestFlight build references are required.');
  return required.length;
}
