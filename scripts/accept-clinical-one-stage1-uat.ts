import { readFile, stat, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  buildClinicalOneUatAcceptance,
  ClinicalOneUatAcceptanceError,
  clinicalOneUatDocumentFingerprint,
} from '../src/clinical-one/clinical-one-uat-acceptance';
import { CLINICAL_ONE_UAT_ACCEPTANCE_DIRECTORY } from '../src/clinical-one/clinical-one-uat-acceptance.provider';

const ACKNOWLEDGEMENT = 'ACCEPT_ZERO2_CUSTOMER_AUTHORISED_LIVE_SYNC';
const MAX_REPORT_BYTES = 1024 * 1024;

class AcceptanceCliError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = 'AcceptanceCliError';
  }
}

interface Arguments {
  reportPath: string;
  acceptanceId: string;
  acceptedBy: string;
  acknowledgement: string;
}

function fail(code: string): never {
  throw new AcceptanceCliError(code);
}

function nextValue(values: string[], index: number, code: string): string {
  const value = values[index + 1]?.trim();
  if (!value || value.startsWith('--')) return fail(code);
  return value;
}

function parseArguments(values: string[]): Arguments {
  const parsed: Partial<Arguments> = {};
  for (let index = 0; index < values.length; index += 1) {
    const argument = values[index];
    if (argument === '--report') {
      if (parsed.reportPath) fail('REPORT_DUPLICATE');
      parsed.reportPath = nextValue(values, index, 'REPORT_REQUIRED');
      index += 1;
    } else if (argument === '--acceptance-id') {
      if (parsed.acceptanceId) fail('ACCEPTANCE_ID_DUPLICATE');
      parsed.acceptanceId = nextValue(
        values,
        index,
        'ACCEPTANCE_ID_REQUIRED',
      );
      index += 1;
    } else if (argument === '--accepted-by') {
      if (parsed.acceptedBy) fail('ACCEPTED_BY_DUPLICATE');
      parsed.acceptedBy = nextValue(values, index, 'ACCEPTED_BY_REQUIRED');
      index += 1;
    } else if (argument === '--acknowledge') {
      if (parsed.acknowledgement) fail('ACKNOWLEDGEMENT_DUPLICATE');
      parsed.acknowledgement = nextValue(
        values,
        index,
        'ACKNOWLEDGEMENT_REQUIRED',
      );
      index += 1;
    } else {
      fail('ARGUMENT_UNKNOWN');
    }
  }
  if (
    !parsed.reportPath ||
    !parsed.acceptanceId ||
    !parsed.acceptedBy ||
    !parsed.acknowledgement
  ) {
    fail('ARGUMENT_REQUIRED');
  }
  return parsed as Arguments;
}

async function main(): Promise<void> {
  const args = parseArguments(process.argv.slice(2));
  if (args.acknowledgement !== ACKNOWLEDGEMENT) {
    fail('EXPLICIT_ACCEPTANCE_ACKNOWLEDGEMENT_REQUIRED');
  }

  const reportPath = resolve(process.cwd(), args.reportPath);
  const metadata = await stat(reportPath);
  if (!metadata.isFile() || metadata.size < 2 || metadata.size > MAX_REPORT_BYTES) {
    fail('REPORT_FILE_INVALID');
  }
  const reportRaw = await readFile(reportPath, 'utf8');
  let report: unknown;
  try {
    report = JSON.parse(reportRaw);
  } catch {
    fail('REPORT_JSON_INVALID');
  }

  const document = buildClinicalOneUatAcceptance(report, {
    acceptanceId: args.acceptanceId,
    acceptedBy: args.acceptedBy,
  });
  const fingerprint = clinicalOneUatDocumentFingerprint(document);
  const outputPath = resolve(
    CLINICAL_ONE_UAT_ACCEPTANCE_DIRECTORY,
    `${document.acceptanceId}.json`,
  );
  try {
    await writeFile(outputPath, `${JSON.stringify(document, null, 2)}\n`, {
      encoding: 'utf8',
      flag: 'wx',
      mode: 0o600,
    });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    fail(code === 'EEXIST' ? 'ACCEPTANCE_ALREADY_EXISTS' : 'ACCEPTANCE_WRITE_FAILED');
  }

  process.stdout.write(
    `${JSON.stringify(
      {
        outcome: 'ACCEPTED',
        acceptanceId: document.acceptanceId,
        acceptanceFingerprint: fingerprint,
        reportFingerprint: document.evidence.reportFingerprint,
        authorizations: document.authorizations,
        nextConfiguration: {
          C1_SYNC_UAT_ACCEPTANCE_ID: document.acceptanceId,
          C1_SYNC_UAT_ACCEPTANCE_FINGERPRINT: fingerprint,
        },
      },
      null,
      2,
    )}\n`,
  );
}

void main().catch((error: unknown) => {
  const code =
    error instanceof AcceptanceCliError
      ? error.code
      : error instanceof ClinicalOneUatAcceptanceError
        ? error.code
      : error instanceof Error && /^[A-Z0-9_]{1,120}$/.test(error.message)
        ? error.message
        : 'UAT_ACCEPTANCE_FAILED';
  process.stderr.write(`${JSON.stringify({ outcome: 'REJECTED', code })}\n`);
  process.exitCode = 2;
});
