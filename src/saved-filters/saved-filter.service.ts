import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ConfigurationVersionStatus,
  Prisma,
  SavedSubjectFilter,
} from '@prisma/client';
import { RequestUser } from '../common/types/request-user.type';
import {
  compileConfiguredSubjectWhere,
  ConfiguredFilterInput,
  normalizeConfiguredFilterInputs,
} from '../configuration/safe-subject-query';
import {
  normalizeSubjectSort,
  parseSubjectListQuery,
} from '../modules/subject-query';
import { SubjectsService } from '../modules/subjects.service';
import { PrismaService } from '../prisma.service';
import {
  CreateSavedFilterDto,
  ExecuteSavedFilterDto,
  UpdateSavedFilterDto,
} from './saved-filter.dto';

type DatabaseClient = PrismaService | Prisma.TransactionClient;

export const MAX_SAVED_FILTERS_PER_PROFILE = 50;

const SAVED_FILTER_INCLUDE: Prisma.SavedSubjectFilterInclude = {
  configurationVersion: {
    include: {
      filters: { orderBy: [{ displayOrder: 'asc' }, { key: 'asc' }] },
      profile: {
        select: { key: true, name: true, activeVersionId: true },
      },
    },
  },
};

function jsonValue(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

function normalizeName(value: unknown): string {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name) throw new BadRequestException('Saved filter name is required');
  if (name.length > 100) {
    throw new BadRequestException('Saved filter name must not exceed 100 characters');
  }
  return name;
}

function normalizeDescription(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  const description = String(value).trim();
  if (description.length > 500) {
    throw new BadRequestException(
      'Saved filter description must not exceed 500 characters',
    );
  }
  return description || null;
}

function criteriaFromJson(value: Prisma.JsonValue): ConfiguredFilterInput[] {
  if (!Array.isArray(value)) {
    throw new ConflictException('Saved filter criteria are not a JSON array');
  }
  return value.map((item) => {
    if (
      !item ||
      typeof item !== 'object' ||
      Array.isArray(item) ||
      typeof (item as Record<string, unknown>).key !== 'string' ||
      !Object.prototype.hasOwnProperty.call(item, 'value')
    ) {
      throw new ConflictException('Saved filter criteria contain an invalid entry');
    }
    return {
      key: String((item as Record<string, unknown>).key),
      value: (item as Record<string, unknown>).value,
    };
  });
}

function isUniqueConstraintError(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && (error as any).code === 'P2002');
}

