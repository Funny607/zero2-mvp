import { Global, Module } from '@nestjs/common';
import { AccessTelemetryMiddleware } from './access-telemetry.middleware';
import { RateLimitService } from './rate-limit.service';
import { TelemetryService } from './telemetry.service';
import { EntityLogService } from './entity-log.service';

@Global()
@Module({
  providers: [
    TelemetryService,
    RateLimitService,
    AccessTelemetryMiddleware,
    EntityLogService,
  ],
  exports: [
    TelemetryService,
    RateLimitService,
    AccessTelemetryMiddleware,
    EntityLogService,
  ],
})
export class ObservabilityModule {}
