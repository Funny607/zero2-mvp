import { PrismaClient, SourceType, UserRoleName, ValueType } from '@prisma/client';
import * as bcrypt from 'bcryptjs';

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
      update: { name: user.name, role: user.role, isActive: true, passwordHash },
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
    { key: 'nsc', label: 'NSC Assignment', sourceType: SourceType.MANUAL, valueType: ValueType.TEXT, isManuallyEditable: true, displayOrder: 10 },
    { key: 'ncc_comments', label: 'NSC Comments from C1/EDC', sourceType: SourceType.C1, valueType: ValueType.TEXT, isManuallyEditable: false, displayOrder: 20 },
    { key: 'consent_status', label: 'Consent Status', sourceType: SourceType.C1, valueType: ValueType.TEXT, isManuallyEditable: false, displayOrder: 30 },
    { key: 'sample_submission_status', label: 'Sample Submission Status', sourceType: SourceType.C1, valueType: ValueType.TEXT, isManuallyEditable: false, displayOrder: 40 },
    { key: 'diagnosis_status', label: 'Diagnosis/Risk Status', sourceType: SourceType.C1, valueType: ValueType.TEXT, isManuallyEditable: false, displayOrder: 50 },
    { key: 'central_review_due_date', label: 'Central Review Due Date', sourceType: SourceType.DERIVED, valueType: ValueType.DATE, isManuallyEditable: false, displayOrder: 60 },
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
