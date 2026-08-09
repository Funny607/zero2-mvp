const ORACLE_ID_PATTERN = /^[A-F0-9]{32}$/;
const SUBJECT_NUMBER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,99}$/;

export class ClinicalOneProbeSubjectSelectionError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = 'ClinicalOneProbeSubjectSelectionError';
  }
}

interface SubjectSelectionEnvironment {
  C1_PROBE_SUBJECT_ID?: string;
  C1_PROBE_SUBJECT_NUMBER?: string;
}

interface ExactSubjectLookup {
  findSubjectIdByExactNumber(subjectNumber: string): Promise<string | null>;
}

export async function resolveClinicalOneProbeSubjectId(
  environment: SubjectSelectionEnvironment,
  client: ExactSubjectLookup,
): Promise<string | undefined> {
  const subjectId = environment.C1_PROBE_SUBJECT_ID?.trim() || undefined;
  const subjectNumber =
    environment.C1_PROBE_SUBJECT_NUMBER?.trim() || undefined;

  if (subjectId && subjectNumber) {
    throw new ClinicalOneProbeSubjectSelectionError(
      'SUBJECT_SELECTOR_AMBIGUOUS',
    );
  }
  if (subjectId) {
    if (!ORACLE_ID_PATTERN.test(subjectId)) {
      throw new ClinicalOneProbeSubjectSelectionError('SUBJECT_ID_INVALID');
    }
    return subjectId;
  }
  if (!subjectNumber) return undefined;
  if (!SUBJECT_NUMBER_PATTERN.test(subjectNumber)) {
    throw new ClinicalOneProbeSubjectSelectionError('SUBJECT_NUMBER_INVALID');
  }

  const resolvedSubjectId = await client.findSubjectIdByExactNumber(subjectNumber);
  if (!resolvedSubjectId) {
    throw new ClinicalOneProbeSubjectSelectionError('SUBJECT_NUMBER_NOT_FOUND');
  }
  if (!ORACLE_ID_PATTERN.test(resolvedSubjectId)) {
    throw new ClinicalOneProbeSubjectSelectionError(
      'RESOLVED_SUBJECT_ID_INVALID',
    );
  }
  return resolvedSubjectId;
}
