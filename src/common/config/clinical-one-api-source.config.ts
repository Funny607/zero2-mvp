import { ClinicalOneConfigError } from '../../clinical-one/clinical-one.errors';

export function isClinicalOneApiSyncEnabled(
  environment: NodeJS.ProcessEnv = process.env,
): boolean {
  const raw = environment.C1_API_SYNC_ENABLED?.trim().toLowerCase();
  if (!raw || raw === 'false') return false;
  if (raw === 'true') return true;
  throw new ClinicalOneConfigError(
    'C1_API_SYNC_ENABLED must be true or false',
  );
}
