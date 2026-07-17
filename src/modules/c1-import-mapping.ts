import * as crypto from 'crypto';
import { Prisma, SourceType, ValueType } from '@prisma/client';

export type SubjectImportIdentity = {
  subjectNumber: string;
  c1SubjectId: string | null;
  screeningNumber: string | null;
};

export type SiteImportIdentity = {
  code: string;
  name: string;
};

export type MappedMonitoringField = {
  key: string;
  label: string;
  sourceType: SourceType;
  valueType: ValueType;
  value: unknown;
};

function text(value: unknown): string {
  return value === undefined || value === null ? '' : String(value).trim();
}

function normalized(value: unknown): string {
  return text(value).replace(/\s+/g, ' ').toLowerCase();
}

function firstText(...values: unknown[]): string {
  for (const value of values) {
    const candidate = text(value);
    if (candidate) return candidate;
  }
  return '';
}

export function extractSubjectIdentity(row: any): SubjectImportIdentity {
  return {
    subjectNumber: firstText(row?.subjectNumber, row?.['Subject Number']),
    c1SubjectId: firstText(row?.c1SubjectId, row?.['Subject ID']) || null,
    screeningNumber: firstText(row?.screeningNumber, row?.['Screening Number']) || null,
  };
}

/**
 * Registration date is a specific source event in the C1 long-form export.
 * Using every row from the Registration visit can replace the true date with a
 * later edit timestamp from an unrelated question.
 */
export function extractRegistrationDateValue(row: any): unknown | null {
  const directValue = row?.registrationDate ?? row?.['Registration Date'];
  if (text(directValue)) return directValue;

  const visitTitle = normalized(row?.['Visit/Event Title']);
  const formTitle = normalized(row?.['Form Title']);
  const questionLabel = normalized(row?.['Question Label']);
  const typeOfChange = normalized(row?.['Type of Change']);

  if (
    visitTitle === 'registration' &&
    formTitle === 'patient demographics' &&
    questionLabel === 'last name' &&
    typeOfChange === 'created'
  ) {
    return row?.['Date & Time'] ?? null;
  }
  return null;
}

/** NSC assignment is dashboard-owned data and only comes from baseline files. */
export function extractNscAssignment(row: any): string | null {
  const value = firstText(row?.nsc, row?.NSC, row?.['NSC Assignment']);
  return value || null;
}

function siteCodeFromSubject(value: string): string | null {
  const match = value.match(/^([a-z]\d{2})(?:-|$)/i);
  return match ? match[1].toUpperCase() : null;
}

export function extractSiteIdentity(
  row: any,
  identity: SubjectImportIdentity,
): SiteImportIdentity {
  const siteText = firstText(row?.site, row?.Site);
  const codedSite = siteText.match(/^([a-z]\d{2})\s*-\s*(.+)$/i);

  if (codedSite) {
    return {
      code: codedSite[1].toUpperCase(),
      name: codedSite[2].trim(),
    };
  }

  const derivedCode =
    siteCodeFromSubject(identity.screeningNumber ?? '') ??
    siteCodeFromSubject(identity.subjectNumber);

  if (derivedCode) {
    return {
      code: derivedCode,
      name: siteText || derivedCode,
    };
  }

  return {
    code: siteText || 'UNKNOWN',
    name: siteText || 'Unknown Site',
  };
}

function mappedTextField(
  key: string,
  label: string,
  value: unknown,
  valueType: ValueType = ValueType.TEXT,
): MappedMonitoringField | null {
  const valueText = text(value);
  if (!valueText) return null;
  return {
    key,
    label,
    sourceType: SourceType.C1,
    valueType,
    value: valueText,
  };
}

/**
 * Maps only explicitly approved C1 fields.
 *
 * Do not use substring checks such as "contains comment" here. The ZERO2
 * export contains many unrelated Notes and Comments questions, and treating
 * them as NCC comments corrupts the subject-level monitoring value.
 */
export function mapC1MonitoringFields(row: any): MappedMonitoringField[] {
  const mapped: MappedMonitoringField[] = [];

  const directComments = firstText(row?.['NCC Comments'], row?.['NSC Comments']);
  const questionLabel = normalized(row?.['Question Label']);
  const formTitle = normalized(row?.['Form Title']);
  const visitTitle = normalized(row?.['Visit/Event Title']);
  const sourceValue = row?.Value ?? row?.value;

  const isNccTrackingContext =
    (!visitTitle || visitTitle === 'sample submission') &&
    (!formTitle || formTitle === 'ncc enrolment sample tracking');

  if (directComments || (questionLabel === 'central review comments' && isNccTrackingContext)) {
    const field = mappedTextField(
      'ncc_comments',
      'NSC Comments from C1/EDC',
      directComments || sourceValue,
    );
    if (field) mapped.push(field);
  }

  if (questionLabel === 'sent for central review' && isNccTrackingContext) {
    const field = mappedTextField(
      'sample_submission_status',
      'Central Review Status',
      sourceValue,
      ValueType.STATUS,
    );
    if (field) mapped.push(field);
  }

  return mapped;
}

function canonicalValue(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (value && typeof value === 'object') {
    const source = value as Record<string, unknown>;
    return Object.keys(source)
      .filter((key) => !key.startsWith('__'))
      .sort()
      .reduce<Record<string, unknown>>((result, key) => {
        result[key] = canonicalValue(source[key]);
        return result;
      }, {});
  }
  return value;
}

export function makeJsonSafeRow(row: any): Prisma.InputJsonObject {
  // The JSON round trip removes undefined values and guarantees that the
  // result is accepted by Prisma's JSON input type.
  return JSON.parse(JSON.stringify(canonicalValue(row))) as Prisma.InputJsonObject;
}

export function computeSourceRowHash(row: any): string {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(makeJsonSafeRow(row)))
    .digest('hex');
}
