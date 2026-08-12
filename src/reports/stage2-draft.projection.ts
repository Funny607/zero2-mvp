import { createHash } from 'crypto';
import {
  OverallStatus,
  SourceType,
  TrafficLight,
  ValueType,
} from '@prisma/client';
import { computeSourceRowHash } from '../modules/c1-import-mapping';
import { parseImportDateValue } from '../common/utils/value.util';

export const STAGE2_KEY = 'stage2';
export const STAGE2_DRAFT_RULE_VERSION = 'stage2-draft-v1';

export type Stage2DraftField = {
  fieldKey: string;
  sourceFieldId: string | null;
  label: string;
  sourceType: SourceType;
  valueType: ValueType;
  value: unknown;
  fieldStatus: OverallStatus;
  isRequired: boolean;
  isDashboardVisible: boolean;
  displayOrder: number;
  sourceRowHash: string | null;
  sourceUpdatedAt: Date | null;
};

export type Stage2DraftReport = {
  sourceEventId: string;
  sourceFormId: string;
  reportType: string;
  repeatInstance: string;
  sourceKey: string;
  sourceVisitTitle: string | null;
  sourceFormTitle: string | null;
  issueDate: Date | null;
  sentToSiteDate: Date | null;
  pendingFollowUp: boolean;
  overallStatus: OverallStatus;
  trafficLight: TrafficLight;
  sourceChecksum: string;
  sourceUpdatedAt: Date | null;
  fields: Stage2DraftField[];
};

export type Stage2StatusSnapshot = {
  overallStatus: OverallStatus;
  trafficLight: TrafficLight;
  missingCount: number;
  pendingCount: number;
  completeCount: number;
  overdueCount: number;
  notApplicableCount: number;
  requiredCount: number;
  dueDate: null;
  fieldStatuses: Record<string, OverallStatus>;
};

const KNOWN_FIELD_ORDER: Record<string, number> = {
  report_type: 10,
  issue_date: 20,
  sent_to_site_date: 30,
  follow_up_status: 40,
  pending_follow_up: 900,
};

function text(value: unknown): string {
  return value === undefined || value === null ? '' : String(value).trim();
}

function firstText(...values: unknown[]): string {
  for (const value of values) {
    const candidate = text(value);
    if (candidate) return candidate;
  }
  return '';
}

function normalized(value: unknown): string {
  return text(value).replace(/\s+/g, ' ').toLowerCase();
}

function canonicalize(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, item]) => [key, canonicalize(item)]),
    );
  }
  return value ?? null;
}

function checksum(value: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(canonicalize(value)), 'utf8')
    .digest('hex');
}

function boundedText(value: unknown, maximum: number): string {
  const candidate = text(value);
  if (Buffer.byteLength(candidate, 'utf8') <= maximum) return candidate;
  const suffix = `~${checksum(candidate).slice(0, 16)}`;
  const budget = maximum - Buffer.byteLength(suffix, 'utf8');
  let prefix = '';
  let used = 0;
  for (const character of candidate) {
    const bytes = Buffer.byteLength(character, 'utf8');
    if (used + bytes > budget) break;
    prefix += character;
    used += bytes;
  }
  return `${prefix}${suffix}`;
}

function stableKey(value: unknown, fallback: string): string {
  const slug = text(value)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
  return slug || fallback;
}

function valueOf(row: any): unknown {
  return row?.Value ?? row?.value;
}

function sourceFieldId(row: any): string | null {
  const value = firstText(
      row?.['Question ID'],
      row?.['Item ID'],
      row?.['Data Element ID'],
      row?.questionId,
      row?.itemId,
    );
  return value ? boundedText(value, 500) : null;
}

function sourceEventId(row: any): string {
  return boundedText(
    firstText(
      row?.['Visit/Event ID'],
      row?.['Event ID'],
      row?.visitEventId,
      row?.eventId,
      row?.['Visit/Event Title'],
      'unknown-event',
    ),
    500,
  );
}

function sourceFormId(row: any): string {
  return boundedText(
    firstText(
      row?.['Form ID'],
      row?.['Form OID'],
      row?.formId,
      row?.formOid,
      row?.['Form Title'],
      'unknown-form',
    ),
    500,
  );
}

function repeatInstance(row: any): string {
  return boundedText(
    firstText(
      row?.['Form Instance'],
      row?.['Form Instance Number'],
      row?.['Repeating Form Instance'],
      row?.['Repeating Section Number'],
      row?.['Visit/Event Instance'],
      row?.repeatInstance,
      '1',
    ),
    100,
  );
}

