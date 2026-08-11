import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { RequestWithId } from '../middleware/request-id.middleware';

type ExceptionBody = {
  error?: string;
  message?: string | string[];
  [key: string]: unknown;
};

@Catch()
export class HttpProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpProblemDetailsFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const response = http.getResponse<Response>();
    const request = http.getRequest<Request & RequestWithId>();
    const status = exception instanceof HttpException
      ? exception.getStatus()
      : HttpStatus.INTERNAL_SERVER_ERROR;
    const body = exception instanceof HttpException
      ? exception.getResponse()
      : undefined;
    const normalized = this.normalizeBody(body);

    if (status >= 500) {
      this.logger.error(
        JSON.stringify({
          event: 'http_exception',
          requestId: request.requestId ?? 'unavailable',
          method: String(request.method ?? 'GET').toUpperCase(),
          statusCode: status,
          errorType: exception instanceof Error
            ? exception.constructor.name
            : 'UnknownError',
        }),
      );
    }

    const detail = status === HttpStatus.SERVICE_UNAVAILABLE &&
      exception instanceof HttpException
      ? normalized.detail
      : status >= 500
        ? 'An unexpected server error occurred'
        : normalized.detail;

    response
      .status(status)
      .type('application/problem+json')
      .json({
        type: `https://zero2.local/problems/${this.problemSlug(status)}`,
        title: normalized.title || this.statusTitle(status),
        status,
        detail,
        instance: request.originalUrl,
        requestId: request.requestId ?? null,
        timestamp: new Date().toISOString(),
        ...(normalized.errors.length ? { errors: normalized.errors } : {}),
      });
  }

  private normalizeBody(body: string | object | undefined) {
    if (typeof body === 'string') {
      return { title: '', detail: body, errors: [] as string[] };
    }
    const value = (body ?? {}) as ExceptionBody;
    const messages = Array.isArray(value.message)
      ? value.message.map(String)
      : value.message
        ? [String(value.message)]
        : [];
    return {
      title: typeof value.error === 'string' ? value.error : '',
      detail: messages[0] ?? 'Request failed',
      errors: messages.length > 1 ? messages : [],
    };
  }

  private statusTitle(status: number): string {
    return HttpStatus[status]?.replaceAll('_', ' ') ?? 'Request failed';
  }

  private problemSlug(status: number): string {
    return this.statusTitle(status).toLowerCase().replaceAll(' ', '-');
  }
}
