import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ALLOW_PASSWORD_CHANGE_REQUIRED_KEY } from '../decorators/password-change.decorator';
import { RequestUser } from '../types/request-user.type';

@Injectable()
export class PasswordChangeRequiredGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const allowed = this.reflector.getAllAndOverride<boolean>(
      ALLOW_PASSWORD_CHANGE_REQUIRED_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (allowed) return true;

    const user = context.switchToHttp().getRequest().user as RequestUser | undefined;
    if (!user?.mustChangePassword) return true;
    throw new ForbiddenException(
      'Password change required before accessing this operation',
    );
  }
}
