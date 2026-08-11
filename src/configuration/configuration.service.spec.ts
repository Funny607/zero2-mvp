import {
  ConfigurationVersionStatus,
  FilterOperator,
  FilterSourceKind,
  ValueType,
} from '@prisma/client';
import { ConflictException } from '@nestjs/common';
import { ConfigurationService } from './configuration.service';

const user = { id: 'user-1', email: 'admin@zero2.local', role: 'ADMIN' } as any;

function validFilter(overrides: Record<string, unknown> = {}) {
  return {
    id: 'filter-1',
    key: 'site',
    label: 'Site',
    description: null,
    sourceKind: FilterSourceKind.BUILTIN,
    fieldKey: 'site',
    stageKey: null,
    operator: FilterOperator.IN,
    valueType: ValueType.TEXT,
    allowedValuesJson: null,
    isEnabled: true,
    displayOrder: 10,
    ...overrides,
  } as any;
}

function draftVersion(filters = [validFilter()]) {
  return {
    id: 'version-2',
    profileId: 'profile-1',
    versionNumber: 2,
    status: ConfigurationVersionStatus.DRAFT,
    schemaVersion: '1.0',
    profileName: 'Subject Dashboard',
    profileDescription: null,
    checksum: 'checksum',
    filters,
  } as any;
}

