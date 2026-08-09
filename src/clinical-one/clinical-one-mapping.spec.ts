import { readFileSync } from 'fs';
import { join } from 'path';
import { ClinicalOnePrivacyTransform } from '@prisma/client';
import { ClinicalOneConfigError } from './clinical-one.errors';
import {
  clinicalOneMappingAssociationVisitIds,
  clinicalOneMappingFingerprint,
  clinicalOneMappingItemIds,
  ClinicalOneMappingRegistry,
  parseClinicalOneMappingDocument,
} from './clinical-one-mapping';
import { STAGE1_FIELD_DEFINITIONS } from '../modules/stage1-monitoring';

function rawMapping(version = 'zero2-test-stage1-1.0.0.37-v1'): any {
  return JSON.parse(
    readFileSync(
      join(
        process.cwd(),
        'config',
        'clinical-one',
        `${version}.json`,
      ),
      'utf8',
    ),
  );
}

describe('Clinical One mapping document', () => {
  it('loads the draft ZERO2 Stage 1 map without hard-coded TypeScript IDs', () => {
    const mapping = parseClinicalOneMappingDocument(rawMapping());

    expect(mapping.mappingVersion).toBe('zero2-test-stage1-1.0.0.37-v1');
    expect(mapping.status).toBe('DRAFT');
    expect(mapping.studyVersions).toEqual(['1.0.0.37']);
    expect(mapping.activationBlockers).toEqual(
      expect.arrayContaining([
        'C1_VALUE_REPRESENTATION_PROBE_REQUIRED',
        'C1_VERIFICATION_BEHAVIOUR_PROBE_REQUIRED',
        'C1_REPEAT_ASSOCIATION_PROBE_REQUIRED',
      ]),
    );
    expect(mapping.sources).toHaveLength(25);
    expect(mapping.fields).toHaveLength(STAGE1_FIELD_DEFINITIONS.length + 1);
    expect(clinicalOneMappingItemIds(mapping)).toHaveLength(25);
    expect(clinicalOneMappingAssociationVisitIds(mapping)).toHaveLength(3);
    expect(clinicalOneMappingFingerprint(mapping)).toMatch(/^[a-f0-9]{64}$/);
  });

  it('registers immutable evidence revisions without changing earlier maps', () => {
    const v1 = parseClinicalOneMappingDocument(rawMapping());
    const v2 = parseClinicalOneMappingDocument(
      rawMapping('zero2-test-stage1-1.0.0.37-v2'),
    );
    const v3 = parseClinicalOneMappingDocument(
      rawMapping('zero2-test-stage1-1.0.0.37-v3'),
    );
    const v4 = parseClinicalOneMappingDocument(
      rawMapping('zero2-test-stage1-1.0.0.37-v4'),
    );

    expect(v1.activationBlockers).toEqual([
      'C1_STUDY_VERSION_PROBE_REQUIRED',
      'C1_VALUE_REPRESENTATION_PROBE_REQUIRED',
      'C1_VERIFICATION_BEHAVIOUR_PROBE_REQUIRED',
      'C1_REPEAT_ASSOCIATION_PROBE_REQUIRED',
    ]);
    expect(v2).toMatchObject({
      mappingVersion: 'zero2-test-stage1-1.0.0.37-v2',
      status: 'DRAFT',
      activationBlockers: [
        'C1_VERIFICATION_BEHAVIOUR_PROBE_REQUIRED',
        'C1_REPEAT_ASSOCIATION_RULE_REVIEW_REQUIRED',
        'C1_ZERO_COUNT_SOURCE_COVERAGE_REVIEW_REQUIRED',
        'C1_BUSINESS_MAPPING_APPROVAL_REQUIRED',
      ],
    });
    expect(v2.sources).toEqual(v1.sources);
    expect(v2.fields).toEqual(v1.fields);
    expect(clinicalOneMappingFingerprint(v2)).toBe(
      '028adaca136c56cf8436bcaa4e320161cb011101fa22573536f8caa70a02393f',
    );
    expect(clinicalOneMappingFingerprint(v2)).not.toBe(
      clinicalOneMappingFingerprint(v1),
    );
    expect(v3).toMatchObject({
      mappingVersion: 'zero2-test-stage1-1.0.0.37-v3',
      status: 'DRAFT',
      activationBlockers: [
        'C1_REPEAT_ASSOCIATION_RULE_REVIEW_REQUIRED',
        'C1_BUSINESS_MAPPING_APPROVAL_REQUIRED',
      ],
    });
    expect(v3.sources).toEqual(v2.sources);
    expect(v3.fields).toEqual(v2.fields);
    expect(clinicalOneMappingFingerprint(v3)).toBe(
      '7780ff31e2ab1c0b79cca0b0770a1ebc8e1cb4e58f2d925010fcc00cd4775e5e',
    );
    expect(v4).toMatchObject({
      mappingVersion: 'zero2-test-stage1-1.0.0.37-v4',
      status: 'PUBLISHED',
      activationBlockers: [],
      repeatAssociationRule: {
        associationSourceKey: 'link_appropriate_event',
        sequenceSource: 'SOURCE_REPEAT_SEQUENCE_NUMBER',
        missingSourceSequence: 'REJECT_SUBJECT_SNAPSHOT',
        allowAssociatedSequenceFallback: false,
      },
    });
    expect(v4.sources).toEqual(v3.sources);
    expect(v4.fields).toEqual(v3.fields);
    expect(clinicalOneMappingFingerprint(v4)).toBe(
      '55817cf2b4e15f4dd60b619bafddad34e6b61f60f26d82d784c02cc83f489bc5',
    );
    expect(
      new ClinicalOneMappingRegistry([
        rawMapping(),
        rawMapping('zero2-test-stage1-1.0.0.37-v2'),
        rawMapping('zero2-test-stage1-1.0.0.37-v3'),
        rawMapping('zero2-test-stage1-1.0.0.37-v4'),
      ]),
    ).toBeDefined();
  });

  it('requires published association mappings to declare source-sequence policy', () => {
    const withoutRule = rawMapping('zero2-test-stage1-1.0.0.37-v4');
    delete withoutRule.repeatAssociationRule;
    expect(() => parseClinicalOneMappingDocument(withoutRule)).toThrow(
      /REPEAT_ASSOCIATION_RULE_REQUIRED/,
    );

    const unsafeFallback = rawMapping('zero2-test-stage1-1.0.0.37-v4');
    unsafeFallback.repeatAssociationRule.allowAssociatedSequenceFallback = true;
    expect(() => parseClinicalOneMappingDocument(unsafeFallback)).toThrow(
      /REPEAT_ASSOCIATION_FALLBACK/,
    );
  });

  it('rejects unknown document properties instead of silently ignoring drift', () => {
    const value = rawMapping();
    value.unreviewedOption = true;

    expect(() => parseClinicalOneMappingDocument(value)).toThrow(
      ClinicalOneConfigError,
    );
  });

  it('rejects a raw sensitive-value mapping', () => {
    const value = rawMapping();
    const field = value.fields.find(
      (entry: any) => entry.fieldKey === 'oncologist_email_recorded',
    );
    field.privacyTransform = ClinicalOnePrivacyTransform.NONE;
    field.strategy.valueSource = 'V2_VALUE';
    field.valueType = 'TEXT';

    expect(() => parseClinicalOneMappingDocument(value)).toThrow(
      /FIELD_PRIVACY_REQUIRED/,
    );
  });

  it('requires verification fields to use an association-enabled source', () => {
    const value = rawMapping();
    const source = value.sources.find(
      (entry: any) => entry.sourceKey === 'registration_cohort',
    );
    source.fetchStrategy = 'SUBJECT_ITEMS';

    expect(() => parseClinicalOneMappingDocument(value)).toThrow(
      /FIELD_ASSOCIATION_FETCH/,
    );
  });

  it('refuses duplicate mapping versions in one immutable registry', () => {
    const value = rawMapping();

    expect(() => new ClinicalOneMappingRegistry([value, value])).toThrow(
      /REGISTRY_DUPLICATE_VERSION/,
    );
  });
});
