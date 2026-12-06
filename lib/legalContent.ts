import content from '../docs/legal/content.json';

export const LEGAL_VERSION = content.version;
export const LEGAL_DOCUMENTS = content.documents;
export type LegalDocumentKey = keyof typeof LEGAL_DOCUMENTS;

export function legalDocument(key: string) {
  if (!Object.prototype.hasOwnProperty.call(LEGAL_DOCUMENTS, key)) return null;
  const doc = LEGAL_DOCUMENTS[key as LegalDocumentKey];
  const { minimumAge } = getLegalPublication();
  return { ...doc, sections: doc.sections.map(section => ({ ...section,
    body: section.body.replaceAll('{{ minimumAge }}', String(minimumAge)) })) };
}

export function getLegalPublication() {
  const operatorName = process.env.EXPO_PUBLIC_LEGAL_OPERATOR_NAME?.trim() ?? '';
  const contactEmail = process.env.EXPO_PUBLIC_LEGAL_CONTACT_EMAIL?.trim() ?? '';
  const effectiveDate = process.env.EXPO_PUBLIC_LEGAL_EFFECTIVE_DATE?.trim() ?? '';
  const operatorCountry = process.env.EXPO_PUBLIC_LEGAL_OPERATOR_COUNTRY?.trim().toUpperCase() || 'GB';
  const minimumAge = Number(process.env.EXPO_PUBLIC_LEGAL_MINIMUM_AGE ?? 16);
  const validDate = /^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)
    && Number.isFinite(Date.parse(effectiveDate))
    && new Date(effectiveDate).toISOString().slice(0, 10) === effectiveDate;
  return {
    version: LEGAL_VERSION,
    operatorName,
    contactEmail,
    effectiveDate,
    operatorCountry,
    minimumAge,
    approved: Boolean(operatorName && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(contactEmail)
      && /^[A-Z]{2}$/.test(operatorCountry) && Number.isInteger(minimumAge) && minimumAge >= 16 && minimumAge <= 18
      && validDate && process.env.EXPO_PUBLIC_LEGAL_APPROVED_VERSION === LEGAL_VERSION)
  };
}
