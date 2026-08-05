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

function rawMapping(): any {
  return JSON.parse(
    readFileSync(
      join(
        process.cwd(),
        'config',
        'clinical-one',
        'zero2-test-stage1-1.0.0.37-v1.json',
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
