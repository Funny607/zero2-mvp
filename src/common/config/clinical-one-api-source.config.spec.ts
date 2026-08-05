import { ClinicalOneConfigError } from '../../clinical-one/clinical-one.errors';
import { isClinicalOneApiSyncEnabled } from './clinical-one-api-source.config';

describe('isClinicalOneApiSyncEnabled', () => {
  it('defaults to disabled', () => {
    expect(isClinicalOneApiSyncEnabled({})).toBe(false);
    expect(isClinicalOneApiSyncEnabled({ C1_API_SYNC_ENABLED: '' })).toBe(false);
  });

  it('accepts explicit boolean text', () => {
    expect(isClinicalOneApiSyncEnabled({ C1_API_SYNC_ENABLED: 'true' })).toBe(
      true,
    );
    expect(isClinicalOneApiSyncEnabled({ C1_API_SYNC_ENABLED: ' FALSE ' })).toBe(
      false,
    );
  });

  it('rejects ambiguous values', () => {
    expect(() =>
      isClinicalOneApiSyncEnabled({ C1_API_SYNC_ENABLED: '1' }),
    ).toThrow(ClinicalOneConfigError);
  });
});
