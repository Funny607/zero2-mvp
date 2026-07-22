import {
  Controller,
  Get,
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
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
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
  errors(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.importService.getErrors(id);
  }
}
