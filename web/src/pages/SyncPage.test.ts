import { describe, expect, it } from 'vitest';
import { createReprocessPayload } from './SyncPage';

describe('Clinical One reprocess request', () => {
  it('normalizes an explicit local window to the API ISO contract', () => {
    const result = createReprocessPayload(
      '2026-08-04T10:00',
      '2026-08-04T11:00',
    );
    expect(result.execution).toBe('REPROCESS');
    expect(new Date(result.windowStart).getTime()).toBeLessThan(
      new Date(result.windowEnd).getTime(),
    );
  });

  it('rejects a reversed or empty window before making a request', () => {
    expect(() => createReprocessPayload('', '')).toThrow('earlier than');
    expect(() =>
      createReprocessPayload('2026-08-04T11:00', '2026-08-04T10:00'),
    ).toThrow('earlier than');
  });
});
