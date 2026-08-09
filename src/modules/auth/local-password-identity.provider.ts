import { Injectable } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../../prisma.service';
import { AuthenticatedIdentity, IdentityProvider } from './identity-provider';

// A missing account still performs one normal-cost bcrypt comparison. This
// reduces the response-time difference between an unknown email and a wrong
// password without exposing or creating a real account.
const DUMMY_PASSWORD_HASH =
  '$2a$12$sAlinn3MNuOpDMqjZql0PuGDOyGD2dvKuOIm/YAvpvrGqX6F1KVm.';

@Injectable()
export class LocalPasswordIdentityProvider implements IdentityProvider {
  constructor(private readonly prisma: PrismaService) {}

  async authenticate(
    email: string,
    password: string,
  ): Promise<AuthenticatedIdentity | null> {
    const normalizedEmail = email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
    });
    const passwordMatches = await bcrypt.compare(
      password,
      user?.passwordHash ?? DUMMY_PASSWORD_HASH,
    );
    if (!user?.isActive || !passwordMatches) return null;
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      tokenVersion: user.tokenVersion,
      mustChangePassword: user.mustChangePassword,
    };
  }
}
