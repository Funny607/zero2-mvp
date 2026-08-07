import { Body, Controller, Get, Header, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiProduces, ApiTags } from '@nestjs/swagger';
import { Permission } from '../common/auth/permission';
import { API_VERSIONS } from '../common/constants/api-version.constants';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import {
  ExportSubjectSelectionDto,
  SubjectListQueryDto,
} from '../common/dto/subject.dto';
import { buildSubjectCsv } from './subject-csv';
import { SubjectsService } from './subjects.service';

export { csvEscape } from './subject-csv';

@ApiTags('exports')
@ApiBearerAuth()
@RequirePermissions(Permission.EXPORT_READ)
@Controller({ path: 'export', version: API_VERSIONS })
export class ExportController {
  constructor(private readonly subjectsService: SubjectsService) {}

  @Get('subjects')
  @ApiProduces('text/csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="zero2-subjects.csv"')
  @Header('Cache-Control', 'no-store')
  @Header('Pragma', 'no-cache')
  async subjects(@Query() query: SubjectListQueryDto) {
    const rows = await this.subjectsService.listForExport(query);
    return buildSubjectCsv(rows as Array<Record<string, unknown>>);
  }

  @Post('subjects/selection')
  @ApiProduces('text/csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="zero2-subjects.csv"')
  @Header('Cache-Control', 'no-store')
  @Header('Pragma', 'no-cache')
  async selectedSubjects(@Body() body: ExportSubjectSelectionDto) {
    const rows = await this.subjectsService.listSelectionForExport(
      body.subjectIds,
    );
    return buildSubjectCsv(rows as Array<Record<string, unknown>>);
  }
}
