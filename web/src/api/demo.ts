import type { ApiUser } from './new-ui-types';

export const demoUser: ApiUser = {
  id: 'demo-admin',
  email: 'admin@zero2.demo',
  name: 'ZERO2 Demo Admin',
  role: 'ADMIN',
  mustChangePassword: false,
  permissions: [
    'subject:read', 'subject:sensitive:read', 'subject:write', 'subject:history:read', 'import:manage', 'export:read', 'audit:read',
    'sync:read', 'sync:trigger', 'sync:manage', 'status:manage', 'config:read', 'config:manage',
    'saved-filter:read', 'saved-filter:manage', 'report:read', 'report:manage',
  ],
};
