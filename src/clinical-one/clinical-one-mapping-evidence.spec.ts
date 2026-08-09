import { readFileSync } from 'fs';
import { join } from 'path';
import {
  clinicalOneMappingFingerprint,
  parseClinicalOneMappingDocument,
} from './clinical-one-mapping';

function readJson(...segments: string[]): any {
  return JSON.parse(readFileSync(join(process.cwd(), ...segments), 'utf8'));
}

describe('Clinical One sanitized probe evidence', () => {
  it('binds the PASS evidence to immutable predecessor and successor mappings', () => {
    const evidence = readJson(
      'config',
      'clinical-one',
      'evidence',
      'zero2-test-stage1-1.0.0.37-v1-probe-20260808.json',
    );
    const predecessor = parseClinicalOneMappingDocument(
      readJson(
        'config',
        'clinical-one',
        'zero2-test-stage1-1.0.0.37-v1.json',
      ),
    );
    const successor = parseClinicalOneMappingDocument(
      readJson(
        'config',
        'clinical-one',
        'zero2-test-stage1-1.0.0.37-v2.json',
      ),
    );

    expect(evidence).toMatchObject({
      sourceReportVersion: 2,
      overall: 'PASS',
      sourceMappingVersion: predecessor.mappingVersion,
      sourceMappingFingerprint: clinicalOneMappingFingerprint(predecessor),
      exactContextEvidence: {
        exactContextPairCount: 40,
        v2RowsWithoutExactContextPairCount: 0,
        v3ContextGroupsWithoutV2Count: 0,
        duplicateV2ContextGroupCount: 0,
        duplicateV3ContextGroupCount: 0,
        dateTimeValueUTCObservationCount: 8,
        exactValueMatchCounts: {
          v2ValueToV3Value: 40,
        },
      },
      verificationEvidence: {
        observedStatuses: ['NEVER_VERIFIED'],
        sufficientForActivation: false,
      },
      repeatAssociationEvidence: {
        mappedSourceAssociationCount: 8,
        unmappedSourceAssociationCount: 1,
        differentRepeatSequenceNumberCount: 7,
        sufficientForBusinessRuleApproval: false,
      },
      decisions: {
        successorMappingVersion: successor.mappingVersion,
        successorMappingFingerprint: clinicalOneMappingFingerprint(successor),
        successorStatus: 'DRAFT',
        successorActivationBlockers: successor.activationBlockers,
      },
    });
    expect(evidence.sourceCoverageEvidence.zeroCountSourceKeys).toHaveLength(11);
  });

  it('contains aggregate evidence only and no subject-level values', () => {
    const serialized = JSON.stringify(
      readJson(
        'config',
        'clinical-one',
        'evidence',
        'zero2-test-stage1-1.0.0.37-v1-probe-20260808.json',
      ),
    );

    expect(serialized).not.toMatch(/\b[A-F0-9]{32}\b/);
    for (const forbidden of [
      'Z08-',
      'subjectId',
      'subjectNumber',
      'screeningNumber',
      'siteId',
      'access_token',
      'clientSecret',
      'answerValue',
    ]) {
      expect(serialized).not.toContain(forbidden);
    }
  });

  it('binds deduplicated multi-probe evidence to the immutable v2-to-v3 transition', () => {
    const evidence = readJson(
      'config',
      'clinical-one',
      'evidence',
      'zero2-test-stage1-1.0.0.37-v2-multi-probe-20260808.json',
    );
    const predecessor = parseClinicalOneMappingDocument(
      readJson(
        'config',
        'clinical-one',
        'zero2-test-stage1-1.0.0.37-v2.json',
      ),
    );
    const successor = parseClinicalOneMappingDocument(
      readJson(
        'config',
        'clinical-one',
        'zero2-test-stage1-1.0.0.37-v3.json',
      ),
    );

    expect(evidence).toMatchObject({
      schemaVersion: 2,
      sourceReportVersion: 2,
      overall: 'PASS',
      sourceMappingVersion: predecessor.mappingVersion,
      sourceMappingFingerprint: clinicalOneMappingFingerprint(predecessor),
      reportSetEvidence: {
        inputDocumentCount: 3,
        parsedReportCount: 15,
        uniqueReportCount: 11,
        duplicateReportCount: 4,
        reportSetFingerprint: expect.stringMatching(/^[a-f0-9]{64}$/),
      },
      sourceCoverageEvidence: {
        configuredSourceCount: 25,
        observedSourceCount: 25,
        zeroCountSourceCount: 0,
        zeroCountSourceKeys: [],
        fullyCoveredReportCount: 1,
        totalObservationCount: 331,
        sufficientForTechnicalContract: true,
      },
      exactContextEvidence: {
        exactContextPairCount: 225,
        v2RowsWithoutExactContextPairCount: 0,
        v3ContextGroupsWithoutV2Count: 0,
        duplicateV2ContextGroupCount: 0,
        duplicateV3ContextGroupCount: 0,
        comparableV2V3ValuePairCount: 219,
        exactV2ValueToV3ValueMatchCount: 219,
        potentialValueMismatchCount: 0,
        nonComparableContextPairCount: 6,
      },
      verificationEvidence: {
        observedStatuses: ['NEVER_VERIFIED', 'VERIFIED'],
        verifiedMappedSourceKeys: ['registration_cohort'],
        sufficientForTechnicalContract: true,
      },
      repeatAssociationEvidence: {
        totalAssociationCount: 55,
        mappedSourceAssociationCount: 45,
        unmappedSourceAssociationCount: 10,
        equalRepeatSequenceNumberCount: 24,
        differentRepeatSequenceNumberCount: 31,
        sufficientForBusinessRuleApproval: false,
      },
      decisions: {
        resolvedBlockers: [
          'C1_VERIFICATION_BEHAVIOUR_PROBE_REQUIRED',
          'C1_ZERO_COUNT_SOURCE_COVERAGE_REVIEW_REQUIRED',
        ],
        successorMappingVersion: successor.mappingVersion,
        successorMappingFingerprint: clinicalOneMappingFingerprint(successor),
        successorStatus: 'DRAFT',
        successorActivationBlockers: successor.activationBlockers,
      },
    });
    expect(evidence.sourceCoverageEvidence.sources).toHaveLength(25);
  });

  it('keeps the multi-probe evidence free of report paths and subject-level data', () => {
    const serialized = JSON.stringify(
      readJson(
        'config',
        'clinical-one',
        'evidence',
        'zero2-test-stage1-1.0.0.37-v2-multi-probe-20260808.json',
      ),
    );

    expect(serialized).not.toMatch(/\b[A-F0-9]{32}\b/);
    for (const forbidden of [
      'Z08-',
      'subjectId',
      'subjectNumber',
      'screeningNumber',
      'siteId',
      'access_token',
      'clientSecret',
      'answerValue',
      '.txt',
      '/workspace',
      'C:\\Users',
    ]) {
      expect(serialized).not.toContain(forbidden);
    }
  });

  it('binds the business approval to immutable v3 and published v4', () => {
    const approval = readJson(
      'config',
      'clinical-one',
      'evidence',
      'zero2-test-stage1-1.0.0.37-v3-business-approval-20260808.json',
    );
    const technicalEvidence = readJson(
      'config',
      'clinical-one',
      'evidence',
      'zero2-test-stage1-1.0.0.37-v2-multi-probe-20260808.json',
    );
    const predecessor = parseClinicalOneMappingDocument(
      readJson(
        'config',
        'clinical-one',
        'zero2-test-stage1-1.0.0.37-v3.json',
      ),
    );
    const successor = parseClinicalOneMappingDocument(
      readJson(
        'config',
        'clinical-one',
        'zero2-test-stage1-1.0.0.37-v4.json',
      ),
    );

    expect(approval).toMatchObject({
      schemaVersion: 1,
      recordType: 'PROJECT_BUSINESS_APPROVAL',
      sourceMappingVersion: predecessor.mappingVersion,
      sourceMappingFingerprint: clinicalOneMappingFingerprint(predecessor),
      technicalEvidence: {
        evidenceId: technicalEvidence.evidenceId,
        reportSetFingerprint:
          technicalEvidence.reportSetEvidence.reportSetFingerprint,
        uniqueReportCount: technicalEvidence.reportSetEvidence.uniqueReportCount,
      },
      approvals: {
        repeatAssociationRule: {
          approved: true,
          ...successor.repeatAssociationRule,
        },
        stage1BusinessRules: {
          approved: true,
          fieldCount: predecessor.fields.length,
          statusRulesApproved: true,
          dueDateRulesApproved: true,
          retentionRulesApproved: true,
        },
      },
      resolvedBlockers: predecessor.activationBlockers,
      decision: {
        successorMappingVersion: successor.mappingVersion,
        successorMappingFingerprint: clinicalOneMappingFingerprint(successor),
        successorStatus: 'PUBLISHED',
        successorActivationBlockers: [],
        immutableSourceDefinitionsUnchanged: true,
        immutableFieldDefinitionsUnchanged: true,
      },
    });
    expect(successor.status).toBe('PUBLISHED');
    expect(successor.activationBlockers).toEqual([]);
    expect(successor.sources).toEqual(predecessor.sources);
    expect(successor.fields).toEqual(predecessor.fields);
  });

  it('keeps the business approval record free of identities and credentials', () => {
    const serialized = JSON.stringify(
      readJson(
        'config',
        'clinical-one',
        'evidence',
        'zero2-test-stage1-1.0.0.37-v3-business-approval-20260808.json',
      ),
    );

    for (const forbidden of [
      'subjectId',
      'subjectNumber',
      'screeningNumber',
      'siteId',
      'access_token',
      'clientSecret',
      'answerValue',
      '.txt',
      '/workspace',
      'C:\\Users',
    ]) {
      expect(serialized).not.toContain(forbidden);
    }
  });
});
