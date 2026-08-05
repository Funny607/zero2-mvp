import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRoleName } from '@prisma/client';
import { Permission } from '../auth/permission';
import { PermissionsGuard } from './permissions.guard';

function context(role: UserRoleName): ExecutionContext {
  return {
    getHandler: () => function handler() {},
    getClass: () => class Controller {},
    switchToHttp: () => ({
      getRequest: () => ({ user: { role } }),
    }),
  } as unknown as ExecutionContext;
}

describe('PermissionsGuard', () => {
  it('allows data managers to import but not edit subjects', () => {
    const reflector = {
      getAllAndOverride: jest.fn().mockReturnValue([Permission.IMPORT_MANAGE]),
    } as unknown as Reflector;
    const guard = new PermissionsGuard(reflector);
    expect(guard.canActivate(context(UserRoleName.DATA_MANAGER))).toBe(true);

    (reflector.getAllAndOverride as jest.Mock).mockReturnValue([
      Permission.SUBJECT_WRITE,
    ]);
    expect(() => guard.canActivate(context(UserRoleName.DATA_MANAGER))).toThrow(
      ForbiddenException,
    );
  });

  it('allows auditors to read audit records but not manage sync', () => {
    const reflector = {
      getAllAndOverride: jest.fn().mockReturnValue([Permission.AUDIT_READ]),
    } as unknown as Reflector;
    const guard = new PermissionsGuard(reflector);
    expect(guard.canActivate(context(UserRoleName.AUDITOR))).toBe(true);

    (reflector.getAllAndOverride as jest.Mock).mockReturnValue([
      Permission.SUBJECT_HISTORY_READ,
    ]);
    expect(guard.canActivate(context(UserRoleName.AUDITOR))).toBe(true);

    (reflector.getAllAndOverride as jest.Mock).mockReturnValue([
      Permission.SYNC_MANAGE,
    ]);
    expect(() => guard.canActivate(context(UserRoleName.AUDITOR))).toThrow(
      ForbiddenException,
    );
  });

  it('allows NCC monitors to inspect and trigger sync but not change its schedule', () => {
    const reflector = {
      getAllAndOverride: jest.fn().mockReturnValue([Permission.SYNC_READ]),
    } as unknown as Reflector;
    const guard = new PermissionsGuard(reflector);
    expect(guard.canActivate(context(UserRoleName.NCC_MONITOR))).toBe(true);

    (reflector.getAllAndOverride as jest.Mock).mockReturnValue([
      Permission.SUBJECT_HISTORY_READ,
    ]);
    expect(guard.canActivate(context(UserRoleName.NCC_MONITOR))).toBe(true);

    (reflector.getAllAndOverride as jest.Mock).mockReturnValue([
      Permission.SYNC_TRIGGER,
    ]);
    expect(guard.canActivate(context(UserRoleName.NCC_MONITOR))).toBe(true);

    (reflector.getAllAndOverride as jest.Mock).mockReturnValue([
      Permission.SYNC_MANAGE,
    ]);
    expect(() => guard.canActivate(context(UserRoleName.NCC_MONITOR))).toThrow(
      ForbiddenException,
    );
  });

  it('allows every viewer to read configuration but only admins to manage it', () => {
    const reflector = {
      getAllAndOverride: jest.fn().mockReturnValue([Permission.CONFIG_READ]),
    } as unknown as Reflector;
    const guard = new PermissionsGuard(reflector);
    expect(guard.canActivate(context(UserRoleName.READ_ONLY))).toBe(true);

    (reflector.getAllAndOverride as jest.Mock).mockReturnValue([
      Permission.SUBJECT_HISTORY_READ,
    ]);
    expect(() => guard.canActivate(context(UserRoleName.READ_ONLY))).toThrow(
      ForbiddenException,
    );

    (reflector.getAllAndOverride as jest.Mock).mockReturnValue([
      Permission.CONFIG_MANAGE,
    ]);
    expect(() => guard.canActivate(context(UserRoleName.READ_ONLY))).toThrow(
      ForbiddenException,
    );
    expect(guard.canActivate(context(UserRoleName.ADMIN))).toBe(true);
  });

  it('lets read-only users manage only their own saved-filter preferences', () => {
    const reflector = {
      getAllAndOverride: jest
        .fn()
        .mockReturnValue([
          Permission.SUBJECT_READ,
          Permission.CONFIG_READ,
          Permission.SAVED_FILTER_MANAGE,
        ]),
    } as unknown as Reflector;
    const guard = new PermissionsGuard(reflector);
    expect(guard.canActivate(context(UserRoleName.READ_ONLY))).toBe(true);

    (reflector.getAllAndOverride as jest.Mock).mockReturnValue([
      Permission.CONFIG_MANAGE,
    ]);
    expect(() => guard.canActivate(context(UserRoleName.READ_ONLY))).toThrow(
      ForbiddenException,
    );
  });
});
