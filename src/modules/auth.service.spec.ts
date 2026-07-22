import { UnauthorizedException } from '@nestjs/common';
import { AuthService } from './auth.service';

describe('AuthService', () => {
  it('signs only the stable subject and revocation version', async () => {
    const identityProvider = {
      authenticate: jest.fn().mockResolvedValue({
        id: 'user-1',
        email: 'admin@zero2.local',
        name: 'Admin',
        role: 'ADMIN',
        tokenVersion: 4,
      }),
    };
    const jwt = { signAsync: jest.fn().mockResolvedValue('token') };
    const service = new AuthService(identityProvider as any, jwt as any);

    await expect(service.login('ADMIN@ZERO2.LOCAL', 'password')).resolves.toEqual({
      accessToken: 'token',
      user: expect.objectContaining({
        role: 'ADMIN',
        permissions: expect.arrayContaining(['subject:read', 'audit:read']),
      }),
    });
    expect(jwt.signAsync).toHaveBeenCalledWith({ sub: 'user-1', ver: 4 });
  });

  it('does not reveal whether an account exists', async () => {
    const identityProvider = { authenticate: jest.fn().mockResolvedValue(null) };
    const service = new AuthService(identityProvider as any, {} as any);
    await expect(service.login('missing@example.test', 'password')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });
});
