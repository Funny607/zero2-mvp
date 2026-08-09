import { UnauthorizedException } from '@nestjs/common';
import { AuthService } from './auth.service';
import * as bcrypt from 'bcryptjs';

jest.mock('bcryptjs', () => ({
  compare: jest.fn(),
  hash: jest.fn().mockResolvedValue('next-hash'),
}));

describe('AuthService', () => {
  it('signs only the stable subject and revocation version', async () => {
    const identityProvider = {
      authenticate: jest.fn().mockResolvedValue({
        id: 'user-1',
        email: 'admin@zero2.local',
        name: 'Admin',
        role: 'ADMIN',
        tokenVersion: 4,
        mustChangePassword: false,
      }),
    };
    const jwt = { signAsync: jest.fn().mockResolvedValue('token') };
    const service = new AuthService(identityProvider as any, jwt as any, {} as any);

    await expect(service.login('ADMIN@ZERO2.LOCAL', 'password')).resolves.toEqual({
      accessToken: 'token',
      user: expect.objectContaining({
        role: 'ADMIN',
        mustChangePassword: false,
        permissions: expect.arrayContaining(['subject:read', 'audit:read']),
      }),
    });
    expect(jwt.signAsync).toHaveBeenCalledWith({ sub: 'user-1', ver: 4 });
  });

  it('does not reveal whether an account exists', async () => {
    const identityProvider = { authenticate: jest.fn().mockResolvedValue(null) };
    const service = new AuthService(identityProvider as any, {} as any, {} as any);
    await expect(service.login('missing@example.test', 'password')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('changes a local password, revokes old tokens, and never audits password material', async () => {
    (bcrypt.compare as jest.Mock).mockResolvedValue(true);
    const transaction = {
      user: { update: jest.fn().mockResolvedValue({}) },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'user-1',
          isActive: true,
          passwordHash: 'stored-hash',
        }),
      },
      $transaction: jest.fn((callback: any) => callback(transaction)),
    };
    const service = new AuthService({} as any, {} as any, prisma as any);

    await expect(service.changePassword(
      {
        id: 'user-1',
        email: 'user@example.test',
        name: 'User',
        role: 'READ_ONLY',
        tokenVersion: 2,
        mustChangePassword: true,
      } as any,
      'TemporaryPass1!',
      'ReplacementPass2!',
    )).resolves.toEqual({
      changed: true,
      reauthenticationRequired: true,
      passwordReturned: false,
    });
    expect(transaction.user.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        passwordHash: 'next-hash',
        mustChangePassword: false,
        tokenVersion: { increment: 1 },
      }),
    }));
    expect(JSON.stringify(transaction.auditLog.create.mock.calls)).not.toMatch(
      /TemporaryPass|ReplacementPass|stored-hash|next-hash/,
    );
  });
});
