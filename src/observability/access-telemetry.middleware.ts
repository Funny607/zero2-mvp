import { Injectable, Logger, NestMiddleware } from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';
import { RequestWithId } from '../common/middleware/request-id.middleware';
import { RequestUser } from '../common/types/request-user.type';
import { TelemetryService } from './telemetry.service';

type TelemetryRequest = Request & RequestWithId & { user?: RequestUser };

@Injectable()
export class AccessTelemetryMiddleware implements NestMiddleware {
  private readonly logger = new Logger('Zero2Access');

  constructor(private readonly telemetry: TelemetryService) {}

  use(
    request: TelemetryRequest,
    response: Response,
    next: NextFunction,
  ) {
    const startedAt = Date.now();
    let recorded = false;
    this.telemetry.beginRequest();

    const record = (statusCode: number) => {
      if (recorded) return;
      recorded = true;
      const durationMs = Math.max(0, Date.now() - startedAt);
      this.telemetry.completeRequest({
        statusCode,
        durationMs,
        method: request.method,
      });
      this.logger.log(JSON.stringify({
        event: 'http_request',
        requestId: request.requestId ?? 'unavailable',
        method: String(request.method ?? 'GET').toUpperCase(),
        statusCode,
        outcome: statusCode >= 500
          ? 'SERVER_ERROR'
          : statusCode >= 400
            ? 'CLIENT_ERROR'
            : 'SUCCESS',
        durationMs,
        authentication: request.user ? 'AUTHENTICATED' : 'ANONYMOUS',
        actorRole: request.user?.role ?? null,
      }));
    };

    response.once('finish', () => record(response.statusCode));
    response.once('close', () => record(response.writableEnded ? response.statusCode : 499));
    next();
  }
}