function rowOrder(row: any): number {
  const value = Number(row?.__sourceRowNumber);
  return Number.isFinite(value) ? value : 0;
}

/** Stage 2 replay includes source IDs and form-instance aliases in its key. */
function reduceToActiveStage2Rows(rows: any[]): any[] {
  const active = new Map<string, any>();
  for (const row of [...rows].sort((left, right) => rowOrder(left) - rowOrder(right))) {
    const label = firstText(row?.['Question Label'], row?.questionLabel);
    if (!label) continue;
    const key = [
      sourceEventId(row),
      sourceFormId(row),
      repeatInstance(row),
      // Labels are present on every accepted C1 export, including removal
      // rows; source question IDs are retained as lineage but may be omitted
      // by some change-event exports.
      label,
    ]
      .map(normalized)
      .join('|');
    const change = normalized(row?.['Type of Change'] ?? row?.typeOfChange);
    if (['removed', 'cleared', 'deleted'].includes(change)) active.delete(key);
    else active.set(key, row);
  }
  return [...active.values()];
}

function knownFieldKey(labelValue: unknown): string | null {
  const label = normalized(labelValue);
  if (['report type', 'zero report type', 'type of report'].includes(label)) {
    return 'report_type';
  }
  if (
    ['issue date', 'report issue date', 'date report issued', 'date issued'].includes(
      label,
    )
  ) {
    return 'issue_date';
  }
  if (
    [
      'sent to site date',
      'date sent to site',
      'report sent to site date',
      'date report sent to site',
    ].includes(label)
  ) {
    return 'sent_to_site_date';
  }
  if (
    [
      'follow-up status',
      'follow up status',
      'report follow-up status',
      'report follow up status',
      'follow-up item status',
      'follow up item status',
    ].includes(label)
  ) {
    return 'follow_up_status';
  }
  return null;
}

function fieldKey(row: any): string {
  const label = firstText(row?.['Question Label'], row?.questionLabel);
  const known = knownFieldKey(label);
  if (known) return known;
  const sourceId = sourceFieldId(row);
  if (sourceId) return `c1_${stableKey(sourceId, checksum(sourceId).slice(0, 12))}`;
  return `c1_${stableKey(label, checksum(label).slice(0, 12))}`;
}

function safeDate(value: unknown): Date | null {
  if (!text(value)) return null;
  try {
    return parseImportDateValue(value);
  } catch {
    return null;
  }
}

function sourceDate(row: any): Date | null {
  return safeDate(row?.['Date & Time'] ?? row?.updatedAt ?? row?.eventDateTime);
}

function latestDate(values: Array<Date | null>): Date | null {
  return values.reduce<Date | null>((latest, value) => {
    if (!value) return latest;
    return !latest || value.getTime() > latest.getTime() ? value : latest;
  }, null);
}

function typedFieldValue(key: string, value: unknown) {
  if (key === 'issue_date' || key === 'sent_to_site_date') {
    const date = safeDate(value);
    if (date) return { valueType: ValueType.DATE, value: date };
  }
  if (key === 'follow_up_status') {
    return { valueType: ValueType.STATUS, value: text(value) || null };
  }
  return { valueType: ValueType.TEXT, value: text(value) || null };
}

function fieldStatus(value: unknown): OverallStatus {
  if (value === undefined || value === null || value === '') {
    return OverallStatus.MISSING;
  }
  const token = normalized(value);
  if (
    ['n/a', 'na', 'not applicable', 'not_applicable', 'flag: not applicable'].includes(
      token,
    )
  ) {
    return OverallStatus.NOT_APPLICABLE;
  }
  return OverallStatus.COMPLETE;
}

function isPendingFollowUp(value: unknown): boolean {
  const token = normalized(value);
  if (!token) return false;
  if (
    [
      'complete',
      'completed',
      'closed',
      'resolved',
      'none',
      'no',
      'n/a',
      'not applicable',
      'not required',
      'not pending',
      'no follow-up required',
      'no follow up required',
    ].some((item) => token === item || token.startsWith(`${item}:`))
  ) {
    return false;
  }
  return [
    'pending',
    'outstanding',
    'open',
    'required',
    'action required',
    'follow-up required',
    'follow up required',
    'not complete',
  ].some(
    (item) =>
      token === item ||
      token.startsWith(`${item}:`) ||
      token.startsWith(`${item} -`) ||
      token.startsWith(`${item} (`),
  );
}

