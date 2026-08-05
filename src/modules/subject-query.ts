import { BadRequestException } from '@nestjs/common';
import { OverallStatus, Prisma, TrafficLight } from '@prisma/client';
import { parseDateOnlyValue } from '../common/utils/value.util';

export type ParsedSubjectListQuery = {
  page: number;
  pageSize: number;
  where: Prisma.SubjectWhereInput;
  orderBy: Prisma.SubjectOrderByWithRelationInput[];
};

export const SUBJECT_SORT_FIELDS = [
  'subjectNumber',
  'c1SubjectId',
  'screeningNumber',
  'site',
  'registrationDate',
  'overallStatus',
  'trafficLight',
  'createdAt',
  'updatedAt',
  'lastSyncedAt',
  'stage1DueDate',
] as const;

export type SubjectSortField = (typeof SUBJECT_SORT_FIELDS)[number];
export type SubjectSortOrder = 'asc' | 'desc';

const SUBJECT_SORT_ALIASES: Record<string, SubjectSortField> = {
  zeroId: 'subjectNumber',
  currentSite: 'site',
  centralReviewDueDate: 'stage1DueDate',
  dueDate: 'stage1DueDate',
};

function integerQuery(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
  name: string,
): number {
  if (value === undefined || value === null || value === '') return fallback;
  if (Array.isArray(value) || typeof value === 'object') {
    throw new BadRequestException(`${name} must be a single integer`);
  }
  const text = String(value).trim();
  if (!/^\d+$/.test(text)) {
    throw new BadRequestException(`${name} must be an integer`);
  }
  const parsed = Number(text);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    throw new BadRequestException(`${name} must be between ${min} and ${max}`);
  }
  return parsed;
}

function scalarText(value: unknown, name: string, maxLength: number): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (Array.isArray(value) || typeof value === 'object') {
    throw new BadRequestException(`${name} must be a single value`);
  }
  const text = String(value).trim();
  if (!text) return undefined;
  if (text.length > maxLength) {
    throw new BadRequestException(`${name} is too long`);
  }
  return text;
}

function listText(value: unknown, name: string, maxItems = 20): string[] {
  if (value === undefined || value === null || value === '') return [];
  const values = (Array.isArray(value) ? value : [value])
    .flatMap((item) => String(item).split(','))
    .map((item) => item.trim())
    .filter(Boolean);
  if (values.length > maxItems) {
    throw new BadRequestException(`${name} has too many values`);
  }
  if (values.some((item) => item.length > 100)) {
    throw new BadRequestException(`${name} contains a value that is too long`);
  }
  return [...new Set(values)];
}

function enumList<T extends string>(
  value: unknown,
  name: string,
  allowedValues: readonly T[],
): T[] {
  const allowed = new Set(allowedValues);
  return listText(value, name).map((item) => {
    const normalized = item.trim().toUpperCase() as T;
    if (!allowed.has(normalized)) {
      throw new BadRequestException(
        `${name} must be one of: ${allowedValues.join(', ')}`,
      );
    }
    return normalized;
  });
}

function dateRange(
  query: any,
  fromKey: string,
  toKey: string,
): { gte?: Date; lt?: Date } | undefined {
  const fromText = scalarText(query?.[fromKey], fromKey, 10);
  const toText = scalarText(query?.[toKey], toKey, 10);
  const from = fromText ? parseDateOnlyValue(fromText) : undefined;
  const to = toText ? parseDateOnlyValue(toText) : undefined;
  if (from && to && from.getTime() > to.getTime()) {
    throw new BadRequestException(`${fromKey} must not be after ${toKey}`);
  }
  if (!from && !to) return undefined;
  const exclusiveEnd = to
    ? new Date(
        Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate() + 1),
      )
    : undefined;
  return { ...(from ? { gte: from } : {}), ...(exclusiveEnd ? { lt: exclusiveEnd } : {}) };
}

export function parseBooleanValue(
  value: unknown,
  name: string,
  fallback?: boolean,
): boolean | undefined {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'boolean') return value;
  if (value === 1 || value === '1') return true;
  if (value === 0 || value === '0') return false;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true') return true;
    if (normalized === 'false') return false;
  }
  throw new BadRequestException(`${name} must be true or false`);
}

export function normalizeSubjectSort(
  sortByValue?: unknown,
  sortOrderValue?: unknown,
): { sortBy: SubjectSortField; sortOrder: SubjectSortOrder } {
  const requestedField = scalarText(sortByValue, 'sortBy', 50) ?? 'subjectNumber';
  const normalizedOrder = (scalarText(sortOrderValue, 'sortOrder', 10) ?? 'asc')
    .toLowerCase();
  if (normalizedOrder !== 'asc' && normalizedOrder !== 'desc') {
    throw new BadRequestException('sortOrder must be asc or desc');
  }

  const field = SUBJECT_SORT_ALIASES[requestedField] ?? requestedField;
  if (!SUBJECT_SORT_FIELDS.includes(field as SubjectSortField)) {
    throw new BadRequestException(`Unsupported sort field: ${requestedField}`);
  }
  return {
    sortBy: field as SubjectSortField,
    sortOrder: normalizedOrder as SubjectSortOrder,
  };
}