@Injectable()
export class SavedFilterService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly subjects: SubjectsService,
  ) {}

  async list(profileKey: string, user: RequestUser) {
    this.assertKey(profileKey, 'profile key');
    const profile = await this.prisma.configurationProfile.findUnique({
      where: { key: profileKey },
      select: {
        id: true,
        key: true,
        activeVersionId: true,
        activeVersion: {
          select: { versionNumber: true, checksum: true, status: true },
        },
      },
    });
    if (!profile) throw new NotFoundException('Configuration profile not found');
    const rows = await this.prisma.savedSubjectFilter.findMany({
      where: { ownerId: user.id, profileId: profile.id },
      orderBy: [
        { isDefault: 'desc' },
        { displayOrder: 'asc' },
        { createdAt: 'asc' },
        { id: 'asc' },
      ],
      include: SAVED_FILTER_INCLUDE,
    });
    return {
      profileKey,
      activeConfiguration: profile.activeVersion
        ? {
            versionNumber: profile.activeVersion.versionNumber,
            checksum: profile.activeVersion.checksum,
            status: profile.activeVersion.status,
          }
        : null,
      limits: { maxSavedFilters: MAX_SAVED_FILTERS_PER_PROFILE },
      data: rows.map((row) => this.view(row)),
    };
  }

  async get(id: string, user: RequestUser) {
    return this.view(await this.savedFilterOrThrow(this.prisma, id, user.id));
  }

  async create(dto: CreateSavedFilterDto, user: RequestUser) {
    const name = normalizeName(dto.name);
    const description = normalizeDescription(dto.description);
    try {
      return await this.prisma.$transaction(async (transaction) => {
        await this.lockOwner(transaction, user.id);
        const profile = await this.activeProfileOrThrow(transaction, dto.profileKey);
        const count = await transaction.savedSubjectFilter.count({
          where: { ownerId: user.id, profileId: profile.id },
        });
        if (count >= MAX_SAVED_FILTERS_PER_PROFILE) {
          throw new BadRequestException(
            `A user may save at most ${MAX_SAVED_FILTERS_PER_PROFILE} filters per profile`,
          );
        }

        const filters = normalizeConfiguredFilterInputs(
          profile.activeVersion.filters,
          dto.filters ?? [],
        );
        const sort = normalizeSubjectSort(dto.sortBy, dto.sortOrder);
        const displayOrder =
          dto.displayOrder ??
          (await this.nextDisplayOrder(transaction, user.id, profile.id));
        if (dto.isDefault) {
          await transaction.savedSubjectFilter.updateMany({
            where: { ownerId: user.id, profileId: profile.id, isDefault: true },
            data: { isDefault: false },
          });
        }

        const row = await transaction.savedSubjectFilter.create({
          data: {
            ownerId: user.id,
            profileId: profile.id,
            configurationVersionId: profile.activeVersion.id,
            name,
            description,
            filtersJson: jsonValue(filters),
            sortBy: sort.sortBy,
            sortOrder: sort.sortOrder,
            isDefault: dto.isDefault ?? false,
            displayOrder,
          },
          include: SAVED_FILTER_INCLUDE,
        });
        await this.audit(transaction, user, 'SAVED_FILTER_CREATE', row, filters);
        return this.view(row);
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new ConflictException(
          'A saved filter with this name already exists for this profile',
        );
      }
      throw error;
    }
  }

  async update(id: string, dto: UpdateSavedFilterDto, user: RequestUser) {
    const changeKeys = Object.keys(dto).filter((key) => key !== 'expectedRevision');
    if (!changeKeys.length) throw new BadRequestException('No saved filter changes supplied');

    try {
      return await this.prisma.$transaction(async (transaction) => {
        await this.lockOwner(transaction, user.id);
        const current = await this.savedFilterOrThrow(transaction, id, user.id);
        this.assertRevision(current, dto.expectedRevision);

        const filters = dto.filters
          ? normalizeConfiguredFilterInputs(
              current.configurationVersion.filters,
              dto.filters,
            )
          : criteriaFromJson(current.filtersJson);
        const sort = normalizeSubjectSort(
          dto.sortBy ?? current.sortBy,
          dto.sortOrder ?? current.sortOrder,
        );
        if (dto.isDefault === true) {
          await transaction.savedSubjectFilter.updateMany({
            where: {
              ownerId: user.id,
              profileId: current.profileId,
              isDefault: true,
              id: { not: current.id },
            },
            data: { isDefault: false },
          });
        }

        const row = await transaction.savedSubjectFilter.update({
          where: { id: current.id },
          data: {
            ...(dto.name !== undefined ? { name: normalizeName(dto.name) } : {}),
            ...(Object.prototype.hasOwnProperty.call(dto, 'description')
              ? { description: normalizeDescription(dto.description) }
              : {}),
            ...(dto.filters !== undefined ? { filtersJson: jsonValue(filters) } : {}),
            sortBy: sort.sortBy,
            sortOrder: sort.sortOrder,
            ...(dto.isDefault !== undefined ? { isDefault: dto.isDefault } : {}),
            ...(dto.displayOrder !== undefined
              ? { displayOrder: dto.displayOrder }
              : {}),
            revision: { increment: 1 },
          },
          include: SAVED_FILTER_INCLUDE,
        });
        await this.audit(
          transaction,
          user,
          'SAVED_FILTER_UPDATE',
          row,
          filters,
          this.auditView(current, criteriaFromJson(current.filtersJson)),
        );
        return this.view(row);
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new ConflictException(
          'A saved filter with this name already exists for this profile',
        );
      }
      throw error;
    }
  }

  async rebase(id: string, expectedRevision: number, user: RequestUser) {
    return this.prisma.$transaction(async (transaction) => {
      await this.lockOwner(transaction, user.id);
      const current = await this.savedFilterOrThrow(transaction, id, user.id);
      this.assertRevision(current, expectedRevision);
      const profile = await transaction.configurationProfile.findUnique({
        where: { id: current.profileId },
        include: {
          activeVersion: {
            include: {
              filters: { orderBy: [{ displayOrder: 'asc' }, { key: 'asc' }] },
            },
          },
        },
      });
      if (!profile?.activeVersion || profile.activeVersion.status !== 'ACTIVE') {
        throw new ConflictException('Configuration profile has no ACTIVE version');
      }
      if (current.configurationVersionId === profile.activeVersion.id) {
        return { rebased: false, savedFilter: this.view(current) };
      }

      let filters: ConfiguredFilterInput[];
      try {
        filters = normalizeConfiguredFilterInputs(
          profile.activeVersion.filters,
          criteriaFromJson(current.filtersJson),
        );
      } catch (error) {
        if (error instanceof BadRequestException) {
          throw new ConflictException(
            `Saved filter cannot be rebased: ${error.message}`,
          );
        }
        throw error;
      }
      const row = await transaction.savedSubjectFilter.update({
        where: { id: current.id },
        data: {
          configurationVersionId: profile.activeVersion.id,
          filtersJson: jsonValue(filters),
          revision: { increment: 1 },
        },
        include: SAVED_FILTER_INCLUDE,
      });
      await this.audit(
        transaction,
        user,
        'SAVED_FILTER_REBASE',
        row,
        filters,
        this.auditView(current, criteriaFromJson(current.filtersJson)),
      );
      return { rebased: true, savedFilter: this.view(row) };
    });
  }

  async delete(id: string, expectedRevision: number, user: RequestUser) {
    return this.prisma.$transaction(async (transaction) => {
      await this.lockOwner(transaction, user.id);
      const current = await this.savedFilterOrThrow(transaction, id, user.id);
      this.assertRevision(current, expectedRevision);
      const before = this.auditView(current, criteriaFromJson(current.filtersJson));
      await transaction.savedSubjectFilter.delete({ where: { id: current.id } });
      await transaction.auditLog.create({
        data: {
          actorUserId: user.id,
          action: 'SAVED_FILTER_DELETE',
          entityType: 'SavedSubjectFilter',
          entityId: current.id,
          beforeJson: jsonValue(before),
          afterJson: jsonValue({ deleted: true, revision: current.revision }),
        },
      });
      return { deleted: true, id: current.id };
    });
  }

  async querySubjects(id: string, dto: ExecuteSavedFilterDto, user: RequestUser) {
    const saved = await this.savedFilterOrThrow(this.prisma, id, user.id);
    const parsed = this.parsedQuery(saved, dto.page, dto.pageSize);
    const result = await this.subjects.listParsed(parsed);
    return {
      savedFilter: this.executionView(saved),
      ...result,
    };
  }

  async exportSubjects(id: string, user: RequestUser) {
    const saved = await this.savedFilterOrThrow(this.prisma, id, user.id);
    const parsed = this.parsedQuery(saved, 1, 100);
    return this.subjects.listParsedForExport(parsed);
  }

  private parsedQuery(saved: any, page: number, pageSize: number) {
    const filters = criteriaFromJson(saved.filtersJson);
    const where = compileConfiguredSubjectWhere(
      saved.configurationVersion.filters,
      filters,
    );
    const sort = normalizeSubjectSort(saved.sortBy, saved.sortOrder);
    const parsed = parseSubjectListQuery({
      page,
      pageSize,
      sortBy: sort.sortBy,
      sortOrder: sort.sortOrder,
      showHidden: true,
    });
    parsed.where = where;
    return parsed;
  }

  private async activeProfileOrThrow(db: DatabaseClient, profileKey: string) {
    this.assertKey(profileKey, 'profile key');
    const profile = await db.configurationProfile.findUnique({
      where: { key: profileKey },
      include: {
        activeVersion: {
          include: {
            filters: { orderBy: [{ displayOrder: 'asc' }, { key: 'asc' }] },
          },
        },
      },
    });
    if (!profile) throw new NotFoundException('Configuration profile not found');
    if (
      !profile.activeVersion ||
      profile.activeVersion.status !== ConfigurationVersionStatus.ACTIVE
    ) {
      throw new ConflictException('Configuration profile has no ACTIVE version');
    }
    return profile as typeof profile & { activeVersion: NonNullable<typeof profile.activeVersion> };
  }

  private async savedFilterOrThrow(
    db: DatabaseClient,
    id: string,
    ownerId: string,
  ): Promise<any> {
    const saved = await db.savedSubjectFilter.findFirst({
      where: { id, ownerId },
      include: SAVED_FILTER_INCLUDE,
    });
    if (!saved) throw new NotFoundException('Saved filter not found');
    return saved;
  }

  private assertRevision(saved: Pick<SavedSubjectFilter, 'revision'>, expected: number) {
    if (saved.revision !== expected) {
      throw new ConflictException(
        `Saved filter revision conflict: expected ${expected}, current ${saved.revision}`,
      );
    }
  }

  private assertKey(value: string, name: string) {
    if (!/^[a-z][a-z0-9_-]{0,63}$/.test(value)) {
      throw new BadRequestException(`Invalid ${name}`);
    }
  }

  private lockOwner(db: DatabaseClient, ownerId: string) {
    return db.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "User" WHERE "id" = ${ownerId} FOR UPDATE
    `;
  }

  private async nextDisplayOrder(
    db: DatabaseClient,
    ownerId: string,
    profileId: string,
  ) {
    const aggregate = await db.savedSubjectFilter.aggregate({
      where: { ownerId, profileId },
      _max: { displayOrder: true },
    });
    return Math.min((aggregate._max.displayOrder ?? -10) + 10, 100000);
  }

  private view(saved: any) {
    return {
      id: saved.id,
      profileKey: saved.configurationVersion.profile.key,
      name: saved.name,
      description: saved.description,
      filters: criteriaFromJson(saved.filtersJson),
      sortBy: saved.sortBy,
      sortOrder: saved.sortOrder,
      isDefault: saved.isDefault,
      displayOrder: saved.displayOrder,
      revision: saved.revision,
      configuration: {
        versionNumber: saved.configurationVersion.versionNumber,
        checksum: saved.configurationVersion.checksum,
        status: saved.configurationVersion.status,
        isCurrent:
          saved.configurationVersionId ===
          saved.configurationVersion.profile.activeVersionId,
      },
      createdAt: saved.createdAt,
      updatedAt: saved.updatedAt,
    };
  }

  private executionView(saved: any) {
    const view = this.view(saved);
    return {
      id: view.id,
      name: view.name,
      revision: view.revision,
      configuration: view.configuration,
    };
  }

  private auditView(saved: any, filters: ConfiguredFilterInput[]) {
    return {
      profileKey: saved.configurationVersion.profile.key,
      configurationVersion: saved.configurationVersion.versionNumber,
      filterCount: filters.length,
      filterKeys: filters.map((filter) => filter.key),
      sortBy: saved.sortBy,
      sortOrder: saved.sortOrder,
      isDefault: saved.isDefault,
      displayOrder: saved.displayOrder,
      revision: saved.revision,
    };
  }

  private audit(
    db: DatabaseClient,
    user: RequestUser,
    action: string,
    saved: any,
    filters: ConfiguredFilterInput[],
    before?: Record<string, unknown>,
  ) {
    return db.auditLog.create({
      data: {
        actorUserId: user.id,
        action,
        entityType: 'SavedSubjectFilter',
        entityId: saved.id,
        ...(before ? { beforeJson: jsonValue(before) } : {}),
        afterJson: jsonValue(this.auditView(saved, filters)),
      },
    });
  }
}
