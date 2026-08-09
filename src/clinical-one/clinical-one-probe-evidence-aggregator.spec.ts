import { readFileSync } from 'fs';
import { join } from 'path';
import {
  aggregateClinicalOneProbeEvidence,
  ClinicalOneProbeEvidenceError,
  extractClinicalOneProbeReports,
} from './clinical-one-probe-evidence-aggregator';
import {
  clinicalOneMappingFingerprint,
  parseClinicalOneMappingDocument,
} from './clinical-one-mapping';
import { ClinicalOneMappingDocument } from './clinical-one-mapping.types';

function mapping(version: 'v2' | 'v3'): ClinicalOneMappingDocument {
  return parseClinicalOneMappingDocument(
    JSON.parse(
      readFileSync(
        join(
          process.cwd(),
          'config',
          'clinical-one',
          `zero2-test-stage1-1.0.0.37-${version}.json`,
        ),
        'utf8',
      ),
    ),
  );
}

const sourceMapping = mapping('v2');
const successorMapping = mapping('v3');

function contextEvidence(observed: boolean) {
  const count = observed ? 1 : 0;
  return {
    v2ContextGroupCount: count,
    v3ContextGroupCount: count,
    exactContextPairCount: count,
    v2RowsWithoutExactContextPairCount: 0,
    v3ContextGroupsWithoutV2Count: 0,
    duplicateV2ContextGroupCount: 0,
    duplicateV3ContextGroupCount: 0,
    pairFieldPresenceCounts: {
      v2Value: count,
      v2DateTimeValueUTC: 0,
      v2NumberValue: 0,
      v3Value: count,
      v3ItemR: count,
      v3ItemF: count,
      v3ItemD: 0,
    },
    exactValueMatchCounts: {
      v2ValueToV3Value: count,
      v2ValueToV3ItemR: 0,
      v2ValueToV3ItemF: 0,
      v2ValueToV3ItemD: 0,
      v2DateTimeValueUTCToV3Value: 0,
      v2DateTimeValueUTCToV3ItemR: 0,
      v2DateTimeValueUTCToV3ItemF: 0,
      v2DateTimeValueUTCToV3ItemD: 0,
      v2NumberValueToV3Value: 0,
      v2NumberValueToV3ItemR: 0,
      v2NumberValueToV3ItemF: 0,
      v2NumberValueToV3ItemD: 0,
    },
  };
}