function reportGroupCandidate(rows: any[], formTitle: string): boolean {
  const knownKeys = new Set(
    rows
      .map((row) => knownFieldKey(row?.['Question Label'] ?? row?.questionLabel))
      .filter((key): key is string => Boolean(key)),
  );
  const explicitType = rows.some((row) =>
    firstText(row?.['Report Type'], row?.reportType, row?.zeroReportType),
  );
  const normalizedForm = normalized(formTitle);
  return (
    (normalizedForm.includes('zero') && normalizedForm.includes('report')) ||
    explicitType ||
    knownKeys.size >= 2
  );
}

function reportTypeForRows(rows: any[], formTitle: string): string {
  const ordered = [...rows].sort((left, right) => rowOrder(left) - rowOrder(right));
  const direct = ordered
    .map((row) =>
      firstText(row?.['Report Type'], row?.reportType, row?.zeroReportType),
    )
    .filter(Boolean)
    .at(-1);
  if (direct) return boundedText(direct, 200);
  const typeRow = ordered
    .filter(
      (row) =>
        knownFieldKey(row?.['Question Label'] ?? row?.questionLabel) ===
        'report_type',
    )
    .at(-1);
  return boundedText(
    firstText(typeRow ? valueOf(typeRow) : null, formTitle, 'ZERO Report'),
    200,
  );
}

function uniqueFieldKey(
  proposed: string,
  row: any,
  existing: Map<string, Stage2DraftField>,
): string {
  if (!existing.has(proposed)) return proposed;
  const discriminator = firstText(
    sourceFieldId(row),
    row?.['Question Label'],
    computeSourceRowHash(row),
  );
  return `${proposed}_${checksum(discriminator).slice(0, 8)}`;
}

function mapGroup(rows: any[]): Stage2DraftReport {
  const first = rows[0];
  const visitTitle = firstText(first?.['Visit/Event Title'])
    ? boundedText(first?.['Visit/Event Title'], 1000)
    : null;
  const formTitle = firstText(first?.['Form Title'])
    ? boundedText(first?.['Form Title'], 1000)
    : null;
  const eventId = sourceEventId(first);
  const formId = sourceFormId(first);
  const instance = repeatInstance(first);
  const reportType = reportTypeForRows(rows, formTitle ?? '');
  const fields = new Map<string, Stage2DraftField>();

  for (const [index, row] of rows.entries()) {
    const sourceLabel = firstText(row?.['Question Label'], row?.questionLabel);
    if (!sourceLabel) continue;
    const label = boundedText(sourceLabel, 500);
    const proposedKey = fieldKey(row);
    const knownKey = knownFieldKey(sourceLabel);
    // Multiple export labels may alias the same approved logical field. The
    // later source row replaces the earlier alias instead of exposing two
    // competing visible values.
    const key = knownKey ?? uniqueFieldKey(proposedKey, row, fields);
    const typed = typedFieldValue(key, valueOf(row));
    fields.set(key, {
      fieldKey: key,
      sourceFieldId: sourceFieldId(row),
      label,
      sourceType: SourceType.C1,
      valueType: typed.valueType,
      value: typed.value,
      fieldStatus: fieldStatus(typed.value),
      isRequired: false,
      isDashboardVisible: knownKey !== null,
      displayOrder: KNOWN_FIELD_ORDER[key] ?? 100 + index,
      sourceRowHash: row?.__sourceRowHash ?? computeSourceRowHash(row),
      sourceUpdatedAt: sourceDate(row),
    });
  }

  const followUp = [...fields.values()].find(
    (field) => field.fieldKey === 'follow_up_status',
  );
  const pendingFollowUp = isPendingFollowUp(followUp?.value);
  fields.set('pending_follow_up', {
    fieldKey: 'pending_follow_up',
    sourceFieldId: null,
    label: 'Pending Follow-up',
    sourceType: SourceType.DERIVED,
    valueType: ValueType.BOOLEAN,
    value: pendingFollowUp,
    fieldStatus: OverallStatus.COMPLETE,
    isRequired: false,
    isDashboardVisible: true,
    displayOrder: KNOWN_FIELD_ORDER.pending_follow_up,
    sourceRowHash: followUp?.sourceRowHash ?? null,
    sourceUpdatedAt: followUp?.sourceUpdatedAt ?? null,
  });

  const orderedFields = [...fields.values()].sort(
    (left, right) =>
      left.displayOrder - right.displayOrder ||
      left.fieldKey.localeCompare(right.fieldKey),
  );
  const issueDateField = orderedFields.find((field) => field.fieldKey === 'issue_date');
  const sentDateField = orderedFields.find(
    (field) => field.fieldKey === 'sent_to_site_date',
  );
  const allNotApplicable =
    orderedFields.length > 1 &&
    orderedFields
      .filter((field) => field.sourceType === SourceType.C1)
      .every((field) => field.fieldStatus === OverallStatus.NOT_APPLICABLE);
  const overallStatus = allNotApplicable
    ? OverallStatus.NOT_APPLICABLE
    : pendingFollowUp
      ? OverallStatus.PENDING
      : OverallStatus.COMPLETE;
  const trafficLight = overallStatus === OverallStatus.NOT_APPLICABLE
    ? TrafficLight.GREY
    : pendingFollowUp
      ? TrafficLight.AMBER
      : TrafficLight.GREEN;
  const keyParts = [eventId, formId, reportType, instance].map(normalized);
  const sourceKey = checksum(keyParts);
  const sourceUpdatedAt = latestDate(
    orderedFields.map((field) => field.sourceUpdatedAt),
  );
  const reportWithoutChecksum = {
    sourceEventId: eventId,
    sourceFormId: formId,
    reportType,
    repeatInstance: instance,
    sourceKey,
    sourceVisitTitle: visitTitle,
    sourceFormTitle: formTitle,
    issueDate:
      issueDateField?.value instanceof Date ? issueDateField.value : null,
    sentToSiteDate:
      sentDateField?.value instanceof Date ? sentDateField.value : null,
    pendingFollowUp,
    overallStatus,
    trafficLight,
    sourceUpdatedAt,
    fields: orderedFields,
  };

  return {
    ...reportWithoutChecksum,
    sourceChecksum: checksum(reportWithoutChecksum),
  };
}

