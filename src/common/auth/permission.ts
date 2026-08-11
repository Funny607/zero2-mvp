import { UserRoleName } from '@prisma/client';

export const Permission = {
  SUBJECT_READ: 'subject:read',
  SUBJECT_SENSITIVE_READ: 'subject:sensitive:read',
  SUBJECT_WRITE: 'subject:write',
  SUBJECT_HISTORY_READ: 'subject:history:read',
  IMPORT_MANAGE: 'import:manage',
  EXPORT_READ: 'export:read',
  AUDIT_READ: 'audit:read',
  SYNC_READ: 'sync:read',
  SYNC_TRIGGER: 'sync:trigger',
  SYNC_MANAGE: 'sync:manage',
  STATUS_MANAGE: 'status:manage',
  CONFIG_READ: 'config:read',
  CONFIG_MANAGE: 'config:manage',
  SAVED_FILTER_READ: 'saved-filter:read',
  SAVED_FILTER_MANAGE: 'saved-filter:manage',
  REPORT_READ: 'report:read',
  REPORT_MANAGE: 'report:manage',
  USER_MANAGE: 'user:manage',
  OPERATIONS_READ: 'operations:read',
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