function report(
  generatedAt: string,
  options: { verified?: boolean; sparse?: boolean; differentRepeat?: boolean } = {},
): any {
  const observedKeys = new Set(
    options.sparse
      ? sourceMapping.sources.slice(0, 10).map((source) => source.sourceKey)
      : sourceMapping.sources.map((source) => source.sourceKey),
  );
  const associationVisitIds = [
    ...new Set(
      sourceMapping.sources
        .filter(
          (source) =>
            source.fetchStrategy ===
            'SUBJECT_ITEMS_AND_VISIT_ASSOCIATIONS',
        )
        .map((source) => source.visitId),
    ),
  ];
  const associationWithRepeat = associationVisitIds.find((eventId) =>
    sourceMapping.sources.some(
      (source) =>
        source.visitId === eventId &&
        source.sourceKey === 'link_appropriate_event',
    ),
  );
  const coverage = sourceMapping.sources.map((source) => ({
    sourceKey: source.sourceKey,
    fetchStrategy: source.fetchStrategy,
    observationCount: observedKeys.has(source.sourceKey) ? 1 : 0,
    fieldPresenceCounts: {},
  }));
  return {
    reportVersion: 2,
    generatedAt,
    purpose: 'READ_ONLY_TEST_TENANT_CONTRACT_PROBE',
    persistence: 'NONE',
    mapping: {
      version: sourceMapping.mappingVersion,
      status: sourceMapping.status,
      fingerprint: clinicalOneMappingFingerprint(sourceMapping),
      expectedStudyVersions: [...sourceMapping.studyVersions],
    },
    window: {
      startUtc: '2026-08-08T00:00:00.000Z',
      endUtc: '2026-08-08T00:10:00.000Z',
      durationSeconds: 600,
    },
    eventFilters: [
      'Enrolled',
      'New',
      'Screened',
      'DataElement_Change',
      'Visit_Complete',
    ].map((filter) => ({ filter, outcome: 'SUPPORTED', durationMs: 1 })),
    subjectProbe: {
      outcome: 'COMPLETED',
      identity: {
        outcome: 'SUPPORTED',
        durationMs: 1,
        result: {
          studyVersion: '1.0.0.37',
          matchesExpectedStudyVersion: true,
          fieldPresence: {},
        },
      },
      items: {
        outcome: 'SUPPORTED',
        durationMs: 1,
        result: {
          requestedItemCount: sourceMapping.sources.length,
          returnedObservationCount: observedKeys.size,
          returnedUniqueItemCount: observedKeys.size,
          missingRequestedItemCount:
            sourceMapping.sources.length - observedKeys.size,
          studyVersions: ['1.0.0.37'],
          operationTypes: ['CREATED'],
          fieldPresenceCounts: {},
          mappedSourceCoverage: coverage,
        },
      },
      associations: associationVisitIds.map((eventId) => {
        const eventSources = sourceMapping.sources.filter(
          (source) =>
            source.fetchStrategy ===
              'SUBJECT_ITEMS_AND_VISIT_ASSOCIATIONS' &&
            source.visitId === eventId,
        );
        const repeatSource = eventSources.find(
          (source) => source.sourceKey === 'link_appropriate_event',
        );
        const hasRepeat = eventId === associationWithRepeat && Boolean(repeatSource);
        return {
          eventId,
          outcome: 'SUPPORTED',
          durationMs: 1,
          result: {
            dataElementCount: eventSources.length,
            formAssociationCount: hasRepeat ? 1 : 0,
            studyVersions: ['1.0.0.37'],
            verificationStatuses: options.verified
              ? ['NEVER_VERIFIED', 'VERIFIED']
              : ['NEVER_VERIFIED'],
            signedStatuses: ['NEVER_SIGNED'],
            freezeStatuses: ['NEVER_FROZEN'],
            operationTypes: ['CREATED'],
            fieldPresenceCounts: {},
            formAssociationFieldPresenceCounts: {},
            mappedSourceEvidence: eventSources.map((source) => {
              const observed = observedKeys.has(source.sourceKey);
              return {
                sourceKey: source.sourceKey,
                v2ObservationCount: observed ? 1 : 0,
                v3DataElementCount: observed ? 1 : 0,
                verificationStatuses: observed
                  ? [
                      options.verified &&
                      source.sourceKey === 'registration_cohort'
                        ? 'VERIFIED'
                        : 'NEVER_VERIFIED',
                    ]
                  : [],
                v3RepeatSequenceNumberPresentCount: observed ? 1 : 0,
                exactContextEvidence: contextEvidence(observed),
              };
            }),
            repeatAssociationEvidence: {
              totalAssociationCount: hasRepeat ? 1 : 0,
              mappedSourceAssociationCount: hasRepeat ? 1 : 0,
              unmappedSourceAssociationCount: 0,
              sourceRepeatSequenceNumberPresentCount: hasRepeat ? 1 : 0,
              associatedRepeatSequenceNumberPresentCount: hasRepeat ? 1 : 0,
              bothRepeatSequenceNumbersPresentCount: hasRepeat ? 1 : 0,
              equalRepeatSequenceNumberCount:
                hasRepeat && !options.differentRepeat ? 1 : 0,
              differentRepeatSequenceNumberCount:
                hasRepeat && options.differentRepeat ? 1 : 0,
              mappedSourceCoverage: hasRepeat
                ? [
                    {
                      sourceKey: repeatSource!.sourceKey,
                      associationCount: 1,
                      sourceRepeatSequenceNumberPresentCount: 1,
                      associatedRepeatSequenceNumberPresentCount: 1,
                      equalRepeatSequenceNumberCount: options.differentRepeat
                        ? 0
                        : 1,
                    },
                  ]
                : [],
            },
          },
        };
      }),
    },
    responseSchemas: [
      {
        endpoint: 'subject details',
        shape: { fields: { subjectId: { kind: 'string' } } },
      },
    ],
    privateProbeData: {
      subjectNumber: 'PRIVATE-SUBJECT-NUMBER',
      answerValue: 'PRIVATE-ANSWER',
    },
    overall: 'PASS',
  };
}

