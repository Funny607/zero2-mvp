import { resolve } from 'path';
import { ClinicalOneClient, ClinicalOneResponseSchemaObservation } from '../src/clinical-one/clinical-one.client';
import {
  runClinicalOneContractProbe,
  safeClinicalOneProbeError,
} from '../src/clinical-one/clinical-one-contract-probe';
import { loadClinicalOneConfig } from '../src/clinical-one/clinical-one.config';
import {
  clinicalOneMappingAssociationVisitIds,
  clinicalOneMappingFingerprint,
  clinicalOneMappingItemIds,
  loadClinicalOneMappingFile,
} from '../src/clinical-one/clinical-one-mapping';
import {
  ClinicalOneEventFilter,
  DOCUMENTED_EVENT_FILTERS,
  ZERO2_NEW_SUBJECT_EVENTS,
} from '../src/clinical-one/clinical-one.types';

const REQUIRED_ENVIRONMENT = [
  'CLINICAL_ONE_DOMAIN',
  'CLINICAL_ONE_STUDY_ID',
  'CLINICAL_ONE_MODE',
  'CLINICAL_ONE_TOKEN_URL',
  'CLINICAL_ONE_SCOPE',
  'CLINICAL_ONE_CLIENT_ID',
  'CLINICAL_ONE_CLIENT_SECRET',
] as const;

const DEFAULT_EVENTS: ClinicalOneEventFilter[] = [
  'Enrolled',
  'New',
  'Screened',
  'DataElement_Change',
  'Visit_Complete',
];

const ALL_EVENTS = new Set<string>([
  ...DOCUMENTED_EVENT_FILTERS,
  ...ZERO2_NEW_SUBJECT_EVENTS,
]);

class ProbeCliError extends Error {
  constructor(
    readonly code: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(code);
    this.name = 'ProbeCliError';
  }
}

function parseUtcEnvironment(name: string): Date {
  const raw = process.env[name]?.trim();
  if (!raw || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(raw)) {
    throw new ProbeCliError('INVALID_UTC_WINDOW', { variable: name });
  }
  const value = new Date(raw);
  if (Number.isNaN(value.getTime())) {
    throw new ProbeCliError('INVALID_UTC_WINDOW', { variable: name });
  }
  return value;
}

function parseEvents(): ClinicalOneEventFilter[] {
  const raw = process.env.C1_PROBE_EVENTS?.trim();
  if (!raw) return DEFAULT_EVENTS;
  const events = [...new Set(raw.split(',').map((value) => value.trim()).filter(Boolean))];
  if (events.length === 0 || events.some((event) => !ALL_EVENTS.has(event))) {
    throw new ProbeCliError('INVALID_EVENT_FILTERS');
  }
  return events as ClinicalOneEventFilter[];
}

function mappingVersion(): string {
  const value = (
    process.env.C1_PROBE_MAPPING_VERSION ?? process.env.C1_SYNC_MAPPING_VERSION
  )?.trim();
  if (!value || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/.test(value)) {
    throw new ProbeCliError('INVALID_MAPPING_VERSION');
  }
  return value;
}

function writeFatal(error: unknown): void {
  const body =
    error instanceof ProbeCliError
      ? { outcome: 'FAILED', error: { kind: 'CONFIG', code: error.code, ...error.details } }
      : { outcome: 'FAILED', error: safeClinicalOneProbeError(error) };
  process.stderr.write(`${JSON.stringify(body, null, 2)}\n`);
  process.exitCode = 1;
}

async function main(): Promise<void> {
  if (process.env.C1_PROBE_ACKNOWLEDGE_READ_ONLY_TEST !== 'YES') {
    throw new ProbeCliError('READ_ONLY_TEST_ACKNOWLEDGEMENT_REQUIRED');
  }
  const missingEnvironment = REQUIRED_ENVIRONMENT.filter(
    (name) => !process.env[name]?.trim(),
  );
  if (missingEnvironment.length > 0) {
    throw new ProbeCliError('MISSING_ENVIRONMENT', { variables: missingEnvironment });
  }

  const config = loadClinicalOneConfig(process.env);
  if (config.mode !== 'test') {
    throw new ProbeCliError('TEST_MODE_REQUIRED');
  }
  const version = mappingVersion();
  const mapping = await loadClinicalOneMappingFile(
    resolve(process.cwd(), 'config', 'clinical-one', `${version}.json`),
  );
  if (mapping.studyId !== config.studyId || mapping.mode !== config.mode) {
    throw new ProbeCliError('MAPPING_CONTEXT_MISMATCH');
  }

  const responseSchemas: ClinicalOneResponseSchemaObservation[] = [];
  const client = new ClinicalOneClient(config, {
    observeResponseSchema: (observation) => responseSchemas.push(observation),
  });
  const report = await runClinicalOneContractProbe(client, {
    startDate: parseUtcEnvironment('C1_PROBE_START_UTC'),
    endDate: parseUtcEnvironment('C1_PROBE_END_UTC'),
    events: parseEvents(),
    subjectId: process.env.C1_PROBE_SUBJECT_ID?.trim() || undefined,
    itemIds: clinicalOneMappingItemIds(mapping),
    associationEventIds: clinicalOneMappingAssociationVisitIds(mapping),
    expectedStudyVersions: mapping.studyVersions,
    mappingVersion: mapping.mappingVersion,
    mappingStatus: mapping.status,
    mappingFingerprint: clinicalOneMappingFingerprint(mapping),
    responseSchemas,
  });
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  if (report.overall === 'FAILED') process.exitCode = 2;
}

void main().catch(writeFatal);
