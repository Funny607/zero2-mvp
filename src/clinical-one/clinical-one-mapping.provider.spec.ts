import { ClinicalOneConfigError } from './clinical-one.errors';
import { ClinicalOneMappingProvider } from './clinical-one-mapping.provider';

const MAPPING_VERSION = 'zero2-test-stage1-1.0.0.37-v1';
const EVIDENCE_MAPPING_VERSION = 'zero2-test-stage1-1.0.0.37-v2';
const MULTI_PROBE_MAPPING_VERSION = 'zero2-test-stage1-1.0.0.37-v3';
const PUBLISHED_MAPPING_VERSION = 'zero2-test-stage1-1.0.0.37-v4';
const SENSITIVE_MAPPING_VERSION = 'zero2-test-stage1-1.0.0.37-v5';
const CURRENT_MAPPING_VERSION = 'zero2-test-stage1-1.0.0.37-v6';

describe('ClinicalOneMappingProvider', () => {
  it('loads, fingerprints, freezes, and caches a registered mapping', async () => {
    const provider = new ClinicalOneMappingProvider();

    const first = await provider.get(MAPPING_VERSION);
    const second = await provider.get(MAPPING_VERSION);

    expect(first).toBe(second);
    expect(first.mapping.mappingVersion).toBe(MAPPING_VERSION);
    expect(first.fingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(Object.isFrozen(first)).toBe(true);
    expect(Object.isFrozen(first.mapping)).toBe(true);
    expect(Object.isFrozen(first.mapping.sources)).toBe(true);
  });

  it('rejects missing and path-like mapping versions without exposing paths', async () => {
    for (const mappingVersion of ['missing-v1', '../private']) {
      let error: unknown;
      try {
        await providerForTest().get(mappingVersion);
      } catch (caught) {
        error = caught;
      }
      expect(error).toBeInstanceOf(ClinicalOneConfigError);
      expect(String(error)).not.toContain(process.cwd());
      expect(String(error)).not.toContain('/private');
    }
  });

  it('lists safe immutable mapping metadata and marks no runtime selection', async () => {
    const provider = new ClinicalOneMappingProvider();

    await expect(provider.list()).resolves.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          mappingVersion: MAPPING_VERSION,
          status: 'DRAFT',
          sourceCount: 25,
          fieldCount: 30,
          fingerprint: expect.stringMatching(/^[a-f0-9]{64}$/),
        }),
        expect.objectContaining({
          mappingVersion: EVIDENCE_MAPPING_VERSION,
          status: 'DRAFT',
          sourceCount: 25,
          fieldCount: 30,
          activationBlockers: [
            'C1_VERIFICATION_BEHAVIOUR_PROBE_REQUIRED',
            'C1_REPEAT_ASSOCIATION_RULE_REVIEW_REQUIRED',
            'C1_ZERO_COUNT_SOURCE_COVERAGE_REVIEW_REQUIRED',
            'C1_BUSINESS_MAPPING_APPROVAL_REQUIRED',
          ],
        }),
        expect.objectContaining({
          mappingVersion: MULTI_PROBE_MAPPING_VERSION,
          status: 'DRAFT',
          sourceCount: 25,
          fieldCount: 30,
          activationBlockers: [
            'C1_REPEAT_ASSOCIATION_RULE_REVIEW_REQUIRED',
            'C1_BUSINESS_MAPPING_APPROVAL_REQUIRED',
          ],
        }),
        expect.objectContaining({
          mappingVersion: PUBLISHED_MAPPING_VERSION,
          status: 'PUBLISHED',
          sourceCount: 25,
          fieldCount: 30,
          activationBlockers: [],
          repeatAssociationRule: {
            associationSourceKey: 'link_appropriate_event',
            sequenceSource: 'SOURCE_REPEAT_SEQUENCE_NUMBER',
            missingSourceSequence: 'REJECT_SUBJECT_SNAPSHOT',
            allowAssociatedSequenceFallback: false,
          },
        }),
        expect.objectContaining({
          mappingVersion: SENSITIVE_MAPPING_VERSION,
          status: 'PUBLISHED',
          sourceCount: 36,
          fieldCount: 44,
          activationBlockers: [],
          fingerprint:
            '0d9b9697c017232b8e45227a44d6a6f49a1f5584dee6897149eb7b73551affff',
        }),
        expect.objectContaining({
          mappingVersion: CURRENT_MAPPING_VERSION,
          status: 'PUBLISHED',
          sourceCount: 36,
          fieldCount: 44,
          activationBlockers: [],
          fingerprint:
            '4b4f015e1ca032fc14b5595877161e54416ec0eaae785556d378a60fc0b2817b',
        }),
      ]),
    );
    await expect(provider.describe(MAPPING_VERSION)).resolves.toMatchObject({
      mappingVersion: MAPPING_VERSION,
      activationBlockers: expect.arrayContaining([
        'C1_STUDY_VERSION_PROBE_REQUIRED',
      ]),
    });
    await expect(provider.describe(EVIDENCE_MAPPING_VERSION)).resolves.toMatchObject({
      mappingVersion: EVIDENCE_MAPPING_VERSION,
      status: 'DRAFT',
      fingerprint:
        '028adaca136c56cf8436bcaa4e320161cb011101fa22573536f8caa70a02393f',
    });
    await expect(provider.describe(MULTI_PROBE_MAPPING_VERSION)).resolves.toMatchObject({
      mappingVersion: MULTI_PROBE_MAPPING_VERSION,
      status: 'DRAFT',
      fingerprint:
        '7780ff31e2ab1c0b79cca0b0770a1ebc8e1cb4e58f2d925010fcc00cd4775e5e',
    });
    await expect(provider.describe(PUBLISHED_MAPPING_VERSION)).resolves.toMatchObject({
      mappingVersion: PUBLISHED_MAPPING_VERSION,
      status: 'PUBLISHED',
      activationBlockers: [],
      fingerprint:
        '55817cf2b4e15f4dd60b619bafddad34e6b61f60f26d82d784c02cc83f489bc5',
    });
    await expect(provider.describe(SENSITIVE_MAPPING_VERSION)).resolves.toMatchObject({
      mappingVersion: SENSITIVE_MAPPING_VERSION,
      status: 'PUBLISHED',
      sourceCount: 36,
      fieldCount: 44,
      fingerprint:
        '0d9b9697c017232b8e45227a44d6a6f49a1f5584dee6897149eb7b73551affff',
    });
    await expect(provider.describe(CURRENT_MAPPING_VERSION)).resolves.toMatchObject({
      mappingVersion: CURRENT_MAPPING_VERSION,
      status: 'PUBLISHED',
      sourceCount: 36,
      fieldCount: 44,
      fingerprint:
        '4b4f015e1ca032fc14b5595877161e54416ec0eaae785556d378a60fc0b2817b',
    });
  });
});

function providerForTest(): ClinicalOneMappingProvider {
  return new ClinicalOneMappingProvider();
}
