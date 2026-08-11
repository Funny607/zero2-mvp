import { describe, expect, it } from 'vitest';
import {
  CLINICAL_ONE_SCHEDULE_INTERVALS,
  clinicalOneRuntimeState,
} from './clinical-one-capabilities';
import type { ApiC1Status } from './new-ui-types';

describe('Clinical One UI status presentation', () => {
  it('keeps every customer-approved schedule interval visible', () => {
    expect(CLINICAL_ONE_SCHEDULE_INTERVALS).toEqual([10, 30, 60]);
  });

  it('reports a runnable source as ready', () => {
    expect(clinicalOneRuntimeState({
      configuration: { source: 'API' },
      readiness: { runnable: true },
    })).toBe('READY');
  });

  it('presents the intentionally fail-closed local API runtime as safely disabled', () => {
    const current: ApiC1Status = {
      configuration: {
        source: 'API',
        schedule: { enabled: false },
      },
      readiness: {
        runnable: false,
        apiGateEnabled: false,
        mappingStatus: 'DRAFT',
        reasons: [
          'API_SOURCE_NOT_ENABLED',
          'MAPPING_NOT_PUBLISHED',
          'UAT_ACCEPTANCE_NOT_CONFIGURED',
        ],
      },
    };

    expect(clinicalOneRuntimeState(current)).toBe('SAFELY_DISABLED');
  });

  it('keeps invalid or partially enabled Clinical One configurations blocked', () => {
    expect(clinicalOneRuntimeState({
      configuration: { source: 'API', schedule: { enabled: false } },
      readiness: {
        runnable: false,
        apiGateEnabled: false,
        reasons: [
          'API_SOURCE_NOT_ENABLED',
          'API_GATE_CONFIGURATION_INVALID',
        ],
      },
    })).toBe('BLOCKED');

    expect(clinicalOneRuntimeState({
      configuration: { source: 'API', schedule: { enabled: true } },
      readiness: {
        runnable: false,
        apiGateEnabled: false,
        reasons: ['API_SOURCE_NOT_ENABLED'],
      },
    })).toBe('BLOCKED');
  });

  it('reports missing status as unavailable', () => {
    expect(clinicalOneRuntimeState()).toBe('UNAVAILABLE');
  });
});
