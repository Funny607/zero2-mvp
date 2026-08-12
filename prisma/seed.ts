import {
  ConfigurationVersionStatus,
  FilterOperator,
  FilterSourceKind,
  Prisma,
  PrismaClient,
  SourceType,
  UserRoleName,
  ValueType,
} from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  stage1FieldSourceType,
  STAGE1_FIELD_DEFINITIONS,
} from '../src/modules/stage1-monitoring';
import {
  buildConfigurationDocument,
  configurationChecksum,
} from '../src/configuration/configuration-document';
import { getZero2DeploymentProfile } from '../src/common/config/deployment-profile.config';
import { assertLocalPasswordPolicy } from '../src/modules/auth/password-policy';

const prisma = new PrismaClient();

async function seedBootstrapAdministrator() {
  const deploymentProfile = getZero2DeploymentProfile();
  const email = process.env.ZERO2_BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase() ?? '';
  const name = process.env.ZERO2_BOOTSTRAP_ADMIN_NAME?.trim() ?? '';
  const password = process.env.ZERO2_BOOTSTRAP_ADMIN_PASSWORD ?? '';
  const supplied = [email, name, password].filter(Boolean).length;

  if (supplied !== 0 && supplied !== 3) {
    throw new Error(
      'ZERO2 bootstrap administrator email, name, and password must be supplied together',
    );
  }

  if (supplied === 3) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 320) {
      throw new Error('ZERO2_BOOTSTRAP_ADMIN_EMAIL must be a valid email address');
    }
    if (name.length > 120) {
      throw new Error('ZERO2_BOOTSTRAP_ADMIN_NAME must contain 1 to 120 characters');
    }
    assertLocalPasswordPolicy(password);
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      if (existing.role !== UserRoleName.ADMIN || !existing.isActive) {
        throw new Error(
          'The bootstrap administrator email belongs to an inactive or non-administrator account',
        );
      }
      console.log('Bootstrap administrator already exists; seed left it unchanged.');
      return;
    }
    await prisma.user.create({
      data: {
        email,
        name,
        role: UserRoleName.ADMIN,
        passwordHash: await bcrypt.hash(password, 12),
        isActive: true,
        mustChangePassword: false,
        passwordChangedAt: new Date(),
      },
    });
    console.log('Bootstrap administrator created without storing password material.');
    return;
  }

  if (deploymentProfile === 'CUSTOMER') {
    const activeAdministrators = await prisma.user.count({
      where: { role: UserRoleName.ADMIN, isActive: true },
    });
    if (activeAdministrators < 1) {
      throw new Error(
        'A fresh CUSTOMER deployment requires the one-time ZERO2 bootstrap administrator',
      );
    }
  }
}

async function seedDefaultConfiguration() {
  const filePath = join(process.cwd(), 'config', 'default-subject-filters.json');
  const raw = JSON.parse(readFileSync(filePath, 'utf8')) as any;
  const profileKey = String(raw?.profile?.key ?? '');
  if (!profileKey || !Array.isArray(raw?.filters)) {
    throw new Error('Default subject-filter configuration is invalid');
  }
  const existing = await prisma.configurationProfile.findUnique({
    where: { key: profileKey },
    select: { id: true },
  });
  if (existing) {
    console.log('Default configuration already exists; seed left it unchanged.');
    return;
  }

  const filters = raw.filters.map((filter: any) => ({
    key: String(filter.key),
    label: String(filter.label),
    description: filter.description ? String(filter.description) : null,
    sourceKind: filter.sourceKind as FilterSourceKind,
    fieldKey: String(filter.fieldKey),
    stageKey: filter.stageKey ? String(filter.stageKey) : null,
    operator: filter.operator as FilterOperator,
    valueType: filter.valueType as ValueType,
    allowedValuesJson: filter.allowedValues == null
      ? Prisma.DbNull
      : filter.allowedValues,
    isEnabled: filter.isEnabled !== false,
    displayOrder: Number(filter.displayOrder ?? 0),
  }));
  const document = buildConfigurationDocument({
    schemaVersion: String(raw.schemaVersion),
    profileKey,
    profileName: String(raw.profile.name),
    profileDescription: raw.profile.description ?? null,
    filters,
  });
  const now = new Date();

  await prisma.$transaction(async (transaction) => {
    const profile = await transaction.configurationProfile.create({
      data: {
        key: profileKey,
        name: document.profile.name,
        description: document.profile.description,
      },
    });
    const version = await transaction.configurationVersion.create({
      data: {
        profileId: profile.id,
        versionNumber: 1,
        status: ConfigurationVersionStatus.ACTIVE,
        schemaVersion: document.schemaVersion,
        profileName: document.profile.name,
        profileDescription: document.profile.description,
        documentJson: document as any,
        checksum: configurationChecksum(document),
        validationJson: {
          valid: true,
          errors: [],
          checkedAt: now.toISOString(),
          source: 'trusted-default-seed',
        },
        validatedAt: now,
        activatedAt: now,
        filters: { create: filters },
      },
    });
    await transaction.configurationProfile.update({
      where: { id: profile.id },
      data: { activeVersionId: version.id },
    });
  });
}

async function main() {
  await seedBootstrapAdministrator();
  const configuredPassword = process.env.DEMO_USER_PASSWORD?.trim();
  const demoPassword = configuredPassword ||
    (process.env.NODE_ENV === 'production' ? null : 'Password123!');

  const users = [
    { email: 'admin@zero2.local', name: 'ZERO2 Admin', role: UserRoleName.ADMIN },
    { email: 'data.manager@zero2.local', name: 'Data Manager', role: UserRoleName.DATA_MANAGER },
    { email: 'monitor@zero2.local', name: 'NCC Monitor', role: UserRoleName.NCC_MONITOR },
    { email: 'auditor@zero2.local', name: 'Audit Reviewer', role: UserRoleName.AUDITOR },
    { email: 'viewer@zero2.local', name: 'Read Only Viewer', role: UserRoleName.READ_ONLY },
  ];

  if (demoPassword) {
    const passwordHash = await bcrypt.hash(demoPassword, 10);
    for (const user of users) {
      await prisma.user.upsert({
        where: { email: user.email },
        // Account lifecycle belongs to the administrator after first creation.
        // Container restarts must not reset names, roles, passwords, or active state.
        update: {},
        create: {
          ...user,
          passwordHash,
          isActive: true,
          mustChangePassword: false,
          passwordChangedAt: new Date(),
        },
      });
    }
  } else {
    console.log('DEMO_USER_PASSWORD is not set; production demo users were not created.');
  }

  await prisma.site.upsert({
    where: { code: 'Z08' },
    update: { name: "Women and Children's Hospital Adelaide Site" },
    create: { code: 'Z08', name: "Women and Children's Hospital Adelaide Site" },
  });

  if (getZero2DeploymentProfile() !== 'CUSTOMER') {
    await prisma.site.upsert({
      where: { code: 'PYTEST' },
      update: { name: 'Pytest Generated Site' },
      create: { code: 'PYTEST', name: 'Pytest Generated Site' },
    });
  }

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

  await seedDefaultConfiguration();

  console.log('Seed complete. Customer deployments contain no generated demo accounts.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => prisma.$disconnect());
