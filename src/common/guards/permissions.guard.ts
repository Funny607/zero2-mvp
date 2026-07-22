import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PermissionName, ROLE_PERMISSIONS } from '../auth/permission';
import { PERMISSIONS_KEY } from '../decorators/permissions.decorator';
import { RequestUser } from '../types/request-user.type';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<PermissionName[]>(
      PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!required?.length) return true;

    const user = context.switchToHttp().getRequest().user as RequestUser | undefined;
    const granted = user ? ROLE_PERMISSIONS[user.role] ?? [] : [];
    if (!required.every((permission) => granted.includes(permission))) {
      throw new ForbiddenException('Insufficient permission for this operation');
    }
    return true;
  }
}
