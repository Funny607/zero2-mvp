import { Global, Module } from '@nestjs/common';
import { AccessTelemetryMiddleware } from './access-telemetry.middleware';
import { RateLimitService } from './rate-limit.service';
import { TelemetryService } from './telemetry.service';

@Global()
@Module({
  providers: [TelemetryService, RateLimitService, AccessTelemetryMiddleware],
  exports: [TelemetryService, RateLimitService, AccessTelemetryMiddleware],
})
export class ObservabilityModule {}
