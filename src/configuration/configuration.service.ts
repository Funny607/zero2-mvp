import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ConfigurationVersionStatus,
  FilterDefinition,
  Prisma,
} from '@prisma/client';
import { RequestUser } from '../common/types/request-user.type';
import { PrismaService } from '../prisma.service';
import { SubjectsService } from '../modules/subjects.service';
import {
  parseSubjectListQuery,
  SUBJECT_SORT_FIELDS,
} from '../modules/subject-query';
import {
  buildConfigurationDocument,
  configurationChecksum,
  ConfigurationDocument,
} from './configuration-document';
import {
  ConfiguredSubjectQueryDto,
  CreateConfigurationProfileDto,
  CreateConfigurationVersionDto,
  FilterDefinitionInputDto,
  ImportConfigurationDocumentDto,
  PatchFilterDefinitionDto,
} from './configuration.dto';
import {
  compileConfiguredSubjectWhere,
  MAX_CONFIGURED_FILTERS_PER_QUERY,
  validateConfigurationFilters,
} from './safe-subject-query';

type DatabaseClient = PrismaService | Prisma.TransactionClient;

function jsonValue(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

function nullableJsonArray(value: unknown[] | null | undefined) {
  return value == null
    ? Prisma.DbNull
    : (jsonValue(value) as Prisma.InputJsonValue);
}

function filterCreateData(filter: FilterDefinitionInputDto) {
  return {
    key: filter.key,
    label: filter.label.trim(),
    description: filter.description?.trim() || null,
    sourceKind: filter.sourceKind,
    fieldKey: filter.fieldKey,
    stageKey: filter.stageKey || null,
    operator: filter.operator,
    valueType: filter.valueType,
    allowedValuesJson: nullableJsonArray(filter.allowedValues),
    isEnabled: filter.isEnabled,
    displayOrder: filter.displayOrder,
  };
}

@Injectable()
export class ConfigurationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly subjects: SubjectsService,
  ) {}

  listProfiles() {
    return this.prisma.configurationProfile.findMany({
      orderBy: { key: 'asc' },
      include: {
        activeVersion: {
          select: {
            id: true,
            versionNumber: true,
            status: true,
            schemaVersion: true,
            checksum: true,
            activatedAt: true,
            updatedAt: true,
          },
        },
        _count: { select: { versions: true } },
      },
    });
  }

  async getProfile(profileKey: string) {
    this.assertKey(profileKey, 'profile key');
    const profile = await this.prisma.configurationProfile.findUnique({
      where: { key: profileKey },
      include: {
        activeVersion: {
          include: {
            filters: { orderBy: [{ displayOrder: 'asc' }, { key: 'asc' }] },
          },
        },
        versions: {
          orderBy: { versionNumber: 'desc' },
          select: {
            id: true,
            versionNumber: true,
            status: true,
            schemaVersion: true,
            checksum: true,
            validationJson: true,
            validatedAt: true,
            activatedAt: true,
            retiredAt: true,
            createdAt: true,
            updatedAt: true,
          },
        },
      },
    });
    if (!profile) throw new NotFoundException('Configuration profile not found');
    return profile;
  }

  async getVersion(profileKey: string, versionNumber: number) {
    const { version } = await this.versionOrThrow(
      this.prisma,
      profileKey,
      versionNumber,
    );
    return version;
  }

  async getFilterContract(profileKey: string) {
    this.assertKey(profileKey, 'profile key');
    const profile = await this.prisma.configurationProfile.findUnique({
      where: { key: profileKey },
      include: {
        activeVersion: {
          include: {
            filters: {
              where: { isEnabled: true },
              orderBy: [{ displayOrder: 'asc' }, { key: 'asc' }],
            },
          },
        },
      },
    });
    if (!profile) throw new NotFoundException('Configuration profile not found');
    const version = profile.activeVersion;
    if (!version || version.status !== ConfigurationVersionStatus.ACTIVE) {
      throw new ConflictException('Configuration profile has no ACTIVE version');
    }

    return {
      profile: {
        key: profile.key,
        name: version.profileName,
        description: version.profileDescription,
      },
      configuration: {
        versionNumber: version.versionNumber,
        checksum: version.checksum,
        activatedAt: version.activatedAt,
      },
      limits: {
        maxFiltersPerQuery: MAX_CONFIGURED_FILTERS_PER_QUERY,
        maxPageSize: 100,
      },
      sort: {
        defaultField: 'subjectNumber',
        defaultOrder: 'asc',
        fields: SUBJECT_SORT_FIELDS,
        orders: ['asc', 'desc'],
      },
      filters: version.filters.map((filter) => ({
        key: filter.key,
        label: filter.label,
        description: filter.description,
        operator: filter.operator,
        valueType: filter.valueType,
        allowedValues: Array.isArray(filter.allowedValuesJson)
          ? filter.allowedValuesJson
          : null,
        cardinality:
          filter.operator === 'IN'
            ? 'MANY'
            : filter.operator === 'BETWEEN'
              ? 'RANGE'
              : 'ONE',
        displayOrder: filter.displayOrder,
      })),
    };
  }

  async createProfile(dto: CreateConfigurationProfileDto, user: RequestUser) {
    const name = dto.name.trim();
    if (!name) throw new BadRequestException('Profile name is required');
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const existing = await transaction.configurationProfile.findUnique({
          where: { key: dto.key },
          select: { id: true },
        });
        if (existing) {
          throw new ConflictException('Configuration profile already exists');
        }

        const document = buildConfigurationDocument({
          schemaVersion: '1.0',
          profileKey: dto.key,
          profileName: name,
          profileDescription: dto.description?.trim() || null,
          filters: [],
        });
        const profile = await transaction.configurationProfile.create({
          data: {
            key: dto.key,
            name,
            description: dto.description?.trim() || null,
            createdById: user.id,
          },
        });
        const version = await transaction.configurationVersion.create({
          data: {
            profileId: profile.id,
            versionNumber: 1,
            status: ConfigurationVersionStatus.DRAFT,
            schemaVersion: document.schemaVersion,
            profileName: document.profile.name,
            profileDescription: document.profile.description,
            documentJson: jsonValue(document),
            checksum: configurationChecksum(document),
            createdById: user.id,
          },
          include: { filters: true },
        });
        await this.audit(transaction, user, 'CONFIGURATION_PROFILE_CREATE', profile.id, {
          profileKey: profile.key,
          versionNumber: 1,
        });
        return version;
      });
    } catch (error) {
      if ((error as any)?.code === 'P2002') {
        throw new ConflictException('Configuration profile already exists');
      }
      throw error;
    }
  }

  async deleteProfile(profileKey: string, user: RequestUser) {
    return this.prisma.$transaction(async (transaction) => {
      const profile = await this.profileOrThrow(transaction, profileKey);
      await this.lockProfile(transaction, profile.id);
      if (!profile.createdById) {
        throw new ConflictException(
          'System configuration profiles cannot be deleted',
        );
      }

      const [versionCount, savedFilterCount] = await Promise.all([
        transaction.configurationVersion.count({
          where: { profileId: profile.id },
        }),
        transaction.savedSubjectFilter.count({
          where: { profileId: profile.id },
        }),
      ]);

      await transaction.configurationProfile.update({
        where: { id: profile.id },
        data: { activeVersionId: null },
      });
      await transaction.configurationProfile.delete({
        where: { id: profile.id },
      });
      await transaction.auditLog.create({
        data: {
          actorUserId: user.id,
          action: 'CONFIGURATION_PROFILE_DELETE',
          entityType: 'ConfigurationProfile',
          entityId: profile.id,
          beforeJson: jsonValue({
            profileKey: profile.key,
            name: profile.name,
            createdById: profile.createdById,
            versionCount,
            savedFilterCount,
          }),
          afterJson: jsonValue({
            profileKey: profile.key,
            deleted: true,
            deletedVersions: versionCount,
            deletedSavedFilters: savedFilterCount,
          }),
          reason: 'Administrator deleted a user-created configuration profile',
        },
      });

      return {
        deleted: true,
        profileKey: profile.key,
        deletedVersions: versionCount,
        deletedSavedFilters: savedFilterCount,
      };
    });
  }

  async importDocument(dto: ImportConfigurationDocumentDto, user: RequestUser) {
    const duplicate = dto.filters.find(
      (filter, index) => dto.filters.findIndex((item) => item.key === filter.key) !== index,
    );
    if (duplicate) throw new BadRequestException(`Duplicate filter key: ${duplicate.key}`);
    const emptyLabel = dto.filters.find((filter) => !filter.label.trim());
    if (emptyLabel) {
      throw new BadRequestException(`Filter ${emptyLabel.key} requires a label`);
    }
    const profileName = dto.profile.name.trim();
    if (!profileName) throw new BadRequestException('Profile name is required');

    return this.prisma.$transaction(async (transaction) => {
      const profile = await transaction.configurationProfile.upsert({
        where: { key: dto.profile.key },
        update: {},
        create: {
            key: dto.profile.key,
            name: profileName,
            description: dto.profile.description?.trim() || null,
            createdById: user.id,
        },
      });

      const versionNumber = await this.nextVersionNumber(transaction, profile.id);
      const filterRows = dto.filters.map(filterCreateData);
      const document = buildConfigurationDocument({
        schemaVersion: dto.schemaVersion,
        profileKey: profile.key,
        profileName,
        profileDescription: dto.profile.description?.trim() || null,
        filters: filterRows,
      });
      const version = await transaction.configurationVersion.create({
        data: {
          profileId: profile.id,
          versionNumber,
          status: ConfigurationVersionStatus.DRAFT,
          schemaVersion: document.schemaVersion,
          profileName: document.profile.name,
          profileDescription: document.profile.description,
          documentJson: jsonValue(document),
          checksum: configurationChecksum(document),
          createdById: user.id,
          filters: { create: filterRows },
        },
        include: { filters: { orderBy: [{ displayOrder: 'asc' }, { key: 'asc' }] } },
      });
      await this.audit(transaction, user, 'CONFIGURATION_IMPORT', version.id, {
        profileKey: profile.key,
        versionNumber,
        filterCount: filterRows.length,
        checksum: version.checksum,
      });
      return version;
    });
  }

  async createVersion(
    profileKey: string,
    dto: CreateConfigurationVersionDto,
    user: RequestUser,
  ) {
    return this.prisma.$transaction(async (transaction) => {
      const profile = await this.profileOrThrow(transaction, profileKey);
      await this.lockProfile(transaction, profile.id);
      let source = dto.sourceVersion
        ? await transaction.configurationVersion.findUnique({
            where: {
              profileId_versionNumber: {
                profileId: profile.id,
                versionNumber: dto.sourceVersion,
              },
            },
            include: { filters: true },
          })
        : await transaction.configurationVersion.findFirst({
            where: { profileId: profile.id },
            orderBy: { versionNumber: 'desc' },
            include: { filters: true },
          });
      if (dto.sourceVersion && !source) {
        throw new NotFoundException('Source configuration version not found');
      }
      if (source) {
        await this.lockVersion(transaction, source.id);
        source = await transaction.configurationVersion.findUnique({
          where: { id: source.id },
          include: { filters: true },
        });
        if (!source) throw new NotFoundException('Source configuration version not found');
      }
      const versionNumber = await this.nextVersionNumber(transaction, profile.id);
      const sourceFilters = source?.filters ?? [];
      const document = buildConfigurationDocument({
        schemaVersion: source?.schemaVersion ?? '1.0',
        profileKey: profile.key,
        profileName: source?.profileName ?? profile.name,
        profileDescription: source?.profileDescription ?? profile.description,
        filters: sourceFilters,
      });
      const version = await transaction.configurationVersion.create({
        data: {
          profileId: profile.id,
          versionNumber,
          status: ConfigurationVersionStatus.DRAFT,
          schemaVersion: document.schemaVersion,
          profileName: document.profile.name,
          profileDescription: document.profile.description,
          documentJson: jsonValue(document),
          checksum: configurationChecksum(document),
          createdById: user.id,
          filters: {
            create: sourceFilters.map((filter) => ({
              key: filter.key,
              label: filter.label,
              description: filter.description,
              sourceKind: filter.sourceKind,
              fieldKey: filter.fieldKey,
              stageKey: filter.stageKey,
              operator: filter.operator,
              valueType: filter.valueType,
              allowedValuesJson: filter.allowedValuesJson ?? Prisma.DbNull,
              isEnabled: filter.isEnabled,
              displayOrder: filter.displayOrder,
            })),
          },
        },
        include: { filters: { orderBy: [{ displayOrder: 'asc' }, { key: 'asc' }] } },
      });
      await this.audit(transaction, user, 'CONFIGURATION_VERSION_CREATE', version.id, {
        profileKey,
        versionNumber,
        sourceVersion: source?.versionNumber ?? null,
      });
      return version;
    });
  }

  async exportDocument(profileKey: string, versionNumber?: number) {
    const profile = await this.profileOrThrow(this.prisma, profileKey);
    const version = versionNumber
      ? await this.prisma.configurationVersion.findUnique({
          where: {
            profileId_versionNumber: { profileId: profile.id, versionNumber },
          },
          include: { filters: true },
        })
      : profile.activeVersionId
        ? await this.prisma.configurationVersion.findUnique({
            where: { id: profile.activeVersionId },
            include: { filters: true },
          })
        : null;
    if (!version) {
      throw new NotFoundException(
        versionNumber
          ? 'Configuration version not found'
          : 'Configuration profile has no active version',
      );
    }
    return this.documentFor(profile.key, version);
  }

  async validateVersion(profileKey: string, versionNumber: number, user: RequestUser) {
    return this.prisma.$transaction(async (transaction) => {
      const { version } = await this.mutableVersionOrThrow(
        transaction,
        profileKey,
        versionNumber,
      );
      if (version.status !== ConfigurationVersionStatus.DRAFT) {
        throw new ConflictException('Only a DRAFT configuration can be validated');
      }
      const errors = validateConfigurationFilters(version.filters);
      const report = {
        valid: errors.length === 0,
        errors,
        checkedAt: new Date().toISOString(),
        schemaVersion: version.schemaVersion,
      };
      const updated = await transaction.configurationVersion.update({
        where: { id: version.id },
        data: {
          validationJson: jsonValue(report),
          ...(report.valid
            ? {
                status: ConfigurationVersionStatus.VALIDATED,
                validatedAt: new Date(report.checkedAt),
              }
            : { validatedAt: null }),
        },
        include: { filters: { orderBy: [{ displayOrder: 'asc' }, { key: 'asc' }] } },
      });
      await this.audit(transaction, user, 'CONFIGURATION_VALIDATE', version.id, {
        profileKey,
        versionNumber,
        ...report,
      });
      return { report, version: updated };
    });
  }

  async activateVersion(profileKey: string, versionNumber: number, user: RequestUser) {
    return this.prisma.$transaction(async (transaction) => {
      const initialProfile = await this.profileOrThrow(transaction, profileKey);
      await this.lockProfile(transaction, initialProfile.id);
      const { profile, version } = await this.versionOrThrow(
        transaction,
        profileKey,
        versionNumber,
      );
      if (version.status !== ConfigurationVersionStatus.VALIDATED) {
        throw new ConflictException('Only a VALIDATED configuration can be activated');
      }
      const now = new Date();
      const previous = profile.activeVersionId
        ? await transaction.configurationVersion.findUnique({
            where: { id: profile.activeVersionId },
            select: { id: true, versionNumber: true },
          })
        : null;
      if (previous) {
        await transaction.configurationVersion.update({
          where: { id: previous.id },
          data: {
            status: ConfigurationVersionStatus.RETIRED,
            retiredAt: now,
          },
        });
      }
      const activated = await transaction.configurationVersion.update({
        where: { id: version.id },
        data: {
          status: ConfigurationVersionStatus.ACTIVE,
          activatedAt: now,
          retiredAt: null,
        },
        include: { filters: { orderBy: [{ displayOrder: 'asc' }, { key: 'asc' }] } },
      });
      await transaction.configurationProfile.update({
        where: { id: profile.id },
        data: {
          activeVersionId: activated.id,
          name: activated.profileName,
          description: activated.profileDescription,
        },
      });
      await this.audit(transaction, user, 'CONFIGURATION_ACTIVATE', version.id, {
        profileKey,
        versionNumber,
        previousVersion: previous?.versionNumber ?? null,
      });
      return activated;
    });
  }

  async rollback(profileKey: string, targetVersionNumber: number, user: RequestUser) {
    return this.prisma.$transaction(async (transaction) => {
      const initialProfile = await this.profileOrThrow(transaction, profileKey);
      await this.lockProfile(transaction, initialProfile.id);
      const { profile, version: target } = await this.versionOrThrow(
        transaction,
        profileKey,
        targetVersionNumber,
      );
      if (target.status !== ConfigurationVersionStatus.RETIRED) {
        throw new ConflictException('Rollback target must be a RETIRED version');
      }
      const now = new Date();
      const current = profile.activeVersionId
        ? await transaction.configurationVersion.findUnique({
            where: { id: profile.activeVersionId },
            select: { id: true, versionNumber: true },
          })
        : null;
      if (current) {
        await transaction.configurationVersion.update({
          where: { id: current.id },
          data: { status: ConfigurationVersionStatus.RETIRED, retiredAt: now },
        });
      }
      const activated = await transaction.configurationVersion.update({
        where: { id: target.id },
        data: {
          status: ConfigurationVersionStatus.ACTIVE,
          activatedAt: now,
          retiredAt: null,
        },
        include: { filters: { orderBy: [{ displayOrder: 'asc' }, { key: 'asc' }] } },
      });
      await transaction.configurationProfile.update({
        where: { id: profile.id },
        data: {
          activeVersionId: target.id,
          name: target.profileName,
          description: target.profileDescription,
        },
      });
      await this.audit(transaction, user, 'CONFIGURATION_ROLLBACK', target.id, {
        profileKey,
        targetVersion: targetVersionNumber,
        previousVersion: current?.versionNumber ?? null,
      });
      return activated;
    });
  }

  async createFilter(
    profileKey: string,
    versionNumber: number,
    dto: FilterDefinitionInputDto,
    user: RequestUser,
  ) {
    if (!dto.label.trim()) throw new BadRequestException('Filter label is required');
    return this.prisma.$transaction(async (transaction) => {
      const { version } = await this.draftVersionOrThrow(
        transaction,
        profileKey,
        versionNumber,
      );
      if (version.filters.length >= 50) {
        throw new BadRequestException('A configuration may contain at most 50 filters');
      }
      if (version.filters.some((filter) => filter.key === dto.key)) {
        throw new ConflictException('Filter key already exists in this version');
      }
      const filter = await transaction.filterDefinition.create({
        data: { versionId: version.id, ...filterCreateData(dto) },
      });
      await this.refreshDocument(transaction, version.id);
      await this.audit(transaction, user, 'CONFIGURATION_FILTER_CREATE', filter.id, {
        profileKey,
        versionNumber,
        filter: this.filterAuditView(filter),
      });
      return filter;
    });
  }

  async updateFilter(
    profileKey: string,
    versionNumber: number,
    filterKey: string,
    dto: PatchFilterDefinitionDto,
    user: RequestUser,
  ) {
    this.assertKey(filterKey, 'filter key');
    if (!Object.keys(dto).length) throw new BadRequestException('No filter changes supplied');
    return this.prisma.$transaction(async (transaction) => {
      const { version } = await this.draftVersionOrThrow(
        transaction,
        profileKey,
        versionNumber,
      );
      const current = version.filters.find((filter) => filter.key === filterKey);
      if (!current) throw new NotFoundException('Filter not found');
      if (
        dto.key &&
        dto.key !== filterKey &&
        version.filters.some((filter) => filter.key === dto.key)
      ) {
        throw new ConflictException('Filter key already exists in this version');
      }
      const data: Prisma.FilterDefinitionUpdateInput = {
        ...(dto.key !== undefined ? { key: dto.key } : {}),
        ...(dto.label !== undefined ? { label: dto.label.trim() } : {}),
        ...(dto.description !== undefined
          ? { description: dto.description?.trim() || null }
          : {}),
        ...(dto.sourceKind !== undefined ? { sourceKind: dto.sourceKind } : {}),
        ...(dto.fieldKey !== undefined ? { fieldKey: dto.fieldKey } : {}),
        ...(dto.stageKey !== undefined ? { stageKey: dto.stageKey || null } : {}),
        ...(dto.operator !== undefined ? { operator: dto.operator } : {}),
        ...(dto.valueType !== undefined ? { valueType: dto.valueType } : {}),
        ...(dto.allowedValues !== undefined
          ? { allowedValuesJson: nullableJsonArray(dto.allowedValues) }
          : {}),
        ...(dto.isEnabled !== undefined ? { isEnabled: dto.isEnabled } : {}),
        ...(dto.displayOrder !== undefined ? { displayOrder: dto.displayOrder } : {}),
      };
      if (data.label === '') throw new BadRequestException('Filter label is required');
      const updated = await transaction.filterDefinition.update({
        where: { id: current.id },
        data,
      });
      await this.refreshDocument(transaction, version.id);
      await this.audit(transaction, user, 'CONFIGURATION_FILTER_UPDATE', updated.id, {
        profileKey,
        versionNumber,
        filter: this.filterAuditView(updated),
      }, {
        profileKey,
        versionNumber,
        filter: this.filterAuditView(current),
      });
      return updated;
    });
  }

  async deleteFilter(
    profileKey: string,
    versionNumber: number,
    filterKey: string,
    user: RequestUser,
  ) {
    this.assertKey(filterKey, 'filter key');
    return this.prisma.$transaction(async (transaction) => {
      const { version } = await this.draftVersionOrThrow(
        transaction,
        profileKey,
        versionNumber,
      );
      const current = version.filters.find((filter) => filter.key === filterKey);
      if (!current) throw new NotFoundException('Filter not found');
      await transaction.filterDefinition.delete({ where: { id: current.id } });
      await this.refreshDocument(transaction, version.id);
      await this.audit(transaction, user, 'CONFIGURATION_FILTER_DELETE', current.id, {
        profileKey,
        versionNumber,
        filterKey,
        deleted: true,
      }, {
        profileKey,
        versionNumber,
        filter: this.filterAuditView(current),
      });
      return { deleted: true, filterKey };
    });
  }

  async querySubjects(
    profileKey: string,
    query: ConfiguredSubjectQueryDto,
  ) {
    const profile = await this.prisma.configurationProfile.findUnique({
      where: { key: profileKey },
      include: { activeVersion: { include: { filters: true } } },
    });
    if (!profile) throw new NotFoundException('Configuration profile not found');
    const version = profile.activeVersion;
    if (!version || version.status !== ConfigurationVersionStatus.ACTIVE) {
      throw new ConflictException('Configuration profile has no ACTIVE version');
    }
    const where = compileConfiguredSubjectWhere(version.filters, query.filters);
    const parsed = parseSubjectListQuery({
      page: query.page,
      pageSize: query.pageSize,
      sortBy: query.sortBy,
      sortOrder: query.sortOrder,
      showHidden: true,
    });
    parsed.where = where;
    const result = await this.subjects.listParsed(parsed);
    return {
      configuration: {
        profileKey,
        versionNumber: version.versionNumber,
        checksum: version.checksum,
      },
      ...result,
    };
  }

  private assertKey(value: string, name: string) {
    if (!/^[a-z][a-z0-9_-]{0,63}$/.test(value)) {
      throw new BadRequestException(`Invalid ${name}`);
    }
  }

  private async profileOrThrow(db: DatabaseClient, profileKey: string) {
    this.assertKey(profileKey, 'profile key');
    const profile = await db.configurationProfile.findUnique({
      where: { key: profileKey },
    });
    if (!profile) throw new NotFoundException('Configuration profile not found');
    return profile;
  }

  private async versionOrThrow(
    db: DatabaseClient,
    profileKey: string,
    versionNumber: number,
  ) {
    const profile = await this.profileOrThrow(db, profileKey);
    const version = await db.configurationVersion.findUnique({
      where: {
        profileId_versionNumber: { profileId: profile.id, versionNumber },
      },
      include: {
        filters: { orderBy: [{ displayOrder: 'asc' }, { key: 'asc' }] },
      },
    });
    if (!version) throw new NotFoundException('Configuration version not found');
    return { profile, version };
  }

  private async draftVersionOrThrow(
    db: DatabaseClient,
    profileKey: string,
    versionNumber: number,
  ) {
    const result = await this.mutableVersionOrThrow(db, profileKey, versionNumber);
    if (result.version.status !== ConfigurationVersionStatus.DRAFT) {
      throw new ConflictException('Only a DRAFT configuration may be edited');
    }
    return result;
  }

  private async nextVersionNumber(db: DatabaseClient, profileId: string) {
    await this.lockProfile(db, profileId);
    const result = await db.configurationVersion.aggregate({
      where: { profileId },
      _max: { versionNumber: true },
    });
    return (result._max.versionNumber ?? 0) + 1;
  }

  private async mutableVersionOrThrow(
    db: DatabaseClient,
    profileKey: string,
    versionNumber: number,
  ) {
    const profile = await this.profileOrThrow(db, profileKey);
    const identity = await db.configurationVersion.findUnique({
      where: {
        profileId_versionNumber: { profileId: profile.id, versionNumber },
      },
      select: { id: true },
    });
    if (!identity) throw new NotFoundException('Configuration version not found');
    await this.lockVersion(db, identity.id);
    const version = await db.configurationVersion.findUnique({
      where: { id: identity.id },
      include: {
        filters: { orderBy: [{ displayOrder: 'asc' }, { key: 'asc' }] },
      },
    });
    if (!version) throw new NotFoundException('Configuration version not found');
    return { profile, version };
  }

  private lockProfile(db: DatabaseClient, profileId: string) {
    return db.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "ConfigurationProfile"
      WHERE "id" = ${profileId}
      FOR UPDATE
    `;
  }

  private lockVersion(db: DatabaseClient, versionId: string) {
    return db.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "ConfigurationVersion"
      WHERE "id" = ${versionId}
      FOR UPDATE
    `;
  }

  private documentFor(
    profileKey: string,
    version: {
      schemaVersion: string;
      profileName: string;
      profileDescription: string | null;
      filters: FilterDefinition[];
    },
  ): ConfigurationDocument {
    return buildConfigurationDocument({
      schemaVersion: version.schemaVersion,
      profileKey,
      profileName: version.profileName,
      profileDescription: version.profileDescription,
      filters: version.filters,
    });
  }

  private async refreshDocument(db: DatabaseClient, versionId: string) {
    const version = await db.configurationVersion.findUnique({
      where: { id: versionId },
      include: { profile: { select: { key: true } }, filters: true },
    });
    if (!version) throw new NotFoundException('Configuration version not found');
    const document = this.documentFor(version.profile.key, version);
    return db.configurationVersion.update({
      where: { id: version.id },
      data: {
        documentJson: jsonValue(document),
        checksum: configurationChecksum(document),
        validationJson: Prisma.DbNull,
        validatedAt: null,
      },
    });
  }

  private audit(
    db: DatabaseClient,
    user: RequestUser,
    action: string,
    entityId: string,
    after: Record<string, unknown>,
    before?: Record<string, unknown>,
  ) {
    return db.auditLog.create({
      data: {
        actorUserId: user.id,
        action,
        entityType: 'Configuration',
        entityId,
        ...(before ? { beforeJson: jsonValue(before) } : {}),
        afterJson: jsonValue(after),
      },
    });
  }

  private filterAuditView(filter: Partial<FilterDefinition>) {
    return {
      key: filter.key,
      label: filter.label,
      description: filter.description ?? null,
      sourceKind: filter.sourceKind,
      fieldKey: filter.fieldKey,
      stageKey: filter.stageKey ?? null,
      operator: filter.operator,
      valueType: filter.valueType,
      allowedValues: filter.allowedValuesJson ?? null,
      isEnabled: filter.isEnabled,
      displayOrder: filter.displayOrder,
    };
  }
}
