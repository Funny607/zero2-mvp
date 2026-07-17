import { PrismaClient, SourceType, UserRoleName, ValueType } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import {
  stage1FieldSourceType,
  STAGE1_FIELD_DEFINITIONS,
} from '../src/modules/stage1-monitoring';

const prisma = new PrismaClient();

async function main() {
  const passwordHash = await bcrypt.hash('Password123!', 10);

  const users = [
    { email: 'admin@zero2.local', name: 'ZERO2 Admin', role: UserRoleName.ADMIN },
    { email: 'monitor@zero2.local', name: 'NCC Monitor', role: UserRoleName.NCC_MONITOR },
    { email: 'viewer@zero2.local', name: 'Read Only Viewer', role: UserRoleName.READ_ONLY },
  ];

  for (const user of users) {
    await prisma.user.upsert({
      where: { email: user.email },
      // Do not reset an existing user's password every time the container starts.
      update: { name: user.name, role: user.role, isActive: true },
      create: { ...user, passwordHash, isActive: true },
    });
  }

  await prisma.site.upsert({
    where: { code: 'Z08' },
    update: { name: "Women and Children's Hospital Adelaide Site" },
    create: { code: 'Z08', name: "Women and Children's Hospital Adelaide Site" },
  });

  await prisma.site.upsert({
    where: { code: 'PYTEST' },
    update: { name: 'Pytest Generated Site' },
    create: { code: 'PYTEST', name: 'Pytest Generated Site' },
  });

  const fields = [
    {
      key: 'nsc',
      label: 'NSC Assignment',
      sourceType: SourceType.MANUAL,
      valueType: ValueType.TEXT,
      isDashboardVisible: true,
      isManuallyEditable: true,
      displayOrder: 10,
    },
    ...STAGE1_FIELD_DEFINITIONS.map((definition) => ({
      key: definition.key,
      label: definition.label,
      sourceType: stage1FieldSourceType(definition.key),
      valueType: definition.valueType,
      isDashboardVisible: true,
      isManuallyEditable: false,
      displayOrder: definition.displayOrder,
    })),
    {
      key: 'central_review_due_date',
      label: 'Central Review Due Date',
      sourceType: SourceType.DERIVED,
      valueType: ValueType.DATE,
      isDashboardVisible: true,
      isManuallyEditable: false,
      displayOrder: 300,
    },
    // These broad prototype fields were replaced by the exact Tracker fields.
    // Keep their catalog rows for migration compatibility, but hide them.
    {
      key: 'consent_status',
      label: 'Legacy Consent Status',
      sourceType: SourceType.C1,
      valueType: ValueType.TEXT,
      isDashboardVisible: false,
      isManuallyEditable: false,
      displayOrder: 900,
    },
    {
      key: 'diagnosis_status',
      label: 'Legacy Diagnosis/Risk Status',
      sourceType: SourceType.C1,
      valueType: ValueType.TEXT,
      isDashboardVisible: false,
      isManuallyEditable: false,
      displayOrder: 910,
    },
  ];

  for (const field of fields) {
    await prisma.monitoringField.upsert({
      where: { key: field.key },
      update: field,
      create: field,
    });
  }

  console.log('Seed complete. Default users: admin@zero2.local, monitor@zero2.local, viewer@zero2.local / Password123!');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => prisma.$disconnect());
