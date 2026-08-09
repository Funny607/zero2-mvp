import {
  BadRequestException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import {
  IDENTITY_PROVIDER,
  IdentityProvider,
} from './auth/identity-provider';
import { ROLE_PERMISSIONS } from '../common/auth/permission';
import { PrismaService } from '../prisma.service';
import { RequestUser } from '../common/types/request-user.type';
import { assertLocalPasswordPolicy } from './auth/password-policy';

@Injectable()
export class AuthService {
  constructor(
    @Inject(IDENTITY_PROVIDER)
    private readonly identityProvider: IdentityProvider,
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async login(email: string, password: string) {
    if (!email || !password) throw new UnauthorizedException('Email and password are required');
    const user = await this.identityProvider.authenticate(email, password);
    if (!user) throw new UnauthorizedException('Invalid credentials');
    const publicUser = {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      permissions: ROLE_PERMISSIONS[user.role] ?? [],
      mustChangePassword: user.mustChangePassword,
    };
    const accessToken = await this.jwtService.signAsync({
      sub: user.id,
      ver: user.tokenVersion,
    });
    return { accessToken, user: publicUser };
  }

  async changePassword(
    user: RequestUser,
    currentPassword: string,
    newPassword: string,
  ) {
    if (currentPassword === newPassword) {
      throw new BadRequestException('New password must differ from current password');
    }
    assertLocalPasswordPolicy(newPassword);
    const account = await this.prisma.user.findUnique({ where: { id: user.id } });
    if (!account?.isActive) throw new UnauthorizedException('Account is unavailable');
    const matches = await bcrypt.compare(currentPassword, account.passwordHash);
    if (!matches) throw new UnauthorizedException('Current password is incorrect');
    const passwordHash = await bcrypt.hash(newPassword, 12);
    await this.prisma.$transaction(async (transaction) => {
      await transaction.user.update({
        where: { id: user.id },
        data: {
          passwordHash,
          passwordChangedAt: new Date(),
          mustChangePassword: false,
          tokenVersion: { increment: 1 },
        },
      });
      await transaction.auditLog.create({
        data: {
          actorUserId: user.id,
          action: 'USER_PASSWORD_CHANGED',
          entityType: 'User',
          entityId: user.id,
          afterJson: { mustChangePassword: false },
          reason: 'User changed local password; password material omitted',
        },
      });
    });
    return {
      changed: true,
      reauthenticationRequired: true,
      passwordReturned: false,
    };
  }
}
