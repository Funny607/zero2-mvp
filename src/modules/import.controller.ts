import { Controller, Get, Param, Post, Query, Req, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { UserRoleName } from '@prisma/client';
import { Roles } from '../common/decorators/roles.decorator';
import { ImportService } from './import.service';

export const BASELINE_UPLOAD_LIMITS = {
  fileSize: 100 * 1024 * 1024,
  files: 1,
  fields: 0,
  // Busboy emits `partsLimit` when this threshold is reached, and Multer
  // converts that event into an error. Two allows the one permitted file
  // while `files: 1` and `fields: 0` still reject every additional part.
  parts: 2,
  fieldNameSize: 100,
} as const;

@Controller('import')
export class ImportController {
  constructor(private readonly importService: ImportService) {}

  @Roles(UserRoleName.ADMIN)
  @Post('baseline')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: BASELINE_UPLOAD_LIMITS,
    }),
  )
  upload(@UploadedFile() file: Express.Multer.File, @Query('mode') mode: string, @Req() req: any) {
    return this.importService.start(file, mode, req.user);
  }

  @Get('batches')
  @Roles(UserRoleName.ADMIN)
  list() {
    return this.importService.listBatches();
  }

  @Get('batches/:id')
  @Roles(UserRoleName.ADMIN)
  get(@Param('id') id: string) {
    return this.importService.getBatch(id);
  }

  @Get('batches/:id/errors')
  @Roles(UserRoleName.ADMIN)
  errors(@Param('id') id: string) {
    return this.importService.getErrors(id);
  }
}
