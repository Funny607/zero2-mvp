import {
  LATENCY_MINIMUM_SAMPLE,
  SERVER_ERROR_MINIMUM,
  TelemetryService,
} from './telemetry.service';

describe('TelemetryService', () => {
  it('keeps aggregate counters without paths, queries, identities, or bodies', () => {
    const telemetry = new TelemetryService();
    telemetry.beginRequest();
    telemetry.completeRequest({
      statusCode: 200,
      durationMs: 15,
      method: 'GET',
      now: 10_000,
    });
    telemetry.beginRequest();
    telemetry.completeRequest({
      statusCode: 400,
      durationMs: 25,
      method: 'POST',
      now: 10_001,
    });

    const snapshot = telemetry.snapshot(10_002);
    expect(snapshot.totals).toMatchObject({
      requests: 2,
      writes: 1,
      successfulResponses: 1,
      clientErrorResponses: 1,
      serverErrorResponses: 0,
    });
    expect(snapshot.rollingWindow).toMatchObject({
      requests: 2,
      writes: 1,
      averageLatencyMs: 20,
      p95LatencyMs: 25,
    });
    expect(Object.keys(snapshot).join(' ')).not.toMatch(
      /path|query|body|email|user|subject|token/i,
    );
  });

  it('raises only fixed rolling server-error, latency, and rate-limit alerts', () => {
    const telemetry = new TelemetryService();
    for (let index = 0; index < LATENCY_MINIMUM_SAMPLE; index += 1) {
      telemetry.beginRequest();
      telemetry.completeRequest({
        statusCode: index < SERVER_ERROR_MINIMUM ? 500 : 200,
        durationMs: index === LATENCY_MINIMUM_SAMPLE - 1 ? 5_000 : 2_500,
        method: 'GET',
        now: 20_000 + index,
      });
    }
    telemetry.recordRateLimitRejection(20_100);

    expect(telemetry.snapshot(20_101).alerts).toEqual([
      { code: 'HTTP_SERVER_ERROR_RATE', severity: 'WARNING' },
      { code: 'HTTP_LATENCY_ELEVATED', severity: 'WARNING' },
      { code: 'RATE_LIMIT_ACTIVITY', severity: 'INFO' },
    ]);
  });

  it('expires alert activity outside the bounded rolling window', () => {
    const telemetry = new TelemetryService();
    telemetry.recordRateLimitRejection(1_000);
    expect(telemetry.snapshot(1_001).alerts).toHaveLength(1);
    expect(telemetry.snapshot(400_000).alerts).toEqual([]);
  });
});
