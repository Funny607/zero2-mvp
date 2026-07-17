import { BadRequestException } from '@nestjs/common';
import { OverallStatus, Prisma, TrafficLight } from '@prisma/client';

export type ParsedSubjectListQuery = {
  page: number;
  pageSize: number;
  where: Prisma.SubjectWhereInput;
  orderBy: Prisma.SubjectOrderByWithRelationInput[];
};

function integerQuery(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(parsed)));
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

  const direction = (sortOrder ?? 'asc').toLowerCase();
  if (direction !== 'asc' && direction !== 'desc') {
    throw new BadRequestException('sortOrder must be asc or desc');
  }

  const aliases: Record<string, string> = {
    zeroId: 'subjectNumber',
    currentSite: 'site',
  };
  const requestedField = sortBy ?? 'subjectNumber';
  const field = aliases[requestedField] ?? requestedField;
  const allowed = new Set([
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
  ]);
  if (!allowed.has(field)) {
    throw new BadRequestException(`Unsupported sort field: ${requestedField}`);
  }

  const sortDirection = direction as Prisma.SortOrder;
  const primary: Prisma.SubjectOrderByWithRelationInput = field === 'site'
    ? { site: { code: sortDirection } }
    : { [field]: sortDirection };
  if (field === 'subjectNumber') return [primary];
  return [primary, { subjectNumber: 'asc' }];
}

export function parseSubjectListQuery(query: any = {}): ParsedSubjectListQuery {
  const page = integerQuery(query.page, 1, 1, 100_000);
  const pageSize = integerQuery(query.pageSize, 25, 1, 100);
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
  if (nsc) {
    where.manualValues = {
      some: {
        field: { key: 'nsc' },
        valueText: { contains: nsc, mode: 'insensitive' },
      },
    };
  }

  return { page, pageSize, where, orderBy: parseOrderBy(query) };
}
