import { describe, expect, it } from 'vitest';
import {
  clinicalOneActionCapabilities,
  clinicalOneRetryCapability,
  clinicalOneRuntimeState,
} from './clinical-one-capabilities';
import type { ApiC1Status } from './new-ui-types';

function status(
  authorizations: Record<string, boolean>,
): ApiC1Status {
  return {
    configuration: { source: 'API' },
    readiness: {
      runnable: true,
      uatAcceptance: { accepted: true, authorizations },
    },
  };
}

describe('Clinical One UI action capabilities', () => {
  it('keeps unaccepted API executions disabled independently', () => {
    const capabilities = clinicalOneActionCapabilities(
      status({ manualIncrementalTestSync: true }),
    );

    expect(capabilities.MANUAL_INCREMENTAL.allowed).toBe(true);
    expect(capabilities.MANUAL_FULL.allowed).toBe(false);
    expect(capabilities.MANUAL_REPROCESS.allowed).toBe(false);
    expect(capabilities.AUTOMATIC_SCHEDULE.allowed).toBe(false);
    expect(capabilities.PRODUCTION.allowed).toBe(false);
  });

  it('blocks every action when the common readiness gate is closed', () => {
    const capabilities = clinicalOneActionCapabilities({
      configuration: { source: 'API' },
      readiness: {
        runnable: false,
        reasons: ['UAT_ACCEPTANCE_NOT_CONFIGURED'],
      },
    });

    expect(
      Object.values(capabilities).every((capability) => !capability.allowed),
    ).toBe(true);
    expect(capabilities.MANUAL_INCREMENTAL.reason).toContain(
      'UAT_ACCEPTANCE_NOT_CONFIGURED',
    );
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
    expect(
      Object.values(clinicalOneActionCapabilities(current)).every(
        (capability) => !capability.allowed,
      ),
    ).toBe(true);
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

  it('preserves the unrestricted local fixture workflow', () => {
    const capabilities = clinicalOneActionCapabilities({
      configuration: { source: 'FIXTURE' },
      readiness: { runnable: true },
    });

    expect(capabilities.MANUAL_INCREMENTAL.allowed).toBe(true);
    expect(capabilities.MANUAL_FULL.allowed).toBe(true);
    expect(capabilities.MANUAL_REPROCESS.allowed).toBe(true);
    expect(capabilities.AUTOMATIC_SCHEDULE.allowed).toBe(true);
    expect(capabilities.PRODUCTION.allowed).toBe(false);
  });

  it('fails closed when a runnable response omits the selected source', () => {
    const capabilities = clinicalOneActionCapabilities({
      readiness: { runnable: true },
    });

    expect(capabilities.MANUAL_INCREMENTAL.allowed).toBe(false);
    expect(capabilities.MANUAL_INCREMENTAL.reason).toContain('source');
  });

  it('uses the original execution and trigger when deciding whether retry is allowed', () => {
    const current = status({
      manualIncrementalTestSync: true,
      manualFullTestSync: false,
      automaticTestSync: false,
    });

    expect(
      clinicalOneRetryCapability(current, {
        id: 'incremental-run',
        execution: 'INCREMENTAL',
        trigger: 'MANUAL',
      }).allowed,
    ).toBe(true);
    expect(
      clinicalOneRetryCapability(current, {
        id: 'full-run',
        execution: 'FULL',
        trigger: 'MANUAL',
      }).allowed,
    ).toBe(false);
    expect(
      clinicalOneRetryCapability(current, {
        id: 'scheduled-run',
        execution: 'INCREMENTAL',
        trigger: 'SCHEDULED',
      }).allowed,
    ).toBe(false);
  });
});
