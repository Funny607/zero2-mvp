import { ClinicalOneConfigError } from './clinical-one.errors';
import { ClinicalOneMappingProvider } from './clinical-one-mapping.provider';

const MAPPING_VERSION = 'zero2-test-stage1-1.0.0.37-v1';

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
      ]),
    );
    await expect(provider.describe(MAPPING_VERSION)).resolves.toMatchObject({
      mappingVersion: MAPPING_VERSION,
      activationBlockers: expect.arrayContaining([
        'C1_STUDY_VERSION_PROBE_REQUIRED',
      ]),
    });
  });
});

function providerForTest(): ClinicalOneMappingProvider {
  return new ClinicalOneMappingProvider();
}
