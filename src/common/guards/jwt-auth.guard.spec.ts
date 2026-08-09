import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { JwtAuthGuard } from './jwt-auth.guard';

function context(request: any): ExecutionContext {
  return {
    getHandler: () => function handler() {},
    getClass: () => class Controller {},
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

describe('JwtAuthGuard', () => {
  const reflector = { getAllAndOverride: jest.fn().mockReturnValue(false) };
  const jwt = { verifyAsync: jest.fn().mockResolvedValue({ sub: 'user-1', ver: 2 }) };

  beforeEach(() => jest.clearAllMocks());

  it('uses the current database role and active state instead of token claims', async () => {
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'user-1',
          email: 'auditor@zero2.local',
          name: 'Auditor',
          role: 'AUDITOR',
          isActive: true,
          mustChangePassword: false,
          tokenVersion: 2,
        }),
      },
    };
    const request = { headers: { authorization: 'Bearer valid-token' } };
    const guard = new JwtAuthGuard(reflector as any, jwt as any, prisma as any);

    await expect(guard.canActivate(context(request))).resolves.toBe(true);
    expect(request).toEqual(
      expect.objectContaining({
        user: expect.objectContaining({ role: 'AUDITOR', tokenVersion: 2 }),
      }),
    );
  });

  it.each([
    [{ isActive: false, tokenVersion: 2 }, 'disabled user'],
    [{ isActive: true, tokenVersion: 3 }, 'revoked token version'],
  ])('rejects a %s', async (userState) => {
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'user-1',
          email: 'user@zero2.local',
          name: 'User',
          role: 'READ_ONLY',
          mustChangePassword: false,
          ...userState,
        }),
      },
    };
    const guard = new JwtAuthGuard(reflector as any, jwt as any, prisma as any);
    await expect(
      guard.canActivate(
        context({ headers: { authorization: 'Bearer invalidated-token' } }),
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it.each([
    '',
    'Basic credentials',
    'Bearer',
    'Bearer valid-token unexpected-token',
  ])('rejects a malformed authorization header: %s', async (authorization) => {
    const prisma = { user: { findUnique: jest.fn() } };
    const guard = new JwtAuthGuard(reflector as any, jwt as any, prisma as any);

    await expect(
      guard.canActivate(context({ headers: { authorization } })),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(jwt.verifyAsync).not.toHaveBeenCalled();
  });
});
