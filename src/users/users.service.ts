import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, User, UserRoleName } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { RequestUser } from '../common/types/request-user.type';
import { PrismaService } from '../prisma.service';
import { assertLocalPasswordPolicy } from '../modules/auth/password-policy';
import {
  CreateUserDto,
  ResetUserPasswordDto,
  UpdateUserDto,
  UserListQueryDto,
  UserStatusFilter,
} from './users.dto';

const PASSWORD_HASH_ROUNDS = 12;

const PUBLIC_USER_SELECT = {
  id: true,
  email: true,
  name: true,
  role: true,
  isActive: true,
  mustChangePassword: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.UserSelect;

type PublicUser = Prisma.UserGetPayload<{ select: typeof PUBLIC_USER_SELECT }>;

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: UserListQueryDto) {
    const search = query.query?.trim();
    const where: Prisma.UserWhereInput = {
      ...(query.role ? { role: query.role } : {}),
      ...(query.status
        ? { isActive: query.status === UserStatusFilter.ACTIVE }
        : {}),
      ...(search
        ? {
            OR: [
              { email: { contains: search, mode: 'insensitive' } },
              { name: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [data, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        select: PUBLIC_USER_SELECT,
        orderBy: [{ isActive: 'desc' }, { name: 'asc' }, { email: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.user.count({ where }),
    ]);
    return {
      data,
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.ceil(total / query.pageSize),
      },
    };
  }

  async get(id: string): Promise<PublicUser> {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: PUBLIC_USER_SELECT,
    });
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  async create(body: CreateUserDto, actor: RequestUser): Promise<PublicUser> {
    const email = body.email.trim().toLowerCase();
    const name = this.normalizedName(body.name);
    assertLocalPasswordPolicy(body.initialPassword);
    const passwordHash = await bcrypt.hash(body.initialPassword, PASSWORD_HASH_ROUNDS);
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const created = await transaction.user.create({
          data: {
            email,
            name,
            role: body.role,
            passwordHash,
            isActive: true,
            mustChangePassword: true,
            passwordChangedAt: new Date(),
          },
          select: PUBLIC_USER_SELECT,
        });
        await transaction.auditLog.create({
          data: {
            actorUserId: actor.id,
            action: 'USER_CREATED',
            entityType: 'User',
            entityId: created.id,
            afterJson: this.auditState(created),
            reason: 'Administrator created a local account; identity and password omitted',
          },
        });
        return created;
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('A user with this email already exists');
      }
      throw error;
    }
  }

  async update(
    id: string,
    body: UpdateUserDto,
    actor: RequestUser,
  ): Promise<PublicUser> {
    if (body.name === undefined && body.role === undefined) {
      throw new BadRequestException('At least one user field must be provided');
    }
    return this.prisma.$transaction(async (transaction) => {
      await this.lockAccountLifecycle(transaction);
      const existing = await this.userOrThrow(transaction, id);
      const nextRole = body.role ?? existing.role;
      if (
        existing.role === UserRoleName.ADMIN &&
        existing.isActive &&
        nextRole !== UserRoleName.ADMIN
      ) {
        await this.assertAnotherActiveAdmin(transaction, id);
      }
      const roleChanged = nextRole !== existing.role;
      const updated = await transaction.user.update({
        where: { id },
        data: {
          ...(body.name !== undefined
            ? { name: this.normalizedName(body.name) }
            : {}),
          ...(body.role !== undefined ? { role: body.role } : {}),
          ...(roleChanged ? { tokenVersion: { increment: 1 } } : {}),
        },
        select: PUBLIC_USER_SELECT,
      });
      await transaction.auditLog.create({
        data: {
          actorUserId: actor.id,
          action: roleChanged ? 'USER_ROLE_UPDATED' : 'USER_PROFILE_UPDATED',
          entityType: 'User',
          entityId: id,
          beforeJson: this.auditState(existing),
          afterJson: this.auditState(updated),
          reason: roleChanged
            ? 'Administrator updated local account role; identity omitted'
            : 'Administrator updated local account profile; identity omitted',
        },
      });
      return updated;
    });
  }

  async deactivate(id: string, actor: RequestUser): Promise<PublicUser> {
    if (id === actor.id) {
      throw new BadRequestException('Administrators cannot deactivate their own account');
    }
    return this.prisma.$transaction(async (transaction) => {
      await this.lockAccountLifecycle(transaction);
      const existing = await this.userOrThrow(transaction, id);
      if (!existing.isActive) return this.publicUser(existing);
      if (existing.role === UserRoleName.ADMIN) {
        await this.assertAnotherActiveAdmin(transaction, id);
      }
      const updated = await transaction.user.update({
        where: { id },
        data: { isActive: false, tokenVersion: { increment: 1 } },
        select: PUBLIC_USER_SELECT,
      });
      await transaction.auditLog.create({
        data: {
          actorUserId: actor.id,
          action: 'USER_DEACTIVATED',
          entityType: 'User',
          entityId: id,
          beforeJson: this.auditState(existing),
          afterJson: this.auditState(updated),
          reason: 'Administrator deactivated a local account; identity omitted',
        },
      });
      return updated;
    });
  }

  async activate(id: string, actor: RequestUser): Promise<PublicUser> {
    return this.prisma.$transaction(async (transaction) => {
      await this.lockAccountLifecycle(transaction);
      const existing = await this.userOrThrow(transaction, id);
      if (existing.isActive) return this.publicUser(existing);
      const updated = await transaction.user.update({
        where: { id },
        data: { isActive: true, tokenVersion: { increment: 1 } },
        select: PUBLIC_USER_SELECT,
      });
      await transaction.auditLog.create({
        data: {
          actorUserId: actor.id,
          action: 'USER_ACTIVATED',
          entityType: 'User',
          entityId: id,
          beforeJson: this.auditState(existing),
          afterJson: this.auditState(updated),
          reason: 'Administrator activated a local account; identity omitted',
        },
      });
      return updated;
    });
  }

  async resetPassword(
    id: string,
    body: ResetUserPasswordDto,
    actor: RequestUser,
  ) {
    if (id === actor.id) {
      throw new BadRequestException(
        'Use the authenticated password-change operation for your own account',
      );
    }
    assertLocalPasswordPolicy(body.temporaryPassword);
    const passwordHash = await bcrypt.hash(
      body.temporaryPassword,
      PASSWORD_HASH_ROUNDS,
    );
    return this.prisma.$transaction(async (transaction) => {
      await this.userOrThrow(transaction, id);
      const updated = await transaction.user.update({
        where: { id },
        data: {
          passwordHash,
          passwordChangedAt: new Date(),
          mustChangePassword: true,
          tokenVersion: { increment: 1 },
        },
        select: PUBLIC_USER_SELECT,
      });
      await transaction.auditLog.create({
        data: {
          actorUserId: actor.id,
          action: 'USER_PASSWORD_RESET',
          entityType: 'User',
          entityId: id,
          afterJson: { mustChangePassword: true },
          reason: 'Administrator reset local password; password material omitted',
        },
      });
      return {
        user: updated,
        reauthenticationRequired: true,
        temporaryPasswordReturned: false,
      };
    });
  }

  private async userOrThrow(
    transaction: Prisma.TransactionClient,
    id: string,
  ): Promise<User> {
    const user = await transaction.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  private async assertAnotherActiveAdmin(
    transaction: Prisma.TransactionClient,
    excludedId: string,
  ) {
    const count = await transaction.user.count({
      where: {
        id: { not: excludedId },
        role: UserRoleName.ADMIN,
        isActive: true,
      },
    });
    if (count < 1) {
      throw new ConflictException('The last active administrator must be retained');
    }
  }

  private async lockAccountLifecycle(transaction: Prisma.TransactionClient) {
    const rows = await transaction.$queryRaw<Array<{ acquired: boolean }>>(
      Prisma.sql`SELECT pg_try_advisory_xact_lock(260809, 8) AS "acquired"`,
    );
    if (rows.length !== 1 || rows[0]?.acquired !== true) {
      throw new ConflictException(
        'User administration is busy; retry the operation',
      );
    }
  }

  private normalizedName(value: string) {
    const name = value.trim();
    if (!name) throw new BadRequestException('Name must not be blank');
    return name;
  }

  private auditState(
    user: Pick<User, 'role' | 'isActive' | 'mustChangePassword'>,
  ) {
    return {
      role: user.role,
      isActive: user.isActive,
      mustChangePassword: user.mustChangePassword,
    };
  }

  private publicUser(user: User): PublicUser {
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      isActive: user.isActive,
      mustChangePassword: user.mustChangePassword,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  }
}
