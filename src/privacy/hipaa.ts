import type { ClinicalContext } from '../ecg/context';

export const HIPAA_ONLY_MODE = true as const;

const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const SSN_RE = /\b\d{3}-\d{2}-\d{4}\b/g;
const PHONE_RE = /(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)|\b\d{3})[\s.-]?\d{3}[\s.-]?\d{3,4}\b/g;
const DATE_RE = /\b(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4})\b/g;
const MRN_RE = /\b(?:MRN|HC|NHC|ID|DNI|CC|CURP|NSS|RECORD|HISTORIA(?:\s+CL[IÍ]NICA)?)\s*[:#-]?\s*[A-Z0-9-]{4,}\b/gi;
const NAME_LABEL_RE = /\b(?:paciente|nombre|patient|name)\s*[:=-]\s*[^\n,;]+/gi;

/**
 * Redact common HIPAA Safe Harbor identifiers (names, MRNs, dates, phones, emails, SSNs)
 * from free-text clinical notes before copying or external sharing.
 */
export function scrubPhiText(text: string, language: 'es' | 'en' = 'es'): string {
  const es = language === 'es';
  const tag = (esLabel: string, enLabel: string) => `[${es ? esLabel : enLabel}]`;
  return text
    .replace(NAME_LABEL_RE, tag('NOMBRE OMITIDO', 'NAME REDACTED'))
    .replace(EMAIL_RE, tag('CORREO OMITIDO', 'EMAIL REDACTED'))
    .replace(SSN_RE, tag('ID OMITIDO', 'ID REDACTED'))
    .replace(MRN_RE, tag('HISTORIA OMITIDA', 'MRN REDACTED'))
    .replace(DATE_RE, tag('FECHA OMITIDA', 'DATE REDACTED'))
    .replace(PHONE_RE, tag('TELÉFONO OMITIDO', 'PHONE REDACTED'));
}

export function hasPotentialPhi(text: string | undefined): boolean {
  if (!text?.trim()) return false;
  return (
    text.search(NAME_LABEL_RE) !== -1 ||
    text.search(EMAIL_RE) !== -1 ||
    text.search(SSN_RE) !== -1 ||
    text.search(MRN_RE) !== -1 ||
    text.search(DATE_RE) !== -1 ||
    text.search(PHONE_RE) !== -1
  );
}

/**
 * HIPAA Safe Harbor §164.514(b)(2)(i)(C): ages > 89 must be aggregated into 90+.
 */
export function hipaaSafeAge(ageYears: number | undefined, language: 'es' | 'en'): string | null {
  if (ageYears === undefined || !Number.isFinite(ageYears)) return null;
  if (ageYears > 89) {
    return language === 'es' ? '≥ 90 años (HIPAA Safe Harbor)' : '90+ years (HIPAA Safe Harbor)';
  }
  return String(ageYears);
}

export function sanitizeContextForExternal(
  context: ClinicalContext | undefined,
  language: 'es' | 'en',
): ClinicalContext | undefined {
  if (!context) return undefined;
  return {
    ...context,
    ...(context.ageYears !== undefined && context.ageYears > 89 ? { ageYears: 90 } : {}),
    ...(context.freeText ? { freeText: scrubPhiText(context.freeText, language) } : {}),
  };
}
