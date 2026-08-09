import { Body, Controller, Get, Header, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { API_VERSIONS } from '../common/constants/api-version.constants';
import { Public } from '../common/decorators/public.decorator';
import { LoginDto } from '../common/dto/login.dto';
import { AuthService } from './auth.service';
import { ROLE_PERMISSIONS } from '../common/auth/permission';
import { ChangePasswordDto } from '../common/dto/change-password.dto';
import { AllowPasswordChangeRequired } from '../common/decorators/password-change.decorator';
import {
  RateLimit,
  RateLimitPolicy,
} from '../observability/rate-limit.decorator';

@ApiTags('authentication')
@Controller({ path: 'auth', version: API_VERSIONS })
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @RateLimit(RateLimitPolicy.AUTH_LOGIN)
  @Post('login')
  login(@Body() body: LoginDto) {
    return this.authService.login(body.email, body.password);
  }

  @Get('me')
  @ApiBearerAuth()
  @AllowPasswordChangeRequired()
  @Header('Cache-Control', 'no-store')
  me(@Req() req: any) {
    const { id, email, name, role, mustChangePassword } = req.user;
    return {
      user: {
        id,
        email,
        name,
        role,
        permissions: ROLE_PERMISSIONS[role] ?? [],
        mustChangePassword,
      },
    };
  }

  @Post('change-password')
  @ApiBearerAuth()
  @AllowPasswordChangeRequired()
  changePassword(@Body() body: ChangePasswordDto, @Req() req: any) {
    return this.authService.changePassword(
      req.user,
      body.currentPassword,
      body.newPassword,
    );
  }
}
