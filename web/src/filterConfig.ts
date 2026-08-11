export type FilterSourceKind = 'BUILTIN' | 'PROJECTION';
export type FilterOperator = 'EQUALS' | 'CONTAINS' | 'IN' | 'GTE' | 'LTE' | 'BETWEEN';
export type FilterValueType = 'TEXT' | 'DATE' | 'NUMBER' | 'BOOLEAN' | 'STATUS';
export type FilterVersionStatus = 'DRAFT' | 'VALIDATED' | 'ACTIVE' | 'RETIRED';

export type FilterDefinition = {
  key: string;
  label: string;
  description: string;
  sourceKind: FilterSourceKind;
  fieldKey: string;
  operator: FilterOperator;
  valueType: FilterValueType;
  allowedValues: string[];
  isEnabled: boolean;
  displayOrder: number;
};

export type FilterVersion = {
  versionNumber: number;
  status: FilterVersionStatus;
  schemaVersion: string;
  checksum: string;
  updatedAt: string;
  filters: FilterDefinition[];
};

export type FilterProfile = {
  key: string;
  name: string;
  description: string;
  deletable?: boolean;
  versions: FilterVersion[];
};

const subjectDashboardFilters: FilterDefinition[] = [
  {
    key: 'subject_number',
    label: 'ZERO ID',
    description: 'Case-insensitive partial ZERO ID match.',
    sourceKind: 'BUILTIN',
    fieldKey: 'subject_number',
    operator: 'CONTAINS',
    valueType: 'TEXT',
    allowedValues: [],
    isEnabled: true,
    displayOrder: 10,
  },
  {
    key: 'site',
    label: 'Site',
    description: 'One or more exact site codes.',
    sourceKind: 'BUILTIN',
    fieldKey: 'site',
    operator: 'IN',
    valueType: 'TEXT',
    allowedValues: ['Z01', 'Z03', 'Z05', 'Z08'],
    isEnabled: true,
    displayOrder: 20,
  },
  {
    key: 'overall_status',
    label: 'Overall status',
    description: 'One or more calculated monitoring statuses.',
    sourceKind: 'BUILTIN',
    fieldKey: 'overall_status',
    operator: 'IN',
    valueType: 'STATUS',
    allowedValues: ['COMPLETE', 'PENDING', 'MISSING', 'OVERDUE', 'NOT_APPLICABLE'],
    isEnabled: true,
    displayOrder: 30,
  },
  {
    key: 'traffic_light',
    label: 'Traffic light',
    description: 'One or more clinical attention states.',
    sourceKind: 'BUILTIN',
    fieldKey: 'traffic_light',
    operator: 'IN',
    valueType: 'STATUS',
    allowedValues: ['GREEN', 'AMBER', 'RED', 'GREY'],
    isEnabled: true,
    displayOrder: 40,
  },
  {
    key: 'registration_date_range',
    label: 'Registration date range',
    description: 'Inclusive registration date range.',
    sourceKind: 'BUILTIN',
    fieldKey: 'registration_date',
    operator: 'BETWEEN',
    valueType: 'DATE',
    allowedValues: [],
    isEnabled: true,
    displayOrder: 50,
  },
  {
    key: 'nsc',
    label: 'NSC assignment',
    description: 'Case-insensitive partial match against the effective NSC assignment.',
    sourceKind: 'PROJECTION',
    fieldKey: 'nsc',
    operator: 'CONTAINS',
    valueType: 'TEXT',
    allowedValues: [],
    isEnabled: true,
    displayOrder: 60,
  },
  {
    key: 'confirmed_cohort',
    label: 'Confirmed cohort',
    description: 'One or more exact effective cohort values.',
    sourceKind: 'PROJECTION',
    fieldKey: 'confirmed_cohort',
    operator: 'IN',
    valueType: 'TEXT',
    allowedValues: ['Cohort 1', 'Cohort 2', 'Cohort 3'],
    isEnabled: true,
    displayOrder: 70,
  },
  {
    key: 'central_review_due_range',
    label: 'Central review due date range',
    description: 'Inclusive range against the calculated central review due date.',
    sourceKind: 'PROJECTION',
    fieldKey: 'central_review_due_date',
    operator: 'BETWEEN',
    valueType: 'DATE',
    allowedValues: [],
    isEnabled: true,
    displayOrder: 80,
  },
  {
    key: 'is_hidden',
    label: 'Hidden subjects',
    description: 'Explicitly select hidden or visible subjects.',
    sourceKind: 'BUILTIN',
    fieldKey: 'is_hidden',
    operator: 'EQUALS',
    valueType: 'BOOLEAN',
    allowedValues: ['true', 'false'],
    isEnabled: true,
    displayOrder: 90,
  },
];

const centralReviewFilters: FilterDefinition[] = subjectDashboardFilters
  .filter((filter) => ['site', 'overall_status', 'nsc', 'central_review_due_range'].includes(filter.key))
  .map((filter, index) => ({ ...filter, allowedValues: [...filter.allowedValues], displayOrder: (index + 1) * 10 }));

export const initialFilterProfiles: FilterProfile[] = [
  {
    key: 'subject-dashboard',
    name: 'Subject dashboard',
    description: 'Approved filters for the ZERO2 subject monitoring matrix.',
    versions: [
      {
        versionNumber: 3,
        status: 'DRAFT',
        schemaVersion: '1.0',
        checksum: '7de39a4bca115d68d9f8c27d',
        updatedAt: '05 Aug 2026, 5:31 pm AEST',
        filters: subjectDashboardFilters.map((filter) => ({ ...filter, allowedValues: [...filter.allowedValues] })),
      },
      {
        versionNumber: 2,
        status: 'ACTIVE',
        schemaVersion: '1.0',
        checksum: '47a8d97d2da50eb3149cb28f',
        updatedAt: '04 Aug 2026, 4:18 pm AEST',
        filters: subjectDashboardFilters.map((filter) => ({ ...filter, allowedValues: [...filter.allowedValues] })),
      },
      {
        versionNumber: 1,
        status: 'RETIRED',
        schemaVersion: '1.0',
        checksum: 'd2257247b21147ff92621615',
        updatedAt: '31 Jul 2026, 11:42 am AEST',
        filters: subjectDashboardFilters.slice(0, 6).map((filter) => ({ ...filter, allowedValues: [...filter.allowedValues] })),
      },
    ],
  },
  {
    key: 'central-review-queue',
    name: 'Central review queue',
    description: 'Focused filters for monitoring due dates and review readiness.',
    versions: [
      {
        versionNumber: 1,
        status: 'ACTIVE',
        schemaVersion: '1.0',
        checksum: 'bc655f7303954f50d1ed59ab',
        updatedAt: '02 Aug 2026, 9:10 am AEST',
        filters: centralReviewFilters,
      },
    ],
  },
];

export function cloneFilterProfiles(profiles: FilterProfile[] = initialFilterProfiles) {
  return profiles.map((profile) => ({
    ...profile,
    versions: profile.versions.map((version) => ({
      ...version,
      filters: version.filters.map((filter) => ({
        ...filter,
        allowedValues: [...filter.allowedValues],
      })),
    })),
  }));
}

export function activeFilterVersion(profile: FilterProfile) {
  return profile.versions.find((version) => version.status === 'ACTIVE');
}

export function nextFilterChecksum() {
  return `ui-${Date.now().toString(16)}-${Math.random().toString(16).slice(2, 10)}`;
}
