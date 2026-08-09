import { BadRequestException, ConflictException } from '@nestjs/common';
import { UserRoleName } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { UsersService } from './users.service';

jest.mock('bcryptjs', () => ({
  hash: jest.fn().mockResolvedValue('secure-hash'),
}));

const actor = {
  id: 'admin-1',
  email: 'admin@example.test',
  name: 'Admin',
  role: UserRoleName.ADMIN,
  tokenVersion: 0,
  mustChangePassword: false,
};

function user(overrides: Record<string, unknown> = {}) {
  return {
    id: 'user-1',
    email: 'reader@example.test',
    name: 'Reader',
    passwordHash: 'existing-hash',
    role: UserRoleName.READ_ONLY,
    isActive: true,
    mustChangePassword: false,
    passwordChangedAt: new Date('2026-08-09T00:00:00.000Z'),
    tokenVersion: 2,
    createdAt: new Date('2026-08-09T00:00:00.000Z'),
    updatedAt: new Date('2026-08-09T00:00:00.000Z'),
    ...overrides,
  };
}

function serviceWith(existing = user(), activeAdminCount = 1) {
  const publicExisting = {
    id: existing.id,
    email: existing.email,
    name: existing.name,
    role: existing.role,
    isActive: existing.isActive,
    mustChangePassword: existing.mustChangePassword,
    createdAt: existing.createdAt,
    updatedAt: existing.updatedAt,
  };
  const transaction = {
    $queryRaw: jest.fn().mockResolvedValue([{ acquired: true }]),
    user: {
      findUnique: jest.fn().mockResolvedValue(existing),
      create: jest.fn().mockImplementation(({ data }) => user({ ...data })),
      update: jest.fn().mockImplementation(({ data }) => user({
        ...existing,
        ...data,
        tokenVersion: data.tokenVersion ? existing.tokenVersion + 1 : existing.tokenVersion,
      })),
      count: jest.fn().mockResolvedValue(activeAdminCount),
    },
    auditLog: { create: jest.fn().mockResolvedValue({}) },
  };
  const prisma = {
    user: {
      findUnique: transaction.user.findUnique,
      findMany: jest.fn().mockResolvedValue([publicExisting]),
      count: jest.fn().mockResolvedValue(1),
    },
    $transaction: jest.fn((value: any) => (
      typeof value === 'function' ? value(transaction) : Promise.all(value)
    )),
  };
  return { service: new UsersService(prisma as any), prisma, transaction };
}

describe('UsersService', () => {
  beforeEach(() => jest.clearAllMocks());

  it('returns only the public user projection from paginated administration lists', async () => {
    const { service, prisma } = serviceWith();
    await expect(service.list({ page: 1, pageSize: 25 })).resolves.toMatchObject({
      data: [expect.not.objectContaining({ passwordHash: expect.anything() })],
      pagination: { total: 1, totalPages: 1 },
    });
    expect(prisma.user.findMany).toHaveBeenCalledWith(expect.objectContaining({
      select: expect.not.objectContaining({ passwordHash: true, tokenVersion: true }),
    }));
  });

  it('creates an active forced-change account and omits identity and password from audit state', async () => {
    const { service, transaction } = serviceWith();
    await service.create({
      email: ' NEW@example.test ',
      name: ' New User ',
      role: UserRoleName.NCC_MONITOR,
      initialPassword: 'StrongPassword1!',
    }, actor);
    expect(bcrypt.hash).toHaveBeenCalledWith('StrongPassword1!', 12);
    expect(transaction.user.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        email: 'new@example.test',
        name: 'New User',
        mustChangePassword: true,
      }),
    }));
    expect(transaction.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'USER_CREATED',
        afterJson: {
          role: UserRoleName.NCC_MONITOR,
          isActive: true,
          mustChangePassword: true,
        },
      }),
    });
    expect(JSON.stringify(transaction.auditLog.create.mock.calls)).not.toMatch(
      /new@example|StrongPassword|secure-hash/i,
    );
  });

  it('prevents deactivating the signed-in administrator', async () => {
    const { service } = serviceWith();
    await expect(service.deactivate(actor.id, actor)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('preserves the last active administrator during role changes', async () => {
    const lastAdmin = user({ id: 'admin-2', role: UserRoleName.ADMIN });
    const { service } = serviceWith(lastAdmin, 0);
    await expect(service.update(
      lastAdmin.id,
      { role: UserRoleName.READ_ONLY },
      actor,
    )).rejects.toBeInstanceOf(ConflictException);
  });

  it('revokes sessions when an administrator changes a role', async () => {
    const { service, transaction } = serviceWith();
    await service.update('user-1', { role: UserRoleName.AUDITOR }, actor);
    expect(transaction.$queryRaw).toHaveBeenCalledTimes(1);
    const lockQuery = transaction.$queryRaw.mock.calls[0][0];
    expect(lockQuery.strings.join('')).toContain(
      'SELECT pg_try_advisory_xact_lock(260809, 8) AS "acquired"',
    );
    expect(transaction.user.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ tokenVersion: { increment: 1 } }),
    }));
  });

  it('fails closed when the account-lifecycle lock is already held', async () => {
    const { service, transaction } = serviceWith();
    transaction.$queryRaw.mockResolvedValueOnce([{ acquired: false }]);
    await expect(service.update(
      'user-1',
      { name: 'Updated reader' },
      actor,
    )).rejects.toBeInstanceOf(ConflictException);
    expect(transaction.user.update).not.toHaveBeenCalled();
    expect(transaction.auditLog.create).not.toHaveBeenCalled();
  });

  it('resets another user to a forced-change password without returning password material', async () => {
    const { service, transaction } = serviceWith();
    const result = await service.resetPassword(
      'user-1',
      { temporaryPassword: 'TemporaryPass1!' },
      actor,
    );
    expect(result).toMatchObject({
      reauthenticationRequired: true,
      temporaryPasswordReturned: false,
      user: { mustChangePassword: true },
    });
    expect(transaction.user.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        passwordHash: 'secure-hash',
        mustChangePassword: true,
        tokenVersion: { increment: 1 },
      }),
    }));
  });
});
