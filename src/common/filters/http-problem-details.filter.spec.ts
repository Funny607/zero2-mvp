import {
  ArgumentsHost,
  HttpStatus,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { HttpProblemDetailsFilter } from './http-problem-details.filter';

function httpHost() {
  const response = {
    status: jest.fn().mockReturnThis(),
    type: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
  };
  const request = {
    method: 'POST',
    originalUrl: '/api/v1/sync/clinical-one/runs',
    requestId: 'request-1',
  };
  const host = {
    switchToHttp: () => ({
      getResponse: () => response,
      getRequest: () => request,
    }),
  } as unknown as ArgumentsHost;
  return { host, response };
}

describe('HttpProblemDetailsFilter', () => {
  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('returns the safe readiness reason for an expected 503 response', () => {
    const { host, response } = httpHost();
    const detail =
      'Clinical One sync is not ready (API_SOURCE_NOT_ENABLED, MAPPING_NOT_PUBLISHED)';

    new HttpProblemDetailsFilter().catch(
      new ServiceUnavailableException(detail),
      host,
    );

    expect(response.status).toHaveBeenCalledWith(
      HttpStatus.SERVICE_UNAVAILABLE,
    );
    expect(response.json).toHaveBeenCalledWith(
      expect.objectContaining({
        status: HttpStatus.SERVICE_UNAVAILABLE,
        detail,
        requestId: 'request-1',
      }),
    );
  });

  it('continues to redact details from unexpected internal errors', () => {
    const { host, response } = httpHost();

    new HttpProblemDetailsFilter().catch(
      new Error('internal database detail'),
      host,
    );

    expect(response.status).toHaveBeenCalledWith(
      HttpStatus.INTERNAL_SERVER_ERROR,
    );
    expect(response.json).toHaveBeenCalledWith(
      expect.objectContaining({
        status: HttpStatus.INTERNAL_SERVER_ERROR,
        detail: 'An unexpected server error occurred',
      }),
    );
    expect(response.json).not.toHaveBeenCalledWith(
      expect.objectContaining({ detail: 'internal database detail' }),
    );
  });
});