function parseOrderBy(query: any): Prisma.SubjectOrderByWithRelationInput[] {
  const combinedSort = scalarText(query?.sort, 'sort', 100);
  let sortBy = scalarText(query?.sortBy, 'sortBy', 50);
  let sortOrder = scalarText(query?.sortOrder, 'sortOrder', 10);

  if (combinedSort) {
    const parts = combinedSort.split(':');
    if (parts.length > 2) throw new BadRequestException('sort must use field:direction');
    sortBy = parts[0]?.trim();
    sortOrder = parts[1]?.trim() || sortOrder;
  }

  const normalized = normalizeSubjectSort(sortBy, sortOrder);
  const field = normalized.sortBy;
  const sortDirection = normalized.sortOrder as Prisma.SortOrder;
  const primary: Prisma.SubjectOrderByWithRelationInput = field === 'site'
    ? { site: { code: sortDirection } }
    : { [field]: sortDirection };
  if (field === 'subjectNumber') return [primary];
  return [primary, { subjectNumber: 'asc' }];
}

export function parseSubjectListQuery(query: any = {}): ParsedSubjectListQuery {
  const page = integerQuery(query.page, 1, 1, 100_000, 'page');
  const pageSize = integerQuery(query.pageSize, 25, 1, 100, 'pageSize');
  const search = scalarText(query.search, 'search', 200);
  const nsc = scalarText(query.nsc ?? query.nscAssignment, 'nsc', 200);
  const showHidden = parseBooleanValue(query.showHidden, 'showHidden', false) ?? false;
  const hidden = parseBooleanValue(query.isHidden, 'isHidden');
  const sites = listText(query.site ?? query.siteCode, 'site');
  const statuses = enumList(
    query.overallStatus ?? query.status,
    'overallStatus',
    Object.values(OverallStatus),
  );
  const trafficLights = enumList(
    query.trafficLight,
    'trafficLight',
    Object.values(TrafficLight),
  );
  const assignmentState = scalarText(
    query.assignmentState,
    'assignmentState',
    20,
  )?.toLowerCase();
  if (assignmentState && !['assigned', 'unassigned'].includes(assignmentState)) {
    throw new BadRequestException('assignmentState must be assigned or unassigned');
  }
  const centralReviewStatuses = listText(
    query.centralReviewStatus,
    'centralReviewStatus',
  );
  const registrationDate = dateRange(
    query,
    'registrationDateFrom',
    'registrationDateTo',
  );
  const stage1DueDate = dateRange(query, 'dueDateFrom', 'dueDateTo');

  const where: Prisma.SubjectWhereInput = {};
  if (hidden !== undefined) where.isHidden = hidden;
  else if (!showHidden) where.isHidden = false;

  if (search) {
    where.OR = [
      { subjectNumber: { contains: search, mode: 'insensitive' } },
      { c1SubjectId: { contains: search, mode: 'insensitive' } },
      { screeningNumber: { contains: search, mode: 'insensitive' } },
      { site: { is: { code: { contains: search, mode: 'insensitive' } } } },
      { site: { is: { name: { contains: search, mode: 'insensitive' } } } },
      {
        manualValues: {
          some: {
            field: { key: 'nsc', isDashboardVisible: true },
            valueText: { contains: search, mode: 'insensitive' },
          },
        },
      },
      {
        monitoringValues: {
          some: {
            field: { isDashboardVisible: true },
            valueText: { contains: search, mode: 'insensitive' },
          },
        },
      },
    ];
  }

  if (sites.length) {
    where.site = {
      is: {
        OR: sites.map((site) => ({ code: { equals: site, mode: 'insensitive' } })),
      },
    };
  }
  if (statuses.length) where.overallStatus = { in: statuses };
  if (trafficLights.length) where.trafficLight = { in: trafficLights };
  if (registrationDate) where.registrationDate = registrationDate;
  if (stage1DueDate) where.stage1DueDate = stage1DueDate;
  if (nsc) {
    where.manualValues = {
      some: {
        field: { key: 'nsc' },
        valueText: { contains: nsc, mode: 'insensitive' },
      },
    };
  }
  const and: Prisma.SubjectWhereInput[] = [];
  if (assignmentState === 'assigned') {
    and.push({
      manualValues: { some: { field: { key: 'nsc' } } },
    });
  } else if (assignmentState === 'unassigned') {
    and.push({
      manualValues: { none: { field: { key: 'nsc' } } },
    });
  }
  if (centralReviewStatuses.length) {
    and.push({
      monitoringValues: {
        some: {
          field: { key: 'sample_submission_status', isDashboardVisible: true },
          OR: centralReviewStatuses.map((status) => ({
            valueText: { equals: status, mode: 'insensitive' },
          })),
        },
      },
    });
  }
  if (and.length) where.AND = and;

  return { page, pageSize, where, orderBy: parseOrderBy(query) };
}
