import {
  ConfigurationVersionStatus,
  FilterOperator,
  FilterSourceKind,
  ValueType,
} from '@prisma/client';
import { SavedFilterService } from './saved-filter.service';

const user = {
  id: 'user-1',
  email: 'viewer@zero2.local',
  name: 'Viewer',
  role: 'READ_ONLY',
  tokenVersion: 0,
} as any;

function definition(overrides: Record<string, unknown> = {}) {
  return {
    id: 'definition-1',
    versionId: 'version-1',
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

function version(overrides: Record<string, unknown> = {}) {
  return {
    id: 'version-1',
    profileId: 'profile-1',
    versionNumber: 1,
    status: ConfigurationVersionStatus.ACTIVE,
    checksum: 'checksum-v1',
    filters: [definition()],
    profile: {
      key: 'subject-dashboard',
      name: 'Subject Dashboard',
      activeVersionId: 'version-1',
    },
    ...overrides,
  } as any;
}

function saved(overrides: Record<string, unknown> = {}) {
  return {
    id: 'df22b717-6245-4c69-8f70-6ef8d67cf4a3',
    ownerId: user.id,
    profileId: 'profile-1',
    configurationVersionId: 'version-1',
    name: 'My sites',
    description: null,
    filtersJson: [{ key: 'site', value: ['Z08'] }],
    sortBy: 'subjectNumber',
    sortOrder: 'asc',
    isDefault: false,
    displayOrder: 10,
    revision: 1,
    createdAt: new Date('2026-08-06T00:00:00Z'),
    updatedAt: new Date('2026-08-06T00:00:00Z'),
    configurationVersion: version(),
    ...overrides,
  } as any;
}

describe('SavedFilterService', () => {
  it('creates a personal filter from the active whitelist and audits no values', async () => {
    const activeVersion = version();
    const transaction = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: user.id }]),
      configurationProfile: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'profile-1',
          key: 'subject-dashboard',
          activeVersion,
        }),
      },
      savedSubjectFilter: {
        count: jest.fn().mockResolvedValue(0),
        aggregate: jest.fn().mockResolvedValue({ _max: { displayOrder: null } }),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        create: jest.fn().mockImplementation(({ data }) =>
          saved({
            ...data,
            configurationVersion: activeVersion,
          }),
        ),
      },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    };
    const service = new SavedFilterService(
      { $transaction: (callback: any) => callback(transaction) } as any,
      {} as any,
    );

    const result = await service.create(
      {
        profileKey: 'subject-dashboard',
        name: '  My sites  ',
        filters: [{ key: 'site', value: ['Z08', 'Z08'] }],
        sortBy: 'subjectNumber',
        sortOrder: 'asc',
        isDefault: true,
      },
      user,
    );

    expect(result).toEqual(
      expect.objectContaining({
        name: 'My sites',
        filters: [{ key: 'site', value: ['Z08'] }],
        isDefault: true,
      }),
    );
    expect(transaction.savedSubjectFilter.updateMany).toHaveBeenCalled();
    const auditData = transaction.auditLog.create.mock.calls[0][0].data;
    expect(auditData.afterJson).toEqual(
      expect.objectContaining({ filterCount: 1, filterKeys: ['site'] }),
    );
    expect(JSON.stringify(auditData)).not.toContain('Z08');
  });

  it('scopes every saved-filter lookup to the authenticated owner', async () => {
    const prisma = {
      savedSubjectFilter: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const service = new SavedFilterService(prisma as any, {} as any);

    await expect(
      service.get('df22b717-6245-4c69-8f70-6ef8d67cf4a3', user),
    ).rejects.toThrow('Saved filter not found');
    expect(prisma.savedSubjectFilter.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'df22b717-6245-4c69-8f70-6ef8d67cf4a3',
          ownerId: user.id,
        },
      }),
    );
  });

  it('executes against the pinned immutable version even after it is retired', async () => {
    const row = saved({
      configurationVersion: version({
        status: ConfigurationVersionStatus.RETIRED,
        profile: {
          key: 'subject-dashboard',
          name: 'Subject Dashboard',
          activeVersionId: 'version-2',
        },
      }),
    });
    const prisma = {
      savedSubjectFilter: { findFirst: jest.fn().mockResolvedValue(row) },
    };
    const subjects = {
      listParsed: jest.fn().mockResolvedValue({
        data: [],
        pagination: { page: 1, pageSize: 25, total: 0, totalPages: 0 },
      }),
    };
    const service = new SavedFilterService(prisma as any, subjects as any);

    const result = await service.querySubjects(row.id, { page: 1, pageSize: 25 }, user);

    expect(result.savedFilter.configuration).toEqual(
      expect.objectContaining({ status: 'RETIRED', isCurrent: false }),
    );
    expect(subjects.listParsed).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ AND: expect.any(Array) }),
      }),
    );
  });

  it('uses the unpaginated backend path when exporting a saved view', async () => {
    const row = saved();
    const allSubjects = Array.from({ length: 101 }, (_, index) => ({
      id: `subject-${index + 1}`,
    }));
    const prisma = {
      savedSubjectFilter: { findFirst: jest.fn().mockResolvedValue(row) },
    };
    const subjects = {
      listParsed: jest.fn(),
      listParsedForExport: jest.fn().mockResolvedValue(allSubjects),
    };
    const service = new SavedFilterService(prisma as any, subjects as any);

    await expect(service.exportSubjects(row.id, user)).resolves.toHaveLength(101);
    expect(subjects.listParsedForExport).toHaveBeenCalledTimes(1);
    expect(subjects.listParsed).not.toHaveBeenCalled();
  });

  it('rejects a stale revision before changing a saved filter', async () => {
    const current = saved({ revision: 3 });
    const transaction = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: user.id }]),
      savedSubjectFilter: {
        findFirst: jest.fn().mockResolvedValue(current),
        update: jest.fn(),
      },
    };
    const service = new SavedFilterService(
      { $transaction: (callback: any) => callback(transaction) } as any,
      {} as any,
    );

    await expect(
      service.update(current.id, { expectedRevision: 2, name: 'New name' }, user),
    ).rejects.toThrow('revision conflict');
    expect(transaction.savedSubjectFilter.update).not.toHaveBeenCalled();
  });

  it('rejects rebasing when the new active contract removed a saved key', async () => {
    const current = saved();
    const transaction = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: user.id }]),
      savedSubjectFilter: {
        findFirst: jest.fn().mockResolvedValue(current),
        update: jest.fn(),
      },
      configurationProfile: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'profile-1',
          activeVersion: version({
            id: 'version-2',
            versionNumber: 2,
            filters: [definition({ key: 'overall_status', fieldKey: 'overall_status' })],
          }),
        }),
      },
    };
    const service = new SavedFilterService(
      { $transaction: (callback: any) => callback(transaction) } as any,
      {} as any,
    );

    await expect(service.rebase(current.id, 1, user)).rejects.toThrow(
      'Unknown or disabled filter: site',
    );
    expect(transaction.savedSubjectFilter.update).not.toHaveBeenCalled();
  });

  it('enforces the per-user/profile saved-filter limit under the owner lock', async () => {
    const transaction = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: user.id }]),
      configurationProfile: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'profile-1',
          key: 'subject-dashboard',
          activeVersion: version(),
        }),
      },
      savedSubjectFilter: {
        count: jest.fn().mockResolvedValue(50),
        create: jest.fn(),
      },
    };
    const service = new SavedFilterService(
      { $transaction: (callback: any) => callback(transaction) } as any,
      {} as any,
    );

    await expect(
      service.create(
        {
          profileKey: 'subject-dashboard',
          name: 'One too many',
          filters: [],
        },
        user,
      ),
    ).rejects.toThrow('at most 50 filters');
    expect(transaction.savedSubjectFilter.create).not.toHaveBeenCalled();
  });

  it('rebases compatible criteria atomically and audits keys without values', async () => {
    const current = saved({
      configurationVersion: version({
        status: ConfigurationVersionStatus.RETIRED,
        profile: {
          key: 'subject-dashboard',
          name: 'Subject Dashboard',
          activeVersionId: 'version-2',
        },
      }),
    });
    const activeVersion = version({
      id: 'version-2',
      versionNumber: 2,
      checksum: 'checksum-v2',
      filters: [definition({ id: 'definition-2', versionId: 'version-2' })],
      profile: {
        key: 'subject-dashboard',
        name: 'Subject Dashboard',
        activeVersionId: 'version-2',
      },
    });
    const transaction = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: user.id }]),
      savedSubjectFilter: {
        findFirst: jest.fn().mockResolvedValue(current),
        update: jest.fn().mockResolvedValue(
          saved({
            configurationVersionId: 'version-2',
            configurationVersion: activeVersion,
            revision: 2,
          }),
        ),
      },
      configurationProfile: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'profile-1',
          activeVersion,
        }),
      },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    };
    const service = new SavedFilterService(
      { $transaction: (callback: any) => callback(transaction) } as any,
      {} as any,
    );

    const result = await service.rebase(current.id, 1, user);

    expect(result).toEqual(
      expect.objectContaining({
        rebased: true,
        savedFilter: expect.objectContaining({
          revision: 2,
          configuration: expect.objectContaining({
            versionNumber: 2,
            isCurrent: true,
          }),
        }),
      }),
    );
    const auditData = transaction.auditLog.create.mock.calls[0][0].data;
    expect(auditData.afterJson).toEqual(
      expect.objectContaining({ filterKeys: ['site'], configurationVersion: 2 }),
    );
    expect(JSON.stringify(auditData)).not.toContain('Z08');
  });

  it('deletes only the preference and leaves no name or filter value in audit', async () => {
    const current = saved();
    const transaction = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: user.id }]),
      savedSubjectFilter: {
        findFirst: jest.fn().mockResolvedValue(current),
        delete: jest.fn().mockResolvedValue(current),
      },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    };
    const service = new SavedFilterService(
      { $transaction: (callback: any) => callback(transaction) } as any,
      {} as any,
    );

    await expect(service.delete(current.id, 1, user)).resolves.toEqual({
      deleted: true,
      id: current.id,
    });
    const auditData = transaction.auditLog.create.mock.calls[0][0].data;
    expect(JSON.stringify(auditData)).not.toContain('My sites');
    expect(JSON.stringify(auditData)).not.toContain('Z08');
    expect(transaction.savedSubjectFilter.delete).toHaveBeenCalledWith({
      where: { id: current.id },
    });
  });
});
