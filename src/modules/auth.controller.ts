import { Body, Controller, Get, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { API_VERSIONS } from '../common/constants/api-version.constants';
import { Public } from '../common/decorators/public.decorator';
import { LoginDto } from '../common/dto/login.dto';
import { AuthService } from './auth.service';
import { ROLE_PERMISSIONS } from '../common/auth/permission';

@ApiTags('authentication')
@Controller({ path: 'auth', version: API_VERSIONS })
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('login')
  login(@Body() body: LoginDto) {
    return this.authService.login(body.email, body.password);
  }

  @Get('me')
  @ApiBearerAuth()
  me(@Req() req: any) {
    const { id, email, name, role } = req.user;
    return {
      user: {
        id,
        email,
        name,
        role,
        permissions: ROLE_PERMISSIONS[role] ?? [],
      },
    };
  }
}
