import { BadRequestException, CallHandler, ExecutionContext } from '@nestjs/common';
import { firstValueFrom, throwError } from 'rxjs';
import { UploadCleanupOnErrorInterceptor } from './upload-cleanup.interceptor';

describe('UploadCleanupOnErrorInterceptor', () => {
  it('removes a persisted upload when downstream validation fails', async () => {
    const files = { discardPath: jest.fn().mockResolvedValue(undefined) };
    const interceptor = new UploadCleanupOnErrorInterceptor(files as any);
    const request = { file: { path: '/safe/rejected.csv' } };
    const context = {
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
    const next = {
      handle: () => throwError(() => new BadRequestException('invalid query')),
    } as CallHandler;

    await expect(firstValueFrom(interceptor.intercept(context, next))).rejects.toThrow(
      'invalid query',
    );
    expect(files.discardPath).toHaveBeenCalledWith('/safe/rejected.csv');
  });

  it('preserves the original error if cleanup itself fails', async () => {
    const files = { discardPath: jest.fn().mockRejectedValue(new Error('disk error')) };
    const interceptor = new UploadCleanupOnErrorInterceptor(files as any);
    const context = {
      switchToHttp: () => ({
        getRequest: () => ({ file: { path: '/safe/rejected.csv' } }),
      }),
    } as unknown as ExecutionContext;
    const next = {
      handle: () => throwError(() => new BadRequestException('invalid query')),
    } as CallHandler;

    await expect(firstValueFrom(interceptor.intercept(context, next))).rejects.toThrow(
      'invalid query',
    );
  });
});
