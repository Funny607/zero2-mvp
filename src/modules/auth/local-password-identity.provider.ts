import { Injectable } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../../prisma.service';
import { AuthenticatedIdentity, IdentityProvider } from './identity-provider';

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
    if (!user?.isActive) return null;
    if (!(await bcrypt.compare(password, user.passwordHash))) return null;
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      tokenVersion: user.tokenVersion,
    };
  }
}
