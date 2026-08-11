import { inspectClinicalOneUatAcceptance } from '../src/clinical-one/clinical-one-uat-acceptance.provider';

function acceptanceId(values: string[]): string {
  if (
    values.length !== 2 ||
    values[0] !== '--acceptance-id' ||
    !values[1]?.trim()
  ) {
    throw new Error('ACCEPTANCE_ID_REQUIRED');
  }
  return values[1].trim();
}

async function main(): Promise<void> {
  const inspected = await inspectClinicalOneUatAcceptance(
    acceptanceId(process.argv.slice(2)),
  );
  process.stdout.write(
    `${JSON.stringify(
      {
        outcome: 'VALID',
        acceptanceId: inspected.document.acceptanceId,
        acceptanceFingerprint: inspected.fingerprint,
        mappingVersion: inspected.document.mapping.mappingVersion,
        evidenceType: inspected.document.evidence.evidenceType,
        authorizations: inspected.document.authorizations,
      },
      null,
      2,
    )}\n`,
  );
}

void main().catch((error: unknown) => {
  const code =
    error instanceof Error && /^[A-Z0-9_]{1,120}$/.test(error.message)
      ? error.message
      : 'UAT_ACCEPTANCE_INVALID';
  process.stderr.write(`${JSON.stringify({ outcome: 'REJECTED', code })}\n`);
  process.exitCode = 2;
});