/**
 * Builds a report-instance projection from one complete C1 long-form subject
 * snapshot. Unknown Stage 2 questions remain typed rows; no clinical value is
 * accepted from a dashboard write endpoint.
 */
export function projectStage2DraftReports(rows: any[]): Stage2DraftReport[] {
  const activeRows = reduceToActiveStage2Rows(rows);
  const groups = new Map<string, any[]>();

  for (const row of activeRows) {
    const key = [sourceEventId(row), sourceFormId(row), repeatInstance(row)]
      .map(normalized)
      .join('|');
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }

  return [...groups.values()]
    .filter((group) =>
      reportGroupCandidate(group, firstText(group[0]?.['Form Title'])),
    )
    .map(mapGroup)
    .sort(
      (left, right) =>
        left.reportType.localeCompare(right.reportType) ||
        left.repeatInstance.localeCompare(right.repeatInstance) ||
        left.sourceKey.localeCompare(right.sourceKey),
    );
}

export function calculateStage2Status(
  reports: Stage2DraftReport[],
): Stage2StatusSnapshot {
  const count = (status: OverallStatus) =>
    reports.filter((report) => report.overallStatus === status).length;
  const missingCount = count(OverallStatus.MISSING);
  const pendingCount = count(OverallStatus.PENDING);
  const completeCount = count(OverallStatus.COMPLETE);
  const overdueCount = count(OverallStatus.OVERDUE);
  const notApplicableCount = count(OverallStatus.NOT_APPLICABLE);
  const overallStatus = reports.length === 0
    ? OverallStatus.NOT_APPLICABLE
    : overdueCount > 0
      ? OverallStatus.OVERDUE
      : missingCount > 0
        ? OverallStatus.MISSING
        : pendingCount > 0
          ? OverallStatus.PENDING
          : completeCount > 0
            ? OverallStatus.COMPLETE
            : OverallStatus.NOT_APPLICABLE;
  const trafficLight = overallStatus === OverallStatus.OVERDUE ||
    overallStatus === OverallStatus.MISSING
    ? TrafficLight.RED
    : overallStatus === OverallStatus.PENDING
      ? TrafficLight.AMBER
      : overallStatus === OverallStatus.COMPLETE
        ? TrafficLight.GREEN
        : TrafficLight.GREY;

  return {
    overallStatus,
    trafficLight,
    missingCount,
    pendingCount,
    completeCount,
    overdueCount,
    notApplicableCount,
    // No report/field is marked required until the project confirms Stage 2 rules.
    requiredCount: 0,
    dueDate: null,
    fieldStatuses: Object.fromEntries(
      reports.map((report) => [report.sourceKey, report.overallStatus]),
    ),
  };
}
