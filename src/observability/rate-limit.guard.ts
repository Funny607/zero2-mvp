import { createHash } from 'crypto';
import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request, Response } from 'express';
import { RequestUser } from '../common/types/request-user.type';
import { RequestWithId } from '../common/middleware/request-id.middleware';
import {
  AUTHENTICATED_WRITE_LIMIT,
  LOGIN_PRINCIPAL_LIMIT,
  LOGIN_SOURCE_LIMIT,
  RateLimitDecision,
  RateLimitService,
} from './rate-limit.service';
import {
  RATE_LIMIT_POLICY_KEY,
  RateLimitPolicy,
} from './rate-limit.decorator';
import { TelemetryService } from './telemetry.service';

type GuardRequest = Request & RequestWithId & {
  user?: RequestUser;
  body?: { email?: unknown };
};

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function digest(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly rateLimits: RateLimitService,
    private readonly telemetry: TelemetryService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<GuardRequest>();
    const response = context.switchToHttp().getResponse<Response>();
    const policy = this.reflector.getAllAndOverride<RateLimitPolicy>(
      RATE_LIMIT_POLICY_KEY,
      [context.getHandler(), context.getClass()],
    );
    const method = String(request.method ?? 'GET').toUpperCase();

    if (policy === RateLimitPolicy.AUTH_LOGIN) {
      const source = digest(this.sourceKey(request));
      const sourceDecision = this.rateLimits.consume(
        `login-source:${source}`,
        LOGIN_SOURCE_LIMIT,
      );
      this.applyHeaders(response, sourceDecision);
      if (!sourceDecision.allowed) this.reject(sourceDecision);

      const email = typeof request.body?.email === 'string'
        ? request.body.email.trim().toLowerCase()
        : 'invalid-login-principal';
      const principalDecision = this.rateLimits.consume(
        `login-principal:${source}:${digest(email)}`,
        LOGIN_PRINCIPAL_LIMIT,
      );
      this.applyHeaders(response, principalDecision);
      if (!principalDecision.allowed) this.reject(principalDecision);
      return true;
    }

    if (!WRITE_METHODS.has(method)) return true;
    const actorKey = request.user?.id
      ? `actor:${digest(request.user.id)}`
      : `source:${digest(this.sourceKey(request))}`;
    const decision = this.rateLimits.consume(
      `authenticated-write:${actorKey}`,
      AUTHENTICATED_WRITE_LIMIT,
    );
    this.applyHeaders(response, decision);
    if (!decision.allowed) this.reject(decision);
    return true;
  }

  private sourceKey(request: Request) {
    // Express derives `ip` only through the explicitly configured trusted
    // proxy chain. Never read X-Forwarded-For directly here.
    return request.ip || request.socket?.remoteAddress || 'unknown-source';
  }

  private applyHeaders(response: Response, decision: RateLimitDecision) {
    response.setHeader('X-RateLimit-Limit', String(decision.limit));
    response.setHeader('X-RateLimit-Remaining', String(decision.remaining));
    if (!decision.allowed) {
      response.setHeader('Retry-After', String(decision.retryAfterSeconds));
    }
  }

  private reject(_decision: RateLimitDecision): never {
    this.telemetry.recordRateLimitRejection();
    throw new HttpException(
      'Too many requests. Try again later.',
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
