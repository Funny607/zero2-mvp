import type { Permission, UserRole } from '../api/types';

const all: Permission[] = [
  'subject:read',
  'subject:write',
  'import:manage',
  'export:read',
  'audit:read',
  'sync:manage',
  'status:manage',
  'config:read',
  'config:manage',
  'report:read',
  'report:manage',
];

export const fallbackRolePermissions: Record<UserRole, Permission[]> = {
  ADMIN: all,
  DATA_MANAGER: [
    'subject:read',
    'import:manage',
    'export:read',
    'config:read',
    'report:read',
    'report:manage',
  ],
  NCC_MONITOR: [
    'subject:read',
    'subject:write',
    'export:read',
    'config:read',
    'report:read',
  ],
  AUDITOR: ['subject:read', 'audit:read', 'config:read', 'report:read'],
  READ_ONLY: ['subject:read', 'config:read', 'report:read'],
};

export function normalizePermissions(role: UserRole, permissions?: Permission[]) {
  return permissions ? [...permissions] : [...fallbackRolePermissions[role]];
}
