import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  IDENTITY_PROVIDER,
  IdentityProvider,
} from './auth/identity-provider';
import { ROLE_PERMISSIONS } from '../common/auth/permission';

@Injectable()
export class AuthService {
  constructor(
    @Inject(IDENTITY_PROVIDER)
    private readonly identityProvider: IdentityProvider,
    private readonly jwtService: JwtService,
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
    };
    const accessToken = await this.jwtService.signAsync({
      sub: user.id,
      ver: user.tokenVersion,
    });
    return { accessToken, user: publicUser };
  }
}