describe('ConfigurationService', () => {
  it('deletes an administrator-created profile and its cascading saved views', async () => {
    const profile = {
      id: 'profile-user-created',
      key: 'review-workload',
      name: 'Review workload',
      createdById: 'user-1',
      activeVersionId: 'version-1',
    };
    const transaction = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      configurationProfile: {
        findUnique: jest.fn().mockResolvedValue(profile),
        update: jest.fn().mockResolvedValue({ ...profile, activeVersionId: null }),
        delete: jest.fn().mockResolvedValue(profile),
      },
      configurationVersion: { count: jest.fn().mockResolvedValue(2) },
      savedSubjectFilter: { count: jest.fn().mockResolvedValue(3) },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    };
    const service = new ConfigurationService(
      { $transaction: (callback: any) => callback(transaction) } as any,
      {} as any,
    );

    await expect(service.deleteProfile(profile.key, user)).resolves.toEqual({
      deleted: true,
      profileKey: profile.key,
      deletedVersions: 2,
      deletedSavedFilters: 3,
    });
    expect(transaction.configurationProfile.update).toHaveBeenCalledWith({
      where: { id: profile.id },
      data: { activeVersionId: null },
    });
    expect(transaction.configurationProfile.delete).toHaveBeenCalledWith({
      where: { id: profile.id },
    });
    expect(transaction.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'CONFIGURATION_PROFILE_DELETE' }),
    });
  });

  it('protects seeded system profiles from deletion', async () => {
    const transaction = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      configurationProfile: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'profile-system',
          key: 'subject-dashboard',
          name: 'Subject dashboard',
          createdById: null,
        }),
      },
    };
    const service = new ConfigurationService(
      { $transaction: (callback: any) => callback(transaction) } as any,
      {} as any,
    );

    await expect(
      service.deleteProfile('subject-dashboard', user),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('publishes an active, UI-neutral filter contract for the sidebar', async () => {
    const prisma = {
      configurationProfile: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'profile-1',
          key: 'subject-dashboard',
          activeVersion: {
            ...draftVersion(),
            status: ConfigurationVersionStatus.ACTIVE,
            activatedAt: new Date('2026-08-06T00:00:00Z'),
          },
        }),
      },
    };
    const service = new ConfigurationService(prisma as any, {} as any);

    const contract = await service.getFilterContract('subject-dashboard');

    expect(contract).toEqual(
      expect.objectContaining({
        profile: expect.objectContaining({ key: 'subject-dashboard' }),
        configuration: expect.objectContaining({ versionNumber: 2 }),
        limits: { maxFiltersPerQuery: 20, maxPageSize: 100 },
        filters: [
          expect.objectContaining({
            key: 'site',
            cardinality: 'MANY',
            valueType: ValueType.TEXT,
          }),
        ],
      }),
    );
    expect(contract.sort.fields).toContain('stage1DueDate');
  });

  it('transitions a safe draft to VALIDATED and records the report', async () => {
    const version = draftVersion();
    const transaction = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      configurationProfile: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'profile-1',
          key: 'subject-dashboard',
          activeVersionId: null,
        }),
      },
      configurationVersion: {
        findUnique: jest.fn().mockResolvedValue(version),
        update: jest.fn().mockImplementation(({ data }) => ({ ...version, ...data })),
      },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma = {
      $transaction: jest.fn((callback) => callback(transaction)),
    };
    const service = new ConfigurationService(prisma as any, {} as any);

    const result = await service.validateVersion(
      'subject-dashboard',
      2,
      user,
    );

    expect(result.report).toEqual(expect.objectContaining({ valid: true, errors: [] }));
    expect(transaction.configurationVersion.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: ConfigurationVersionStatus.VALIDATED,
          validatedAt: expect.any(Date),
        }),
      }),
    );
    expect(transaction.auditLog.create).toHaveBeenCalled();
  });

  it('keeps an unsafe draft in DRAFT with actionable validation errors', async () => {
    const version = draftVersion([validFilter({ fieldKey: 'unapproved_column' })]);
    const transaction = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      configurationProfile: {
        findUnique: jest.fn().mockResolvedValue({ id: 'profile-1' }),
      },
      configurationVersion: {
        findUnique: jest.fn().mockResolvedValue(version),
        update: jest.fn().mockImplementation(({ data }) => ({ ...version, ...data })),
      },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    };
    const service = new ConfigurationService(
      { $transaction: (callback: any) => callback(transaction) } as any,
      {} as any,
    );

    const result = await service.validateVersion('subject-dashboard', 2, user);

    expect(result.report.valid).toBe(false);
    expect(result.report.errors[0]).toContain('unsupported built-in field');
    expect(transaction.configurationVersion.update.mock.calls[0][0].data.status).toBeUndefined();
  });

  it('queries through the immutable active version and returns its identity', async () => {
    const activeVersion = {
      ...draftVersion(),
      status: ConfigurationVersionStatus.ACTIVE,
      versionNumber: 3,
      checksum: 'active-checksum',
    };
    const prisma = {
      configurationProfile: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'profile-1',
          activeVersion,
        }),
      },
    };
    const subjects = {
      listParsed: jest.fn().mockResolvedValue({
        data: [],
        pagination: { page: 1, pageSize: 25, total: 0, totalPages: 0 },
      }),
    };
    const service = new ConfigurationService(prisma as any, subjects as any);

    const result = await service.querySubjects('subject-dashboard', {
      filters: [{ key: 'site', value: ['Z08'] }],
      page: 1,
      pageSize: 25,
    } as any);

    expect(result.configuration).toEqual({
      profileKey: 'subject-dashboard',
      versionNumber: 3,
      checksum: 'active-checksum',
    });
    expect(subjects.listParsed).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ AND: expect.any(Array) }),
      }),
    );
  });

  it('retires the previous ACTIVE version when activating a validated draft', async () => {
    const target = {
      ...draftVersion(),
      status: ConfigurationVersionStatus.VALIDATED,
    };
    const profile = {
      id: 'profile-1',
      key: 'subject-dashboard',
      activeVersionId: 'version-1',
    };
    const transaction = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      configurationProfile: {
        findUnique: jest.fn().mockResolvedValue(profile),
        update: jest.fn().mockResolvedValue({}),
      },
      configurationVersion: {
        findUnique: jest.fn().mockImplementation(({ where }) =>
          where.profileId_versionNumber
            ? target
            : { id: 'version-1', versionNumber: 1 },
        ),
        update: jest.fn().mockImplementation(({ data }) => ({ ...target, ...data })),
      },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    };
    const service = new ConfigurationService(
      { $transaction: (callback: any) => callback(transaction) } as any,
      {} as any,
    );

    const result = await service.activateVersion('subject-dashboard', 2, user);

    expect(result.status).toBe(ConfigurationVersionStatus.ACTIVE);
    expect(transaction.configurationVersion.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'version-1' },
        data: expect.objectContaining({ status: ConfigurationVersionStatus.RETIRED }),
      }),
    );
    expect(transaction.configurationProfile.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ activeVersionId: 'version-2' }),
      }),
    );
  });

  it('rejects filter mutations outside DRAFT versions', async () => {
    const transaction = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      configurationProfile: {
        findUnique: jest.fn().mockResolvedValue({ id: 'profile-1' }),
      },
      configurationVersion: {
        findUnique: jest.fn().mockResolvedValue({
          ...draftVersion(),
          status: ConfigurationVersionStatus.ACTIVE,
        }),
      },
    };
    const service = new ConfigurationService(
      { $transaction: (callback: any) => callback(transaction) } as any,
      {} as any,
    );

    await expect(
      service.createFilter(
        'subject-dashboard',
        2,
        {
          key: 'nsc',
          label: 'NSC',
          sourceKind: FilterSourceKind.PROJECTION,
          fieldKey: 'nsc',
          stageKey: 'stage1',
          operator: FilterOperator.CONTAINS,
          valueType: ValueType.TEXT,
          allowedValues: null,
          isEnabled: true,
          displayOrder: 20,
        },
        user,
      ),
    ).rejects.toThrow('Only a DRAFT configuration may be edited');
  });
});
