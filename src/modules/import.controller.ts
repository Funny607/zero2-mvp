import { Controller, Get, Param, Post, Query, Req, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { UserRoleName } from '@prisma/client';
import { Roles } from '../common/decorators/roles.decorator';
import { ImportService } from './import.service';

@Controller('import')
export class ImportController {
  constructor(private readonly importService: ImportService) {}

  @Roles(UserRoleName.ADMIN)
  @Post('baseline')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: 100 * 1024 * 1024 } }))
  upload(@UploadedFile() file: Express.Multer.File, @Query('mode') mode: string, @Req() req: any) {
    return this.importService.start(file, mode, req.user);
  }

  @Get('batches')
  list() {
    return this.importService.listBatches();
  }

  @Get('batches/:id')
  get(@Param('id') id: string) {
    return this.importService.getBatch(id);
  }

  @Get('batches/:id/errors')
  errors(@Param('id') id: string) {
    return this.importService.getErrors(id);
  }
}
