import { Injectable } from '@nestjs/common';

export const TELEMETRY_WINDOW_SECONDS = 300;
export const TELEMETRY_MAX_RECENT_EVENTS = 1_000;
export const SERVER_ERROR_MINIMUM = 3;
export const SERVER_ERROR_PERCENT_THRESHOLD = 5;
export const LATENCY_MINIMUM_SAMPLE = 10;
export const LATENCY_P95_THRESHOLD_MS = 2_000;

type ResponseEvent = {
  at: number;
  durationMs: number;
  statusCode: number;
  write: boolean;
};

export type RuntimeAlert = {
  code: 'HTTP_SERVER_ERROR_RATE' | 'HTTP_LATENCY_ELEVATED' | 'RATE_LIMIT_ACTIVITY';
  severity: 'WARNING' | 'INFO';
};

@Injectable()
export class TelemetryService {
  private readonly startedAt = Date.now();
  private inFlightRequests = 0;
  private requestsTotal = 0;
  private writeRequestsTotal = 0;
  private successfulResponses = 0;
  private clientErrorResponses = 0;
  private serverErrorResponses = 0;
  private rateLimitRejectionsTotal = 0;
  private lastRequestAt: number | null = null;
  private readonly recentResponses: ResponseEvent[] = [];
  private readonly recentRateLimitRejections: number[] = [];

  beginRequest() {
    this.inFlightRequests += 1;
  }

  completeRequest(input: {
    statusCode: number;
    durationMs: number;
    method: string;
    now?: number;
  }) {
    const now = input.now ?? Date.now();
    const statusCode = Number.isInteger(input.statusCode)
      ? input.statusCode
      : 500;
    const durationMs = Number.isFinite(input.durationMs)
      ? Math.max(0, Math.round(input.durationMs))
      : 0;
    const write = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(
      input.method.toUpperCase(),
    );

    this.inFlightRequests = Math.max(0, this.inFlightRequests - 1);
    this.requestsTotal += 1;
    if (write) this.writeRequestsTotal += 1;
    if (statusCode >= 500) this.serverErrorResponses += 1;
    else if (statusCode >= 400) this.clientErrorResponses += 1;
    else this.successfulResponses += 1;
    this.lastRequestAt = now;

    this.recentResponses.push({ at: now, durationMs, statusCode, write });
    this.trim(now);
  }

  recordRateLimitRejection(now = Date.now()) {
    this.rateLimitRejectionsTotal += 1;
    this.recentRateLimitRejections.push(now);
    this.trim(now);
  }

  snapshot(now = Date.now()) {
    this.trim(now);
    const windowResponses = [...this.recentResponses];
    const durations = windowResponses
      .map((event) => event.durationMs)
      .sort((left, right) => left - right);
    const serverErrors = windowResponses.filter(
      (event) => event.statusCode >= 500,
    ).length;
    const clientErrors = windowResponses.filter(
      (event) => event.statusCode >= 400 && event.statusCode < 500,
    ).length;
    const writes = windowResponses.filter((event) => event.write).length;
    const p95Index = durations.length
      ? Math.min(durations.length - 1, Math.ceil(durations.length * 0.95) - 1)
      : 0;
    const p95LatencyMs = durations.length ? durations[p95Index] : 0;
    const averageLatencyMs = durations.length
      ? Math.round(
          durations.reduce((total, duration) => total + duration, 0)
            / durations.length,
        )
      : 0;
    const serverErrorPercent = windowResponses.length
      ? Math.round((serverErrors / windowResponses.length) * 10_000) / 100
      : 0;
    const alerts: RuntimeAlert[] = [];
    if (
      serverErrors >= SERVER_ERROR_MINIMUM
      && serverErrorPercent >= SERVER_ERROR_PERCENT_THRESHOLD
    ) {
      alerts.push({ code: 'HTTP_SERVER_ERROR_RATE', severity: 'WARNING' });
    }
    if (
      windowResponses.length >= LATENCY_MINIMUM_SAMPLE
      && p95LatencyMs >= LATENCY_P95_THRESHOLD_MS
    ) {
      alerts.push({ code: 'HTTP_LATENCY_ELEVATED', severity: 'WARNING' });
    }
    if (this.recentRateLimitRejections.length > 0) {
      alerts.push({ code: 'RATE_LIMIT_ACTIVITY', severity: 'INFO' });
    }

    return {
      process: {
        uptimeSeconds: Math.max(0, Math.floor((now - this.startedAt) / 1_000)),
        inFlightRequests: this.inFlightRequests,
      },
      totals: {
        requests: this.requestsTotal,
        writes: this.writeRequestsTotal,
        successfulResponses: this.successfulResponses,
        clientErrorResponses: this.clientErrorResponses,
        serverErrorResponses: this.serverErrorResponses,
        rateLimitRejections: this.rateLimitRejectionsTotal,
      },
      rollingWindow: {
        durationSeconds: TELEMETRY_WINDOW_SECONDS,
        requests: windowResponses.length,
        writes,
        clientErrors,
        serverErrors,
        serverErrorPercent,
        averageLatencyMs,
        p95LatencyMs,
        rateLimitRejections: this.recentRateLimitRejections.length,
      },
      lastRequestAt: this.lastRequestAt
        ? new Date(this.lastRequestAt).toISOString()
        : null,
      alerts,
    };
  }

  private trim(now: number) {
    const cutoff = now - TELEMETRY_WINDOW_SECONDS * 1_000;
    while (this.recentResponses[0]?.at < cutoff) {
      this.recentResponses.shift();
    }
    while ((this.recentRateLimitRejections[0] ?? now) < cutoff) {
      this.recentRateLimitRejections.shift();
    }
    if (this.recentResponses.length > TELEMETRY_MAX_RECENT_EVENTS) {
      this.recentResponses.splice(
        0,
        this.recentResponses.length - TELEMETRY_MAX_RECENT_EVENTS,
      );
    }
    if (this.recentRateLimitRejections.length > TELEMETRY_MAX_RECENT_EVENTS) {
      this.recentRateLimitRejections.splice(
        0,
        this.recentRateLimitRejections.length - TELEMETRY_MAX_RECENT_EVENTS,
      );
    }
  }
}
