import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRoleName } from '@prisma/client';
import {
  Permission,
  PermissionName,
  ROLE_PERMISSIONS,
} from './permission';
import { PermissionsGuard } from '../guards/permissions.guard';

const EXPECTED_ROLE_PERMISSIONS: Record<
  UserRoleName,
  readonly PermissionName[]
> = {
  [UserRoleName.ADMIN]: [
    Permission.SUBJECT_READ,
    Permission.SUBJECT_SENSITIVE_READ,
    Permission.SUBJECT_WRITE,
    Permission.SUBJECT_HISTORY_READ,
    Permission.IMPORT_MANAGE,
    Permission.EXPORT_READ,
    Permission.AUDIT_READ,
    Permission.SYNC_READ,
    Permission.SYNC_TRIGGER,
    Permission.SYNC_MANAGE,
    Permission.STATUS_MANAGE,
    Permission.CONFIG_READ,
    Permission.CONFIG_MANAGE,
    Permission.SAVED_FILTER_READ,
    Permission.SAVED_FILTER_MANAGE,
    Permission.REPORT_READ,
    Permission.REPORT_MANAGE,
    Permission.USER_MANAGE,
    Permission.OPERATIONS_READ,
  ],
  [UserRoleName.DATA_MANAGER]: [
    Permission.SUBJECT_READ,
    Permission.IMPORT_MANAGE,
    Permission.EXPORT_READ,
    Permission.CONFIG_READ,
    Permission.SAVED_FILTER_READ,
    Permission.SAVED_FILTER_MANAGE,
    Permission.REPORT_READ,
    Permission.REPORT_MANAGE,
  ],
  [UserRoleName.NCC_MONITOR]: [
    Permission.SUBJECT_READ,
    Permission.SUBJECT_WRITE,
    Permission.SUBJECT_HISTORY_READ,
    Permission.EXPORT_READ,
    Permission.SYNC_READ,
    Permission.SYNC_TRIGGER,
    Permission.CONFIG_READ,
    Permission.SAVED_FILTER_READ,
    Permission.SAVED_FILTER_MANAGE,
    Permission.REPORT_READ,
  ],
  [UserRoleName.AUDITOR]: [
    Permission.SUBJECT_READ,
    Permission.SUBJECT_HISTORY_READ,
    Permission.AUDIT_READ,
    Permission.CONFIG_READ,
    Permission.SAVED_FILTER_READ,
    Permission.SAVED_FILTER_MANAGE,
    Permission.REPORT_READ,
  ],
  [UserRoleName.READ_ONLY]: [
    Permission.SUBJECT_READ,
    Permission.CONFIG_READ,
    Permission.SAVED_FILTER_READ,
    Permission.SAVED_FILTER_MANAGE,
    Permission.REPORT_READ,
  ],
};

function context(role: UserRoleName): ExecutionContext {
  return {
    getHandler: () => function handler() {},
    getClass: () => class Controller {},
    switchToHttp: () => ({ getRequest: () => ({ user: { role } }) }),
  } as unknown as ExecutionContext;
}

describe('frozen role-permission matrix', () => {
  const roles = Object.values(UserRoleName);
  const permissions = Object.values(Permission);

  it('contains every role, every permission, and no duplicate grants', () => {
    expect(Object.keys(ROLE_PERMISSIONS).sort()).toEqual([...roles].sort());
    expect(new Set(ROLE_PERMISSIONS[UserRoleName.ADMIN])).toEqual(
      new Set(permissions),
    );
    for (const role of roles) {
      expect(ROLE_PERMISSIONS[role]).toEqual(EXPECTED_ROLE_PERMISSIONS[role]);
      expect(new Set(ROLE_PERMISSIONS[role]).size).toBe(
        ROLE_PERMISSIONS[role].length,
      );
    }
  });

  it.each(roles)(
    'enforces all %s permission decisions through the production guard',
    (role) => {
      const reflector = {
        getAllAndOverride: jest.fn(),
      } as unknown as Reflector;
      const guard = new PermissionsGuard(reflector);

      for (const permission of permissions) {
        (reflector.getAllAndOverride as jest.Mock).mockReturnValue([
          permission,
        ]);
        if (EXPECTED_ROLE_PERMISSIONS[role].includes(permission)) {
          expect(guard.canActivate(context(role))).toBe(true);
        } else {
          expect(() => guard.canActivate(context(role))).toThrow(
            ForbiddenException,
          );
        }
      }
    },
  );

  it('requires every permission when a route declares an intersection', () => {
    const reflector = {
      getAllAndOverride: jest.fn().mockReturnValue([
        Permission.SAVED_FILTER_READ,
        Permission.SUBJECT_READ,
        Permission.CONFIG_READ,
        Permission.EXPORT_READ,
      ]),
    } as unknown as Reflector;
    const guard = new PermissionsGuard(reflector);

    expect(guard.canActivate(context(UserRoleName.ADMIN))).toBe(true);
    expect(guard.canActivate(context(UserRoleName.NCC_MONITOR))).toBe(true);
    expect(guard.canActivate(context(UserRoleName.DATA_MANAGER))).toBe(true);
    expect(() => guard.canActivate(context(UserRoleName.AUDITOR))).toThrow(
      ForbiddenException,
    );
    expect(() => guard.canActivate(context(UserRoleName.READ_ONLY))).toThrow(
      ForbiddenException,
    );
  });
});
