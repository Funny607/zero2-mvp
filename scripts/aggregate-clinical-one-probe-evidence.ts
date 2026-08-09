import { readFile, writeFile } from 'fs/promises';
import { resolve } from 'path';
import {
  aggregateClinicalOneProbeEvidence,
  ClinicalOneProbeEvidenceError,
} from '../src/clinical-one/clinical-one-probe-evidence-aggregator';
import {
  clinicalOneMappingFingerprint,
  loadClinicalOneMappingFile,
} from '../src/clinical-one/clinical-one-mapping';

const DEFAULT_SOURCE_MAPPING = 'zero2-test-stage1-1.0.0.37-v2';
const DEFAULT_SUCCESSOR_MAPPING = 'zero2-test-stage1-1.0.0.37-v3';
const VERSION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/;

class EvidenceCliError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = 'EvidenceCliError';
  }
}

interface Arguments {
  inputs: string[];
  output?: string;
  evidenceId?: string;
  generatedAt?: string;
  sourceMappingVersion: string;
  successorMappingVersion: string;
}

function fail(code: string): never {
  throw new EvidenceCliError(code);
}

function nextValue(values: string[], index: number, code: string): string {
  const value = values[index + 1]?.trim();
  if (!value || value.startsWith('--')) return fail(code);
  return value;
}

function parseArguments(values: string[]): Arguments {
  const result: Arguments = {
    inputs: [],
    sourceMappingVersion: DEFAULT_SOURCE_MAPPING,
    successorMappingVersion: DEFAULT_SUCCESSOR_MAPPING,
  };
  for (let index = 0; index < values.length; index += 1) {
    const argument = values[index];
    if (argument === '--input') {
      result.inputs.push(nextValue(values, index, 'INPUT_REQUIRED'));
      index += 1;
    } else if (argument === '--output') {
      if (result.output) fail('OUTPUT_DUPLICATE');
      result.output = nextValue(values, index, 'OUTPUT_REQUIRED');
      index += 1;
    } else if (argument === '--evidence-id') {
      result.evidenceId = nextValue(values, index, 'EVIDENCE_ID_REQUIRED');
      index += 1;
    } else if (argument === '--generated-at') {
      result.generatedAt = nextValue(values, index, 'GENERATED_AT_REQUIRED');
      index += 1;
    } else if (argument === '--source-mapping-version') {
      result.sourceMappingVersion = nextValue(
        values,
        index,
        'SOURCE_MAPPING_REQUIRED',
      );
      index += 1;
    } else if (argument === '--successor-mapping-version') {
      result.successorMappingVersion = nextValue(
        values,
        index,
        'SUCCESSOR_MAPPING_REQUIRED',
      );
      index += 1;
    } else {
      fail('ARGUMENT_UNKNOWN');
    }
  }
  if (result.inputs.length === 0 || result.inputs.length > 20) {
    fail('INPUT_COUNT');
  }
  if (
    !VERSION_PATTERN.test(result.sourceMappingVersion) ||
    !VERSION_PATTERN.test(result.successorMappingVersion)
  ) {
    fail('MAPPING_VERSION_INVALID');
  }
  return result;
}

async function main(): Promise<void> {
  const args = parseArguments(process.argv.slice(2));
  const root = process.cwd();
  const sourceMapping = await loadClinicalOneMappingFile(
    resolve(root, 'config', 'clinical-one', `${args.sourceMappingVersion}.json`),
  );
  const successorMapping = await loadClinicalOneMappingFile(
    resolve(
      root,
      'config',
      'clinical-one',
      `${args.successorMappingVersion}.json`,
    ),
  );
  const inputPaths = args.inputs.map((input) => resolve(input));
  const outputPath = args.output ? resolve(args.output) : undefined;
  if (outputPath && inputPaths.includes(outputPath)) {
    fail('OUTPUT_OVERLAPS_INPUT');
  }
  let documents: Buffer[];
  try {
    documents = await Promise.all(inputPaths.map((input) => readFile(input)));
  } catch {
    fail('INPUT_READ_FAILED');
  }
  const generatedAt = args.generatedAt ?? new Date().toISOString();
  const dateStamp = generatedAt.slice(0, 10).replaceAll('-', '');
  const evidence = aggregateClinicalOneProbeEvidence(documents, {
    evidenceId:
      args.evidenceId ??
      `${sourceMapping.mappingVersion}-multi-probe-${dateStamp}`,
    generatedAt,
    sourceMapping,
    sourceMappingFingerprint: clinicalOneMappingFingerprint(sourceMapping),
    successorMapping,
    successorMappingFingerprint: clinicalOneMappingFingerprint(successorMapping),
  });
  const serialized = `${JSON.stringify(evidence, null, 2)}\n`;
  if (outputPath) {
    try {
      await writeFile(outputPath, serialized, { encoding: 'utf8', flag: 'wx' });
    } catch {
      fail('OUTPUT_WRITE_FAILED');
    }
    process.stdout.write(
      `${JSON.stringify({ outcome: 'PASS', evidence: { schemaVersion: 2, uniqueReportCount: evidence.reportSetEvidence.uniqueReportCount, duplicateReportCount: evidence.reportSetEvidence.duplicateReportCount } }, null, 2)}\n`,
    );
  } else {
    process.stdout.write(serialized);
  }
}

void main().catch((error: unknown) => {
  const code =
    error instanceof EvidenceCliError ||
    error instanceof ClinicalOneProbeEvidenceError
      ? error.code
      : 'UNEXPECTED';
  process.stderr.write(
    `${JSON.stringify({ outcome: 'FAILED', error: { kind: 'CONFIG', code } }, null, 2)}\n`,
  );
  process.exitCode = 1;
});
