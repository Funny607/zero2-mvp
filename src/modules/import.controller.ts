import {
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiTags,
} from '@nestjs/swagger';
import { Permission } from '../common/auth/permission';
import { API_VERSIONS } from '../common/constants/api-version.constants';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { ImportRequestQueryDto } from '../common/dto/import-query.dto';
import { BASELINE_UPLOAD_OPTIONS } from './import-upload.config';
import { ImportService } from './import.service';
import { UploadCleanupOnErrorInterceptor } from './upload-cleanup.interceptor';

export { BASELINE_UPLOAD_LIMITS } from './import-upload.config';

@ApiTags('imports')
@ApiBearerAuth()
@RequirePermissions(Permission.IMPORT_MANAGE)
@Controller({ path: 'import', version: API_VERSIONS })
export class ImportController {
  constructor(private readonly importService: ImportService) {}

  @Post('baseline')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: {
          type: 'string',
          format: 'binary',
          description: 'Clinical One Subject Data CSV export',
        },
      },
      additionalProperties: false,
    },
  })
  @UseInterceptors(
    UploadCleanupOnErrorInterceptor,
    FileInterceptor('file', BASELINE_UPLOAD_OPTIONS),
  )
  upload(
    @UploadedFile() file: Express.Multer.File,
    @Query() query: ImportRequestQueryDto,
    @Req() req: any,
  ) {
    return this.importService.start(file, query.mode, req.user);
  }

  @Get('batches')
  list() {
    return this.importService.listBatches();
  }

  @Get('batches/:id')
  get(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.importService.getBatch(id);
  }

  @Get('batches/:id/errors')
  @Header('Cache-Control', 'no-store')
  errors(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.importService.getErrors(id);
  }

  @Get('batches/:id/errors/:errorId/sensitive-details')
  @Header('Cache-Control', 'no-store')
  @Header('Pragma', 'no-cache')
  sensitiveErrorDetails(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('errorId', new ParseUUIDPipe()) errorId: string,
    @Req() request: any,
  ) {
    return this.importService.getErrorSensitiveDetails(
      id,
      errorId,
      request.user,
    );
  }
}
