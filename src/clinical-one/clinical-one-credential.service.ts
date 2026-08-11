import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { chmod, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import {
  basename,
  dirname,
  isAbsolute,
  relative,
  resolve,
  sep,
} from 'node:path';
import { ConfigureClinicalOneCredentialsDto } from '../common/dto/clinical-one-credentials.dto';
import { RequestUser } from '../common/types/request-user.type';
import { PrismaService } from '../prisma.service';
import { Prisma } from '@prisma/client';
import {
  ClinicalOneProbeCredentialError,
  ClinicalOneProbeCredentials,
  loadClinicalOneProbeCredentialFile,
} from './clinical-one-probe-credentials';

const CREDENTIAL_ENTITY_ID = 'clinical-one-runtime-credentials';

function isInsideDirectory(directory: string, candidate: string): boolean {
  const pathFromDirectory = relative(directory, candidate);
  return (
    pathFromDirectory === '' ||
    (!isAbsolute(pathFromDirectory) &&
      pathFromDirectory !== '..' &&
      !pathFromDirectory.startsWith(`..${sep}`))
  );
}

function maskClientId(clientId: string): string {
  if (clientId.length <= 8) return '*'.repeat(Math.max(clientId.length, 4));
  return `${clientId.slice(0, 4)}${'*'.repeat(8)}${clientId.slice(-4)}`;
}

function credentialFingerprint(clientId: string): string {
  return createHash('sha256').update(clientId, 'utf8').digest('hex').slice(0, 16);
}

function containsControlCharacter(value: string): boolean {
  return [...value].some((character) => {
    const code = character.charCodeAt(0);
    return code <= 31 || code === 127;
  });
}

@Injectable()
export class ClinicalOneCredentialService {
  constructor(private readonly prisma: PrismaService) {}

  async status() {
    const featureEnabled = this.featureEnabled();
    const environmentClientId = process.env.CLINICAL_ONE_CLIENT_ID?.trim() ?? '';
    const environmentClientSecret =
      process.env.CLINICAL_ONE_CLIENT_SECRET?.trim() ?? '';
    const environmentConfigured = Boolean(
      environmentClientId && environmentClientSecret,
    );
    const storePath = this.storePath();
    const selectedCredentialFile = process.env.C1_CREDENTIAL_FILE?.trim();

    let storedCredentials: ClinicalOneProbeCredentials | null = null;
    let storedFileState: 'AVAILABLE' | 'MISSING' | 'INVALID' = 'MISSING';
    try {
      storedCredentials = await loadClinicalOneProbeCredentialFile({
        repositoryRoot: process.cwd(),
        credentialPath: storePath,
        allowInsideRepository: true,
      });
      storedFileState = 'AVAILABLE';
    } catch (error) {
      if (
        !(
          error instanceof ClinicalOneProbeCredentialError &&
          error.code === 'CREDENTIAL_FILE_NOT_FOUND'
        )
      ) {
        storedFileState = 'INVALID';
      }
    }

    const configured = environmentConfigured || storedCredentials != null;
    const clientId = environmentConfigured
      ? environmentClientId
      : storedCredentials?.clientId ?? '';
    const effectiveRuntimeFile =
      selectedCredentialFile ||
      (!environmentConfigured && featureEnabled ? storePath : '');
    const runtimeFileSelected = Boolean(
      effectiveRuntimeFile &&
        resolve(process.cwd(), effectiveRuntimeFile) === storePath,
    );

    return {
      featureEnabled,
      configured,
      source: environmentConfigured
        ? 'ENVIRONMENT'
        : storedCredentials
          ? 'ADMIN_RUNTIME_FILE'
          : null,
      maskedClientId: clientId ? maskClientId(clientId) : null,
      credentialFingerprint: clientId
        ? credentialFingerprint(clientId)
        : null,
      storedFileState,
      runtimeFileSelected,
      discovery: {
        enabled: featureEnabled,
        candidateCount: this.discoveryCandidates().length,
        scopes: ['PROJECT_DIRECTORY', 'PROJECT_PARENT', 'CONFIGURED_PATHS'],
      },
      safeguards: {
        secretReturned: false,
        secretAudited: false,
        enablesApiSync: false,
        enablesAutomaticSchedule: false,
        productionSyncEnabled: false,
      },
    };
  }

  async configure(
    dto: ConfigureClinicalOneCredentialsDto,
    user: RequestUser,
  ) {
    this.assertFeatureEnabled();
    this.assertNoEnvironmentCredentialConflict();
    const credentials = this.validateCredentials(dto);
    await this.install(credentials);
    await this.audit(user, 'C1_CREDENTIALS_CONFIGURED', {
      source: 'ADMIN_MANUAL_ENTRY',
      credentialFingerprint: credentialFingerprint(credentials.clientId),
    });
    return this.status();
  }

  async discover(user: RequestUser) {
    this.assertFeatureEnabled();
    this.assertNoEnvironmentCredentialConflict();

    const candidates = this.discoveryCandidates();
    for (const candidate of candidates) {
      try {
        const credentials = await loadClinicalOneProbeCredentialFile({
          repositoryRoot: process.cwd(),
          credentialPath: candidate,
          allowInsideRepository: true,
        });
        await this.install(credentials);
        const scope = this.discoveryScope(candidate);
        await this.audit(user, 'C1_CREDENTIALS_DISCOVERED', {
          source: scope,
          sourceFileName: basename(candidate),
          credentialFingerprint: credentialFingerprint(credentials.clientId),
        });
        return {
          ...(await this.status()),
          discovered: true,
          discoveredFrom: scope,
          sourceFileName: basename(candidate),
        };
      } catch (error) {
        if (error instanceof ClinicalOneProbeCredentialError) continue;
        throw error;
      }
    }

    throw new NotFoundException(
      'No valid Clinical One credential file was found in the configured project or parent candidates',
    );
  }

  async clear(user: RequestUser) {
    this.assertFeatureEnabled();
    this.assertNoEnvironmentCredentialConflict();
    await rm(this.storePath(), { force: true });
    await this.audit(user, 'C1_CREDENTIALS_REMOVED', {
      source: 'ADMIN_RUNTIME_FILE',
      removed: true,
    });
    return this.status();
  }

  private featureEnabled(): boolean {
    return process.env.C1_ADMIN_CREDENTIALS_ENABLED?.trim() === 'true';
  }

  private assertFeatureEnabled(): void {
    if (!this.featureEnabled()) {
      throw new ServiceUnavailableException(
        'Clinical One administrator credential management is disabled by server configuration',
      );
    }
  }

  private assertNoEnvironmentCredentialConflict(): void {
    const clientId = process.env.CLINICAL_ONE_CLIENT_ID?.trim() ?? '';
    const clientSecret = process.env.CLINICAL_ONE_CLIENT_SECRET?.trim() ?? '';
    if (clientId || clientSecret) {
      throw new BadRequestException(
        'Environment credentials must be removed before administrator-managed credentials can be changed',
      );
    }
  }

  private validateCredentials(
    dto: ConfigureClinicalOneCredentialsDto,
  ): ClinicalOneProbeCredentials {
    const clientId = dto.clientId;
    const clientSecret = dto.clientSecret;
    if (
      !clientId ||
      !clientSecret ||
      clientId !== clientId.trim() ||
      clientSecret !== clientSecret.trim() ||
      containsControlCharacter(clientId) ||
      containsControlCharacter(clientSecret)
    ) {
      throw new BadRequestException(
        'Clinical One client ID and secret must be non-empty and cannot contain surrounding whitespace or control characters',
      );
    }
    return { clientId, clientSecret };
  }

  private storePath(): string {
    const configured = process.env.C1_ADMIN_CREDENTIAL_STORE?.trim();
    const candidate = resolve(
      process.cwd(),
      configured || '../zero2-runtime-secrets/clinical_one.json',
    );
    if (isInsideDirectory(resolve(process.cwd()), candidate)) {
      throw new ServiceUnavailableException(
        'C1_ADMIN_CREDENTIAL_STORE must resolve outside the project directory',
      );
    }
    return candidate;
  }

  private discoveryCandidates(): string[] {
    const configured = (process.env.C1_CREDENTIAL_DISCOVERY_PATHS ?? '')
      .split('|')
      .map((value) => value.trim())
      .filter(Boolean);
    const defaults = [
      resolve(process.cwd(), 'clinical_one.json'),
      resolve(process.cwd(), 'config', 'clinical_one.json'),
      resolve(process.cwd(), '..', 'clinical_one.json'),
    ];
    const selected = process.env.C1_CREDENTIAL_FILE?.trim();
    const values = [
      ...configured.map((value) => resolve(process.cwd(), value)),
      ...defaults,
      ...(selected ? [resolve(process.cwd(), selected)] : []),
    ];
    return [...new Set(values)].filter((value) => value !== this.storePath());
  }

  private discoveryScope(candidate: string): string {
    const project = resolve(process.cwd());
    if (isInsideDirectory(project, candidate)) return 'PROJECT_DIRECTORY';
    if (isInsideDirectory(resolve(project, '..'), candidate)) {
      return 'PROJECT_PARENT';
    }
    return 'CONFIGURED_PATH';
  }

  private async install(credentials: ClinicalOneProbeCredentials): Promise<void> {
    const destination = this.storePath();
    const directory = dirname(destination);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const temporary = resolve(
      directory,
      `.clinical-one-${process.pid}-${randomUUID()}.tmp`,
    );
    try {
      await writeFile(temporary, `${JSON.stringify(credentials)}\n`, {
        encoding: 'utf8',
        flag: 'wx',
        mode: 0o600,
      });
      await chmod(temporary, 0o600);
      await rename(temporary, destination);
      await chmod(destination, 0o600);
    } finally {
      await rm(temporary, { force: true });
    }
  }

  private audit(
    user: RequestUser,
    action: string,
    afterJson: Record<string, unknown>,
  ) {
    return this.prisma.auditLog.create({
      data: {
        actorUserId: user.id,
        action,
        entityType: 'ClinicalOneCredential',
        entityId: CREDENTIAL_ENTITY_ID,
        afterJson: JSON.parse(
          JSON.stringify(afterJson),
        ) as Prisma.InputJsonValue,
        reason:
          'Administrator changed the runtime credential source; no secret value was recorded',
      },
    });
  }
}
