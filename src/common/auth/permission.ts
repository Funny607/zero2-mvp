import { UserRoleName } from '@prisma/client';

export const Permission = {
  SUBJECT_READ: 'subject:read',
  SUBJECT_WRITE: 'subject:write',
  IMPORT_MANAGE: 'import:manage',
  EXPORT_READ: 'export:read',
  AUDIT_READ: 'audit:read',
  SYNC_MANAGE: 'sync:manage',
  STATUS_MANAGE: 'status:manage',
  CONFIG_READ: 'config:read',
  CONFIG_MANAGE: 'config:manage',
  REPORT_READ: 'report:read',
  REPORT_MANAGE: 'report:manage',
} as const;

export type PermissionName = (typeof Permission)[keyof typeof Permission];

const ALL_PERMISSIONS = Object.values(Permission);

export const ROLE_PERMISSIONS: Record<UserRoleName, readonly PermissionName[]> = {
  [UserRoleName.ADMIN]: ALL_PERMISSIONS,
  [UserRoleName.DATA_MANAGER]: [
    Permission.SUBJECT_READ,
    Permission.IMPORT_MANAGE,
    Permission.EXPORT_READ,
    Permission.CONFIG_READ,
    Permission.REPORT_READ,
    Permission.REPORT_MANAGE,
  ],
  [UserRoleName.NCC_MONITOR]: [
    Permission.SUBJECT_READ,
    Permission.SUBJECT_WRITE,
    Permission.EXPORT_READ,
    Permission.CONFIG_READ,
    Permission.REPORT_READ,
  ],
  [UserRoleName.AUDITOR]: [
    Permission.SUBJECT_READ,
    Permission.AUDIT_READ,
    Permission.CONFIG_READ,
    Permission.REPORT_READ,
  ],
  [UserRoleName.READ_ONLY]: [
    Permission.SUBJECT_READ,
    Permission.CONFIG_READ,
    Permission.REPORT_READ,
  ],
};
