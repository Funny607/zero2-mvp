import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import { Observable, catchError } from 'rxjs';
import { FileStorageService } from '../storage/file-storage.service';

/**
 * Multer writes the upload before controller parameter validation runs. Clean
 * that file if a later interceptor, validation pipe, or handler rejects the
 * request so invalid query strings cannot accumulate orphaned clinical files.
 */
@Injectable()
export class UploadCleanupOnErrorInterceptor implements NestInterceptor {
  private readonly logger = new Logger(UploadCleanupOnErrorInterceptor.name);

  constructor(private readonly files: FileStorageService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<{
      file?: Express.Multer.File;
    }>();

    return next.handle().pipe(
      catchError(async (error: unknown) => {
        if (request.file?.path) {
          try {
            await this.files.discardPath(request.file.path);
          } catch (cleanupError) {
            this.logger.warn(
              `Could not remove rejected upload: ${this.errorMessage(cleanupError)}`,
            );
          }
        }
        throw error;
      }),
    );
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }
}
