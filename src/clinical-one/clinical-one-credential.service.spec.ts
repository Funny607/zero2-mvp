import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ServiceUnavailableException } from '@nestjs/common';
import { ClinicalOneCredentialService } from './clinical-one-credential.service';

const ENVIRONMENT_KEYS = [
  'C1_ADMIN_CREDENTIALS_ENABLED',
  'C1_ADMIN_CREDENTIAL_STORE',
  'C1_CREDENTIAL_FILE',
  'C1_CREDENTIAL_DISCOVERY_PATHS',
  'CLINICAL_ONE_CLIENT_ID',
  'CLINICAL_ONE_CLIENT_SECRET',
] as const;

describe('ClinicalOneCredentialService', () => {
  let sandbox: string;
  let originalEnvironment: Record<string, string | undefined>;
  let prisma: { auditLog: { create: jest.Mock } };

  beforeEach(async () => {
    sandbox = await mkdtemp(join(tmpdir(), 'zero2-admin-credentials-'));
    originalEnvironment = Object.fromEntries(
      ENVIRONMENT_KEYS.map((key) => [key, process.env[key]]),
    );
    for (const key of ENVIRONMENT_KEYS) delete process.env[key];
    prisma = { auditLog: { create: jest.fn().mockResolvedValue({}) } };
  });

  afterEach(async () => {
    for (const key of ENVIRONMENT_KEYS) {
      const value = originalEnvironment[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(sandbox, { recursive: true, force: true });
  });

  it('keeps mutation disabled until server configuration enables it', async () => {
    process.env.C1_ADMIN_CREDENTIAL_STORE = join(sandbox, 'runtime', 'clinical_one.json');
    const service = new ClinicalOneCredentialService(prisma as any);

    await expect(
      service.configure(
        { clientId: 'client-id', clientSecret: 'client-secret' },
        { id: 'admin-1' } as any,
      ),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect((await service.status()).featureEnabled).toBe(false);
  });

  it('reports an explicitly selected credential file using the runtime resolver', async () => {
    const explicitFile = join(sandbox, 'operator', 'clinical_one.json');
    await mkdir(join(sandbox, 'operator'), { recursive: true });
    await writeFile(explicitFile, JSON.stringify({
      clientId: 'explicit-file-client',
      clientSecret: 'explicit-file-secret',
    }), 'utf8');
    process.env.C1_CREDENTIAL_FILE = explicitFile;
    process.env.C1_ADMIN_CREDENTIAL_STORE = join(sandbox, 'runtime', 'clinical_one.json');
    const service = new ClinicalOneCredentialService(prisma as any);

    const result = await service.status();

    expect(result.configured).toBe(true);
    expect(result.source).toBe('EXPLICIT_FILE');
    expect(result.maskedClientId).toContain('expl');
    expect(result.runtimeFileSelected).toBe(false);
    expect(JSON.stringify(result)).not.toContain('explicit-file-secret');
  });

  it('writes a restrictive runtime file without returning or auditing the secret', async () => {
    const store = join(sandbox, 'runtime', 'clinical_one.json');
    process.env.C1_ADMIN_CREDENTIALS_ENABLED = 'true';
    process.env.C1_ADMIN_CREDENTIAL_STORE = store;
    process.env.C1_CREDENTIAL_FILE = store;
    const service = new ClinicalOneCredentialService(prisma as any);
    const secret = 'DO-NOT-RETURN-OR-AUDIT';

    const result = await service.configure(
      { clientId: 'administrator-client-id', clientSecret: secret },
      { id: 'admin-1' } as any,
    );

    expect(result.configured).toBe(true);
    expect(result.runtimeFileSelected).toBe(true);
    expect(JSON.stringify(result)).not.toContain(secret);
    expect(JSON.stringify(prisma.auditLog.create.mock.calls)).not.toContain(secret);
    expect(JSON.parse(await readFile(store, 'utf8'))).toEqual({
      clientId: 'administrator-client-id',
      clientSecret: secret,
    });
    const installedFile = await stat(store);
    expect(installedFile.isFile()).toBe(true);
    // Windows reports synthesized POSIX mode bits for NTFS files. The
    // production Docker/Linux runtime and Linux CI still enforce and verify
    // the exact owner-only 0600 permission created by the service.
    if (process.platform !== 'win32') {
      expect(installedFile.mode & 0o777).toBe(0o600);
    }
  });

  it('discovers an exact configured candidate and installs it into the runtime store', async () => {
    const source = join(sandbox, 'project-copy', 'clinical_one.json');
    const store = join(sandbox, 'runtime', 'clinical_one.json');
    await mkdir(join(sandbox, 'project-copy'), { recursive: true });
    await writeFile(
      source,
      JSON.stringify({ clientId: 'discovered-client', clientSecret: 'discovered-secret' }),
      'utf8',
    );
    process.env.C1_ADMIN_CREDENTIALS_ENABLED = 'true';
    process.env.C1_ADMIN_CREDENTIAL_STORE = store;
    process.env.C1_CREDENTIAL_FILE = store;
    process.env.C1_CREDENTIAL_DISCOVERY_PATHS = source;
    const service = new ClinicalOneCredentialService(prisma as any);

    const result = await service.discover({ id: 'admin-1' } as any);

    expect(result.discovered).toBe(true);
    expect(result.sourceFileName).toBe('clinical_one.json');
    expect(JSON.stringify(result)).not.toContain('discovered-secret');
    expect(JSON.parse(await readFile(store, 'utf8')).clientId).toBe(
      'discovered-client',
    );
  });
});