function options(successor = successorMapping) {
  return {
    evidenceId: 'synthetic-batch7g-evidence',
    generatedAt: '2026-08-08T09:00:00.000Z',
    sourceMapping,
    sourceMappingFingerprint: clinicalOneMappingFingerprint(sourceMapping),
    successorMapping: successor,
    successorMappingFingerprint: clinicalOneMappingFingerprint(successor),
  };
}

function utf8Document(...reports: any[]): Buffer {
  return Buffer.from(
    `probe output\n${reports.map((entry) => JSON.stringify(entry, null, 2)).join('\nprobe output\n')}`,
    'utf8',
  );
}

function utf16Document(...reports: any[]): Buffer {
  return Buffer.concat([
    Buffer.from([0xff, 0xfe]),
    Buffer.from(
      `probe output\r\n${reports.map((entry) => JSON.stringify(entry, null, 2)).join('\r\nprobe output\r\n')}`,
      'utf16le',
    ),
  ]);
}

describe('Clinical One multi-probe evidence aggregator', () => {
  it('extracts UTF-8 and Windows UTF-16 reports without keeping the preamble', () => {
    const first = report('2026-08-08T01:00:00.000Z', { verified: true });
    const second = report('2026-08-08T01:01:00.000Z');

    expect(extractClinicalOneProbeReports(utf8Document(first))).toHaveLength(1);
    expect(
      extractClinicalOneProbeReports(utf16Document(first, second)),
    ).toHaveLength(2);
  });

  it('deduplicates reports and emits only aggregate privacy-safe evidence', () => {
    const first = report('2026-08-08T01:00:00.000Z', {
      verified: true,
    });
    const second = report('2026-08-08T01:01:00.000Z', {
      sparse: true,
      differentRepeat: true,
    });
    const evidence = aggregateClinicalOneProbeEvidence(
      [utf8Document(first, second), utf16Document(first)],
      options(),
    );

    expect(evidence).toMatchObject({
      reportSetEvidence: {
        inputDocumentCount: 2,
        parsedReportCount: 3,
        uniqueReportCount: 2,
        duplicateReportCount: 1,
      },
      sourceCoverageEvidence: {
        observedSourceCount: 25,
        zeroCountSourceCount: 0,
        fullyCoveredReportCount: 1,
        sufficientForTechnicalContract: true,
      },
      verificationEvidence: {
        observedStatuses: ['NEVER_VERIFIED', 'VERIFIED'],
        verifiedMappedSourceKeys: ['registration_cohort'],
        sufficientForTechnicalContract: true,
      },
      decisions: {
        resolvedBlockers: [
          'C1_VERIFICATION_BEHAVIOUR_PROBE_REQUIRED',
          'C1_ZERO_COUNT_SOURCE_COVERAGE_REVIEW_REQUIRED',
        ],
        successorMappingVersion: successorMapping.mappingVersion,
        successorStatus: 'DRAFT',
      },
    });
    expect(evidence.exactContextEvidence).toMatchObject({
      v2RowsWithoutExactContextPairCount: 0,
      v3ContextGroupsWithoutV2Count: 0,
      potentialValueMismatchCount: 0,
    });

    const serialized = JSON.stringify(evidence);
    for (const forbidden of [
      'PRIVATE-SUBJECT-NUMBER',
      'PRIVATE-ANSWER',
      'subjectId',
      'subjectNumber',
      'answerValue',
      'siteId',
      '.txt',
      '/workspace',
    ]) {
      expect(serialized).not.toContain(forbidden);
    }
    expect(serialized).not.toMatch(/\b[A-F0-9]{32}\b/);
  });

  it('fails closed when the same timestamp contains changed report content', () => {
    const first = report('2026-08-08T01:00:00.000Z', { verified: true });
    const changed = report('2026-08-08T01:00:00.000Z', {
      verified: true,
      differentRepeat: true,
    });

    expect(() =>
      aggregateClinicalOneProbeEvidence(
        [utf8Document(first, changed)],
        options(),
      ),
    ).toThrow(
      expect.objectContaining({ code: 'REPORT_GENERATED_AT_COLLISION' }),
    );
  });

  it('does not allow evidence to resolve verification without VERIFIED data', () => {
    expect(() =>
      aggregateClinicalOneProbeEvidence(
        [utf8Document(report('2026-08-08T01:00:00.000Z'))],
        options(),
      ),
    ).toThrow(
      expect.objectContaining({ code: 'EVIDENCE_VERIFICATION_INSUFFICIENT' }),
    );
  });

  it('does not allow a successor to remove business-review blockers', () => {
    const unsafeSuccessor = parseClinicalOneMappingDocument({
      ...JSON.parse(JSON.stringify(successorMapping)),
      mappingVersion: 'unsafe-successor',
      activationBlockers: ['C1_BUSINESS_MAPPING_APPROVAL_REQUIRED'],
    });

    expect(() =>
      aggregateClinicalOneProbeEvidence(
        [
          utf8Document(
            report('2026-08-08T01:00:00.000Z', { verified: true }),
          ),
        ],
        options(unsafeSuccessor),
      ),
    ).toThrow(ClinicalOneProbeEvidenceError);
  });

  it('rejects non-PASS reports instead of averaging them away', () => {
    const failed = report('2026-08-08T01:00:00.000Z', { verified: true });
    failed.overall = 'PARTIAL';

    expect(() =>
      aggregateClinicalOneProbeEvidence([utf8Document(failed)], options()),
    ).toThrow(expect.objectContaining({ code: 'REPORT_NOT_PASS' }));
  });

  it('binds caller-supplied fingerprints to the parsed mapping documents', () => {
    expect(() =>
      aggregateClinicalOneProbeEvidence(
        [
          utf8Document(
            report('2026-08-08T01:00:00.000Z', { verified: true }),
          ),
        ],
        {
          ...options(),
          sourceMappingFingerprint: '0'.repeat(64),
        },
      ),
    ).toThrow(
      expect.objectContaining({ code: 'MAPPING_FINGERPRINT_MISMATCH' }),
    );
  });

  it('rejects report fields that could make the sanitized aggregate misleading', () => {
    const unsafeFilter = report('2026-08-08T01:00:00.000Z', {
      verified: true,
    });
    unsafeFilter.eventFilters[0].filter = 'PRIVATE_VALUE';
    expect(() =>
      aggregateClinicalOneProbeEvidence(
        [utf8Document(unsafeFilter)],
        options(),
      ),
    ).toThrow(expect.objectContaining({ code: 'REPORT_EVENT_FILTERS' }));

    const inconsistentTotal = report('2026-08-08T01:01:00.000Z', {
      verified: true,
    });
    inconsistentTotal.subjectProbe.items.result.returnedObservationCount += 1;
    expect(() =>
      aggregateClinicalOneProbeEvidence(
        [utf8Document(inconsistentTotal)],
        options(),
      ),
    ).toThrow(
      expect.objectContaining({ code: 'REPORT_SOURCE_OBSERVATION_TOTAL' }),
    );

    const unsafeStatus = report('2026-08-08T01:02:00.000Z', {
      verified: true,
    });
    unsafeStatus.subjectProbe.associations[0].result.mappedSourceEvidence[0]
      .verificationStatuses = ['PRIVATE_VALUE'];
    expect(() =>
      aggregateClinicalOneProbeEvidence(
        [utf8Document(unsafeStatus)],
        options(),
      ),
    ).toThrow(
      expect.objectContaining({ code: 'REPORT_VERIFICATION_STATUS' }),
    );
  });
});
