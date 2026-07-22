import { UserRoleName } from '@prisma/client';
import { Permission, ROLE_PERMISSIONS } from '../common/auth/permission';

describe('Stage 2 report permissions', () => {
  it('allows every demonstration role to read report middleware data', () => {
    for (const role of Object.values(UserRoleName)) {
      expect(ROLE_PERMISSIONS[role]).toContain(Permission.REPORT_READ);
    }
  });

  it('limits source-event rebuilds to administrators and data managers', () => {
    expect(ROLE_PERMISSIONS[UserRoleName.ADMIN]).toContain(Permission.REPORT_MANAGE);
    expect(ROLE_PERMISSIONS[UserRoleName.DATA_MANAGER]).toContain(
      Permission.REPORT_MANAGE,
    );
    for (const role of [
      UserRoleName.NCC_MONITOR,
      UserRoleName.AUDITOR,
      UserRoleName.READ_ONLY,
    ]) {
      expect(ROLE_PERMISSIONS[role]).not.toContain(Permission.REPORT_MANAGE);
    }
  });
});
