import * as bcrypt from 'bcryptjs';
import { LocalPasswordIdentityProvider } from './local-password-identity.provider';

jest.mock('bcryptjs', () => ({ compare: jest.fn() }));

describe('LocalPasswordIdentityProvider', () => {
  const compare = bcrypt.compare as jest.MockedFunction<typeof bcrypt.compare>;

  beforeEach(() => jest.clearAllMocks());

  it('performs a policy-cost dummy bcrypt comparison when the email does not exist', async () => {
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue(null) },
    };
    compare.mockResolvedValue(false as never);
    const provider = new LocalPasswordIdentityProvider(prisma as any);

    await expect(
      provider.authenticate('missing@example.test', 'wrong-password'),
    ).resolves.toBeNull();
    expect(compare).toHaveBeenCalledWith(
      'wrong-password',
      expect.stringMatching(/^\$2a\$12\$/),
    );
  });

  it('does not authenticate a disabled user even when the password matches', async () => {
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'user-1',
          email: 'disabled@example.test',
          name: 'Disabled',
          role: 'READ_ONLY',
          tokenVersion: 2,
          mustChangePassword: false,
          passwordHash: 'stored-hash',
          isActive: false,
        }),
      },
    };
    compare.mockResolvedValue(true as never);
    const provider = new LocalPasswordIdentityProvider(prisma as any);

    await expect(
      provider.authenticate('DISABLED@example.test', 'password'),
    ).resolves.toBeNull();
    expect(prisma.user.findUnique).toHaveBeenCalledWith({
      where: { email: 'disabled@example.test' },
    });
  });

  it('returns only the authenticated identity for an active matching user', async () => {
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'user-1',
          email: 'active@example.test',
          name: 'Active',
          role: 'NCC_MONITOR',
          tokenVersion: 3,
          mustChangePassword: true,
          passwordHash: 'stored-hash',
          isActive: true,
        }),
      },
    };
    compare.mockResolvedValue(true as never);
    const provider = new LocalPasswordIdentityProvider(prisma as any);

    await expect(
      provider.authenticate('active@example.test', 'password'),
    ).resolves.toEqual({
      id: 'user-1',
      email: 'active@example.test',
      name: 'Active',
      role: 'NCC_MONITOR',
      tokenVersion: 3,
      mustChangePassword: true,
    });
  });
});
