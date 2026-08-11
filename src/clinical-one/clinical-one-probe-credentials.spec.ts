import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ClinicalOneProbeCredentialError,
  installClinicalOneProbeCredentials,
  loadClinicalOneProbeCredentialFile,
} from './clinical-one-probe-credentials';

describe('Clinical One probe credential file', () => {
  let sandbox: string;
  let repositoryRoot: string;
  let credentialPath: string;

  beforeEach(async () => {
    sandbox = await mkdtemp(join(tmpdir(), 'zero2-c1-probe-'));
    repositoryRoot = join(sandbox, 'zero2-mvp');
    credentialPath = join(sandbox, 'clinical_one.json');
    await mkdir(repositoryRoot);
  });

  afterEach(async () => {
    await rm(sandbox, { force: true, recursive: true });
  });

  it('loads the exact two-field file from outside the repository', async () => {
    await writeFile(
      credentialPath,
      JSON.stringify({ clientId: 'local-client-id', clientSecret: 'local-client-secret' }),
      'utf8',
    );

    await expect(
      loadClinicalOneProbeCredentialFile({ repositoryRoot }),
    ).resolves.toEqual({
      clientId: 'local-client-id',
      clientSecret: 'local-client-secret',
    });
  });

  it('installs external credentials only when the environment pair is absent', async () => {
    await writeFile(
      credentialPath,
      JSON.stringify({ clientId: 'file-client-id', clientSecret: 'file-client-secret' }),
      'utf8',
    );
    const environment: NodeJS.ProcessEnv = {
      CLINICAL_ONE_CLIENT_ID: '',
      CLINICAL_ONE_CLIENT_SECRET: '',
    };

    await expect(
      installClinicalOneProbeCredentials(environment, { repositoryRoot }),
    ).resolves.toBe('EXTERNAL_JSON');
    expect(environment.CLINICAL_ONE_CLIENT_ID).toBe('file-client-id');
    expect(environment.CLINICAL_ONE_CLIENT_SECRET).toBe('file-client-secret');
  });

  it('retains backwards-compatible environment credentials without opening the file', async () => {
    const environment: NodeJS.ProcessEnv = {
      CLINICAL_ONE_CLIENT_ID: 'environment-client-id',
      CLINICAL_ONE_CLIENT_SECRET: 'environment-client-secret',
    };

    await expect(
      installClinicalOneProbeCredentials(environment, { repositoryRoot }),
    ).resolves.toBe('ENVIRONMENT');
  });

  it.each([
    [{ clientId: 'id-only' }, 'CREDENTIAL_FILE_SCHEMA_INVALID'],
    [
      { clientId: 'id', clientSecret: 'secret', unexpected: true },
      'CREDENTIAL_FILE_SCHEMA_INVALID',
    ],
    [
      { clientId: ' id-with-space', clientSecret: 'secret' },
      'CREDENTIAL_FILE_SCHEMA_INVALID',
    ],
  ])('rejects unsafe credential schema %#', async (contents, code) => {
    await writeFile(credentialPath, JSON.stringify(contents), 'utf8');

    await expect(
      loadClinicalOneProbeCredentialFile({ repositoryRoot }),
    ).rejects.toMatchObject({ code });
  });

  it('rejects a credential file located inside the repository', async () => {
    const insidePath = join(repositoryRoot, 'clinical_one.json');
    await writeFile(
      insidePath,
      JSON.stringify({ clientId: 'id', clientSecret: 'secret' }),
      'utf8',
    );

    await expect(
      loadClinicalOneProbeCredentialFile({
        repositoryRoot,
        credentialPath: insidePath,
      }),
    ).rejects.toMatchObject({
      code: 'CREDENTIAL_FILE_INSIDE_REPOSITORY',
    });
  });

  it('allows an administrator discovery flow to validate an inside-repository candidate without using it in place', async () => {
    const insidePath = join(repositoryRoot, 'clinical_one.json');
    await writeFile(
      insidePath,
      JSON.stringify({ clientId: 'id', clientSecret: 'secret' }),
      'utf8',
    );

    await expect(
      loadClinicalOneProbeCredentialFile({
        repositoryRoot,
        credentialPath: insidePath,
        allowInsideRepository: true,
      }),
    ).resolves.toEqual({ clientId: 'id', clientSecret: 'secret' });
  });

  it('rejects incomplete or ambiguous environment credential sources', async () => {
    await expect(
      installClinicalOneProbeCredentials(
        { CLINICAL_ONE_CLIENT_ID: 'id-only' },
        { repositoryRoot },
      ),
    ).rejects.toMatchObject({ code: 'CREDENTIAL_ENV_INCOMPLETE' });

    await expect(
      installClinicalOneProbeCredentials(
        {
          CLINICAL_ONE_CLIENT_ID: 'id',
          CLINICAL_ONE_CLIENT_SECRET: 'secret',
          C1_CREDENTIAL_FILE: credentialPath,
        },
        { repositoryRoot },
      ),
    ).rejects.toMatchObject({ code: 'CREDENTIAL_SOURCE_CONFLICT' });
  });

  it('never includes credential values in parse errors', async () => {
    const secret = 'DO-NOT-PRINT-THIS-SECRET';
    await writeFile(
      credentialPath,
      JSON.stringify({ clientId: 'id', clientSecret: secret, extra: 'not-allowed' }),
      'utf8',
    );

    let error: unknown;
    try {
      await loadClinicalOneProbeCredentialFile({ repositoryRoot });
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(ClinicalOneProbeCredentialError);
    expect(String(error)).not.toContain(secret);
  });
});
